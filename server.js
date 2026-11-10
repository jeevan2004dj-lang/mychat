require("dotenv").config();
const express = require("express");
const path = require("path");
const http = require("http");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const db = require("./db");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const pushRoutes = require("./routes/push");

app.use("/api/auth", require("./routes/auth"));
app.use("/api/chats", require("./routes/chats"));
app.use("/api/push", pushRoutes);

app.get("/api/health", async (req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ ok: true, database: "connected" });
  } catch (e) {
    res.status(500).json({ ok: false, database: "not connected" });
  }
});

const server = http.createServer(app);

// Check every 5 seconds, so "net off" is noticed fast
const io = new Server(server, {
  pingInterval: 5000,
  pingTimeout: 5000
});

// userId -> number of open connections (phone + laptop = 2)
const online = {};
// chatId -> chat row (to avoid asking the database again and again)
const chatCache = {};

/* ---------- Privacy settings (read receipts, last seen, typing, photo) ---------- */
const PRIV_COLUMNS = ["priv_receipts", "priv_lastseen", "priv_typing", "priv_photo"];
const PRIV_DEFAULT = { receipts: true, lastseen: true, typing: true, photo: true };
// userId -> privacy settings (cleared when the user changes them)
const privCache = {};

// Adds the 4 privacy columns to the users table (only the first time)
async function ensurePrivacyColumns() {
  try {
    const [rows] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
    );
    const have = {};
    rows.forEach(function (r) { have[String(r.COLUMN_NAME).toLowerCase()] = true; });
    for (let i = 0; i < PRIV_COLUMNS.length; i++) {
      const col = PRIV_COLUMNS[i];
      if (!have[col]) {
        await db.query("ALTER TABLE users ADD COLUMN " + col + " TINYINT(1) NOT NULL DEFAULT 1");
        console.log("Added column users." + col);
      }
    }
  } catch (e) {
    console.error("Could not check privacy columns", e);
  }
}
// Hide and lock chat: adds the "locked" column and 2 tables (only the first time)
async function ensureHideTables() {
  try {
    const [cols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_prefs' AND COLUMN_NAME = 'locked'"
    );
    if (cols.length === 0) {
      await db.query("ALTER TABLE chat_prefs ADD COLUMN locked TINYINT(1) NOT NULL DEFAULT 0");
      console.log("Added column chat_prefs.locked");
    }
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_lock_codes (" +
      "user_id INT NOT NULL PRIMARY KEY, " +
      "code_hash VARCHAR(100) NOT NULL, " +
      "tries INT NOT NULL DEFAULT 0, " +
      "blocked_until DATETIME NULL)"
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS chat_lock_resets (" +
      "id INT AUTO_INCREMENT PRIMARY KEY, " +
      "user_id INT NOT NULL, " +
      "code_hash VARCHAR(100) NOT NULL, " +
      "expires_at DATETIME NOT NULL, " +
      "tries INT NOT NULL DEFAULT 0, " +
      "INDEX (user_id))"
    );
  } catch (e) {
    console.error("Could not set up hide and lock tables", e);
  }
}
// Message notifications setting: 1 = name and message, 2 = name only, 3 = nothing (only the first time)
async function ensureNotifColumn() {
  try {
    const [cols] = await db.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'msg_notif'"
    );
    if (cols.length === 0) {
      await db.query("ALTER TABLE users ADD COLUMN msg_notif TINYINT NOT NULL DEFAULT 1");
      console.log("Added column users.msg_notif");
    }
  } catch (e) {
    console.error("Could not set up notification column", e);
  }
}
async function getPriv(uid) {
  uid = Number(uid);
  if (privCache[uid]) return privCache[uid];
  try {
    const [rows] = await db.query(
      "SELECT priv_receipts, priv_lastseen, priv_typing, priv_photo FROM users WHERE id = ?",
      [uid]
    );
    if (rows.length === 0) return PRIV_DEFAULT;
    const r = rows[0];
    const p = {
      receipts: Number(r.priv_receipts) !== 0,
      lastseen: Number(r.priv_lastseen) !== 0,
      typing: Number(r.priv_typing) !== 0,
      photo: Number(r.priv_photo) !== 0
    };
    privCache[uid] = p;
    return p;
  } catch (e) {
    console.error(e);
    return PRIV_DEFAULT;
  }
}

// Tell everyone that this user is online / offline.
// If the user (or the person watching) hid last seen, only a "hidden" signal is sent.
async function emitPresence(uid, isOnline, lastSeen) {
  const p = await getPriv(uid);
  const viewers = {};
  io.sockets.sockets.forEach(function (s) {
    if (s.user) viewers[s.user.id] = true;
  });
  const ids = Object.keys(viewers).map(Number);
  for (let i = 0; i < ids.length; i++) {
    const vid = ids[i];
    const vp = vid === uid ? p : await getPriv(vid);
    const hidden = !p.lastseen || !vp.lastseen;
    const payload = hidden ? { user_id: uid, hidden: true } : { user_id: uid, online: isOnline };
    if (!hidden && lastSeen) payload.last_seen = lastSeen;
    io.to("user:" + vid).emit("presence", payload);
  }
}

async function getChat(chatId) {
  if (chatCache[chatId]) return chatCache[chatId];
  const [rows] = await db.query(
    "SELECT id, user1_id, user2_id FROM chats WHERE id = ?",
    [chatId]
  );
  if (rows.length === 0) return null;
  chatCache[chatId] = rows[0];
  return rows[0];
}

function otherOf(chat, me) {
  return chat.user1_id === me ? chat.user2_id : chat.user1_id;
}

function isMember(chat, me) {
  return chat.user1_id === me || chat.user2_id === me;
}

function cleanIds(list) {
  return (Array.isArray(list) ? list : [])
    .map(Number)
    .filter(function (x) { return x > 0; })
    .slice(0, 100);
}

/* ---------- Notifications for normal messages ---------- */
// Is this user looking at this exact chat right now (app visible + chat open)?
function isViewing(uid, chatId) {
  uid = Number(uid);
  chatId = Number(chatId);
  let yes = false;
  io.sockets.sockets.forEach(function (s) {
    if (s.user && Number(s.user.id) === uid && s.visible && s.openChat === chatId) yes = true;
  });
  return yes;
}

// Send a notification for a new message (unless he is looking at the same chat)
async function notifyNew(msg, chat) {
  try {
    const to = otherOf(chat, Number(msg.sender_id));
    if (isViewing(to, msg.chat_id)) return;
    await pushRoutes.notifyMessage(to, msg);
  } catch (e) {
    console.error("Notify failed", e);
  }
}

// Reply typed on a notification: sends a normal text message
async function sendReply(me, chatId, text) {
  me = Number(me);
  chatId = Number(chatId);
  text = String(text || "").trim();
  if (!chatId || !text || text.length > 2000) return { error: "Invalid message", status: 400 };

  const chat = await getChat(chatId);
  if (!chat) return { error: "Chat not found", status: 404 };
  if (!isMember(chat, me)) return { error: "Not allowed", status: 403 };

  const [lk] = await db.query(
    "SELECT locked FROM chat_prefs WHERE chat_id = ? AND user_id = ? AND locked = 1",
    [chatId, me]
  );
  if (lk.length) return { error: "Not allowed", status: 403 };

  const [result] = await db.query(
    "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url) VALUES (?, ?, ?, ?, ?, ?)",
    [chatId, me, text, null, 0, null]
  );

  const msg = {
    id: result.insertId,
    chat_id: chatId,
    sender_id: me,
    text: text,
    image_url: null,
    seen: 0,
    delivered: false,
    edited: 0,
    deleted: 0,
    forwarded: 0,
    reply_to: null,
    reply_text: null,
    reply_sender: null,
    reply_deleted: 0,
    reactions: [],
    created_at: new Date().toISOString()
  };

  io.to("user:" + otherOf(chat, me)).emit("new_message", msg);
  io.to("user:" + me).emit("new_message", msg);
  notifyNew(msg, chat);
  return { ok: true };
}
app.set("sendReply", sendReply);

// The phone got the notification: mark the message as delivered and tell the sender
async function markDelivered(me, messageId) {
  me = Number(me);
  messageId = Number(messageId);
  if (!messageId) return;
  const [rows] = await db.query(
    "SELECT id, chat_id, sender_id FROM messages WHERE id = ?",
    [messageId]
  );
  if (!rows.length) return;
  const m = rows[0];
  const chat = await getChat(Number(m.chat_id));
  if (!chat || !isMember(chat, me)) return;
  if (Number(m.sender_id) === me) return;
  await db.query("UPDATE messages SET delivered = 1 WHERE id = ?", [messageId]);
  io.to("user:" + Number(m.sender_id)).emit("message_delivered", {
    chat_id: Number(m.chat_id),
    id: messageId
  });
}
app.set("markDelivered", markDelivered);

// When a user comes online, all messages waiting for him become "delivered"
async function markPendingDelivered(me) {
  const [rows] = await db.query(
    `SELECT DISTINCT m.chat_id, m.sender_id
     FROM messages m
     JOIN chats c ON c.id = m.chat_id
     WHERE m.delivered = 0 AND m.sender_id <> ?
       AND (c.user1_id = ? OR c.user2_id = ?)`,
    [me, me, me]
  );
  if (rows.length === 0) return;

  await db.query(
    `UPDATE messages m
     JOIN chats c ON c.id = m.chat_id
     SET m.delivered = 1
     WHERE m.delivered = 0 AND m.sender_id <> ?
       AND (c.user1_id = ? OR c.user2_id = ?)`,
    [me, me, me]
  );

  rows.forEach(function (r) {
    io.to("user:" + r.sender_id).emit("messages_delivered", { chat_id: r.chat_id });
  });
}

// Check login token for every live connection
io.use(function (socket, next) {
  try {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    next(new Error("Please login again"));
  }
});

io.on("connection", function (socket) {
  const me = socket.user.id;

  // What this screen is doing (used to decide about notifications)
  socket.visible = true;
  socket.openChat = null;

  // Private room for this user
  socket.join("user:" + me);

  // Online
  online[me] = (online[me] || 0) + 1;
  if (online[me] === 1) {
    emitPresence(me, true).catch(function (e) {
      console.error(e);
    });
  }

  markPendingDelivered(me).catch(function (e) {
    console.error(e);
  });

  socket.on("disconnect", async function () {
    online[me] = (online[me] || 1) - 1;
    if (online[me] <= 0) {
      delete online[me];
      const now = new Date();
      try {
        await db.query("UPDATE users SET last_seen = ? WHERE id = ?", [now, me]);
      } catch (e) {
        console.error(e);
      }
      emitPresence(me, false, now.toISOString()).catch(function (e) {
        console.error(e);
      });
    }
  });

  // This screen opened (or closed) a chat
  socket.on("chat_open", function (data) {
    const id = Number(data && data.chatId);
    socket.openChat = id > 0 ? id : null;
  });

  // This screen is visible or hidden (app in background)
  socket.on("app_visible", function (data) {
    socket.visible = !!(data && data.visible);
  });

  // Ask: is this user online? last seen?
  socket.on("get_presence", async function (data, ack) {
    try {
      const uid = Number(data && data.userId);
      if (!uid) return ack && ack({ error: "Invalid" });

      // If either person hid last seen, nothing is shown (like WhatsApp)
      if (uid !== me) {
        const mine = await getPriv(me);
        const theirs = await getPriv(uid);
        if (!mine.lastseen || !theirs.lastseen) return ack && ack({ hidden: true });
      }

      if (online[uid]) return ack && ack({ online: true });
      const [rows] = await db.query("SELECT last_seen FROM users WHERE id = ?", [uid]);
      const ls = rows.length && rows[0].last_seen ? new Date(rows[0].last_seen).toISOString() : null;
      if (ack) ack({ online: false, last_seen: ls });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // My profile photo changed: tell everyone (unless I hid my photo)
  socket.on("avatar_changed", async function () {
    try {
      const p = await getPriv(me);
      const [r] = await db.query("SELECT avatar_url FROM users WHERE id = ?", [me]);
      io.emit("avatar_update", {
        user_id: me,
        avatar_url: (r.length && p.photo) ? r[0].avatar_url : null
      });
    } catch (e) {
      console.error(e);
    }
  });

    // I changed my name: tell everyone to refresh the name
  socket.on("name_changed", function () {
    io.emit("name_update", { user_id: me });
  });

  // I changed my privacy settings: refresh the saved copy and tell everyone to refresh
  socket.on("privacy_changed", async function () {
    try {
      delete privCache[me];
      const p = await getPriv(me);
      io.emit("privacy_update", { user_id: me });
      const [r] = await db.query("SELECT avatar_url FROM users WHERE id = ?", [me]);
      io.emit("avatar_update", {
        user_id: me,
        avatar_url: (r.length && p.photo) ? r[0].avatar_url : null
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Typing indicator (not sent when I turned it off)
  socket.on("typing", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;
      const p = await getPriv(me);
      if (!p.typing) return;
      io.to("user:" + otherOf(chat, me)).emit("typing", {
        chat_id: chatId,
        typing: !!(data && data.typing)
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Send message (also used for reply and forward)
  socket.on("send_message", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const text = String((data && data.text) || "").trim();
      const image = String((data && data.image) || "").trim();
      if (image && image.indexOf("https://res.cloudinary.com/t2npjdqf/") !== 0) {
        return ack && ack({ error: "Invalid image" });
      }
      if (!chatId || (!text && !image) || text.length > 2000) {
        return ack && ack({ error: "Invalid message" });
      }

      const chat = await getChat(chatId);
      if (!chat) return ack && ack({ error: "Chat not found" });
      if (!isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      // Reply: find the message being replied to (must be in the same chat)
      let replyTo = Number(data && data.replyTo) || null;
      let reply = null;
      if (replyTo) {
        const [rr] = await db.query(
          "SELECT id, sender_id, text, deleted FROM messages WHERE id = ? AND chat_id = ?",
          [replyTo, chatId]
        );
        if (rr.length) reply = rr[0];
        else replyTo = null;
      }
      const forwarded = data && data.forwarded ? 1 : 0;

      const [result] = await db.query(
        "INSERT INTO messages (chat_id, sender_id, text, reply_to, forwarded, image_url) VALUES (?, ?, ?, ?, ?, ?)",
        [chatId, me, text, replyTo, forwarded, image || null]
      );

      const otherId = otherOf(chat, me);

      // delivered stays false until the other phone says "I got it"
      const msg = {
        id: result.insertId,
        chat_id: chatId,
        sender_id: me,
        text: text,
        image_url: image || null,
        seen: 0,
        delivered: false,
        edited: 0,
        deleted: 0,
        forwarded: forwarded,
        reply_to: replyTo,
        reply_text: reply ? String(reply.text || "").slice(0, 200) : null,
        reply_sender: reply ? reply.sender_id : null,
        reply_deleted: reply ? reply.deleted : 0,
        reactions: [],
        created_at: new Date().toISOString()
      };

      io.to("user:" + otherId).emit("new_message", msg);
      io.to("user:" + me).emit("new_message", msg);

      notifyNew(msg, chat);

      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // Edit my own message
  socket.on("edit_message", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const messageId = Number(data && data.messageId);
      const text = String((data && data.text) || "").trim();
      if (!chatId || !messageId || !text || text.length > 2000) {
        return ack && ack({ error: "Invalid message" });
      }
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      const [own] = await db.query(
        "SELECT id FROM messages WHERE id = ? AND chat_id = ? AND sender_id = ? AND deleted = 0",
        [messageId, chatId, me]
      );
      if (own.length === 0) return ack && ack({ error: "Cannot edit this message" });

      await db.query("UPDATE messages SET text = ?, edited = 1 WHERE id = ?", [text, messageId]);

      const payload = { chat_id: chatId, id: messageId, text: text, edited: 1 };
      io.to("user:" + otherOf(chat, me)).emit("message_edited", payload);
      io.to("user:" + me).emit("message_edited", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // Delete messages: for me only, or for everyone (only my own messages)
  socket.on("delete_messages", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const ids = cleanIds(data && data.ids);
      const forAll = !!(data && data.forAll);
      if (!chatId || ids.length === 0) return ack && ack({ error: "Invalid" });

      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      if (forAll) {
        const [mine] = await db.query(
          "SELECT id FROM messages WHERE chat_id = ? AND sender_id = ? AND id IN (?)",
          [chatId, me, ids]
        );
        const okIds = mine.map(function (r) { return Number(r.id); });
        if (okIds.length === 0) return ack && ack({ error: "Not allowed" });

        await db.query(
          "UPDATE messages SET deleted = 1, text = '', image_url = NULL, media_url = NULL WHERE chat_id = ? AND id IN (?)",
          [chatId, okIds]
        );
        await db.query("DELETE FROM message_reactions WHERE message_id IN (?)", [okIds]);

        const payload = { chat_id: chatId, ids: okIds, for_all: true };
        io.to("user:" + otherOf(chat, me)).emit("messages_deleted", payload);
        io.to("user:" + me).emit("messages_deleted", payload);
      } else {
        const [found] = await db.query(
          "SELECT id FROM messages WHERE chat_id = ? AND id IN (?)",
          [chatId, ids]
        );
        const okIds = found.map(function (r) { return Number(r.id); });
        if (okIds.length > 0) {
          await db.query(
            "INSERT IGNORE INTO message_hidden (message_id, user_id) VALUES ?",
            [okIds.map(function (id) { return [id, me]; })]
          );
        }
        io.to("user:" + me).emit("messages_deleted", {
          chat_id: chatId,
          ids: okIds,
          for_all: false
        });
      }
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // React with an emoji (same emoji again removes it)
  socket.on("react", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const messageId = Number(data && data.messageId);
      const emoji = String((data && data.emoji) || "").trim().slice(0, 16);
      if (!chatId || !messageId || !emoji) return ack && ack({ error: "Invalid" });

      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      const [m] = await db.query(
        "SELECT id, text FROM messages WHERE id = ? AND chat_id = ? AND deleted = 0",
        [messageId, chatId]
      );
      if (m.length === 0) return ack && ack({ error: "Message not found" });
      let added = true;

      const [cur] = await db.query(
        "SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?",
        [messageId, me]
      );
      if (cur.length && cur[0].emoji === emoji) {
        added = false;
        await db.query(
          "DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?",
          [messageId, me]
        );
      } else {
        await db.query(
          "INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE emoji = VALUES(emoji)",
          [messageId, me, emoji]
        );
      }

      const [rx] = await db.query(
        "SELECT user_id, emoji FROM message_reactions WHERE message_id = ?",
        [messageId]
      );
      const payload = {
        chat_id: chatId,
        message_id: messageId,
        reactions: rx,
        by: me,
        added: added,
        emoji: emoji,
        msg_text: String(m[0].text || "").slice(0, 40)
      };
      io.to("user:" + otherOf(chat, me)).emit("reaction_update", payload);
      io.to("user:" + me).emit("reaction_update", payload);
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // The receiver's phone got the message (2 ticks)
  socket.on("delivered", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const messageId = Number(data && data.messageId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me) || !messageId) return;

      await db.query(
        "UPDATE messages SET delivered = 1 WHERE id = ? AND chat_id = ? AND sender_id <> ?",
        [messageId, chatId, me]
      );

      io.to("user:" + otherOf(chat, me)).emit("message_delivered", {
        chat_id: chatId,
        id: messageId
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Mark messages as seen.
  // The unread count always clears. Blue ticks are shown to the sender
  // only when BOTH people have read receipts turned on (like WhatsApp).
  socket.on("mark_seen", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;

      await db.query(
        "UPDATE messages SET seen = 1, delivered = 1 WHERE chat_id = ? AND sender_id <> ? AND seen = 0",
        [chatId, me]
      );

      const otherId = otherOf(chat, me);
      const mine = await getPriv(me);
      const theirs = await getPriv(otherId);
      if (mine.receipts && theirs.receipts) {
        io.to("user:" + otherId).emit("messages_seen", { chat_id: chatId });
      }
      io.to("user:" + me).emit("unread_cleared", { chat_id: chatId });
    } catch (e) {
      console.error(e);
    }
  });
});

/* ---------- Scheduled messages: send the ones that are due ---------- */
let schedBusy = false;

async function deliverDueScheduled() {
  if (schedBusy) return;
  schedBusy = true;
  try {
    const [due] = await db.query(
      "SELECT id, chat_id, sender_id, text, media_url, media_type, media_name " +
      "FROM scheduled_messages " +
      "WHERE status = 'pending' AND send_at <= UTC_TIMESTAMP() " +
      "ORDER BY send_at ASC, id ASC LIMIT 50"
    );

    for (let i = 0; i < due.length; i++) {
      const s = due[i];
      try {
        // Claim it first, so it can never be sent twice or after a cancel
        const [claim] = await db.query(
          "UPDATE scheduled_messages SET status = 'sent' WHERE id = ? AND status = 'pending'",
          [s.id]
        );
        if (!claim.affectedRows) continue;

        const chat = await getChat(Number(s.chat_id));
        if (!chat || !isMember(chat, Number(s.sender_id))) continue;

        // Photos use image_url. Video and audio use media_url + media_type.
        const isImage = s.media_type === "image";
        const imageUrl = isImage ? s.media_url : null;
        const mediaUrl = !isImage && s.media_url ? s.media_url : null;
        const mediaType = !isImage && s.media_url ? s.media_type : null;
        const mediaName = s.media_url ? (s.media_name || null) : null;
        const text = String(s.text || "");

        const [result] = await db.query(
          "INSERT INTO messages (chat_id, sender_id, text, image_url, media_url, media_type, media_name) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [s.chat_id, s.sender_id, text, imageUrl, mediaUrl, mediaType, mediaName]
        );

        const msg = {
          id: result.insertId,
          chat_id: Number(s.chat_id),
          sender_id: Number(s.sender_id),
          text: text,
          image_url: imageUrl,
          media_url: mediaUrl,
          media_type: mediaType,
          media_name: mediaName,
          seen: 0,
          delivered: false,
          edited: 0,
          deleted: 0,
          forwarded: 0,
          reply_to: null,
          reply_text: null,
          reply_sender: null,
          reply_deleted: 0,
          reactions: [],
          created_at: new Date().toISOString()
        };

        const otherId = otherOf(chat, Number(s.sender_id));
        io.to("user:" + otherId).emit("new_message", msg);
        io.to("user:" + s.sender_id).emit("new_message", msg);
        io.to("user:" + s.sender_id).emit("scheduled_sent", {
          chat_id: Number(s.chat_id),
          id: Number(s.id)
        });

        notifyNew(msg, chat);
      } catch (e) {
        console.error("Scheduled send failed", s.id, e);
      }
    }
  } catch (e) {
    console.error("Scheduled check failed", e);
  }
  schedBusy = false;
}

const PORT = process.env.PORT || 3000;
ensurePrivacyColumns().then(ensureHideTables).then(ensureNotifColumn).then(function () {
  server.listen(PORT, () => {
    console.log("MyChat running on http://localhost:" + PORT);
    setInterval(deliverDueScheduled, 15 * 1000);
  });
});

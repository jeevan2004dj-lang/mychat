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

app.use("/api/auth", require("./routes/auth"));
app.use("/api/chats", require("./routes/chats"));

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

  // Private room for this user
  socket.join("user:" + me);

  // Online
  online[me] = (online[me] || 0) + 1;
  if (online[me] === 1) {
    io.emit("presence", { user_id: me, online: true });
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
      io.emit("presence", { user_id: me, online: false, last_seen: now.toISOString() });
    }
  });

  // Ask: is this user online? last seen?
  socket.on("get_presence", async function (data, ack) {
    try {
      const uid = Number(data && data.userId);
      if (!uid) return ack && ack({ error: "Invalid" });
      if (online[uid]) return ack && ack({ online: true });
      const [rows] = await db.query("SELECT last_seen FROM users WHERE id = ?", [uid]);
      const ls = rows.length && rows[0].last_seen ? new Date(rows[0].last_seen).toISOString() : null;
      if (ack) ack({ online: false, last_seen: ls });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // Typing indicator
  socket.on("typing", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;
      io.to("user:" + otherOf(chat, me)).emit("typing", {
        chat_id: chatId,
        typing: !!(data && data.typing)
      });
    } catch (e) {
      console.error(e);
    }
  });

  // Send message
  socket.on("send_message", async function (data, ack) {
    try {
      const chatId = Number(data && data.chatId);
      const text = String((data && data.text) || "").trim();
      if (!chatId || !text || text.length > 2000) {
        return ack && ack({ error: "Invalid message" });
      }

      const chat = await getChat(chatId);
      if (!chat) return ack && ack({ error: "Chat not found" });
      if (!isMember(chat, me)) return ack && ack({ error: "Not allowed" });

      const [result] = await db.query(
        "INSERT INTO messages (chat_id, sender_id, text) VALUES (?, ?, ?)",
        [chatId, me, text]
      );

      const otherId = otherOf(chat, me);

      // delivered stays false until the other phone says "I got it"
      const msg = {
        id: result.insertId,
        chat_id: chatId,
        sender_id: me,
        text: text,
        seen: 0,
        delivered: false,
        created_at: new Date().toISOString()
      };

      io.to("user:" + otherId).emit("new_message", msg);
      io.to("user:" + me).emit("new_message", msg);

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

  // Mark messages as seen (blue ticks)
  socket.on("mark_seen", async function (data) {
    try {
      const chatId = Number(data && data.chatId);
      const chat = await getChat(chatId);
      if (!chat || !isMember(chat, me)) return;

      await db.query(
        "UPDATE messages SET seen = 1, delivered = 1 WHERE chat_id = ? AND sender_id <> ? AND seen = 0",
        [chatId, me]
      );

      io.to("user:" + otherOf(chat, me)).emit("messages_seen", { chat_id: chatId });
      io.to("user:" + me).emit("unread_cleared", { chat_id: chatId });
    } catch (e) {
      console.error(e);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log("MyChat running on http://localhost:" + PORT);
});

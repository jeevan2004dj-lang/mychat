  // GROUPS: helpers
  async function gMembers(gid) {
    const [mem] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [gid]);
    return mem.map(function (r) { return Number(r.user_id); });
  }
  async function gAdminId(gid) {
    const [g] = await db.query("SELECT created_by FROM chat_groups WHERE id = ?", [gid]);
    return g.length ? Number(g[0].created_by) : 0;
  }

  // GROUPS: send (text, photo, video, audio, file, reply, forward)
  socket.on("group_send", async function (data, ack) {
    try {
      const CL = "https://res.cloudinary.com/t2npjdqf/";
      const groupId = Number(data && data.groupId);
      const text = String((data && data.text) || "").trim();
      const image = String((data && data.image) || "").trim();
      const md = data && data.media;
      let mediaUrl = null, mediaType = null, mediaName = null;

      if (image && (image.indexOf(CL) !== 0 || image.length > 500)) return ack && ack({ error: "Invalid image" });
      if (md && md.url) {
        const u = String(md.url).trim();
        const t = String(md.type || "").trim();
        if (u.indexOf(CL) !== 0 || u.length > 500 || ["video", "audio", "file"].indexOf(t) < 0) {
          return ack && ack({ error: "Invalid file" });
        }
        mediaUrl = u;
        mediaType = t;
        mediaName = String(md.name || "").slice(0, 200) || null;
      }
      if (!groupId || (!text && !image && !mediaUrl) || text.length > 2000) {
        return ack && ack({ error: "Invalid message" });
      }

      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      // reply: must be in the same group
      let replyTo = Number(data && data.replyTo) || null;
      let reply = null;
      if (replyTo) {
        const [rr] = await db.query(
          "SELECT gm.id, gm.sender_id, gm.text, gm.deleted, gm.image_url, gm.media_url, u.username " +
          "FROM group_messages gm LEFT JOIN users u ON u.id = gm.sender_id WHERE gm.id = ? AND gm.group_id = ?",
          [replyTo, groupId]
        );
        if (rr.length) reply = rr[0];
        else replyTo = null;
      }
      const forwarded = data && data.forwarded ? 1 : 0;

      const [result] = await db.query(
        "INSERT INTO group_messages (group_id, sender_id, text, reply_to, forwarded, image_url, media_url, media_type, media_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [groupId, me, text, replyTo, forwarded, image || null, mediaUrl, mediaType, mediaName]
      );
      const [u] = await db.query("SELECT username FROM users WHERE id = ?", [me]);

      let replyText = null;
      if (reply) {
        const rt = String(reply.text || "");
        replyText = rt ? rt.slice(0, 200) : (reply.image_url ? "\uD83D\uDCF7 Photo" : (reply.media_url ? "\uD83D\uDCCE File" : ""));
      }
      const msg = {
        id: result.insertId,
        group_id: groupId,
        sender_id: Number(me),
        sender_name: u.length ? u[0].username : "",
        text: text,
        created_at: new Date().toISOString(),
        edited: 0,
        deleted: 0,
        forwarded: forwarded,
        reply_to: replyTo,
        reply_text: replyText,
        reply_sender: reply ? Number(reply.sender_id) : null,
        reply_sender_name: reply ? (reply.username || "") : "",
        reply_deleted: reply ? Number(reply.deleted) : 0,
        image_url: image || null,
        media_url: mediaUrl,
        media_type: mediaType,
        media_name: mediaName,
        reactions: []
      };
      ids.forEach(function (id) { io.to("user:" + id).emit("new_group_message", msg); });
      if (ack) ack({ ok: true });

      try {
        const nowD = new Date();
        for (let i = 0; i < ids.length; i++) {
          const uid = ids[i];
          if (uid === Number(me) || !online[uid]) continue;
          await db.query(
            "INSERT IGNORE INTO group_receipts (group_id, message_id, user_id, delivered_at) VALUES (?, ?, ?, ?)",
            [groupId, result.insertId, uid, nowD]
          );
        }
        io.to("user:" + me).emit("group_receipt", { group_id: groupId });
      } catch (e2) {
        console.error(e2);
      }
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: edit my own message
  socket.on("group_edit", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const messageId = Number(data && data.messageId);
      const text = String((data && data.text) || "").trim();
      if (!groupId || !messageId || !text || text.length > 2000) return ack && ack({ error: "Invalid message" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      const [own] = await db.query(
        "SELECT id FROM group_messages WHERE id = ? AND group_id = ? AND sender_id = ? AND deleted = 0",
        [messageId, groupId, me]
      );
      if (own.length === 0) return ack && ack({ error: "Cannot edit this message" });

      await db.query("UPDATE group_messages SET text = ?, edited = 1 WHERE id = ?", [text, messageId]);
      const payload = { group_id: groupId, id: messageId, text: text, edited: 1 };
      ids.forEach(function (id) { io.to("user:" + id).emit("group_message_edited", payload); });
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: delete. For everyone: my own messages, or any message if I am the admin.
  socket.on("group_delete", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const dids = cleanIds(data && data.ids);
      const forAll = !!(data && data.forAll);
      if (!groupId || dids.length === 0) return ack && ack({ error: "Invalid" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      if (forAll) {
        const adminId = await gAdminId(groupId);
        let rows;
        if (adminId === Number(me)) {
          [rows] = await db.query(
            "SELECT id FROM group_messages WHERE group_id = ? AND id IN (?)",
            [groupId, dids]
          );
        } else {
          [rows] = await db.query(
            "SELECT id FROM group_messages WHERE group_id = ? AND sender_id = ? AND id IN (?)",
            [groupId, me, dids]
          );
        }
        const okIds = rows.map(function (r) { return Number(r.id); });
        if (okIds.length === 0) return ack && ack({ error: "Not allowed" });

        await db.query(
          "UPDATE group_messages SET deleted = 1, text = '', image_url = NULL, media_url = NULL, media_type = NULL, media_name = NULL WHERE group_id = ? AND id IN (?)",
          [groupId, okIds]
        );
        await db.query("DELETE FROM group_message_reactions WHERE message_id IN (?)", [okIds]);
        const payload = { group_id: groupId, ids: okIds, for_all: true };
        ids.forEach(function (id) { io.to("user:" + id).emit("group_messages_deleted", payload); });
      } else {
        const [found] = await db.query(
          "SELECT id FROM group_messages WHERE group_id = ? AND id IN (?)",
          [groupId, dids]
        );
        const okIds = found.map(function (r) { return Number(r.id); });
        if (okIds.length > 0) {
          await db.query(
            "INSERT IGNORE INTO group_message_hidden (message_id, user_id) VALUES ?",
            [okIds.map(function (id) { return [id, me]; })]
          );
        }
        io.to("user:" + me).emit("group_messages_deleted", { group_id: groupId, ids: okIds, for_all: false });
      }
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

  // GROUPS: react (same emoji again removes it)
  socket.on("group_react", async function (data, ack) {
    try {
      const groupId = Number(data && data.groupId);
      const messageId = Number(data && data.messageId);
      const emoji = String((data && data.emoji) || "").trim().slice(0, 16);
      if (!groupId || !messageId || !emoji) return ack && ack({ error: "Invalid" });
      const ids = await gMembers(groupId);
      if (ids.indexOf(Number(me)) < 0) return ack && ack({ error: "Not allowed" });

      const [m] = await db.query(
        "SELECT id FROM group_messages WHERE id = ? AND group_id = ? AND deleted = 0",
        [messageId, groupId]
      );
      if (m.length === 0) return ack && ack({ error: "Message not found" });

      const [cur] = await db.query(
        "SELECT emoji FROM group_message_reactions WHERE message_id = ? AND user_id = ?",
        [messageId, me]
      );
      if (cur.length && cur[0].emoji === emoji) {
        await db.query("DELETE FROM group_message_reactions WHERE message_id = ? AND user_id = ?", [messageId, me]);
      } else {
        await db.query(
          "INSERT INTO group_message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE emoji = VALUES(emoji)",
          [messageId, me, emoji]
        );
      }
      const [rx] = await db.query(
        "SELECT user_id, emoji FROM group_message_reactions WHERE message_id = ?",
        [messageId]
      );
      const payload = {
        group_id: groupId,
        message_id: messageId,
        reactions: rx.map(function (r) { return { user_id: Number(r.user_id), emoji: r.emoji }; })
      };
      ids.forEach(function (id) { io.to("user:" + id).emit("group_reaction_update", payload); });
      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });

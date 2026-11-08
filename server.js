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
const io = new Server(server);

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
  // Each user has a private room, so we can send to them
  socket.join("user:" + socket.user.id);

  socket.on("send_message", async function (data, ack) {
    try {
      const me = socket.user.id;
      const chatId = Number(data && data.chatId);
      const text = String((data && data.text) || "").trim();
      if (!chatId || !text || text.length > 2000) {
        return ack && ack({ error: "Invalid message" });
      }

      const [chats] = await db.query(
        "SELECT id, user1_id, user2_id FROM chats WHERE id = ?",
        [chatId]
      );
      if (chats.length === 0) {
        return ack && ack({ error: "Chat not found" });
      }
      const c = chats[0];
      if (c.user1_id !== me && c.user2_id !== me) {
        return ack && ack({ error: "Not allowed" });
      }

      const [result] = await db.query(
        "INSERT INTO messages (chat_id, sender_id, text) VALUES (?, ?, ?)",
        [chatId, me, text]
      );

      const msg = {
        id: result.insertId,
        chat_id: chatId,
        sender_id: me,
        text: text,
        created_at: new Date().toISOString()
      };

      const otherId = c.user1_id === me ? c.user2_id : c.user1_id;
      io.to("user:" + otherId).emit("new_message", msg);
      io.to("user:" + me).emit("new_message", msg);

      if (ack) ack({ ok: true });
    } catch (e) {
      console.error(e);
      if (ack) ack({ error: "Server error" });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log("MyChat running on http://localhost:" + PORT);
});

const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");
const { setEx, del } = require("../config/redis");

const handleSocketConnection = (io) => {
  // Auth middleware for sockets
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.userId;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", async (socket) => {
    const userId = socket.userId;
    console.log(`Socket connected: ${userId}`);

    // Join personal room
    socket.join(`user:${userId}`);

    // Mark online
    await setEx(`online:${userId}`, 300, { userId, socketId: socket.id });
    await pool.query("UPDATE users SET last_active = NOW() WHERE id = $1", [userId]);

    // ── Real-time Messaging ──────────────────────────────────────────────
    socket.on("send_message", async ({ matchId, content_encrypted, message_type = "text" }) => {
      try {
        // Verify match membership
        const { rows: match } = await pool.query(
          "SELECT * FROM matches WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)",
          [matchId, userId]
        );
        if (!match[0]) return;

        const { rows } = await pool.query(
          "INSERT INTO messages (match_id, sender_id, content_encrypted, message_type, sent_at) VALUES ($1,$2,$3,$4,NOW()) RETURNING *",
          [matchId, userId, content_encrypted, message_type]
        );

        const otherId = match[0].user1_id === userId ? match[0].user2_id : match[0].user1_id;
        io.to(`user:${otherId}`).emit("new_message", rows[0]);
        socket.emit("message_sent", rows[0]);
      } catch (err) {
        socket.emit("error", { message: err.message });
      }
    });

    // ── Typing Indicator ─────────────────────────────────────────────────
    socket.on("typing", ({ matchId, isTyping }) => {
      socket.to(`match:${matchId}`).emit("user_typing", { userId, isTyping });
    });

    // ── Join Match Room ───────────────────────────────────────────────────
    socket.on("join_match", ({ matchId }) => {
      socket.join(`match:${matchId}`);
    });

    // ── Read Receipt ──────────────────────────────────────────────────────
    socket.on("read_messages", async ({ matchId }) => {
      await pool.query(
        "UPDATE messages SET read_at = NOW() WHERE match_id = $1 AND sender_id != $2 AND read_at IS NULL",
        [matchId, userId]
      );
      socket.to(`match:${matchId}`).emit("messages_read", { matchId, readBy: userId });
    });

    // ── Disconnect ────────────────────────────────────────────────────────
    socket.on("disconnect", async () => {
      await del(`online:${userId}`);
      await pool.query("UPDATE users SET last_active = NOW() WHERE id = $1", [userId]);
      console.log(`Socket disconnected: ${userId}`);
    });
  });
};

module.exports = { handleSocketConnection };

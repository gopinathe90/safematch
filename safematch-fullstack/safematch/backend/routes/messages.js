const router = require("express").Router();
const { pool } = require("../config/db");
const { authenticate } = require("../middleware/auth");

// ── Get Messages for a Match ───────────────────────────────────────────────
router.get("/:matchId", authenticate, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    // Verify user is part of this match
    const { rows: match } = await pool.query(
      "SELECT * FROM matches WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)",
      [matchId, req.user.id]
    );
    if (!match[0]) return res.status(403).json({ error: "Not part of this match" });

    const { rows } = await pool.query(
      `SELECT id, sender_id, content_encrypted, message_type, media_url, 
              sent_at, read_at, is_flagged
       FROM messages 
       WHERE match_id = $1 
       ORDER BY sent_at DESC 
       LIMIT $2 OFFSET $3`,
      [matchId, limit, offset]
    );

    // Mark as read
    await pool.query(
      "UPDATE messages SET read_at = NOW() WHERE match_id = $1 AND sender_id != $2 AND read_at IS NULL",
      [matchId, req.user.id]
    );

    res.json(rows.reverse());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Send Message (REST fallback; Socket.IO preferred) ─────────────────────
router.post("/:matchId", authenticate, async (req, res) => {
  try {
    const { content_encrypted, message_type = "text", mediaKey } = req.body;
    const { matchId } = req.params;

    // Verify match
    const { rows: match } = await pool.query(
      "SELECT * FROM matches WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)",
      [matchId, req.user.id]
    );
    if (!match[0]) return res.status(403).json({ error: "Not part of this match" });

    // AI harassment filter (simple keyword check; replace with ML model in prod)
    if (await isHarassment(content_encrypted)) {
      await pool.query("UPDATE reports SET ai_flagged = true WHERE reporter_id = $1", [req.user.id]);
      return res.status(400).json({ error: "Message flagged by safety filter" });
    }

    const { rows } = await pool.query(
      `INSERT INTO messages (match_id, sender_id, content_encrypted, message_type, sent_at)
       VALUES ($1, $2, $3, $4, NOW()) RETURNING *`,
      [matchId, req.user.id, content_encrypted, message_type]
    );

    // Notify via Socket.IO
    const io = req.app.get("io");
    const otherUserId = match[0].user1_id === req.user.id ? match[0].user2_id : match[0].user1_id;
    io.to(`user:${otherUserId}`).emit("new_message", rows[0]);

    // Push notification
    const { rows: notif } = await pool.query("SELECT fcm_token, name FROM users WHERE id = $1", [otherUserId]);
    const senderName = (await pool.query("SELECT name FROM users WHERE id = $1", [req.user.id])).rows[0]?.name;
    if (notif[0]?.fcm_token) {
      const { sendPushNotification } = require("../config/firebase");
      await sendPushNotification(notif[0].fcm_token, `New message from ${senderName}`, "Tap to reply", { screen: "Chat", matchId });
    }

    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Delete Message (self) ─────────────────────────────────────────────────
router.delete("/:matchId/:messageId", authenticate, async (req, res) => {
  await pool.query(
    "UPDATE messages SET content_encrypted = '[deleted]', deleted_at = NOW() WHERE id = $1 AND sender_id = $2",
    [req.params.messageId, req.user.id]
  );
  res.json({ success: true });
});

// Simple harassment filter (production: use Google Perspective API or OpenAI moderation)
async function isHarassment(text) {
  if (!text) return false;
  const badPatterns = /(\b(kill|rape|threat|nude|sex|fuck|bitch|bastard)\b)/gi;
  return badPatterns.test(text);
}

module.exports = router;

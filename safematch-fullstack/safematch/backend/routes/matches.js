const router = require("express").Router();
const { pool } = require("../config/db");
const { authenticate } = require("../middleware/auth");
const { getSignedUrl } = require("../services/s3");

// ── Get all matches ────────────────────────────────────────────────────────
router.get("/", authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.id AS match_id, m.matched_at,
        u.id, u.name, u.plan, u.photo_verified, u.id_verified, u.last_active,
        (SELECT photo_url FROM user_photos WHERE user_id = u.id AND is_primary = true LIMIT 1) AS primary_photo,
        (SELECT content_encrypted FROM messages WHERE match_id = m.id ORDER BY sent_at DESC LIMIT 1) AS last_message,
        (SELECT sent_at FROM messages WHERE match_id = m.id ORDER BY sent_at DESC LIMIT 1) AS last_message_at,
        (SELECT COUNT(*) FROM messages WHERE match_id = m.id AND sender_id != $1 AND read_at IS NULL) AS unread_count
       FROM matches m
       JOIN users u ON u.id = CASE WHEN m.user1_id = $1 THEN m.user2_id ELSE m.user1_id END
       WHERE (m.user1_id = $1 OR m.user2_id = $1) AND m.unmatched_at IS NULL
       ORDER BY last_message_at DESC NULLS LAST, m.matched_at DESC`,
      [req.user.id]
    );

    const matches = rows.map(r => ({
      ...r,
      primaryPhotoUrl: r.primary_photo ? getSignedUrl(r.primary_photo) : null,
    }));

    res.json(matches);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Unmatch ────────────────────────────────────────────────────────────────
router.delete("/:matchId", authenticate, async (req, res) => {
  await pool.query(
    "UPDATE matches SET unmatched_at = NOW() WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)",
    [req.params.matchId, req.user.id]
  );
  res.json({ success: true });
});

module.exports = router;

const router = require("express").Router();
const multer = require("multer");
const { pool } = require("../config/db");
const { authenticate, requirePlan } = require("../middleware/auth");
const { uploadToS3, getSignedUrl } = require("../services/s3");

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// ── Get Discovery Feed ─────────────────────────────────────────────────────
router.get("/discover", authenticate, async (req, res) => {
  try {
    const { lat, lng, radius = 50, minAge = 18, maxAge = 60, gender } = req.query;
    const userId = req.user.id;

    // Free users: 20 profiles/day. Plus+: unlimited
    if (req.user.plan === "free") {
      const { rows: countRows } = await pool.query(
        "SELECT COUNT(*) FROM swipes WHERE swiper_id = $1 AND created_at > NOW() - INTERVAL '24 hours'",
        [userId]
      );
      if (parseInt(countRows[0].count) >= 20) {
        return res.status(403).json({ error: "Daily limit reached", upgrade: true, limit: 20 });
      }
    }

    // Gold+ users: ID-verified only filter
    const idVerifiedFilter = req.user.plan === "gold" || req.user.plan === "platinum" ? "AND u.id_verified = true" : "";

    // PostGIS proximity query
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.dob, u.bio, u.gender, u.photo_verified, u.id_verified,
              u.plan, u.last_active, u.interests,
              EXTRACT(YEAR FROM AGE(u.dob)) AS age,
              ST_Distance(u.location::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography) / 1000 AS distance_km,
              (SELECT photo_url FROM user_photos WHERE user_id = u.id AND is_primary = true LIMIT 1) AS primary_photo,
              EXISTS(SELECT 1 FROM active_boosts WHERE user_id = u.id AND expires_at > NOW()) AS is_boosted
       FROM users u
       WHERE u.id != $1
         AND u.id NOT IN (SELECT swipee_id FROM swipes WHERE swiper_id = $1)
         AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = $1)
         AND u.is_banned = false
         AND u.onboarding_complete = true
         AND EXTRACT(YEAR FROM AGE(u.dob)) BETWEEN $4 AND $5
         ${gender ? "AND u.gender = $6" : ""}
         ${idVerifiedFilter}
         AND ST_DWithin(u.location::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $7 * 1000)
       ORDER BY is_boosted DESC, u.last_active DESC
       LIMIT 50`,
      [userId, lng || 77.5946, lat || 12.9716, minAge, maxAge, gender, radius].filter(Boolean)
    );

    // Blur location if privacy setting enabled
    const profiles = rows.map((p) => ({
      ...p,
      distance_km: p.distance_km ? Math.round(p.distance_km) : null,
      // Generate signed S3 URLs for photos
      primaryPhotoUrl: p.primary_photo ? getSignedUrl(p.primary_photo) : null,
    }));

    res.json(profiles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Swipe ─────────────────────────────────────────────────────────────────
router.post("/swipe", authenticate, async (req, res) => {
  try {
    const { swipeeId, direction, isSuperLike = false } = req.body;
    const swiperId = req.user.id;

    // Consume super like if needed
    if (isSuperLike) {
      const { rows } = await pool.query(
        "UPDATE user_powerups SET quantity = quantity - 1 WHERE user_id = $1 AND powerup_type = 'superlike' AND quantity > 0 RETURNING quantity",
        [swiperId]
      );
      if (!rows[0]) return res.status(403).json({ error: "No Super Likes remaining", upgrade: true });
    }

    await pool.query(
      "INSERT INTO swipes (swiper_id, swipee_id, direction, is_super_like) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
      [swiperId, swipeeId, direction, isSuperLike]
    );

    let isMatch = false;
    if (direction === "right" || isSuperLike) {
      // Check mutual like
      const { rows: mutual } = await pool.query(
        "SELECT id FROM swipes WHERE swiper_id = $1 AND swipee_id = $2 AND direction = 'right'",
        [swipeeId, swiperId]
      );

      if (mutual.length > 0) {
        isMatch = true;
        await pool.query(
          `INSERT INTO matches (user1_id, user2_id, matched_at) VALUES ($1, $2, NOW()) ON CONFLICT DO NOTHING`,
          [swiperId, swipeeId]
        );

        // Push notification
        const { rows: notif } = await pool.query("SELECT fcm_token, name FROM users WHERE id = $1", [swipeeId]);
        const myName = (await pool.query("SELECT name FROM users WHERE id = $1", [swiperId])).rows[0]?.name;
        if (notif[0]?.fcm_token) {
          const { sendPushNotification } = require("../config/firebase");
          await sendPushNotification(notif[0].fcm_token, "🎉 New Match!", `You matched with ${myName}!`, { screen: "Matches" });
        }
      }
    }

    res.json({ success: true, isMatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Update Profile ─────────────────────────────────────────────────────────
router.put("/me", authenticate, async (req, res) => {
  try {
    const { name, bio, dob, gender, interests, lat, lng, locationBlur } = req.body;

    // Blur location if enabled
    const finalLat = locationBlur ? lat + (Math.random() - 0.5) * 0.02 : lat;
    const finalLng = locationBlur ? lng + (Math.random() - 0.5) * 0.02 : lng;

    await pool.query(
      `UPDATE users SET name=$1, bio=$2, dob=$3, gender=$4, interests=$5,
       location=ST_SetSRID(ST_MakePoint($7,$6),4326), location_blur=$8,
       onboarding_complete=true, updated_at=NOW() WHERE id=$9`,
      [name, bio, dob, gender, interests, finalLat, finalLng, locationBlur, req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Upload Photo ───────────────────────────────────────────────────────────
router.post("/photos", authenticate, upload.single("photo"), async (req, res) => {
  try {
    const { isPrimary } = req.body;
    const key = `photos/${req.user.id}/${Date.now()}.jpg`;
    const url = await uploadToS3(process.env.S3_BUCKET_PHOTOS, key, req.file.buffer, req.file.mimetype);

    if (isPrimary === "true") {
      await pool.query("UPDATE user_photos SET is_primary = false WHERE user_id = $1", [req.user.id]);
    }

    const { rows } = await pool.query(
      "INSERT INTO user_photos (user_id, photo_url, is_primary) VALUES ($1, $2, $3) RETURNING id",
      [req.user.id, key, isPrimary === "true"]
    );
    res.json({ id: rows[0].id, url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Get My Profile ─────────────────────────────────────────────────────────
router.get("/me", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.*, 
     (SELECT json_agg(json_build_object('id', id, 'url', photo_url, 'primary', is_primary)) FROM user_photos WHERE user_id = u.id) AS photos,
     (SELECT quantity FROM user_powerups WHERE user_id = u.id AND powerup_type = 'superlike') AS super_likes_remaining,
     (SELECT quantity FROM user_powerups WHERE user_id = u.id AND powerup_type = 'undo') AS undos_remaining,
     EXISTS(SELECT 1 FROM active_boosts WHERE user_id = u.id AND expires_at > NOW()) AS boost_active,
     (SELECT expires_at FROM active_boosts WHERE user_id = u.id AND expires_at > NOW()) AS boost_expires_at
     FROM users u WHERE u.id = $1`,
    [req.user.id]
  );
  res.json(rows[0]);
});

// ── Block / Report ─────────────────────────────────────────────────────────
router.post("/block", authenticate, async (req, res) => {
  const { targetId, reason } = req.body;
  await pool.query("INSERT INTO blocks (blocker_id, blocked_id, reason) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [req.user.id, targetId, reason]);
  res.json({ success: true });
});

router.post("/report", authenticate, async (req, res) => {
  const { targetId, reason, details } = req.body;
  await pool.query(
    "INSERT INTO reports (reporter_id, reported_id, reason, details) VALUES ($1,$2,$3,$4)",
    [req.user.id, targetId, reason, details]
  );
  res.json({ success: true });
});

module.exports = router;

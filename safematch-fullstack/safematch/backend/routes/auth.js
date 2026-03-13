const router = require("express").Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { v4: uuidv4 } = require("uuid");
const { pool } = require("../config/db");
const { verifyFirebaseToken } = require("../config/firebase");
const { setEx, get, del } = require("../config/redis");

const generateTokens = (userId) => {
  const accessToken = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN });
  const refreshToken = jwt.sign({ userId }, process.env.JWT_REFRESH_SECRET, { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN });
  return { accessToken, refreshToken };
};

// ── Phone OTP Login (Firebase Auth) ───────────────────────────────────────
// Firebase handles OTP on client; we verify the ID token here
router.post("/firebase", async (req, res) => {
  try {
    const { idToken, fcmToken } = req.body;
    const decoded = await verifyFirebaseToken(idToken);
    const phone = decoded.phone_number;

    // Upsert user
    const { rows } = await pool.query(
      `INSERT INTO users (phone, firebase_uid, fcm_token, created_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (phone) DO UPDATE SET firebase_uid = $2, fcm_token = $3, last_active = NOW()
       RETURNING id, name, plan, onboarding_complete`,
      [phone, decoded.uid, fcmToken]
    );

    const user = rows[0];
    const tokens = generateTokens(user.id);
    await setEx(`refresh:${user.id}`, 30 * 24 * 3600, tokens.refreshToken);

    res.json({ ...tokens, user, isNewUser: !user.onboarding_complete });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Email/Password Register ────────────────────────────────────────────────
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, dob, gender } = req.body;
    const hash = await bcrypt.hash(password, 12);

    const { rows } = await pool.query(
      `INSERT INTO users (id, name, email, password_hash, dob, gender, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING id, name, email, plan`,
      [uuidv4(), name, email, hash, dob, gender]
    );

    const tokens = generateTokens(rows[0].id);
    res.status(201).json({ ...tokens, user: rows[0] });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Email already registered" });
    res.status(500).json({ error: err.message });
  }
});

// ── Email/Password Login ───────────────────────────────────────────────────
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [email]);

    if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    await pool.query("UPDATE users SET last_active = NOW() WHERE id = $1", [rows[0].id]);
    const tokens = generateTokens(rows[0].id);
    res.json({ ...tokens, user: { id: rows[0].id, name: rows[0].name, plan: rows[0].plan } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Refresh Token ──────────────────────────────────────────────────────────
router.post("/refresh", async (req, res) => {
  try {
    const { refreshToken } = req.body;
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const stored = await get(`refresh:${decoded.userId}`);
    if (stored !== refreshToken) return res.status(401).json({ error: "Invalid refresh token" });

    const tokens = generateTokens(decoded.userId);
    await setEx(`refresh:${decoded.userId}`, 30 * 24 * 3600, tokens.refreshToken);
    res.json(tokens);
  } catch {
    res.status(401).json({ error: "Invalid refresh token" });
  }
});

// ── Logout ─────────────────────────────────────────────────────────────────
router.post("/logout", async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (token) {
    const decoded = jwt.decode(token);
    if (decoded?.userId) await del(`refresh:${decoded.userId}`);
  }
  res.json({ success: true });
});

module.exports = router;

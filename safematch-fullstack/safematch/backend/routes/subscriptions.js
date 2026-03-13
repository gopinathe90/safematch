const router = require("express").Router();
const Razorpay = require("razorpay");
const { pool } = require("../config/db");
const { authenticate } = require("../middleware/auth");

const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });

router.get("/status", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT plan, subscription_expires_at FROM users WHERE id = $1", [req.user.id]
  );
  res.json(rows[0]);
});

router.post("/cancel", authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT razorpay_subscription_id FROM payment_orders WHERE user_id = $1 AND type = 'subscription' AND status = 'paid' ORDER BY paid_at DESC LIMIT 1",
      [req.user.id]
    );
    if (rows[0]?.razorpay_subscription_id) {
      await razorpay.subscriptions.cancel(rows[0].razorpay_subscription_id);
    }
    // Plan stays active until expiry, then cron downgrades it
    res.json({ success: true, message: "Subscription will end at period end" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

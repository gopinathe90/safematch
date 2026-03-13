const router = require("express").Router();
const Razorpay = require("razorpay");
const crypto = require("crypto");
const { pool } = require("../config/db");
const { authenticate } = require("../middleware/auth");
const { sendPushNotification } = require("../config/firebase");

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// ── Pricing Table ──────────────────────────────────────────────────────────
const PLANS = {
  plus:     { amount: 49900,  currency: "INR", name: "SafeMatch Plus",     interval: "monthly" },
  gold:     { amount: 99900,  currency: "INR", name: "SafeMatch Gold",     interval: "monthly" },
  platinum: { amount: 149900, currency: "INR", name: "SafeMatch Platinum", interval: "monthly" },
  serious:  { amount: 249900, currency: "INR", name: "SafeMatch Serious",  interval: "monthly" },
  serious3: { amount: 499900, currency: "INR", name: "SafeMatch Serious 3-Month", interval: "quarterly" },
};

const POWERUPS = {
  boost:     { amount: 7900,  name: "Profile Boost" },
  superlike: { amount: 12900, name: "Super Likes x5" },
  undo:      { amount: 4900,  name: "Undo Pack x10" },
  opener:    { amount: 9900,  name: "Message First x3" },
};

const VERIFICATIONS = {
  id_verify: { amount: 9900,  name: "Aadhaar ID Verification" },
  bg_check:  { amount: 29900, name: "Background Check" },
};

const SAFE_DATE_PACKAGES = {
  cafe_paradigm:  { amount: 19900, name: "Café Paradigm Safe Date Package" },
  the_arthouse:   { amount: 24900, name: "The Arthouse Safe Date Package" },
  bloom_garden:   { amount: 14900, name: "Bloom Garden Safe Date Package" },
};

// ── Create Razorpay Subscription Order ────────────────────────────────────
router.post("/subscription/create", authenticate, async (req, res) => {
  try {
    const { planId } = req.body;
    const plan = PLANS[planId];
    if (!plan) return res.status(400).json({ error: "Invalid plan" });

    // Create Razorpay plan if not exists, then subscription
    const razorpayPlan = await razorpay.plans.create({
      period: plan.interval === "monthly" ? "monthly" : "quarterly",
      interval: 1,
      item: { name: plan.name, amount: plan.amount, currency: plan.currency },
    });

    const subscription = await razorpay.subscriptions.create({
      plan_id: razorpayPlan.id,
      customer_notify: 1,
      total_count: 12, // 12 billing cycles
      notes: { userId: req.user.id, planId },
    });

    // Store pending subscription
    await pool.query(
      `INSERT INTO payment_orders (id, user_id, type, item_id, amount, currency, razorpay_subscription_id, status)
       VALUES ($1, $2, 'subscription', $3, $4, $5, $6, 'pending')`,
      [subscription.id, req.user.id, planId, plan.amount, plan.currency, subscription.id]
    );

    res.json({
      subscriptionId: subscription.id,
      keyId: process.env.RAZORPAY_KEY_ID,
      planName: plan.name,
      amount: plan.amount,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Create One-Time Payment Order (Power-ups, Verification, Safe Dates) ────
router.post("/order/create", authenticate, async (req, res) => {
  try {
    const { type, itemId } = req.body;
    const catalogues = { powerup: POWERUPS, verification: VERIFICATIONS, safedate: SAFE_DATE_PACKAGES };
    const catalog = catalogues[type];
    if (!catalog || !catalog[itemId]) return res.status(400).json({ error: "Invalid item" });

    const item = catalog[itemId];
    const order = await razorpay.orders.create({
      amount: item.amount,
      currency: "INR",
      receipt: `${type}_${itemId}_${Date.now()}`,
      notes: { userId: req.user.id, type, itemId },
    });

    await pool.query(
      `INSERT INTO payment_orders (id, user_id, type, item_id, amount, currency, razorpay_order_id, status)
       VALUES ($1, $2, $3, $4, $5, 'INR', $6, 'pending')`,
      [order.id, req.user.id, type, itemId, item.amount, order.id]
    );

    res.json({ orderId: order.id, keyId: process.env.RAZORPAY_KEY_ID, amount: item.amount, name: item.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Verify One-Time Payment ───────────────────────────────────────────────
router.post("/order/verify", authenticate, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    const expectedSig = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (expectedSig !== razorpay_signature) {
      return res.status(400).json({ error: "Payment signature mismatch" });
    }

    // Mark order as paid
    const { rows } = await pool.query(
      `UPDATE payment_orders SET status = 'paid', razorpay_payment_id = $1, paid_at = NOW()
       WHERE razorpay_order_id = $2 AND user_id = $3 RETURNING *`,
      [razorpay_payment_id, razorpay_order_id, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Order not found" });

    // Fulfill the purchase
    await fulfillOrder(rows[0]);

    res.json({ success: true, type: rows[0].type, itemId: rows[0].item_id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Razorpay Webhook (subscriptions, auto-renewal, failures) ──────────────
router.post("/webhook", async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"];
    const expectedSig = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(req.body)
      .digest("hex");

    if (signature !== expectedSig) return res.status(400).json({ error: "Invalid signature" });

    const event = JSON.parse(req.body);
    const { event: eventType, payload } = event;

    if (eventType === "subscription.charged") {
      const sub = payload.subscription.entity;
      const { rows } = await pool.query(
        "SELECT * FROM payment_orders WHERE razorpay_subscription_id = $1",
        [sub.id]
      );
      if (rows[0]) {
        await activateSubscription(rows[0].user_id, rows[0].item_id);
      }
    }

    if (eventType === "subscription.cancelled" || eventType === "subscription.halted") {
      const sub = payload.subscription.entity;
      const { rows } = await pool.query(
        "SELECT user_id FROM payment_orders WHERE razorpay_subscription_id = $1",
        [sub.id]
      );
      if (rows[0]) {
        await pool.query("UPDATE users SET plan = 'free' WHERE id = $1", [rows[0].user_id]);
      }
    }

    res.json({ status: "ok" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Get Payment History ────────────────────────────────────────────────────
router.get("/history", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT type, item_id, amount, currency, status, paid_at FROM payment_orders WHERE user_id = $1 ORDER BY paid_at DESC LIMIT 20",
    [req.user.id]
  );
  res.json(rows);
});

// ── Internal: Fulfill order after payment ──────────────────────────────────
async function fulfillOrder(order) {
  const { user_id, type, item_id } = order;

  if (type === "powerup") {
    if (item_id === "boost") {
      await pool.query(
        "INSERT INTO active_boosts (user_id, expires_at) VALUES ($1, NOW() + INTERVAL '30 minutes') ON CONFLICT (user_id) DO UPDATE SET expires_at = NOW() + INTERVAL '30 minutes'",
        [user_id]
      );
    } else {
      await pool.query(
        `INSERT INTO user_powerups (user_id, powerup_type, quantity, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '90 days')
         ON CONFLICT (user_id, powerup_type) DO UPDATE SET quantity = user_powerups.quantity + $3`,
        [user_id, item_id, item_id === "superlike" ? 5 : item_id === "undo" ? 10 : 3]
      );
    }
  }

  if (type === "verification") {
    await pool.query(
      "INSERT INTO verification_orders (user_id, type, status) VALUES ($1, $2, 'pending')",
      [user_id, item_id]
    );
  }

  if (type === "safedate") {
    await pool.query(
      "INSERT INTO safedate_bookings (user_id, venue_id, status, booked_at) VALUES ($1, $2, 'confirmed', NOW())",
      [user_id, item_id]
    );
  }

  // Notify user
  const { rows } = await pool.query("SELECT fcm_token FROM users WHERE id = $1", [user_id]);
  if (rows[0]?.fcm_token) {
    await sendPushNotification(rows[0].fcm_token, "Payment Successful ✓", `Your ${type} has been activated!`);
  }
}

async function activateSubscription(userId, planId) {
  const expiry = new Date();
  expiry.setMonth(expiry.getMonth() + 1);
  await pool.query(
    "UPDATE users SET plan = $1, subscription_expires_at = $2 WHERE id = $3",
    [planId, expiry, userId]
  );
}

module.exports = router;

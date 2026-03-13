const router = require("express").Router();
const { pool } = require("../config/db");
const { authenticate, requireAdmin } = require("../middleware/auth");

// All admin routes require auth + admin role
router.use(authenticate, requireAdmin);

// ── Dashboard Stats ────────────────────────────────────────────────────────
router.get("/stats", async (req, res) => {
  try {
    const [users, revenue, reports, matches, dau] = await Promise.all([
      pool.query("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE plan != 'free') AS paid, COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') AS new_this_week FROM users"),
      pool.query("SELECT SUM(amount)/100 AS total_inr, COUNT(*) AS transactions FROM payment_orders WHERE status = 'paid' AND paid_at > NOW() - INTERVAL '30 days'"),
      pool.query("SELECT COUNT(*) AS pending FROM reports WHERE status = 'pending'"),
      pool.query("SELECT COUNT(*) AS total FROM matches WHERE matched_at > NOW() - INTERVAL '30 days'"),
      pool.query("SELECT COUNT(DISTINCT id) AS dau FROM users WHERE last_active > NOW() - INTERVAL '24 hours'"),
    ]);

    res.json({
      users: users.rows[0],
      revenue: revenue.rows[0],
      pendingReports: reports.rows[0].pending,
      matchesThisMonth: matches.rows[0].total,
      dau: dau.rows[0].dau,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Revenue Breakdown ──────────────────────────────────────────────────────
router.get("/revenue", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT type, item_id, COUNT(*) AS count, SUM(amount)/100 AS total_inr
     FROM payment_orders WHERE status = 'paid'
     GROUP BY type, item_id ORDER BY total_inr DESC`
  );
  res.json(rows);
});

// ── Pending Reports ────────────────────────────────────────────────────────
router.get("/reports", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT r.*, 
      u1.name AS reporter_name, u2.name AS reported_name
     FROM reports r
     JOIN users u1 ON u1.id = r.reporter_id
     JOIN users u2 ON u2.id = r.reported_id
     WHERE r.status = 'pending'
     ORDER BY r.created_at DESC LIMIT 50`
  );
  res.json(rows);
});

// ── Action on Report ───────────────────────────────────────────────────────
router.post("/reports/:id/action", async (req, res) => {
  const { action, actionTaken } = req.body; // action: "ban" | "warn" | "dismiss"
  const { rows } = await pool.query(
    "SELECT * FROM reports WHERE id = $1", [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "Report not found" });

  if (action === "ban") {
    await pool.query(
      "UPDATE users SET is_banned = true, ban_reason = $1 WHERE id = $2",
      [actionTaken, rows[0].reported_id]
    );
  }

  await pool.query(
    "UPDATE reports SET status = $1, action_taken = $2, reviewed_by = $3, reviewed_at = NOW() WHERE id = $4",
    [action === "dismiss" ? "dismissed" : "actioned", actionTaken, req.user.id, req.params.id]
  );

  // Audit log
  await pool.query(
    "INSERT INTO admin_audit_log (admin_id, action, target_id, details, ip_address) VALUES ($1,$2,$3,$4,$5)",
    [req.user.id, `report_${action}`, rows[0].reported_id, JSON.stringify({ reportId: req.params.id, actionTaken }), req.ip]
  );

  res.json({ success: true });
});

// ── User List ──────────────────────────────────────────────────────────────
router.get("/users", async (req, res) => {
  const { search, plan, page = 1 } = req.query;
  const offset = (page - 1) * 50;

  const { rows } = await pool.query(
    `SELECT id, name, email, phone, plan, photo_verified, id_verified, is_banned, last_active, created_at, safety_score
     FROM users
     WHERE ($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%')
     AND ($2::text IS NULL OR plan = $2)
     ORDER BY created_at DESC LIMIT 50 OFFSET $3`,
    [search || null, plan || null, offset]
  );
  res.json(rows);
});

// ── Ban / Unban User ───────────────────────────────────────────────────────
router.post("/users/:id/ban", async (req, res) => {
  const { reason } = req.body;
  await pool.query("UPDATE users SET is_banned = true, ban_reason = $1 WHERE id = $2", [reason, req.params.id]);
  await pool.query(
    "INSERT INTO admin_audit_log (admin_id, action, target_id, details, ip_address) VALUES ($1,'ban_user',$2,$3,$4)",
    [req.user.id, req.params.id, JSON.stringify({ reason }), req.ip]
  );
  res.json({ success: true });
});

router.post("/users/:id/unban", async (req, res) => {
  await pool.query("UPDATE users SET is_banned = false, ban_reason = NULL WHERE id = $1", [req.params.id]);
  res.json({ success: true });
});

module.exports = router;

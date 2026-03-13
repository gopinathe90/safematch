const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");

const authenticate = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "No token provided" });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { rows } = await pool.query(
      "SELECT id, name, email, plan, is_banned, photo_verified, id_verified FROM users WHERE id = $1",
      [decoded.userId]
    );

    if (!rows[0]) return res.status(401).json({ error: "User not found" });
    if (rows[0].is_banned) return res.status(403).json({ error: "Account suspended" });

    req.user = rows[0];
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

const requirePlan = (...plans) => (req, res, next) => {
  if (!plans.includes(req.user.plan)) {
    return res.status(403).json({ error: `This feature requires: ${plans.join(" or ")} plan`, upgrade: true });
  }
  next();
};

const requireAdmin = (req, res, next) => {
  if (req.user.role !== "admin" && req.user.role !== "superadmin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
};

module.exports = { authenticate, requirePlan, requireAdmin };

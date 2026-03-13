require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const cron = require("node-cron");

const { connectDB } = require("./config/db");
const { connectRedis } = require("./config/redis");
const { initFirebase } = require("./config/firebase");

// Routes
const authRoutes = require("./routes/auth");
const profileRoutes = require("./routes/profiles");
const matchRoutes = require("./routes/matches");
const messageRoutes = require("./routes/messages");
const paymentRoutes = require("./routes/payments");
const subscriptionRoutes = require("./routes/subscriptions");
const verificationRoutes = require("./routes/verification");
const safeDateRoutes = require("./routes/safeDates");
const adminRoutes = require("./routes/admin");

// Socket handlers
const { handleSocketConnection } = require("./socket/handler");

const app = express();
const server = http.createServer(app);

// ── Socket.IO ──────────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_URL, methods: ["GET", "POST"] },
});
app.set("io", io);
handleSocketConnection(io);

// ── Middleware ─────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: [process.env.CLIENT_URL, process.env.ADMIN_URL], credentials: true }));
app.use(morgan("combined"));

// Razorpay webhook needs raw body
app.use("/api/payments/webhook", express.raw({ type: "application/json" }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Global rate limiter
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 200, message: { error: "Too many requests" } }));

// Strict limiter for auth
const authLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20 });

// ── Routes ─────────────────────────────────────────────────────────────────
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/profiles", profileRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/verification", verificationRoutes);
app.use("/api/safe-dates", safeDateRoutes);
app.use("/api/admin", adminRoutes);

app.get("/health", (req, res) => res.json({ status: "ok", timestamp: new Date().toISOString() }));

// ── Cron Jobs ──────────────────────────────────────────────────────────────
// Expire messages older than 7 days
cron.schedule("0 2 * * *", async () => {
  const { pool } = require("./config/db");
  await pool.query("DELETE FROM messages WHERE created_at < NOW() - INTERVAL '7 days'");
  console.log("[CRON] Old messages purged");
});

// Expire ID verification documents after 30 days
cron.schedule("0 3 * * *", async () => {
  const { deleteExpiredDocs } = require("./services/s3");
  await deleteExpiredDocs();
  console.log("[CRON] Expired verification docs deleted");
});

// Deactivate expired subscriptions
cron.schedule("0 0 * * *", async () => {
  const { pool } = require("./config/db");
  await pool.query(
    "UPDATE users SET plan = 'free' WHERE subscription_expires_at < NOW() AND plan != 'free'"
  );
  console.log("[CRON] Expired subscriptions deactivated");
});

// ── Error Handler ──────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({ error: err.message || "Internal server error" });
});

// ── Start ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

(async () => {
  await connectDB();
  await connectRedis();
  initFirebase();
  server.listen(PORT, () => console.log(`🚀 SafeMatch API running on port ${PORT}`));
})();

const router = require("express").Router();
const multer = require("multer");
const AWS = require("aws-sdk");
const axios = require("axios");
const { pool } = require("../config/db");
const { authenticate } = require("../middleware/auth");
const { uploadToS3 } = require("../services/s3");

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const rekognition = new AWS.Rekognition({ region: process.env.AWS_REGION });

// ── Photo Verification (AWS Rekognition face match) ────────────────────────
router.post("/photo", authenticate, upload.single("selfie"), async (req, res) => {
  try {
    const userId = req.user.id;

    // Get primary profile photo from S3
    const { rows } = await pool.query(
      "SELECT photo_url FROM user_photos WHERE user_id = $1 AND is_primary = true LIMIT 1", [userId]
    );
    if (!rows[0]) return res.status(400).json({ error: "Upload a profile photo first" });

    const profilePhotoObj = await new AWS.S3().getObject({
      Bucket: process.env.S3_BUCKET_PHOTOS, Key: rows[0].photo_url
    }).promise();

    // Compare faces
    const result = await rekognition.compareFaces({
      SourceImage: { Bytes: req.file.buffer },
      TargetImage: { Bytes: profilePhotoObj.Body },
      SimilarityThreshold: 80,
    }).promise();

    const isMatch = result.FaceMatches && result.FaceMatches.length > 0;

    if (isMatch) {
      await pool.query(
        "UPDATE users SET photo_verified = true, safety_score = safety_score + 20 WHERE id = $1", [userId]
      );
      res.json({ verified: true, similarity: result.FaceMatches[0].Similarity });
    } else {
      res.json({ verified: false, message: "Face does not match profile photo" });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── ID Verification (IDfy API) ─────────────────────────────────────────────
router.post("/id", authenticate, upload.single("document"), async (req, res) => {
  try {
    const userId = req.user.id;
    const { docType = "ind_aadhaar" } = req.body;

    // Check payment exists
    const { rows: order } = await pool.query(
      "SELECT id FROM payment_orders WHERE user_id = $1 AND item_id = 'id_verify' AND status = 'paid'", [userId]
    );
    if (!order[0]) return res.status(403).json({ error: "Payment required" });

    // Upload encrypted doc to S3
    const docKey = `docs/${userId}/${Date.now()}_id.jpg`;
    await uploadToS3(process.env.S3_BUCKET_DOCS, docKey, req.file.buffer, req.file.mimetype);

    // Submit to IDfy
    const idfyRes = await axios.post(
      "https://api.idfy.com/v3/tasks/sync/verify_with_source/ind_aadhaar",
      {
        task_id: `safematch_${userId}_${Date.now()}`,
        group_id: `safematch_${userId}`,
        data: { document1: req.file.buffer.toString("base64"), doc_type: docType },
      },
      { headers: { "api-key": process.env.IDFY_API_KEY, "account-id": process.env.IDFY_ACCOUNT_ID } }
    );

    const passed = idfyRes.data?.result?.summary?.action === "pass";

    await pool.query(
      `INSERT INTO verification_orders (user_id, type, status, provider_ref_id, result_summary, doc_s3_key)
       VALUES ($1, 'id_verify', $2, $3, $4, $5)`,
      [userId, passed ? "passed" : "failed", idfyRes.data?.request_id, JSON.stringify({ passed }), docKey]
    );

    if (passed) {
      await pool.query(
        "UPDATE users SET id_verified = true, safety_score = safety_score + 30 WHERE id = $1", [userId]
      );
    }

    res.json({ verified: passed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Get Verification Status ────────────────────────────────────────────────
router.get("/status", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT photo_verified, id_verified, background_checked, phone_verified, safety_score FROM users WHERE id = $1",
    [req.user.id]
  );
  res.json(rows[0]);
});

module.exports = router;

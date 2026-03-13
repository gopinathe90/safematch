const AWS = require("aws-sdk");

const s3 = new AWS.S3({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  region: process.env.AWS_REGION,
});

const uploadToS3 = async (bucket, key, buffer, contentType) => {
  await s3.putObject({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType, ServerSideEncryption: "AES256" }).promise();
  return key;
};

const getSignedUrl = (key, expires = 3600) => {
  if (!key) return null;
  return s3.getSignedUrl("getObject", { Bucket: process.env.S3_BUCKET_PHOTOS, Key: key, Expires: expires });
};

const deleteExpiredDocs = async () => {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const { pool } = require("../config/db");
  const { rows } = await pool.query(
    "SELECT doc_s3_key FROM verification_orders WHERE created_at < $1 AND doc_s3_key IS NOT NULL",
    [thirtyDaysAgo]
  );
  for (const row of rows) {
    await s3.deleteObject({ Bucket: process.env.S3_BUCKET_DOCS, Key: row.doc_s3_key }).promise();
  }
  await pool.query("UPDATE verification_orders SET doc_s3_key = NULL WHERE created_at < $1", [thirtyDaysAgo]);
};

module.exports = { uploadToS3, getSignedUrl, deleteExpiredDocs };

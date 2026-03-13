const { createClient } = require("redis");

let redisClient;

const connectRedis = async () => {
  redisClient = createClient({ url: process.env.REDIS_URL });
  redisClient.on("error", (err) => console.error("Redis error:", err));
  await redisClient.connect();
  console.log("✅ Redis connected");
};

const getRedis = () => redisClient;

// Helper: set with TTL
const setEx = async (key, seconds, value) => {
  await redisClient.setEx(key, seconds, JSON.stringify(value));
};

const get = async (key) => {
  const val = await redisClient.get(key);
  return val ? JSON.parse(val) : null;
};

const del = async (key) => {
  await redisClient.del(key);
};

module.exports = { connectRedis, getRedis, setEx, get, del };

const admin = require("firebase-admin");

const initFirebase = () => {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    }),
  });
  console.log("✅ Firebase Admin initialized");
};

const verifyFirebaseToken = async (idToken) => {
  return await admin.auth().verifyIdToken(idToken);
};

const sendPushNotification = async (fcmToken, title, body, data = {}) => {
  try {
    await admin.messaging().send({
      token: fcmToken,
      notification: { title, body },
      data,
      android: { priority: "high" },
    });
  } catch (err) {
    console.error("FCM error:", err.message);
  }
};

module.exports = { initFirebase, verifyFirebaseToken, sendPushNotification };

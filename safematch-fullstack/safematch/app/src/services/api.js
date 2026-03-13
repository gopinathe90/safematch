import axios from "axios";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";

const BASE_URL = Constants.expoConfig.extra.API_BASE_URL;

const api = axios.create({ baseURL: BASE_URL, timeout: 15000 });

// ── Request interceptor: attach token ─────────────────────────────────────
api.interceptors.request.use(async (config) => {
  const token = await SecureStore.getItemAsync("accessToken");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ── Response interceptor: auto-refresh token ──────────────────────────────
api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      try {
        const refreshToken = await SecureStore.getItemAsync("refreshToken");
        const { data } = await axios.post(`${BASE_URL}/auth/refresh`, { refreshToken });
        await SecureStore.setItemAsync("accessToken", data.accessToken);
        await SecureStore.setItemAsync("refreshToken", data.refreshToken);
        original.headers.Authorization = `Bearer ${data.accessToken}`;
        return api(original);
      } catch {
        await SecureStore.deleteItemAsync("accessToken");
        await SecureStore.deleteItemAsync("refreshToken");
        // Navigate to login — handled in root navigator
      }
    }
    return Promise.reject(error);
  }
);

// ── Auth ──────────────────────────────────────────────────────────────────
export const authAPI = {
  loginWithFirebase: (idToken, fcmToken) => api.post("/auth/firebase", { idToken, fcmToken }),
  loginWithEmail: (email, password) => api.post("/auth/login", { email, password }),
  register: (data) => api.post("/auth/register", data),
  logout: () => api.post("/auth/logout"),
};

// ── Profiles ──────────────────────────────────────────────────────────────
export const profileAPI = {
  getDiscover: (params) => api.get("/profiles/discover", { params }),
  getMe: () => api.get("/profiles/me"),
  updateMe: (data) => api.put("/profiles/me", data),
  swipe: (swipeeId, direction, isSuperLike = false) => api.post("/profiles/swipe", { swipeeId, direction, isSuperLike }),
  uploadPhoto: (formData) => api.post("/profiles/photos", formData, { headers: { "Content-Type": "multipart/form-data" } }),
  report: (targetId, reason, details) => api.post("/profiles/report", { targetId, reason, details }),
  block: (targetId, reason) => api.post("/profiles/block", { targetId, reason }),
};

// ── Matches ───────────────────────────────────────────────────────────────
export const matchAPI = {
  getMatches: () => api.get("/matches"),
  getMessages: (matchId, page = 1) => api.get(`/messages/${matchId}`, { params: { page } }),
  sendMessage: (matchId, content_encrypted, message_type = "text") =>
    api.post(`/messages/${matchId}`, { content_encrypted, message_type }),
};

// ── Payments ──────────────────────────────────────────────────────────────
export const paymentAPI = {
  createSubscription: (planId) => api.post("/payments/subscription/create", { planId }),
  createOrder: (type, itemId) => api.post("/payments/order/create", { type, itemId }),
  verifyOrder: (razorpay_order_id, razorpay_payment_id, razorpay_signature) =>
    api.post("/payments/order/verify", { razorpay_order_id, razorpay_payment_id, razorpay_signature }),
  getHistory: () => api.get("/payments/history"),
};

// ── Verification ──────────────────────────────────────────────────────────
export const verificationAPI = {
  getStatus: () => api.get("/verification/status"),
  startPhotoVerification: (formData) => api.post("/verification/photo", formData, { headers: { "Content-Type": "multipart/form-data" } }),
};

export default api;

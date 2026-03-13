import RazorpayCheckout from "react-native-razorpay";
import Constants from "expo-constants";
import { paymentAPI } from "./api";
import { Alert } from "react-native";

const RAZORPAY_KEY = Constants.expoConfig.extra.RAZORPAY_KEY_ID;

// ── Subscribe to a Plan ───────────────────────────────────────────────────
export const subscribeToPlan = async (planId, user) => {
  try {
    const { data } = await paymentAPI.createSubscription(planId);

    const options = {
      key: RAZORPAY_KEY,
      subscription_id: data.subscriptionId,
      name: "SafeMatch",
      description: data.planName,
      image: "https://safematch.in/logo.png",
      prefill: {
        name: user.name,
        email: user.email || "",
        contact: user.phone || "",
      },
      theme: { color: "#f43f72" },
      modal: { backdropclose: false },
    };

    const payment = await RazorpayCheckout.open(options);
    // Subscription auto-verified via webhook — no manual verify needed
    return { success: true, paymentId: payment.razorpay_payment_id };
  } catch (error) {
    if (error.code === "PAYMENT_CANCELLED") return { success: false, cancelled: true };
    Alert.alert("Payment Failed", error.description || "Please try again");
    return { success: false, error };
  }
};

// ── One-Time Purchase (Power-up / Verification / Safe Date) ───────────────
export const purchaseItem = async (type, itemId, itemName, amount, user) => {
  try {
    const { data } = await paymentAPI.createOrder(type, itemId);

    const options = {
      key: RAZORPAY_KEY,
      order_id: data.orderId,
      amount: data.amount,
      currency: "INR",
      name: "SafeMatch",
      description: itemName,
      image: "https://safematch.in/logo.png",
      prefill: {
        name: user.name,
        email: user.email || "",
        contact: user.phone || "",
      },
      theme: { color: "#f43f72" },
    };

    const payment = await RazorpayCheckout.open(options);

    // Verify payment
    const verify = await paymentAPI.verifyOrder(
      payment.razorpay_order_id,
      payment.razorpay_payment_id,
      payment.razorpay_signature
    );

    return { success: true, data: verify.data };
  } catch (error) {
    if (error.code === "PAYMENT_CANCELLED") return { success: false, cancelled: true };
    Alert.alert("Payment Failed", error.description || "Please try again");
    return { success: false, error };
  }
};

// ── Get plan details for UI ───────────────────────────────────────────────
export const PLAN_DETAILS = {
  plus: {
    name: "SafeMatch Plus",
    price: "₹499/mo",
    amount: 49900,
    color: "#f43f72",
    badge: "🔥 Most Popular",
    features: ["Unlimited swipes", "See who liked you", "5 Super Likes/day", "1 Boost/month", "Undo last swipe", "Incognito mode"],
  },
  gold: {
    name: "SafeMatch Gold",
    price: "₹999/mo",
    amount: 99900,
    color: "#f5a623",
    badge: "⭐ Best Value",
    features: ["Everything in Plus", "ID-verified matches only", "Priority in discovery", "Read receipts", "3 Boosts/month", "Advanced filters"],
  },
  platinum: {
    name: "SafeMatch Platinum",
    price: "₹1,499/mo",
    amount: 149900,
    color: "#d4d4d8",
    badge: "💎 Premium",
    features: ["Everything in Gold", "Background check badge", "Safety concierge 24/7", "Video date lounge", "Unlimited Boosts", "Monthly match report"],
  },
  serious: {
    name: "SafeMatch Serious",
    price: "₹2,499/mo",
    amount: 249900,
    color: "#2dd4bf",
    badge: "💞 Relationships",
    features: ["Curated matchmaking", "Personality compatibility report", "Dedicated human matchmaker", "Video date concierge", "ID-verified only", "Premium privacy"],
  },
};

export const POWERUP_DETAILS = {
  boost:     { name: "Profile Boost", price: "₹79",  amount: 7900,  icon: "⚡", desc: "Top of discovery for 30 min" },
  superlike: { name: "Super Like ×5", price: "₹129", amount: 12900, icon: "⭐", desc: "Stand out from the crowd" },
  undo:      { name: "Undo Pack ×10", price: "₹49",  amount: 4900,  icon: "↩️", desc: "Take back accidental swipes" },
  opener:    { name: "Message First ×3", price: "₹99", amount: 9900, icon: "💌", desc: "Message before matching" },
};

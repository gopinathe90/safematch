import { io } from "socket.io-client";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

const BASE_URL = Constants.expoConfig.extra.API_BASE_URL;

class SocketService {
  constructor() {
    this.socket = null;
    this.listeners = {};
  }

  async connect() {
    const token = await SecureStore.getItemAsync("accessToken");
    if (!token || this.socket?.connected) return;

    this.socket = io(BASE_URL, {
      auth: { token },
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
    });

    this.socket.on("connect", () => console.log("Socket connected"));
    this.socket.on("disconnect", () => console.log("Socket disconnected"));
    this.socket.on("connect_error", (err) => console.error("Socket error:", err.message));

    // Re-attach listeners on reconnect
    this.socket.on("connect", () => {
      Object.entries(this.listeners).forEach(([event, cb]) => this.socket.on(event, cb));
    });
  }

  disconnect() {
    this.socket?.disconnect();
    this.socket = null;
  }

  joinMatch(matchId) {
    this.socket?.emit("join_match", { matchId });
  }

  sendMessage(matchId, content_encrypted, message_type = "text") {
    this.socket?.emit("send_message", { matchId, content_encrypted, message_type });
  }

  sendTyping(matchId, isTyping) {
    this.socket?.emit("typing", { matchId, isTyping });
  }

  markRead(matchId) {
    this.socket?.emit("read_messages", { matchId });
  }

  on(event, callback) {
    this.listeners[event] = callback;
    this.socket?.on(event, callback);
  }

  off(event) {
    this.socket?.off(event);
    delete this.listeners[event];
  }
}

export const socketService = new SocketService();

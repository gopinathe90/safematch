import { create } from "zustand";
import * as SecureStore from "expo-secure-store";

export const useAuthStore = create((set) => ({
  user: null,
  accessToken: null,
  isAuthenticated: false,

  setAuth: async (user, tokens) => {
    await SecureStore.setItemAsync("accessToken", tokens.accessToken);
    await SecureStore.setItemAsync("refreshToken", tokens.refreshToken);
    set({ user, accessToken: tokens.accessToken, isAuthenticated: true });
  },

  updateUser: (updates) => set((state) => ({ user: { ...state.user, ...updates } })),

  logout: async () => {
    await SecureStore.deleteItemAsync("accessToken");
    await SecureStore.deleteItemAsync("refreshToken");
    set({ user: null, accessToken: null, isAuthenticated: false });
  },
}));

export const useDiscoverStore = create((set) => ({
  profiles: [],
  currentIndex: 0,
  isLoading: false,
  error: null,

  setProfiles: (profiles) => set({ profiles, currentIndex: 0 }),
  nextProfile: () => set((state) => ({ currentIndex: state.currentIndex + 1 })),
  setLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error }),
}));

export const useMatchStore = create((set) => ({
  matches: [],
  activeMatch: null,
  messages: {},
  unreadCounts: {},

  setMatches: (matches) => set({ matches }),
  setActiveMatch: (match) => set({ activeMatch: match }),
  addMessage: (matchId, message) =>
    set((state) => ({
      messages: {
        ...state.messages,
        [matchId]: [...(state.messages[matchId] || []), message],
      },
    })),
  setMessages: (matchId, messages) =>
    set((state) => ({ messages: { ...state.messages, [matchId]: messages } })),
  incrementUnread: (matchId) =>
    set((state) => ({
      unreadCounts: { ...state.unreadCounts, [matchId]: (state.unreadCounts[matchId] || 0) + 1 },
    })),
  clearUnread: (matchId) =>
    set((state) => ({ unreadCounts: { ...state.unreadCounts, [matchId]: 0 } })),
}));

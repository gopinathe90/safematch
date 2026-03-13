import React, { useEffect, useState } from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createStackNavigator } from "@react-navigation/stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { StatusBar, Text, View } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import Toast from "react-native-toast-message";

import { useAuthStore } from "./src/store";
import { socketService } from "./src/services/socket";

// Screens
import AuthScreen from "./src/screens/AuthScreen";
import OnboardingScreen from "./src/screens/OnboardingScreen";
import DiscoverScreen from "./src/screens/DiscoverScreen";
import MatchesScreen from "./src/screens/MatchesScreen";
import ChatScreen from "./src/screens/ChatScreen";
import StoreScreen from "./src/screens/StoreScreen";
import ProfileScreen from "./src/screens/ProfileScreen";

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: true }),
});

const TabIcon = ({ name, focused, color }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.4 }}>{name}</Text>
);

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: "#09080f", borderTopColor: "rgba(255,255,255,0.08)", height: 65, paddingBottom: 8 },
        tabBarActiveTintColor: "#f43f72",
        tabBarInactiveTintColor: "rgba(255,255,255,0.3)",
        tabBarLabelStyle: { fontSize: 10, fontFamily: "System", marginTop: -4 },
      }}
    >
      <Tab.Screen name="Discover" component={DiscoverScreen}
        options={{ tabBarIcon: ({ focused, color }) => <TabIcon name="🔥" focused={focused} />, tabBarLabel: "Discover" }} />
      <Tab.Screen name="Matches" component={MatchesScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="💬" focused={focused} />, tabBarLabel: "Matches" }} />
      <Tab.Screen name="Store" component={StoreScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="💎" focused={focused} />, tabBarLabel: "Store" }} />
      <Tab.Screen name="Profile" component={ProfileScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="🛡️" focused={focused} />, tabBarLabel: "Profile" }} />
    </Tab.Navigator>
  );
}

export default function App() {
  const { isAuthenticated, setAuth } = useAuthStore();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Restore session
    (async () => {
      try {
        const token = await SecureStore.getItemAsync("accessToken");
        if (token) {
          const { profileAPI } = require("./src/services/api");
          const { data } = await profileAPI.getMe();
          setAuth(data, { accessToken: token, refreshToken: await SecureStore.getItemAsync("refreshToken") });
          socketService.connect(token);
        }
      } catch { /* session expired */ }
      finally { setLoading(false); }
    })();

    // Push notification listener
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      // Handle navigation based on data.screen
    });
    return () => sub.remove();
  }, []);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: "#09080f", alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: "#f43f72", fontSize: 28, fontWeight: "bold" }}>SafeMatch</Text>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar barStyle="light-content" backgroundColor="#09080f" />
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!isAuthenticated ? (
            <Stack.Screen name="Auth" component={AuthScreen} />
          ) : (
            <>
              <Stack.Screen name="Main" component={MainTabs} />
              <Stack.Screen name="Chat" component={ChatScreen} options={{ presentation: "card" }} />
              <Stack.Screen name="Onboarding" component={OnboardingScreen} />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>
      <Toast />
    </GestureHandlerRootView>
  );
}

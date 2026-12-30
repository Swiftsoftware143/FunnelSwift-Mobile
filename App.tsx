import React, { useEffect, useMemo } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { configureCampaigns } from './lib/campaigns';
import { request } from './lib/http';
import { ThemeProvider, useTheme } from './lib/theme';

import LoginScreen from './app/screens/LoginScreen';
import HomeScreen from './app/screens/HomeScreen';
import CaptureScreen from './app/screens/CaptureScreen';
import LeadsScreen from './app/screens/LeadsScreen';
import ProfileScreen from './app/screens/ProfileScreen';
import LeadDetailScreen from './app/screens/LeadDetailScreen';
import KineticCardsScreen from './app/screens/KineticCardsScreen';
import CampaignsScreen from './app/screens/Campaigns';
import CampaignSendScreen from './app/screens/CampaignSend';

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef<any>();

// Campaign calls go through the app's own API client: same address, sign-in and expiry handling.
configureCampaigns((path, init) =>
  request(path, { method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }) }),
);

const TAB_ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  Home: ['home', 'home-outline'],
  Capture: ['add-circle', 'add-circle-outline'],
  KineticCards: ['flash', 'flash-outline'],
  Leads: ['people', 'people-outline'],
  Profile: ['person', 'person-outline'],
};

function MainTabs() {
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      // Each screen draws its own single title, so there is no header, only room for the status bar.
      sceneContainerStyle={{ backgroundColor: c.bg, paddingTop: insets.top }}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: ({ focused, size }) => (
          <Ionicons name={TAB_ICONS[route.name]![focused ? 0 : 1]} size={size} color={focused ? c.accent2 : c.t3} />
        ),
        tabBarActiveTintColor: c.t1,
        tabBarInactiveTintColor: c.t3,
        tabBarStyle: { backgroundColor: c.tabbar, borderTopColor: c.line },
        tabBarHideOnKeyboard: true,
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Capture" component={CaptureScreen} />
      <Tab.Screen name="KineticCards" component={KineticCardsScreen} options={{ title: 'Kinetic' }} />
      <Tab.Screen name="Leads" component={LeadsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

/** Full screens without a header keep clear of the status bar and the phone's own buttons. */
function inset(Screen: React.ComponentType<any>) {
  return function InsetScreen(props: any) {
    const { colors: c } = useTheme();
    const insets = useSafeAreaInsets();
    return <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}><Screen {...props} /></View>;
  };
}
const Campaigns = inset(CampaignsScreen);
const CampaignSend = inset(CampaignSendScreen);

/**
 * The stack follows the session.
 *
 * Screens stay mounted when a token dies, and every one of them swallows its read failure — so a
 * 401 used to leave the customer on a console that looked alive and was empty. AuthContext clears
 * `user` when the transport reports the expiry; this sends the app back to the login screen, which
 * explains what happened and lets them sign straight back in.
 */
function RootNavigator() {
  const { user, loading } = useAuth();
  const { colors: c, isDark } = useTheme();

  useEffect(() => {
    if (user !== null) return;
    if (!navigationRef.isReady()) return;
    const current = navigationRef.getCurrentRoute()?.name;
    if (current && current !== 'Login') {
      navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });
    }
  }, [user]);

  const navTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, primary: c.accent2, background: c.bg, card: c.bg, text: c.t1, border: c.line, notification: c.accent } };
  }, [c, isDark]);

  // Hold the first screen until the saved session is read, so a signed-in user never sees Login.
  if (loading) {
    return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: c.bg }}><ActivityIndicator color={c.accent2} accessibilityLabel="Opening FunnelSwift" /></View>;
  }

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme}>
      <Stack.Navigator
        initialRouteName={user ? 'Main' : 'Login'}
        screenOptions={{
          headerShown: false,
          headerStyle: { backgroundColor: c.bg, elevation: 0, shadowOpacity: 0 },
          headerTintColor: c.t1,
          cardStyle: { backgroundColor: c.bg },
        }}
      >
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Main" component={MainTabs} />
        {/* The lead's name is the title, so the header only holds the back arrow. */}
        <Stack.Screen name="LeadDetail" component={LeadDetailScreen} options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="Campaigns" component={Campaigns} />
        {/* Leaving mid-queue goes through Stop, so no swipe back here. */}
        <Stack.Screen name="CampaignSend" component={CampaignSend} options={{ gestureEnabled: false }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

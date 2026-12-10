import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { ThemeProvider } from './lib/ThemeContext';

// Screens
import LoginScreen from './app/screens/LoginScreen';
import HomeScreen from './app/screens/HomeScreen';
import CaptureScreen from './app/screens/CaptureScreen';
import LeadsScreen from './app/screens/LeadsScreen';
import ProfileScreen from './app/screens/ProfileScreen';
import LeadDetailScreen from './app/screens/LeadDetailScreen';
import KineticCardsScreen from './app/screens/KineticCardsScreen';
import IntegrationsScreen from './app/screens/IntegrationsScreen';
import UpgradeScreen from './app/screens/UpgradeScreen';
import TeamScreen from './app/screens/TeamScreen';
import ActivityScreen from './app/screens/ActivityScreen';

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef<any>();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home';
          
          if (route.name === 'Home') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'Capture') {
            iconName = focused ? 'add-circle' : 'add-circle-outline';
          } else if (route.name === 'Leads') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'KineticCards') {
            iconName = focused ? 'flash' : 'flash-outline';
          } else if (route.name === 'Profile') {
            iconName = focused ? 'person' : 'person-outline';
          }
          
          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: '#5B4FFF',
        tabBarInactiveTintColor: '#94A3B8',
        tabBarStyle: {
          backgroundColor: '#1e2130',
          borderTopColor: '#2e3245',
        },
        headerStyle: {
          backgroundColor: '#0f1117',
        },
        headerTintColor: '#F1F5F9',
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

/**
 * The stack follows the session.
 *
 * Screens stay mounted when a token dies, and every one of them swallows its read failure — so a
 * 401 used to leave the customer on a console that looked alive and was empty. AuthContext clears
 * `user` when the transport reports the expiry; this sends the app back to the login screen, which
 * explains what happened and lets them sign straight back in.
 */
function RootNavigator() {
  const { user } = useAuth();

  useEffect(() => {
    if (user !== null) return;
    if (!navigationRef.isReady()) return;
    const current = navigationRef.getCurrentRoute()?.name;
    if (current && current !== 'Login') {
      navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });
    }
  }, [user]);

  return (
    <NavigationContainer ref={navigationRef}>
      <StatusBar style="light" />
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: '#0f1117' },
          headerTintColor: '#F1F5F9',
          cardStyle: { backgroundColor: '#0f1117' },
        }}
      >
        <Stack.Screen 
          name="Login" 
          component={LoginScreen} 
          options={{ headerShown: false }}
        />
        <Stack.Screen 
          name="Main" 
          component={MainTabs} 
          options={{ headerShown: false }}
        />
        <Stack.Screen 
          name="LeadDetail" 
          component={LeadDetailScreen}
          options={{ title: 'Lead Details' }}
        />
        <Stack.Screen
          name="Integrations"
          component={IntegrationsScreen}
          options={{ title: 'Integrations' }}
        />
        <Stack.Screen
          name="Upgrade"
          component={UpgradeScreen}
          options={{ title: 'Plans & Upgrade' }}
        />
        <Stack.Screen
          name="Team"
          component={TeamScreen}
          options={{ title: 'Team' }}
        />
        <Stack.Screen
          name="Activity"
          component={ActivityScreen}
          options={{ title: 'Activity' }}
        />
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

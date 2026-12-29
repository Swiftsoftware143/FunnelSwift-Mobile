import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Linking,
  Modal,
  Image,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/AuthContext';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';
import AccountSettingsModal from '../components/AccountSettingsModal';
import NotificationsModal from '../components/NotificationsModal';
import PrivacySecurityModal from '../components/PrivacySecurityModal';
import appJson from '../../app.json';
import { DOWNLOAD_URL, useUpdate } from '../../lib/update';
import { usageCard, type UsageRow } from '../../lib/usage';

// The version this build actually is. It used to be the literal "v1.0.5" on this screen while the
// shipped app was 1.0.23 — a customer reading their own profile was told a version six months old,
// which is exactly what a support call starts with. app.json is the single source both the build and
// the store read.
const APP_VERSION: string = (appJson as any)?.expo?.version ?? '';

export default function ProfileScreen({ navigation }: any) {
  const { user, isSuperAdmin, signOut } = useAuth();
  const { colors } = useTheme();
  const [showAccountSettings, setShowAccountSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  // The profile picture and the workspace's plan both live on the server and are read from
  // /auth/me — never cached on the device, so a picture uploaded on web appears here, and a plan
  // changed in the console is what this screen says.
  const [me, setMe] = useState<any>(null);
  const [loadingMe, setLoadingMe] = useState(true);
  // HOW MUCH OF THE PLAN IS ALREADY SPENT (2026-12-10). `GET /api/v1/me/usage` has carried every
  // counter AND its ceiling since 2026-11-19 and the phone never called it, so a rep could be
  // refused mid-capture ("Your plan does not include more leads") by a limit they had no way to see
  // coming — and the Card Scanner spends a metered scan per upload with no warning at all. The rule
  // that turns the answer into rows is lib/usage.ts; a failed read leaves this null and the card
  // away, because an allowance nobody measured must never be painted.
  const [usage, setUsage] = useState<{ rows: UsageRow[]; headline: string; warn: boolean } | null>(null);

  const refreshMe = useCallback(async () => {
    try {
      const fresh = await http.getMe();
      setMe(fresh);
    } catch {
      // A failed read leaves the screen on what sign-in already knew; it never invents a plan.
    } finally {
      setLoadingMe(false);
    }
  }, []);

  // Read independently of the profile: a usage failure must not blank the name/picture, and a
  // profile failure must not claim the workspace is out of leads.
  const refreshUsage = useCallback(async () => {
    try {
      const card = usageCard(await http.getUsage());
      setUsage(card.rows.length > 0 ? card : null);
    } catch {
      // silent — the card stays away
    }
  }, []);

  useEffect(() => {
    refreshMe();
    refreshUsage();
  }, [refreshMe, refreshUsage]);

  const avatarUri = http.absoluteMediaUrl(me?.avatar_url);
  const displayName = me?.name || user?.name || user?.email || 'User';
  const displayEmail = me?.email || user?.email || '';
  const initials = (displayName || 'U').trim().charAt(0).toUpperCase();

  // The plan, in the customer's own words. A workspace holding a real subscription reads that
  // tier's name; one with no subscription is held to the install's default tier by the gates, so
  // the screen names that tier and marks it as the default rather than inventing a level.
  const planName: string | null = me?.plan_name || null;
  const effectiveName: string | null = me?.plan_effective_name || null;
  const planLabel = planName
    ? planName
    : effectiveName
      ? `${effectiveName} (default)`
      : me
        ? 'No plan assigned'
        : '';

  async function handleSignOut() {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to sign out?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            navigation.replace('Login');
          }
        },
      ]
    );
  }

  const updateCheck = useUpdate();
  const handleCheckUpdate = useCallback(async () => {
    const r = await updateCheck.check();
    if (!r.ok) {
      Alert.alert('Could not check', 'The update server could not be reached. Try again in a moment.');
      return;
    }
    if (r.newer) {
      Alert.alert('New version available', `Version ${r.newer.version} is out.`, [
        { text: 'Later', style: 'cancel' },
        { text: 'Get it', onPress: () => void Linking.openURL(DOWNLOAD_URL).catch(() => {}) },
      ]);
      return;
    }
    Alert.alert('Up to date', `You are on FunnelSwift Mobile ${APP_VERSION}.`);
  }, [updateCheck]);

  const menuItems = [
    {
      icon: 'person' as const,
      title: 'Account Settings',
      onPress: () => setShowAccountSettings(true),
    },
    {
      // Integration Center (fleet standard 2026-09-20) — Settings → Integrations.
      icon: 'git-network' as const,
      title: 'Integrations',
      onPress: () => navigation.navigate('Integrations'),
    },
    {
      // The plan the badge above shows, with the door to change it (2026-12-02): the badge used
      // to be a dead label — a customer on Capture Free had no way to ask for a paid tier from
      // the phone, and the Kinetic screen's "Upgrade to create your card" pointed nowhere.
      icon: 'pricetag' as const,
      title: 'Plans & Upgrade',
      onPress: () => navigation.navigate('Upgrade'),
    },
    {
      // The team surface (2026-12-09): invite, change level, remove, re-send login details. The
      // server has served these routes since 2026-10-31; the phone could only hand a lead to a
      // teammate it had no way to add.
      icon: 'people' as const,
      title: 'Team',
      onPress: () => navigation.navigate('Team'),
    },
    {
      icon: 'pulse' as const,
      title: 'Activity',
      // The workspace's own feed (2026-12-10): captures, stage moves, tags and card pages, read
      // from GET /dashboard/activity — a route the phone never called, so what happened to a lead
      // after it was captured was invisible on the device.
      onPress: () => navigation.navigate('Activity'),
    },
    {
      icon: 'notifications' as const,
      title: 'Notifications',
      onPress: () => setShowNotifications(true),
    },
    {
      icon: 'shield-checkmark' as const,
      title: 'Privacy & Security',
      // The exit door (2026-12-03): the in-app account closure Apple's 5.1.1(v) requires of an app
      // that offers account creation, plus a truthful pointer to the web console's data download.
      // This item used to be a one-line Alert telling the customer to email support.
      onPress: () => setShowPrivacy(true),
    },
    {
      icon: 'help-circle' as const,
      title: 'Help & Support',
      // These used to be two URLs inside a wall of Alert text: a phone cannot open an address it
      // cannot press, so the customer had to retype `support@funnelswift.net` or the guide link
      // from memory. Each answer is now a button that opens the right app.
      onPress: () => {
        Alert.alert(
          'Help & Support',
          'Email the team, or read the guide. Both open in your own apps.',
          [
            {
              text: 'Email support',
              onPress: () => Linking.openURL('mailto:support@funnelswift.net?subject=FunnelSwift%20Mobile%20support'),
            },
            {
              text: 'Open the guide',
              onPress: () => Linking.openURL('https://funnelswift.net/guide'),
            },
            { text: 'Close', style: 'cancel' },
          ],
        );
      },
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* The body scrolls (2026-12-10). It was a plain View, which clipped whatever did not fit: the
          version line at the bottom already sat past the fold on a small phone, and the usage card
          below adds real content above it. Modals stay OUTSIDE the scroller so a sheet still opens
          over the whole screen. */}
      <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
      <View style={[styles.profileHeader, { backgroundColor: colors.surface }]}>
        {avatarUri ? (
          <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
        ) : (
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
        )}
        <Text style={[styles.name, { color: colors.text }]}>{displayName}</Text>
        <Text style={[styles.email, { color: colors.textMuted }]}>{displayEmail}</Text>
        {loadingMe ? (
          <ActivityIndicator size="small" color={colors.textMuted} style={{ marginTop: 4 }} />
        ) : (
          planLabel !== '' && (
            <TouchableOpacity
              onPress={() => navigation.navigate('Upgrade')}
              accessibilityRole="button"
              accessibilityLabel="View plans and upgrade"
              style={[styles.badge, { backgroundColor: colors.primary + '20', flexDirection: 'row', alignItems: 'center', gap: 4 }]}
            >
              <Text style={[styles.badgeText, { color: colors.primary }]}>{planLabel}</Text>
              <Ionicons name="chevron-forward" size={12} color={colors.primary} />
            </TouchableOpacity>
          )
        )}
        {isSuperAdmin && (
          <View style={[styles.badge, { backgroundColor: colors.primary + '20' }]}>
            <Text style={[styles.badgeText, { color: colors.primary }]}>Super Admin</Text>
          </View>
        )}
      </View>

      {/* PLAN USAGE — the counters the gates enforce, with their real ceilings. Painted only from a
          successful read (see refreshUsage); a failed read leaves the card away rather than telling
          a workspace it has unlimited leads. Tapping a warning opens the plans door the same way the
          plan badge does. */}
      {usage && usage.rows.length > 0 && (
        <View style={[styles.usageCard, { backgroundColor: colors.surface }]}>
          <View style={styles.usageTitleRow}>
            <Text style={[styles.usageTitle, { color: colors.text }]}>Plan usage</Text>
            {planLabel !== '' && (
              <Text style={[styles.usagePlan, { color: colors.textMuted }]} numberOfLines={1}>
                {planLabel}
              </Text>
            )}
          </View>
          <Text style={[styles.usageHeadline, { color: usage.warn ? colors.warning : colors.textMuted }]}>
            {usage.headline}
          </Text>
          {usage.rows.map(row => {
            const tone =
              row.state === 'full' ? colors.error : row.state === 'near' ? colors.warning : colors.text;
            return (
              <View key={row.key} style={styles.usageRow}>
                <Text style={[styles.usageLabel, { color: colors.textMuted }]}>{row.label}</Text>
                <View style={styles.usageValueCol}>
                  {row.progress != null && (
                    <View style={[styles.usageTrack, { backgroundColor: colors.border }]}>
                      <View
                        style={[
                          styles.usageFill,
                          {
                            width: `${Math.round(row.progress * 100)}%`,
                            backgroundColor:
                              row.state === 'full'
                                ? colors.error
                                : row.state === 'near'
                                  ? colors.warning
                                  : colors.primary,
                          },
                        ]}
                      />
                    </View>
                  )}
                  <Text style={[styles.usageValue, { color: tone }]}>{row.text}</Text>
                </View>
              </View>
            );
          })}
          {usage.warn && (
            <TouchableOpacity
              style={[styles.usageDoor, { borderColor: colors.primary }]}
              onPress={() => navigation.navigate('Upgrade')}
              accessibilityRole="button"
              accessibilityLabel="See plans to raise a limit"
            >
              <Text style={[styles.usageDoorText, { color: colors.primary }]}>See plans to raise a limit</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.primary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={styles.menuContainer}>
        {menuItems.map((item, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.menuItem, { backgroundColor: colors.surface }]}
            onPress={item.onPress}
          >
            <Ionicons name={item.icon} size={24} color={colors.primary} />
            <Text style={[styles.menuText, { color: colors.text }]}>{item.title}</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity
        style={[styles.signOutButton, { backgroundColor: colors.error + '20' }]}
        onPress={handleSignOut}
      >
        <Ionicons name="log-out" size={24} color={colors.error} />
        <Text style={[styles.signOutText, { color: colors.error }]}>Sign Out</Text>
      </TouchableOpacity>

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Check for updates"
        onPress={handleCheckUpdate}
        style={{ paddingVertical: 6 }}
      >
        <Text style={[styles.version, { color: colors.textMuted }]}>
          FunnelSwift Mobile {APP_VERSION ? 'v' + APP_VERSION : ''} · Check for updates
        </Text>
      </TouchableOpacity>
      </ScrollView>

      {/* Modals */}
      <Modal
        visible={showAccountSettings}
        animationType="slide"
        onRequestClose={() => setShowAccountSettings(false)}
      >
        <AccountSettingsModal
          onClose={() => {
            setShowAccountSettings(false);
            // The picture and the name are written by that modal, so the header must re-read them
            // rather than keep showing the values it loaded when the screen opened.
            setLoadingMe(true);
            refreshMe();
          }}
        />
      </Modal>

      <Modal visible={showNotifications} animationType="slide" onRequestClose={() => setShowNotifications(false)}>
        <NotificationsModal onClose={() => setShowNotifications(false)} />
      </Modal>

      <Modal visible={showPrivacy} animationType="slide" onRequestClose={() => setShowPrivacy(false)}>
        <PrivacySecurityModal
          onClose={() => setShowPrivacy(false)}
          onClosed={() => {
            setShowPrivacy(false);
            navigation.replace('Login');
          }}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollBody: { paddingBottom: 8 },
  profileHeader: { alignItems: 'center', padding: 24, marginBottom: 16 },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarImage: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: 12,
    backgroundColor: '#00000010',
  },
  avatarText: { fontSize: 32, fontWeight: 'bold', color: '#fff' },
  name: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  email: { fontSize: 14, marginBottom: 8 },
  badge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  menuContainer: { paddingHorizontal: 16 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
  },
  menuText: { flex: 1, fontSize: 16, marginLeft: 12 },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 16,
    marginTop: 24,
    padding: 16,
    borderRadius: 12,
  },
  signOutText: { fontSize: 16, fontWeight: '600', marginLeft: 8 },
  version: { textAlign: 'center', marginTop: 24, fontSize: 12 },
  // Plan usage card (2026-12-10)
  usageCard: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderRadius: 12,
  },
  usageTitleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  usageTitle: { fontSize: 16, fontWeight: '700' },
  usagePlan: { fontSize: 12, flexShrink: 1, marginLeft: 8, textAlign: 'right' },
  usageHeadline: { fontSize: 12, marginTop: 4, marginBottom: 10 },
  usageRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5 },
  usageLabel: { fontSize: 13, width: 92 },
  usageValueCol: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  usageTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  usageFill: { height: 6, borderRadius: 3 },
  usageValue: { fontSize: 13, fontWeight: '600', minWidth: 96, textAlign: 'right' },
  usageDoor: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  usageDoorText: { fontSize: 13, fontWeight: '600' },
});

import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { Alert, Modal } from 'react-native';
import { useAuth } from '../../lib/AuthContext';
import { getCoreSwiftStatus } from '../../lib/coreswift';
import * as http from '../../lib/http';
import { DOWNLOAD_URL, INSTALLED_VERSION, useUpdate } from '../../lib/update';
import { usageCard } from '../../lib/usage';
import { openLink } from '../../lib/website';
import AccountSettingsModal from '../components/AccountSettingsModal';
import { ProfileView } from '../components/ProfileView';

/** Missing means ON, the same way the server reads it. */
const alertsFrom = (raw: any): boolean => (typeof raw === 'boolean' ? raw : raw?.enabled !== false);

export default function ProfileScreen({ navigation }: any) {
  const { user, isSuperAdmin, signOut } = useAuth();
  const [me, setMe] = useState<any>(null);
  const [usage, setUsage] = useState<ReturnType<typeof usageCard> | null>(null);
  const [alertsOn, setAlertsOn] = useState(true);
  const [alertsBusy, setAlertsBusy] = useState(true);
  const [coreSwift, setCoreSwift] = useState<boolean | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const updates = useUpdate();

  // Four separate reads: one failing must not blank the others or invent a value.
  const refresh = useCallback(() => {
    http.getMe().then(setMe).catch(() => {});
    http.getUsage().then(raw => { const card = usageCard(raw); if (card.rows.length) setUsage(card); }).catch(() => {});
    http.getSettings().then(all => setAlertsOn(alertsFrom(all.lead_notifications))).catch(() => {}).finally(() => setAlertsBusy(false));
    getCoreSwiftStatus().then(st => { if (typeof st?.connected === 'boolean') setCoreSwift(st.connected); }).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  async function toggleAlerts(on: boolean) {
    setAlertsOn(on);
    setAlertsBusy(true);
    try { await http.updateSettings({ lead_notifications: { enabled: on } }); }
    catch (err: any) { setAlertsOn(!on); Alert.alert('Not saved', err?.message || 'That setting could not be saved. Please try again.'); }
    finally { setAlertsBusy(false); }
  }

  async function checkUpdates() {
    const r = await updates.check();
    if (!r.ok) return Alert.alert('Could not check', 'The update server could not be reached. Try again in a moment.');
    if (!r.newer) return Alert.alert('Up to date', `You are on FunnelSwift Mobile ${INSTALLED_VERSION}.`);
    Alert.alert('New version available', `Version ${r.newer.version} is out.`, [
      { text: 'Later', style: 'cancel' }, { text: 'Get it', onPress: () => openLink(DOWNLOAD_URL) },
    ]);
  }

  const help = () => Alert.alert('Help & support', 'Email the team, or read the guide.', [
    { text: 'Email support', onPress: () => openLink('mailto:support@funnelswift.net?subject=FunnelSwift%20Mobile%20support') },
    { text: 'Open the guide', onPress: () => openLink('https://funnelswift.net/guide') },
    { text: 'Close', style: 'cancel' },
  ]);

  const confirmSignOut = () => Alert.alert('Sign out', 'Are you sure you want to sign out?', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => { void signOut(); } }, // App.tsx returns to Login
  ]);

  const plan = me?.plan_name || (me?.plan_effective_name ? `${me.plan_effective_name} (default)` : me ? 'No plan assigned' : undefined);

  return (
    <>
      <ProfileView
        name={me?.name || user?.name || user?.email || 'User'} email={me?.email || user?.email || ''}
        plan={plan} role={isSuperAdmin ? 'Super Admin' : undefined} avatarUrl={http.absoluteMediaUrl(me?.avatar_url)}
        usage={usage} alertsOn={alertsOn} alertsBusy={alertsBusy} onToggleAlerts={toggleAlerts} coreSwiftSync={coreSwift}
        onAccount={() => setShowAccount(true)} onHelp={help} onSignOut={confirmSignOut}
        version={INSTALLED_VERSION} onCheckUpdates={checkUpdates}
      />
      <Modal visible={showAccount} animationType="slide" onRequestClose={() => setShowAccount(false)}>
        <AccountSettingsModal onClose={() => { setShowAccount(false); refresh(); }} />
      </Modal>
    </>
  );
}

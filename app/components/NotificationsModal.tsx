import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Switch,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';

interface Props {
  onClose: () => void;
}

/**
 * Lead notification preference — the ONE switch this workspace really has (2026-12-03).
 *
 * This screen used to offer five switches (`newLeadEmail`, `newLeadPush`, `dailyDigest`,
 * `weeklyReport`, `marketingEmails`) and wrote each as its own `tenant_settings` key. Nothing on
 * the server ever read those keys: both capture paths (funnel and Kinetic card) read exactly one
 * setting, `lead_notifications` `{enabled: bool}` — the same row the web console writes. So a
 * customer who switched "New Lead Email" off kept getting an email for every lead, and the other
 * four switches promised mail no code sends. This screen now mirrors the server: one switch, the
 * row the send path reads, ABSENT means ON exactly as the server treats a workspace that never
 * touched it.
 */
export default function NotificationsModal({ onClose }: Props) {
  const { colors } = useTheme();
  const [leadAlertsOn, setLeadAlertsOn] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    try {
      // getSettings maps the API's [{key,value}] rows to { [key]: value }, so the send path's own
      // document arrives here untouched: absent = ON, `{enabled:false}` = off (the shape the web
      // console writes), and a bare boolean is honoured too because the server accepts both.
      const all = await http.getSettings();
      const raw = all ? all['lead_notifications'] : undefined;
      let on = true;
      if (raw && typeof raw === 'object') {
        on = (raw as any).enabled !== false;
      } else if (typeof raw === 'boolean') {
        on = raw;
      }
      setLeadAlertsOn(on);
    } catch {
      // A failed read leaves the server's default (ON) on screen. It never invents "off": a
      // customer who turned alerts off would otherwise be shown the opposite of what the send
      // path does.
      setLeadAlertsOn(true);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggle(value: boolean) {
    const previous = leadAlertsOn;
    setLeadAlertsOn(value);
    setSaving(true);
    try {
      // The exact row the capture handlers read (`lead_notifications` -> {enabled}); the same
      // document the web console's Settings screen writes, so the two surfaces cannot disagree.
      await http.updateSettings({ lead_notifications: { enabled: value } });
    } catch (err: any) {
      setLeadAlertsOn(previous);
      Alert.alert('Not saved', err?.message || 'That setting could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose}>
            <Ionicons name="close" size={28} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: colors.text }]}>Notifications</Text>
          <View style={{ width: 28 }} />
        </View>
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 80 }} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={28} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Notifications</Text>
        {saving ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <View style={{ width: 28 }} />
        )}
      </View>

      <ScrollView style={styles.content}>
        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Lead alerts</Text>

        <View style={[styles.settingRow, { backgroundColor: colors.surface }]}>
          <View style={styles.settingInfo}>
            <View style={[styles.iconBox, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons name="mail" size={20} color={colors.primary} />
            </View>
            <View style={styles.settingText}>
              <Text style={[styles.settingTitle, { color: colors.text }]}>New lead emails</Text>
              <Text style={[styles.settingDesc, { color: colors.textMuted }]}>
                When a visitor fills one of your funnels or cards, we email this workspace's owner
                address. Switch it off and the lead still lands in the Leads screen — you just do
                not get the mail.
              </Text>
            </View>
          </View>
          <Switch
            value={leadAlertsOn}
            onValueChange={handleToggle}
            disabled={saving}
            trackColor={{ false: '#444', true: colors.primary + '80' }}
            thumbColor={leadAlertsOn ? colors.primary : '#888'}
          />
        </View>

        <Text style={[styles.footer, { color: colors.textMuted }]}>
          The notification goes to your account email. Sender name, branding and the exact mail your
          workspace sends are managed from the web console.
        </Text>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  title: { fontSize: 20, fontWeight: '700' },
  content: { paddingHorizontal: 20 },
  sectionTitle: { fontSize: 13, marginBottom: 16 },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 12,
    marginBottom: 10,
  },
  settingInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  settingText: { marginLeft: 12, flex: 1 },
  settingTitle: { fontSize: 15, fontWeight: '600' },
  settingDesc: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  footer: { fontSize: 12, lineHeight: 17, marginTop: 12 },
});

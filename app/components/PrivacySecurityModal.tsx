import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import { useAuth } from '../../lib/AuthContext';
import * as http from '../../lib/http';

interface Props {
  onClose: () => void;
  /** Called AFTER the account is closed and the local session is gone. */
  onClosed: () => void;
}

/**
 * The legal documents every store listing points at, linked from inside the app.
 *
 * The app creates accounts and asks for the camera, the contact book, the location and NFC, so
 * both stores require the customer to be able to READ the privacy policy and the terms from the
 * app itself — Google Play rejects an app whose privacy policy is only reachable from the store
 * listing, and Apple 5.1.1 requires the same link wherever the app collects personal data. The
 * three pages are served by the marketing site (live: 200), so this list is the whole wiring; the
 * rows are ordinary links, not a second copy of the text.
 */
const LEGAL_LINKS: { key: string; label: string; url: string }[] = [
  { key: 'privacy', label: 'Privacy Policy', url: 'https://funnelswift.net/privacy' },
  { key: 'terms', label: 'Terms of Service', url: 'https://funnelswift.net/terms' },
  { key: 'cookies', label: 'Cookie Policy', url: 'https://funnelswift.net/cookies' },
];

/**
 * The exit door (2026-12-03).
 *
 * This menu item used to be a one-line Alert: "contact support for account deletion or data export".
 * The app creates accounts, and Apple's guideline 5.1.1(v) requires an app that offers account
 * creation to let the customer delete the account IN the app — a support email is not that. The
 * server route has existed since FunnelSwift migration 132 (`POST /auth/close-account`): it records
 * `closed_at`, retires every session and API key for the workspace, refuses sign-in by name and
 * hands the data to the 30-day erasure timer. This screen is its honest UI, and it keeps the
 * customer's password requirement: the bearer proves the session, the password proves the person.
 *
 * The data copy is NOT a second implementation: `GET /account/export` is served by the web console
 * (funnelswift.net -> Profile), so the sentence points there instead of pretending the phone can
 * save a JSON file it has no share target for.
 */
export default function PrivacySecurityModal({ onClose, onClosed }: Props) {
  const { colors } = useTheme();
  const { signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = !busy && password.length > 0 && confirm.trim().length > 0;

  async function handleClose() {
    setError(null);
    if (!/^close$/i.test(confirm.trim())) {
      setError('Type CLOSE in the box to confirm. Nothing has been changed.');
      return;
    }
    setBusy(true);
    try {
      const res = await http.closeAccount(password, confirm.trim());
      if (res.status === 200 && res.body && (res.body as any).status === 'account_closed') {
        await signOut();
        Alert.alert(
          'Account closed',
          'This account is closed and you have been signed out. FunnelSwift keeps the workspace record for 30 days, then erases the data. Signing in again is refused.',
          [{ text: 'OK', onPress: onClosed }],
        );
        return;
      }
      // A wrong password is a 401 on this route by design; it is NOT a dead session, and the
      // customer stays signed in to try again (that is why this call does not go through the
      // shared helper, which would have dropped the token on the same status).
      if (res.status === 401) {
        setError('Your password is incorrect. Nothing has been changed.');
      } else {
        setError(res.error || 'The account could not be closed. Nothing has been changed.');
      }
    } catch (e: any) {
      setError(e?.message || 'The account could not be closed. Nothing has been changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={28} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Privacy & Security</Text>
        <View style={{ width: 28 }} />
      </View>

      <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Your data</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Text style={[styles.body, { color: colors.text }]}>
            This app signs you in with a session token kept in the phone's secure storage. Your leads,
            tags, cards and campaign history live in your FunnelSwift workspace, and every request
            travels encrypted.
          </Text>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Download a copy</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Text style={[styles.body, { color: colors.text }]}>
            Your whole workspace can be downloaded as a JSON file from the web console: sign in at
            funnelswift.net, open Profile, and press Download my data.
          </Text>
          <TouchableOpacity
            style={[styles.secondaryBtn, { borderColor: colors.primary }]}
            onPress={() => Linking.openURL('https://funnelswift.net/login')}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>Open the web console</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Legal</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Text style={[styles.body, { color: colors.text }]}>
            The documents that govern this app and your workspace, readable here at any time.
          </Text>
          {LEGAL_LINKS.map(link => (
            <TouchableOpacity
              key={link.key}
              testID={'legal-' + link.key}
              accessibilityRole="link"
              accessibilityLabel={link.label}
              style={[styles.legalRow, { borderTopColor: colors.border }]}
              onPress={() => Linking.openURL(link.url)}
            >
              <Text style={[styles.legalRowText, { color: colors.primary }]}>{link.label}</Text>
              <Ionicons name="open-outline" size={16} color={colors.primary} />
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.sectionTitle, { color: colors.error }]}>Close your account</Text>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.error + '55', borderWidth: 1 }]}>
          <Text style={[styles.body, { color: colors.text }]}>
            Closing ends your access now: every session and API key for this workspace is retired and
            signing in is refused by name. FunnelSwift keeps the workspace record for 30 days so the
            decision can be reversed by support, then erases the data. This cannot be undone from the
            app.
          </Text>

          <Text style={[styles.label, { color: colors.textMuted }]}>Your password</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
            value={password}
            onChangeText={setPassword}
            placeholder="The password you sign in with"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy}
          />

          <Text style={[styles.label, { color: colors.textMuted }]}>Type CLOSE to confirm</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
            value={confirm}
            onChangeText={setConfirm}
            placeholder="CLOSE"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy}
          />

          {error ? (
            <Text style={[styles.error, { color: colors.error }]}>{error}</Text>
          ) : null}

          <TouchableOpacity
            style={[styles.dangerBtn, { backgroundColor: colors.error, opacity: canSubmit ? 1 : 0.5 }]}
            onPress={handleClose}
            disabled={!canSubmit}
            accessibilityRole="button"
            accessibilityLabel="Close my account"
          >
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.dangerBtnText}>Close my account</Text>
            )}
          </TouchableOpacity>
        </View>

        <Text style={[styles.footer, { color: colors.textMuted }]}>
          Questions before you close? The team answers at support@funnelswift.net.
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
  sectionTitle: { fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.4 },
  card: { padding: 14, borderRadius: 12, marginBottom: 10 },
  body: { fontSize: 14, lineHeight: 20 },
  legalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, paddingVertical: 12 },
  legalRowText: { fontSize: 15, fontWeight: '600' },
  label: { fontSize: 12, marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  error: { fontSize: 13, marginTop: 12, lineHeight: 18 },
  secondaryBtn: { marginTop: 12, borderWidth: 1, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  secondaryBtnText: { fontSize: 14, fontWeight: '600' },
  dangerBtn: { marginTop: 16, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  dangerBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  footer: { fontSize: 12, lineHeight: 17, marginTop: 14 },
});

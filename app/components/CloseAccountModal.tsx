import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../lib/AuthContext';
import * as http from '../../lib/http';
import { makeStyles, useTheme } from '../../lib/theme';
import { Icon } from './Icon';
import { Button, ScreenTitle } from './ui';

/**
 * Closing an account from inside the app. Apple (guideline 5.1.1(v)) requires this in any app that
 * creates accounts, so it stays, inside Account, now that Privacy & Security is gone.
 */
export default function CloseAccountModal({ onClose }: { onClose: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!/^close$/i.test(confirm.trim())) return setError('Type CLOSE in the box to confirm. Nothing has been changed.');
    setError('');
    setBusy(true);
    try {
      const res = await http.closeAccount(password, confirm.trim());
      if (res.status === 200 && res.body?.status === 'account_closed') {
        onClose();
        await signOut();
        Alert.alert('Account closed', 'You have been signed out. FunnelSwift keeps the workspace record for 30 days, then erases the data.');
        return;
      }
      // 401 here means a wrong password, not a dead session, so the user stays signed in.
      setError(res.status === 401 ? 'Your password is incorrect. Nothing has been changed.' : res.error || 'The account could not be closed. Nothing has been changed.');
    } catch (e: any) {
      setError(e?.message || 'The account could not be closed. Nothing has been changed.');
    }
    setBusy(false);
  }

  const input = { style: s.input, placeholderTextColor: c.t3, autoCorrect: false, editable: !busy } as const;
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close" style={s.x}><Icon name="close" size={28} color={c.t1} /></Pressable>
        <ScreenTitle title="Close your account" />
        <Text style={s.body}>
          This ends your access now: every session and API key for this workspace stops working and signing in is refused.
          FunnelSwift keeps the workspace record for 30 days so support can reverse it, then erases the data. You can't undo this from the app.
        </Text>
        <Text style={s.label}>Your password</Text>
        <TextInput {...input} value={password} onChangeText={setPassword} placeholder="The password you sign in with" secureTextEntry autoCapitalize="none" accessibilityLabel="Your password" />
        <Text style={s.label}>Type CLOSE to confirm</Text>
        <TextInput {...input} value={confirm} onChangeText={setConfirm} placeholder="CLOSE" autoCapitalize="characters" accessibilityLabel="Type CLOSE to confirm" />
        {error ? <Text style={s.error}>{error}</Text> : null}
        <Button kind="danger" label="Close my account" onPress={submit} busy={busy} disabled={!password || !confirm.trim()} style={s.btn} />
        <Text style={s.foot}>Questions first? Write to support@funnelswift.net.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles(c => ({
  screen: { flex: 1, backgroundColor: c.bg },
  content: { paddingHorizontal: 20, paddingTop: 56, paddingBottom: 40 },
  x: { alignSelf: 'flex-start', marginBottom: 8 },
  body: { fontSize: 14, lineHeight: 21, color: c.t2, marginTop: 12 },
  label: { fontSize: 13, fontWeight: '600', color: c.t2, marginTop: 18, marginBottom: 6 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, borderColor: c.line, backgroundColor: c.s1, color: c.t1, paddingHorizontal: 12, fontSize: 15 },
  error: { fontSize: 14, lineHeight: 19, color: c.danger, marginTop: 14 },
  btn: { marginTop: 22 },
  foot: { fontSize: 13, color: c.t2, marginTop: 16, textAlign: 'center' },
}));

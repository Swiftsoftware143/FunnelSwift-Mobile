import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/AuthContext';
import { useTheme } from '../../lib/ThemeContext';
import { HAIRLINE } from '../../lib/theme';
import * as http from '../../lib/http';

type Screen = 'login' | 'register' | 'forgot' | 'reset' | 'choosepw';

export default function LoginScreen({ navigation }: any) {
  const [screen, setScreen] = useState<Screen>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regTenant, setRegTenant] = useState('');
  // Signup aftercare: the session signup returned is held HERE (never in SecureStore) because it
  // authenticates POST /auth/initial-password while the customer chooses their first password.
  const [signupToken, setSignupToken] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  // `withheld` = the sender refused the address on purpose (it cannot receive mail); otherwise the
  // mail was attempted and failed. The two sentences must not be the same — one is not an outage.
  const [signupWithheld, setSignupWithheld] = useState(false);
  const [initialPw, setInitialPw] = useState('');
  const [savingInitial, setSavingInitial] = useState(false);

  const { signIn, savedAccounts, switchAccount, removeSavedAccount, signOut, adoptSession, sessionExpired } = useAuth();
  const { colors } = useTheme();

  async function handleLogin() {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter both email and password');
      return;
    }

    setLoading(true);
    const { error } = await signIn(email, password);
    setLoading(false);

    if (error) {
      Alert.alert('Login Failed', error.message || 'Check your credentials');
    } else {
      navigation.replace('Main');
    }
  }

  async function handleSwitchAccount(accEmail: string) {
    setLoading(true);
    const { error } = await switchAccount(accEmail);
    setLoading(false);
    setShowAccounts(false);
    if (error) {
      Alert.alert(
        'Could not switch',
        error.status === 401 ? 'That login has expired. Sign in with the password.' : 'Check your signal, then try again.',
      );
      return;
    }
    navigation.replace('Main');
  }

  async function handleRemoveAccount(accEmail: string) {
    Alert.alert('Remove Account', `Remove saved login for ${accEmail}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeSavedAccount(accEmail) },
    ]);
  }

  async function handleForgotPassword() {
    if (!email) {
      Alert.alert('Error', 'Enter your email address');
      return;
    }
    setLoading(true);
    try {
      const result = await http.forgotPassword(email);
      Alert.alert('Reset Sent', result.message || 'Check your email for reset instructions.');
      setScreen('login');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to send reset email');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister() {
    if (!regName || !regEmail) {
      Alert.alert('Error', 'Name and email are required');
      return;
    }

    setLoading(true);
    try {
      // No password is collected: the server mints one and emails it (David's signup model).
      const result = await http.register(regEmail, regName, regTenant);

      // The account is real either way. What differs is whether the customer has a password they
      // can read: `credentials_emailed === false` means no mail left, and this screen used to sign
      // them in anyway — so a customer who signed out (or opened the app on a second device) had no
      // password to sign back in with and no idea one had been minted. Say the truth, and when no
      // mail went, let them choose the password they will use (the same recovery the web page has).
      if (result?.credentials_emailed === false) {
        setSignupToken(result.token);
        setSignupEmail(regEmail);
        setSignupWithheld(!!result?.withheld);
        setInitialPw('');
        setScreen('choosepw');
        return;
      }

      await adoptSession(result.user, result.token);
      Alert.alert(
        'Account created',
        `We emailed your login details to ${regEmail}. Use that password to sign in on another device — you can change it any time in Profile → Account Settings.`,
        [
          {
            text: 'Continue',
            onPress: () => navigation.replace('Main'),
          },
        ],
      );
    } catch (err: any) {
      Alert.alert('Registration Failed', err.message || 'Could not create account');
    } finally {
      setLoading(false);
    }
  }

  // The mail-independent half of "we could not send your login details": signup already returned
  // a session, so the customer chooses the first password they will ever know instead of waiting
  // for a message that is not coming. Proven live 2026-12-02: signup -> credentials_emailed=false,
  // /auth/initial-password -> 200, /auth/login with that password -> 200, wrong password -> 401.
  async function handleSaveInitialPassword() {
    const pw = initialPw;
    if (pw.length < 8) {
      Alert.alert('Password too short', 'Use at least 8 characters.');
      return;
    }
    if (!signupToken) {
      Alert.alert('Session expired', 'Please sign in, or use "Forgot Password?" to set a password.');
      setScreen('login');
      return;
    }
    setSavingInitial(true);
    try {
      await http.setInitialPassword(signupToken, pw);
      // The fresh token is deliberately not stored: the customer now knows their password and
      // signs in with it, which confirms the address exactly like the web signup does.
      setEmail(signupEmail);
      setSignupToken('');
      setInitialPw('');
      Alert.alert('Password saved', 'Sign in with the password you just chose.', [
        { text: 'OK', onPress: () => setScreen('login') },
      ]);
    } catch (err: any) {
      Alert.alert('Could not save the password', err.message || 'Try again, or use "Forgot Password?".');
    } finally {
      setSavingInitial(false);
    }
  }

  async function handleResetPassword() {
    if (!resetToken || !newPassword) {
      Alert.alert('Error', 'Enter both the reset token and new password');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return;
    }
    setLoading(true);
    try {
      const result = await http.resetPassword(resetToken, newPassword);
      Alert.alert('Success', result.message || 'Password has been reset. Sign in.');
      setScreen('login');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  }

  if (screen === 'choosepw') {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('login')}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>

          <Text style={[styles.title, { color: colors.text }]}>Choose your password</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted, marginBottom: 32 }]}>
            {signupWithheld
              ? `Your account for ${signupEmail} is created. That address cannot receive mail, so there is no password waiting in an inbox — choose the one you will sign in with.`
              : `Your account for ${signupEmail} is created, but we could not email your login details. Choose the password you will sign in with.`}
          </Text>

          <TextInput
            style={[styles.input, {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
            }]}
            placeholder="Password (at least 8 characters)"
            placeholderTextColor={colors.textMuted}
            value={initialPw}
            onChangeText={setInitialPw}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
          />

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary }]}
            onPress={handleSaveInitialPassword}
            disabled={savingInitial}
          >
            {savingInitial ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Save password</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.linkRow} onPress={() => setScreen('login')}>
            <Text style={[styles.linkText, { color: colors.link }]}>
              I already have a password — sign in
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  if (screen === 'register') {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('login')}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>

          <Text style={[styles.title, { color: colors.text }]}>Create Account</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted, marginBottom: 32 }]}>
            You'll get a FunnelSwift account that works on both mobile and web. We'll email your
            login details, and you can change your password any time in your profile.
          </Text>

          <TextInput
            style={[styles.input, {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
            }]}
            placeholder="Full Name"
            placeholderTextColor={colors.textMuted}
            value={regName}
            onChangeText={setRegName}
            autoCapitalize="words"
          />

          <TextInput
            style={[styles.input, {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
            }]}
            placeholder="Email"
            placeholderTextColor={colors.textMuted}
            value={regEmail}
            onChangeText={setRegEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />

          <TextInput
            style={[styles.input, {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
            }]}
            placeholder="Business Name (optional)"
            placeholderTextColor={colors.textMuted}
            value={regTenant}
            onChangeText={setRegTenant}
            autoCapitalize="words"
          />

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary }]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Create Account</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  if (screen === 'forgot') {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('login')}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>

        <Text style={[styles.title, { color: colors.text }]}>Reset Password</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted, marginBottom: 32 }]}>
          Enter your email and we'll send you a reset link
        </Text>

        <TextInput
          style={[styles.input, {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            color: colors.text,
          }]}
          placeholder="Email"
          placeholderTextColor={colors.textMuted}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={handleForgotPassword}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Send Reset Link</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.linkRow} onPress={() => setScreen('reset')}>
          <Text style={[styles.linkText, { color: colors.link }]}>
            Already have a reset token? Enter it here
          </Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    );
  }

  if (screen === 'reset') {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('login')}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>

        <Text style={[styles.title, { color: colors.text }]}>New Password</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted, marginBottom: 32 }]}>
          Enter the reset token from your email and a new password
        </Text>

        <TextInput
          style={[styles.input, {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            color: colors.text,
          }]}
          placeholder="Reset Token"
          placeholderTextColor={colors.textMuted}
          value={resetToken}
          onChangeText={setResetToken}
          autoCapitalize="none"
        />

        <TextInput
          style={[styles.input, {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            color: colors.text,
          }]}
          placeholder="New Password"
          placeholderTextColor={colors.textMuted}
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry={!showPassword}
        />

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={handleResetPassword}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Reset Password</Text>
          )}
        </TouchableOpacity>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.logoContainer}>
          <Text style={[styles.logoText, { color: colors.link }]}>FunnelSwift</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>Capture Leads Anywhere</Text>
        </View>

        <View style={styles.formContainer}>
          {/* A 401 mid-session is why the customer is back here. Saying so turns "the app logged
              me out for no reason" into "sign in again". Cleared by a successful sign-in. */}
          {sessionExpired && (
            <View style={[styles.expiredBanner, { borderColor: colors.warning, backgroundColor: colors.surface }]}>
              <Ionicons name="time-outline" size={18} color={colors.warning} />
              <Text style={[styles.expiredText, { color: colors.text }]}>
                Your session expired. Sign in again to keep capturing leads.
              </Text>
            </View>
          )}

          <TextInput
            style={[styles.input, {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
            }]}
            placeholder="Email"
            placeholderTextColor={colors.textMuted}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />

          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.input, styles.passwordInput, {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              }]}
              placeholder="Password"
              placeholderTextColor={colors.textMuted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
            />
            <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn}>
              <Ionicons
                name={showPassword ? 'eye-off' : 'eye'}
                size={20}
                color={colors.textMuted}
              />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary }]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Sign In</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.linkRow} onPress={() => setScreen('forgot')}>
            <Text style={[styles.linkText, { color: colors.link }]}>Forgot Password?</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.linkRow} onPress={() => setScreen('register')}>
            <Text style={[styles.linkText, { color: colors.link }]}>Create Account</Text>
          </TouchableOpacity>

          {/* Saved Accounts Switcher */}
          {savedAccounts.length > 0 && (
            <View style={styles.savedAccountsSection}>
              <TouchableOpacity
                style={styles.switcherToggle}
                onPress={() => setShowAccounts(!showAccounts)}
              >
                <Ionicons name="swap-horizontal" size={18} color={colors.link} />
                <Text style={[styles.switcherText, { color: colors.link }]}>
                  Switch Account ({savedAccounts.length})
                </Text>
                <Ionicons
                  name={showAccounts ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.textMuted}
                />
              </TouchableOpacity>

              {showAccounts && (
                <View style={[styles.accountsList, { backgroundColor: colors.surface }]}>
                  {savedAccounts.map(acc => (
                    <View key={acc.email} style={styles.accountRow}>
                      <TouchableOpacity
                        style={styles.accountInfo}
                        onPress={() => handleSwitchAccount(acc.email)}
                      >
                        <Ionicons name="person-circle" size={32} color={colors.link} />
                        <View style={styles.accountDetails}>
                          <Text style={[styles.accountName, { color: colors.text }]}>
                            {acc.name}
                          </Text>
                          <Text style={[styles.accountEmail, { color: colors.textMuted }]}>
                            {acc.email}
                          </Text>
                        </View>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleRemoveAccount(acc.email)}>
                        <Ionicons name="close-circle" size={20} color={colors.error} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  backBtn: { position: 'absolute', top: 60, left: 20, zIndex: 10, padding: 8 },
  logoContainer: { alignItems: 'center', marginBottom: 48 },
  logoText: { fontSize: 36, fontWeight: 'bold' },
  subtitle: { fontSize: 16, marginTop: 8 },
  title: { fontSize: 28, fontWeight: 'bold', marginBottom: 8 },
  formContainer: { width: '100%' },
  expiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    marginBottom: 16,
    borderRadius: 8,
    borderWidth: 1,
  },
  expiredText: { flex: 1, fontSize: 13, lineHeight: 18 },
  input: {
    height: 50,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    marginBottom: 16,
    fontSize: 16,
  },
  passwordRow: { flexDirection: 'row', alignItems: 'center', position: 'relative' },
  passwordInput: { flex: 1, marginBottom: 0 },
  eyeBtn: { position: 'absolute', right: 14, padding: 8, zIndex: 2 },
  button: {
    height: 50,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  linkRow: { marginTop: 20, alignItems: 'center' },
  linkText: { fontSize: 14, fontWeight: '500' },
  savedAccountsSection: { marginTop: 32 },
  switcherToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10,
  },
  switcherText: { fontSize: 14, fontWeight: '500' },
  accountsList: { borderRadius: 10, overflow: 'hidden', marginTop: 8 },
  accountRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: HAIRLINE,
  },
  accountInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountDetails: { flex: 1 },
  accountName: { fontSize: 14, fontWeight: '600' },
  accountEmail: { fontSize: 12, marginTop: 1 },
});

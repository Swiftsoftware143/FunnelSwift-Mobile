import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import * as http from './http';
import * as SecureStore from 'expo-secure-store';
import { onSessionExpired, resetSessionExpiry } from './session';
import { resetCaptureStageCache } from './captureStage';
import { forgetUser, readUser, saveUser } from './savedUser';

type SavedAccount = {
  email: string;
  name: string;
  token: string;
  tenant_id: string;
};

type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  tenant_id: string;
  is_admin?: boolean;
};

const isAdmin = (u: User) => u.role === 'admin' || u.is_admin === true;

type AuthContextType = {
  user: User | null;
  loading: boolean;
  savedAccounts: SavedAccount[];
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  /** Take the session and user a signup door returned — so the app knows WHO is signed in. */
  adoptSession: (userData: User, token: string) => Promise<void>;
  signOut: () => Promise<void>;
  switchAccount: (email: string) => Promise<{ error: any }>;
  removeSavedAccount: (email: string) => Promise<void>;
  isSuperAdmin: boolean;
  /** True after a 401 killed the session — the login screen says so instead of pretending. */
  sessionExpired: boolean;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const SAVED_ACCOUNTS_KEY = 'funnelswift_saved_accounts';

function getSavedAccounts(): SavedAccount[] {
  // This will only work during runtime — we load from SecureStore in useEffect
  return [];
}

async function loadSavedAccounts(): Promise<SavedAccount[]> {
  try {
    const raw = await SecureStore.getItemAsync(SAVED_ACCOUNTS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

async function storeSavedAccounts(accounts: SavedAccount[]) {
  await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  // The listener below is registered once, so it reads the signed-in address from a ref rather than
  // from a stale closure.
  const currentEmail = useRef<string | null>(null);
  useEffect(() => {
    currentEmail.current = user?.email ?? null;
  }, [user]);

  useEffect(() => {
    (async () => {
      try {
        // Load saved accounts
        const accounts = await loadSavedAccounts();
        setSavedAccounts(accounts);

        // Restore the session. Only the server refusing it (a 401) ends it: `request` has then already
        // removed the token and the listener below explains it on the login screen. A weak signal,
        // a timeout or a server fault must never sign anyone out.
        const token = await http.getToken();
        if (!token) return;
        const matching = accounts.find(a => a.token === token);
        const known = await readUser(token);
        if (known) {
          // Open straight away, then refresh the details behind the scenes.
          currentEmail.current = known.email;
          setUser(known);
          setIsSuperAdmin(isAdmin(known));
          setLoading(false);
        }
        try {
          const me = await http.getMe();
          // The user may have signed out or switched account while this was on its way.
          if ((await http.getToken()) !== token) return;
          const fresh: User = { ...me, name: me.name || matching?.name || me.email };
          setUser(fresh);
          setIsSuperAdmin(isAdmin(fresh));
          await saveUser(token, fresh);
        } catch {
          if (known || !matching || (await http.getToken()) !== token) return;
          // First start after this update with no signal: the saved login says enough to open the app.
          setUser({ id: '', email: matching.email, name: matching.name, role: '', tenant_id: matching.tenant_id });
        }
      } catch {
        /* nothing readable on this phone: the login screen is the way in */
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // A 401 mid-session used to leave this provider holding a user whose token no longer exists:
  // every screen stayed mounted and silently failed. Clearing `user` here sends the app back to the
  // login screen (App watches it) where it can say why, instead of showing an empty, dead console.
  useEffect(() => {
    return onSessionExpired(() => {
      setUser(null);
      setIsSuperAdmin(false);
      setSessionExpired(true);
      void forgetUser();
      // The saved copy of this session is dead too. Drop it so "Switch Account" cannot offer a login
      // that is guaranteed to fail; the password is still the way back in.
      const email = currentEmail.current;
      if (email) {
        setSavedAccounts(prev => {
          const next = prev.filter(a => a.email !== email);
          if (next.length !== prev.length) void storeSavedAccounts(next);
          return next;
        });
      }
    });
  }, []);

  async function signIn(email: string, password: string) {
    try {
      const result = await http.login(email, password);
      await http.setToken(result.token);
      // A different workspace has a different pipeline — never reuse the previous one's stage.
      resetCaptureStageCache();

      const userData: User = result.user;
      setUser(userData);
      setIsSuperAdmin(isAdmin(userData));
      void saveUser(result.token, userData);
      setSessionExpired(false);
      resetSessionExpiry();

      // Add to saved accounts
      const updated = [
        ...savedAccounts.filter(a => a.email !== email),
        { email, name: userData.name || email, token: result.token, tenant_id: userData.tenant_id },
      ];
      setSavedAccounts(updated);
      await storeSavedAccounts(updated);

      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  }

  /**
   * Adopt a session minted by signup (no password is known yet, so `signIn` cannot be used).
   *
   * The old register flow stored the token and jumped to Main without telling AuthContext anything,
   * so every screen that asks `user` rendered signed-out copy — the home screen greeted a brand-new
   * customer as "Hello, User!" until the app was restarted and the token was re-read.
   */
  async function adoptSession(userData: User, token: string) {
    await http.setToken(token);
    resetCaptureStageCache();
    setUser(userData);
    setIsSuperAdmin(isAdmin(userData));
    void saveUser(token, userData);
    setSessionExpired(false);
    resetSessionExpiry();
    const updated = [
      ...savedAccounts.filter(a => a.email !== userData.email),
      {
        email: userData.email,
        name: userData.name || userData.email,
        token,
        tenant_id: userData.tenant_id,
      },
    ];
    setSavedAccounts(updated);
    await storeSavedAccounts(updated);
  }

  async function signOut() {
    await http.removeToken();
    await forgetUser();
    resetCaptureStageCache();
    setUser(null);
    setIsSuperAdmin(false);
    // A deliberate sign-out is not an expiry: the login screen must not explain it as one.
    setSessionExpired(false);
    // Keep saved accounts on sign out
  }

  async function switchAccount(email: string) {
    const account = savedAccounts.find(a => a.email === email);
    if (!account) return { error: new Error('That saved login is no longer on this phone.') };

    // Set this account's token as active
    await http.setToken(account.token);
    resetCaptureStageCache();

    try {
      const me: User = await http.getMe();
      const fresh = { ...me, name: me.name || account.name || me.email };
      setUser(fresh);
      setIsSuperAdmin(isAdmin(fresh));
      setSessionExpired(false);
      resetSessionExpiry();
      await saveUser(account.token, fresh);
      return { error: null };
    } catch (error: any) {
      await http.removeToken();
      // Only a refused login is dropped. With no signal it stays in the list to try again.
      if (error?.status === 401) await removeSavedAccount(email);
      return { error };
    }
  }

  async function removeSavedAccount(email: string) {
    const updated = savedAccounts.filter(a => a.email !== email);
    setSavedAccounts(updated);
    await storeSavedAccounts(updated);

    // If we removed the current account, sign out
    if (user?.email === email) {
      await http.removeToken();
      setUser(null);
      setIsSuperAdmin(false);
    }
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, savedAccounts, signIn, adoptSession, signOut, switchAccount, removeSavedAccount, isSuperAdmin, sessionExpired }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

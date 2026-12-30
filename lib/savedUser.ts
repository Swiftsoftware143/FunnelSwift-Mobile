/**
 * Who is signed in, kept beside the session so the app can open without waiting for the server,
 * or with no signal at all. It counts only for the exact token it was saved with.
 */
import * as SecureStore from 'expo-secure-store';

const KEY = 'funnelswift_current_user';

export type StoredUser = { id: string; email: string; name: string; role: string; tenant_id: string; is_admin?: boolean };

export async function saveUser(token: string, u: StoredUser): Promise<void> {
  const user = { id: u.id, email: u.email, name: u.name, role: u.role, tenant_id: u.tenant_id, is_admin: u.is_admin };
  try { await SecureStore.setItemAsync(KEY, JSON.stringify({ token, user })); } catch { /* the next start asks the server */ }
}

export async function readUser(token: string): Promise<StoredUser | null> {
  try {
    const v = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? 'null');
    return v?.token === token && v.user?.email ? v.user : null;
  } catch { return null; }
}

export async function forgetUser(): Promise<void> {
  try { await SecureStore.deleteItemAsync(KEY); } catch { /* it no longer matches any session */ }
}

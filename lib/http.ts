import * as SecureStore from 'expo-secure-store';
import * as ImageManipulator from 'expo-image-manipulator';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Import legacy for fallback (SDK 57 moved to legacy)
import { readAsStringAsync as legacyReadAsString } from 'expo-file-system/legacy';
import { notifySessionExpired } from './session';
import { isPlanRefusal } from './captureQueue';

export async function compressAndEncode(uri: string): Promise<string> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 2000 } }],
      { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    if (result.base64) {
      return result.base64;
    }
  } catch {
    // ignore manipulator error
  }
  // Fallback: read raw file as base64
  try {
    return await legacyReadAsString(uri, { encoding: 'base64' });
  } catch {
    return '';
  }
}

const API_BASE = 'https://funnelswift.net/api/v1';
const TOKEN_KEY = 'funnelswift_auth_token';

export async function getToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function setToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function removeToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export type RequestOptions = RequestInit & {
  /**
   * Do NOT attach the stored session token. Every anonymous door (`/auth/login`, `/auth/signup`,
   * forgot/reset password) must set this: the server scopes a request by whatever bearer it
   * carries, so a stale saved token makes `/auth/login` run in an empty tenant scope and answer
   * 401 even for the right password (measured 2026-12-16 — David locked out of the phone app).
   */
  skipAuth?: boolean;
};

export type ServerRefusal = { message: string; retryAfterSeconds: number | null };

/**
 * Read the server's own refusal sentence (string fields only — `error` may be a boolean on some
 * fleet apps) and the pause it names. A 429 carries `retry_after_seconds` in the body AND a
 * `Retry-After` header; both reach the screen so the customer knows how long the wait is.
 */
async function readRefusal(response: Response, fallback: string): Promise<ServerRefusal> {
  let message = fallback;
  let retryAfterSeconds: number | null = null;
  try {
    const body: any = await response.json();
    if (body) {
      const sentence =
        (typeof body.error === 'string' && body.error.trim()) ||
        (typeof body.message === 'string' && body.message.trim()) ||
        '';
      if (sentence) message = sentence;
      const n = Number(body.retry_after_seconds);
      if (Number.isFinite(n) && n > 0) retryAfterSeconds = n;
    }
  } catch {}
  if (retryAfterSeconds === null) {
    const h = Number(response.headers?.get?.('Retry-After'));
    if (Number.isFinite(h) && h > 0) retryAfterSeconds = h;
  }
  if (response.status === 429 && retryAfterSeconds !== null && !/minute|retry|try again/i.test(message)) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    message = `${message} Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
  }
  return { message, retryAfterSeconds };
}

export async function request<T = any>(
  endpoint: string,
  options: RequestOptions = {},
): Promise<T> {
  const { skipAuth, ...init } = options;
  const explicitHeaders = (init.headers as Record<string, string>) || {};
  const hasExplicitAuth = Object.keys(explicitHeaders).some((k) => k.toLowerCase() === 'authorization');
  // A public door never rides on a stored session. Suppressed here, not by the caller, so no
  // anonymous call can ever forget it.
  const token = skipAuth ? null : await getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  // An explicit Authorization wins over the stored session. `setInitialPassword` authenticates with
  // the signup token it was handed — a stale stored session must never silently replace it and run
  // the call as a different account.
  Object.assign(headers, explicitHeaders);
  // Only a request that actually CARRIED the stored session can prove that session died.
  const carriedStoredSession = !!token && !hasExplicitAuth;

  // 30s timeout to prevent hung connections
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.status === 401) {
      const refusal = await readRefusal(response, 'Unauthorized');
      // A 401 at the sign-in door (or on a call that sent its own explicit bearer) is the server
      // refusing that call. It must not drop a good stored session or announce an expiry.
      if (carriedStoredSession) {
        await removeToken();
        notifySessionExpired();
      }
      throw new ApiError(refusal.message, 401, refusal.retryAfterSeconds);
    }

    if (!response.ok) {
      const refusal = await readRefusal(response, `Request failed (${response.status})`);
      throw new ApiError(refusal.message, response.status, refusal.retryAfterSeconds);
    }

    if (response.status === 204) return {} as T;

    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export class ApiError extends Error {
  status: number;
  /** A 429's pause in seconds, when the server named one. */
  retryAfterSeconds?: number;
  constructor(message: string, status: number, retryAfterSeconds?: number | null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    if (retryAfterSeconds) this.retryAfterSeconds = retryAfterSeconds;
  }
}

// Auth
export function login(email: string, password: string) {
  return request<{ token: string; user: any }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    skipAuth: true,
  });
}

// David's signup model (2026-09-29): the customer gives NAME + EMAIL. The system generates the
// first password and emails it, and the user sets their own later. This used to post to
// `/auth/register`, which demands a password of at least 6 characters — so the mobile app was the
// only door in the product that asked a new customer to invent one. `/auth/signup` is the door that
// implements the model (it mints and mails the password) and returns the same `{ token, user }`
// shape this client reads, so nothing downstream changes. `tenantName` is optional; the server
// falls back to "<name>'s Workspace".
export function register(email: string, name: string, tenantName?: string) {
  // The response says what became of the login mail: `credentials_emailed === false` means the
  // account exists and NO password reached an inbox (a send failure, or a reserved probe address
  // the sender withholds), and `withheld` distinguishes the deliberate non-send from an outage.
  // The screen must act on those two fields — a customer signed in on a password they have never
  // seen is locked out the moment they sign out. Measured live 2026-12-02 against /auth/signup.
  return request<{
    token: string;
    user: any;
    credentials_emailed?: boolean | null;
    withheld?: boolean;
    plan?: string | null;
    plan_request?: { plan_name?: string } | null;
  }>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email,
      name,
      ...(tenantName && tenantName.trim() ? { tenant_name: tenantName.trim() } : {}),
      source: 'mobile',
    }),
    skipAuth: true,
  });
}

export function getMe() {
  return request<any>('/auth/me');
}

// Forgot / Reset Password
export function forgotPassword(email: string) {
  return request<{ message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
    skipAuth: true,
  });
}

export function resetPassword(token: string, password: string) {
  return request<{ message: string }>('/auth/reset-password', {
    method: 'POST',
    // The API expects `new_password`; sending `password` failed deserialisation with 422,
    // so "reset password" could never succeed from the app.
    body: JSON.stringify({ token, new_password: password }),
    skipAuth: true,
  });
}

/**
 * Set the FIRST password an account will ever know, authenticated by the session signup returned.
 *
 * The signup door mints a password and emails it. When that mail does not leave (a send failure, or
 * an address that cannot receive mail) the account exists with a password nobody has read —
 * `credentials_emailed: false`. `POST /auth/initial-password` is the recovery the web signup page
 * already offers: the signup session proves who is asking, the UPDATE only matches an account whose
 * credentials mail never arrived (`password_undelivered`), and it answers a FRESH token because it
 * moves the account's session line. The mobile app had no such door at all — its signup dropped the
 * customer into the app signed in on a password they had never seen (measured live 2026-12-02).
 *
 * The signup token is passed explicitly rather than read from SecureStore: the signup session is
 * deliberately NOT persisted for a customer who has not yet chosen a password.
 */
export function setInitialPassword(token: string, password: string) {
  return request<{ status: string; token?: string }>('/auth/initial-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ password }),
  });
}

// Tags
export function getTags() {
  return request<any[]>('/tags');
}

export function createTag(data: Record<string, any>) {
  return request<any>('/tags', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deleteTag(id: string) {
  return request<any>(`/tags/${id}`, {
    method: 'DELETE',
  });
}

export function getTagGroups() {
  return request<any[]>('/tag-groups');
}

export function createTagGroup(data: Record<string, any>) {
  return request<any>('/tag-groups', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deleteTagGroup(id: string) {
  return request<any>(`/tag-groups/${id}`, {
    method: 'DELETE',
  });
}

// Leads
export function getLeads(params?: {
  page?: number;
  per_page?: number;
  search?: string;
  stage?: string;
}) {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.per_page) query.set('per_page', String(params.per_page));
  if (params?.search) query.set('search', params.search);
  if (params?.stage) query.set('stage', params.stage);
  const qs = query.toString();
  return request<any>(`/leads${qs ? '?' + qs : ''}`);
}

export function getLead(id: string) {
  return request<any>(`/leads/${id}`);
}

export function createLead(data: Record<string, any>) {
  return request<{ id: string; message: string }>('/leads', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateLead(id: string, data: Record<string, any>) {
  return request<{ message: string }>(`/leads/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteLead(id: string) {
  return request<{ message: string }>(`/leads/${id}`, {
    method: 'DELETE',
  });
}

/**
 * Delete several leads in one call — the workspace-scoped bulk door the console's bulk bar uses.
 *
 * `POST /api/v1/bulk/leads { ids: [...] }` answers `{ deleted, message }`, where `deleted` is the
 * number of rows that actually went (each id is deleted only inside the caller's own tenant). The
 * phone had no caller for that door until the Leads list grew its select mode (lib/bulkSelect.ts),
 * so a rep clearing duplicates or badge-scan junk had to open each lead and delete it alone.
 */
export function bulkDeleteLeads(ids: string[]) {
  return request<{ deleted: number; message?: string }>('/bulk/leads', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

/**
 * THE WORKSPACE'S LEADS AS A FILE — `GET /api/v1/leads/export?format=csv`.
 *
 * Measured live 2026-12-10: a 200 carries `text/csv; charset=utf-8` and the body IS the file (header
 * line `Name,Email,Phone,Company,Source,Stage,Status,Score,Notes,Created`, one line per lead); a
 * workspace whose plan does not include `has_import_export` gets **402** with
 * `{"error": "<a sentence naming the tier that includes it and pointing at Upgrade>", "status": 402}`.
 *
 * `search` is the Leads screen's own search box: the server narrows the FILE the same way it narrows
 * the list (`q=`), so the customer never saves rows they had filtered out (that defect is why the
 * route takes `q` at all).
 *
 * This is NOT `request()`: the body is text, not JSON, and a 402 is a plan answer the screen must
 * render — so the status and the server's sentence come back to the caller instead of being thrown.
 */
export async function exportLeadsCsv(
  search?: string,
): Promise<{ status: number; csv: string | null; error: string | null }> {
  const token = await getToken();
  const headers: Record<string, string> = { Accept: 'text/csv' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const q = (search || '').trim();
  const endpoint = `/leads/export?format=csv${q ? `&q=${encodeURIComponent(q)}` : ''}`;

  // A workspace can hold thousands of leads; the file is built server-side, so give it longer than
  // the interactive 30 s ceiling before calling it a failure.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, { headers, signal: controller.signal });
    if (response.status === 401) {
      await removeToken();
      if (token) notifySessionExpired();
      throw new ApiError('Unauthorized', 401);
    }
    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try {
        const body = await response.json();
        message = body.error || body.message || message;
      } catch {}
      return { status: response.status, csv: null, error: message };
    }
    return { status: response.status, csv: await response.text(), error: null };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The people who can own a lead: GET /api/v1/team/members -> { members, seats, you }.
 * Active logins only, so the picker can never hand a lead to somebody who cannot sign in.
 */
export function getTeamMembers() {
  return request<{ members: any[]; seats?: any; you?: any }>('/team/members');
}

/**
 * Hand a lead to a teammate (or back to nobody) — POST /api/v1/leads/:id/assign.
 * A separate route from the field update: the server checks the person belongs to THIS
 * workspace before it writes, and answers 400 otherwise.
 */
export function assignLead(id: string, userId: string | null) {
  return request<{ message: string; assigned_to: string | null }>(`/leads/${id}/assign`, {
    method: 'POST',
    body: JSON.stringify({ assigned_to: userId }),
  });
}

/**
 * Move a lead through the pipeline — `POST /api/v1/leads/:id/stage` (body `{ stage }`).
 *
 * A SEPARATE route from `PUT /leads/:id`, and the phone must use it. The field update writes the
 * `stage` column and nothing else; the stage route is the one that records the move in
 * `activity_log` (action `stage_change`, the feed the customer dashboard shows) and enqueues the
 * `lead.updated` push to a workspace's connected CoreSwift CRM. Measured against the live API
 * 2026-12-07: `PUT /leads/:id {"stage":"Contacted"}` moved the column and wrote NO activity row,
 * while the stage door wrote exactly one — so a stage moved from the phone was invisible in the
 * workspace's history and never reached CRM. The same route also refuses a stage the column cannot
 * hold with the field named, instead of a raw database error.
 */
export function updateLeadStage(id: string, stage: string) {
  return request<{ message: string; stage?: string }>(`/leads/${id}/stage`, {
    method: 'POST',
    body: JSON.stringify({ stage }),
  });
}

/**
 * Put tags on a lead through the TAG door — `POST /api/v1/leads/:id/tags { tags: [names] }`.
 *
 * This route takes tag NAMES (not ids) and is the one that runs `apply_lead_tags`: the tag RULES,
 * the tag->free-account provisioning, affiliate attribution and the cross-app sync
 * (`src/handlers/lead_handler.rs::assign_lead_tags`). It also refuses a body that names nothing
 * instead of answering "Tags updated" while changing nothing, so a caller always learns the truth.
 *
 * A field update (`PUT /leads/:id`) carries names into the column without running any of that, so
 * anything whose whole point is the tag event — a bulk tag after an event, which is how a rep
 * stamps a whole import — must come through here.
 */
export function addLeadTags(id: string, names: string[]) {
  const tags = (Array.isArray(names) ? names : []).map(n => String(n)).filter(t => t.trim().length > 0);
  return request<{ message: string; tags?: string[]; rules_applied?: number }>(`/leads/${id}/tags`, {
    method: 'POST',
    body: JSON.stringify({ tags }),
  });
}

// OCR — parse business card image (base64)
export function ocrParseCard(imageBase64: string) {
  return request<any>('/ocr/parse-card', {
    method: 'POST',
    body: JSON.stringify({ image_base64: imageBase64 }),
  });
}

// LinkedIn profile lookup
export function linkedinLookup(url: string) {
  return request<any>('/leads/linkedin-lookup', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

// Dashboard
export function getDashboardStats() {
  return request<any>('/dashboard/stats');
}

// How much of the plan this workspace has used, and the ceilings the gates compare against
// (`GET /api/v1/me/usage` -> { cards, leads, tags, forms, domains, team, qr_codes, ocr_scans,
// limits: { …same keys… } }). Read by the Profile screen's usage card; the rule that turns the
// answer into rows lives in lib/usage.ts so it can be exercised outside the app.
export function getUsage() {
  return request<any>('/me/usage');
}

// Profile & Settings
export function updateProfile(data: Record<string, any>) {
  return request<any>('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function changePassword(currentPassword: string, newPassword: string) {
  return request<{ message: string }>('/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
}

// Profile picture — the SAME store the web console writes (FunnelSwift `user_avatars` row, streamed
// back by the public GET /auth/avatar/:user_id). Until now the mobile app had no picture at all: it
// painted the account's initial letter even for a customer whose picture was already on the server,
// so a profile set up on web looked empty here. `avatar_url` arrives on /auth/me as a PATH
// ("/api/v1/auth/avatar/<id>?v=<stamp>"), which is why it is resolved against the origin rather than
// API_BASE (API_BASE already carries /api/v1).
const API_ORIGIN = 'https://funnelswift.net';

export function absoluteMediaUrl(path?: string | null): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`;
}

/**
 * Normalise a picked picture for upload (added 2026-12-10, mobile 1.0.66).
 *
 * The camera/gallery hands us whatever the device produced: a 12-megapixel photo at the picker's
 * quality is routinely several megabytes, and the avatar route caps the body at 2 MB — a larger
 * one is refused at the edge with HTTP 413 before any handler runs (measured live 2026-12-10:
 * a 5.2 MB phone JPEG answered 413; the same photo at 1024 px answered 200 and read back as
 * image/jpeg). So every avatar is re-encoded to a 1024-px JPEG before it is sent: inside the cap,
 * and a HEIC/PNG/WebP pick becomes the JPEG the server's magic-byte sniff accepts.
 * Falls back to the original file if the on-device re-encode fails, rather than doing nothing.
 */
export async function normalizeAvatarImage(uri: string): Promise<string> {
  try {
    const out = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1024 } }],
      { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
    );
    if (out?.uri) return out.uri;
  } catch {
    // fall through to the original file
  }
  return uri;
}

/**
 * Upload the caller's own profile picture.
 *
 * Deliberately NOT routed through `request()`: that helper pins
 * `Content-Type: application/json`, and a multipart body must let fetch set the boundary itself.
 * The backend takes the first multipart part that carries a filename (2 MB cap, PNG/JPEG/GIF/WebP
 * sniffed from the bytes) and answers `{ status, avatar_url }`. Because that cap is smaller than a
 * camera photo, the pick is normalised to a 1024-px JPEG first (see normalizeAvatarImage).
 */
export async function uploadAvatar(uri: string, mimeType = 'image/jpeg'): Promise<{ status?: string; avatar_url: string }> {
  const token = await getToken();
  // Shrink and re-encode BEFORE the body is built: the cap is on the bytes we send.
  const preparedUri = await normalizeAvatarImage(uri);
  const form = new FormData();
  // RN's FormData turns this object into a real file part; `name` must be present or the server
  // skips the part (it only accepts a part that carries a filename).
  form.append('file', { uri: preparedUri, name: 'avatar-1024.jpg', type: 'image/jpeg' } as any);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(`${API_BASE}/auth/avatar`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
      signal: controller.signal,
    });
    if (response.status === 401) {
      await removeToken();
      if (token) notifySessionExpired();
      throw new ApiError('Unauthorized', 401);
    }
    if (!response.ok) {
      let message = `Upload failed (${response.status})`;
      try {
        const body = await response.json();
        message = body.error || body.message || message;
      } catch {}
      throw new ApiError(message, response.status);
    }
    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}

/** Remove the caller's own picture — the profile then falls back to its initial letter. */
export function deleteAvatar() {
  return request<{ status: string; removed: number; avatar_url: string }>('/auth/avatar', {
    method: 'DELETE',
  });
}

export function getSettings() {
  // The API returns rows ([{ key, value }]); callers want { [key]: value }. Spreading the
  // array gave an object keyed by index, so saved preferences never showed up in the UI.
  return request<any[]>('/settings').then(rows =>
    Array.isArray(rows)
      ? rows.reduce<Record<string, any>>((acc, r) => {
          if (r && typeof r.key === 'string') acc[r.key] = r.value;
          return acc;
        }, {})
      : {},
  );
}

export function updateSettings(data: Record<string, any>) {
  // PUT /settings takes exactly one { key, value } pair, but callers pass { [key]: value }.
  // Sending the bare object made the API reject every save with 422, so notification
  // preferences silently never persisted (the UI even reverted them on error).
  const [key, value] = Object.entries(data)[0] ?? ['', null];
  return request<Record<string, any>>('/settings', {
    method: 'PUT',
    body: JSON.stringify({ key, value }),
  });
}

// Activity feed — the workspace's own history. SHAPE MEASURED LIVE 2026-12-10: the route answers
// a BARE ARRAY of rows {id, tenant_id, user_id, action, entity_type, entity_id, metadata,
// created_at}; `action` is the app's own vocabulary (lead.created, stage_change, tag.created,
// page.created, api_key_created, admin_impersonate, …) and `metadata` carries the nouns
// (lead.created -> {name, source}, stage_change -> {new_stage}).
export type ActivityRow = {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  user_id: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
};

export function getActivityLog() {
  return request<ActivityRow[]>('/dashboard/activity');
}

// ── Web-to-Lead Widgets ──
export function getWebToLeadConfigs() {
  return request<any[]>('/web-to-lead/configs');
}

export function createWebToLeadConfig(data: Record<string, any>) {
  return request<{ id: string; message: string }>('/web-to-lead/configs', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateWebToLeadConfig(id: string, data: Record<string, any>) {
  return request<any>('/web-to-lead/configs/' + id, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteWebToLeadConfig(id: string) {
  return request<any>('/web-to-lead/configs/' + id, {
    method: 'DELETE',
  });
}

export function getWebToLeadEmbed(id: string) {
  return request<any>('/web-to-lead/configs/' + id + '/embed');
}

// ── Kinetic Cards ──
// SHAPES MEASURED LIVE 2026-11-30: the list route answers `{ "cards": [...] }`, and the QR
// list answers a BARE ARRAY. These types used to say `any[]` and `{ data, limit }`, neither
// of which the API sends, and the screen followed the wrong types — so both lists were
// always empty on the phone. Keep the types truthful: a caller that reads `.data` here is
// reading a field that does not exist.
export function getKineticCards() {
  return request<{ cards: any[] }>('/kinetic/cards');
}

export function getKineticCard(slug: string) {
  return request<any>('/kinetic/cards/' + slug);
}

// ── QR Codes ──
export function getKineticQrCodes() {
  return request<any[]>('/kinetic/qr');
}

// ── IncentiveSwift Config (API key for mobile app to call IS directly) ──
export function getIncentiveSwiftConfig() {
  return request<{
    connected: boolean;
    api_key: string | null;
    base_url: string | null;
    campaigns_url: string | null;
  }>('/incentiveswift/config');
}

// ── Plans and plan requests — the Upgrade surface ──
//
// A workspace the plan gates READ, but until now there was no door to change it: the Kinetic
// screen said "Upgrade to create your card" and the profile printed the tier, while the app
// held no way to ask for a paid one. These four calls are the same contract the web Upgrade
// screen uses (measured live 2026-12-02):
//   GET  /public/plans        -> { plans: [...], payment_instructions }   (public, no auth)
//   POST /plan-requests       -> 201 { id, plan_label, term_label, status: "open", acknowledged }
//   GET  /plan-requests       -> { requests: [...], payment_instructions }
//   DELETE /plan-requests/:id -> 200 { status: "withdrawn", withdrawn: true }
//
// `acknowledged` is the server's own answer to "did a receipt leave?" — false when the mail was
// withheld (a probe address) or failed. The screen must not promise a receipt the server did not
// send, so it branches on this field instead of assuming the mail went out.

export type PublicPlan = {
  name: string;
  slug: string;
  price: number;
  annual_price: number;
  billing_cycle: string;
  side: string; // "main" (Capture) | "kinetic" | "both"
  limits?: {
    leads?: number | null;
    tags?: number | null;
    ocr_scans?: number | null;
    forms?: number | null;
    custom_domains?: number | null;
  } | null;
};

export function getPublicPlans() {
  return request<{ plans: PublicPlan[]; payment_instructions?: string | null }>('/public/plans');
}

export function getMyPlanRequests() {
  return request<{ requests: any[]; payment_instructions?: string | null }>('/plan-requests');
}

export function requestPlan(planSlug: string, billingCycle: 'monthly' | 'yearly', note?: string) {
  return request<{
    id?: string;
    plan_slug?: string;
    plan_name?: string;
    plan_label?: string;
    term_label?: string;
    term_price?: number;
    billing_cycle?: string;
    status?: string;
    acknowledged?: boolean;
    message?: string;
  }>('/plan-requests', {
    method: 'POST',
    body: JSON.stringify({
      plan_slug: planSlug,
      billing_cycle: billingCycleToServer(billingCycle),
      ...(note && note.trim() ? { note: note.trim() } : {}),
    }),
  });
}

function billingCycleToServer(c: 'monthly' | 'yearly') {
  return c === 'yearly' ? 'yearly' : 'monthly';
}

export function withdrawPlanRequest(id: string) {
  return request<{ status?: string; withdrawn?: boolean }>('/plan-requests/' + id, {
    method: 'DELETE',
  });
}

// ── Campaigns (fetched directly from IncentiveSwift API) ──
export async function getCampaigns(): Promise<{ campaigns: any[] }> {
  const config = await getIncentiveSwiftConfig();
  if (!config.connected || !config.api_key || !config.campaigns_url) {
    return { campaigns: [] };
  }
  const response = await fetch(config.campaigns_url, {
    headers: {
      'Authorization': `Bearer ${config.api_key}`,
      'Content-Type': 'application/json',
    },
  });
  if (!response.ok) {
    return { campaigns: [] };
  }
  return response.json();
}

// ── Offline Queue ──
export async function getPendingLeads(): Promise<any[]> {
  try {
    const raw = await AsyncStorage.getItem('offline_leads_queue');
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export async function addPendingLead(data: Record<string, any>): Promise<void> {
  const queue = await getPendingLeads();
  queue.push({ ...data, _queued_at: new Date().toISOString() });
  await AsyncStorage.setItem('offline_leads_queue', JSON.stringify(queue));
}

export async function removePendingLead(index: number): Promise<void> {
  const queue = await getPendingLeads();
  queue.splice(index, 1);
  await AsyncStorage.setItem('offline_leads_queue', JSON.stringify(queue));
}

export async function clearPendingLeads(): Promise<void> {
  await AsyncStorage.removeItem('offline_leads_queue');
}

/**
 * A stable identity for one queued capture.
 *
 * The queue is plain JSON in AsyncStorage, so entries are re-created on every read and object
 * identity cannot be used to tell "the one I just saved" from "the one the server refused".
 * `addPendingLead` stamps `_queued_at`, and the captured fields distinguish two captures taken in
 * the same millisecond.
 */
function queueKey(entry: any): string {
  return [
    entry?._queued_at || '',
    entry?.email || '',
    entry?.phone || '',
    entry?.first_name || '',
    entry?.last_name || '',
    entry?.name || '',
    entry?.company || '',
  ].join('|');
}

/**
 * Send every queued capture, then write back EXACTLY the ones that still need sending.
 *
 * The previous version kept `queue.length - failed` LEADING entries instead of the ones that
 * actually failed, so the set it wrote back had nothing to do with the outcomes:
 *   * [saved, refused, saved] kept the SAVED first entry — every later retry of it is refused as a
 *     duplicate email, so `failed` stayed non-zero and the same lead was re-sent on every launch,
 *     and the queue could never drain;
 *   * [saved, refused, refused] kept only the first entry and DROPPED two captures the server had
 *     refused and never stored — silent loss of a rep's work.
 * It also wrote the filtered snapshot over the whole store, so a capture taken while the sync was
 * in flight vanished.
 *
 * Now: track the entries the server accepted, re-read the queue afterwards, and keep everything
 * that is not one of those — the refused ones plus anything captured concurrently. Nothing is
 * lost, and a permanently-refused entry stays visible instead of retrying invisibly.
 */
export async function syncOfflineLeads(onProgress?: (synced: number, total: number) => void): Promise<{ synced: number; failed: number; blocked: number; blockedMessage: string | null; remaining: number }> {
  const queue = await getPendingLeads();
  if (queue.length === 0) return { synced: 0, failed: 0, blocked: 0, blockedMessage: null, remaining: 0 };

  let synced = 0;
  const saved = new Set<string>();
  let failed = 0;
  // A refusal the PLAN caused (402) is not a transient failure: the same capture will be refused
  // verbatim until the workspace changes tier, so the screen must not promise it will "retry".
  let blocked = 0;
  let blockedMessage: string | null = null;

  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i];
    try {
      await createLead(entry);
      synced++;
      saved.add(queueKey(entry));
      onProgress?.(synced, queue.length);
    } catch (e: any) {
      // "This email is already in the workspace" is not a lost capture: the person IS in the CRM,
      // and re-sending the row on every launch only nags the rep for ever — the queue could never
      // drain. Treat it as settled and let any edit happen on the lead that already exists.
      if (e?.status === 400 && /already exists/i.test(String(e?.message || ''))) {
        synced++;
        saved.add(queueKey(entry));
      } else if (isPlanRefusal(e?.status)) {
        blocked++;
        if (!blockedMessage) blockedMessage = String(e?.message || '').trim() || null;
      } else {
        failed++;
      }
    }
  }

  // Re-read: the user may have captured another lead while this loop was sending.
  const current = await getPendingLeads();
  const remaining = current.filter(entry => !saved.has(queueKey(entry)));
  if (remaining.length === 0) {
    await clearPendingLeads();
  } else {
    await AsyncStorage.setItem('offline_leads_queue', JSON.stringify(remaining));
  }

  return { synced, failed, blocked, blockedMessage, remaining: remaining.length };
}

/**
 * A request that reports the STATUS instead of taking a 401 as a lost session.
 *
 * `request()` above is right for every route that authenticates by bearer alone: a 401 means the
 * session died, so it drops the token and tells the app to sign out. That rule is wrong for the
 * routes that ALSO verify the customer's password — `POST /auth/close-account` answers
 * 401 "Your password is incorrect" for a mistyped password, and routing that through `request()`
 * would sign the customer out of the app in the middle of the form they are filling in. Measured
 * contract against FunnelSwift (2026-12-03): wrong confirm -> 400, wrong password -> 401, both
 * right -> 200 {status: "account_closed"}.
 */
export async function requestChecked<T = any>(
  endpoint: string,
  options: RequestInit = {},
): Promise<{ status: number; body: T | null; error: string | null }> {
  const token = await getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  Object.assign(headers, (options.headers as Record<string, string>) || {});

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    let body: any = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const error =
      response.ok
        ? null
        : ((body && (body.error || body.message)) || `Request failed (${response.status})`);
    return { status: response.status, body: body as T | null, error };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Close the signed-in owner's own account (2026-12-03).
 *
 * The server treats a closure as a STATE, not a delete: `closed_at` is recorded, every session and
 * API key for the workspace is retired, sign-in refuses the account by name, and the data is erased
 * on the 30-day timer. The password proves the person holding the session is the owner, and the
 * typed word is judged server-side as well as here, so a bare API call cannot close a workspace.
 *
 * This is the in-app exit door Apple's 5.1.1(v) requires of any app that offers account creation;
 * until now the app's "Privacy & Security" item only told the customer to email support.
 */
export async function closeAccount(password: string, confirm: string) {
  return requestChecked<{ status?: string; closed_at?: string }>('/auth/close-account', {
    method: 'POST',
    body: JSON.stringify({ password, confirm }),
  });
}

// ── Team (2026-12-09) ───────────────────────────────────────────────────────────────────────────
//
// The phone listed teammates only, so a workspace could hand a lead to somebody it could not add.
// These four calls are the customer doors FunnelSwift already serves (`src/handlers/team_handler.rs`
// + `GET /api/v1/team/members`). They are customer routes: the server decides authority
// (workspace creator, company_admin or the platform operator) and answers its own refusal sentence,
// which the screen shows verbatim rather than re-wording.

export type TeamMember = { id: string; name: string; email: string; role: string; is_owner?: boolean };
export type TeamSeats = { used?: number | null; limit?: number | null; best_limit?: number | null };
export type TeamRoster = { members?: TeamMember[]; you?: string; seats?: TeamSeats | null };

/** `GET /team/members` -> { members, you, seats }. Never cached: authority can change elsewhere. */
export function getTeamRoster() {
  return request<TeamRoster>('/team/members');
}

export type InviteAnswer = {
  id?: string;
  email?: string;
  name?: string;
  role?: string;
  credentials_emailed?: boolean;
  withheld?: boolean;
  handover_password?: string | null;
  detail?: string;
};

/**
 * `POST /team/invite` { name?, email, role? }.
 *
 * The server mints the password and mails it. When the mail cannot go out it answers with
 * `credentials_emailed: false` and a `handover_password`, so the screen can hand the login over
 * instead of promising an email nobody will receive.
 */
export function inviteTeammate(input: { name?: string; email: string; role?: string }) {
  return request<InviteAnswer>('/team/invite', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** `PATCH /team/members/:id` { role } — customer roles only (admin is a platform role). */
export function updateTeammateRole(id: string, role: string) {
  return request<{ updated?: boolean; unchanged?: boolean; role?: string; email?: string; seats?: TeamSeats }>(
    `/team/members/${id}`,
    { method: 'PATCH', body: JSON.stringify({ role }) },
  );
}

/** `DELETE /team/members/:id` — revokes access (a deactivation; their leads keep their history). */
export function removeTeammate(id: string) {
  return request<{ removed?: boolean; email?: string; seats?: TeamSeats }>(
    `/team/members/${id}`,
    { method: 'DELETE' },
  );
}

/** `POST /team/members/:id/reissue` — mail the login details again, or hand the password back. */
export function reissueTeammateCredentials(id: string) {
  return request<InviteAnswer & { reissued?: boolean }>(`/team/members/${id}/reissue`, { method: 'POST' });
}

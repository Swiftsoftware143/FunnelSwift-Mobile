// The app is not in Google Play, so it looks for a newer build itself by reading
// GET https://funnelswift.net/app/version.json (published next to funnelswift.apk).
// This file only decides whether what is installed is older.
import { useCallback, useEffect, useState } from 'react';
import appJson from '../app.json';

export const UPDATE_URL = 'https://funnelswift.net/app/version.json';
export const DOWNLOAD_URL = 'https://funnelswift.net/download-app';

export type RemoteVersion = {
  name: string | null;
  version: string;
  build: string | null;
  bytes: number | null;
  android: string | null;
  publishedAt: string | null;
};

/** The version this build was made with (app.json is the single source the build reads too). */
export const INSTALLED_VERSION: string = (appJson as any)?.expo?.version ?? '';

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Reads version.json. Anything without a numeric version is ignored rather than prompting. */
export function parseVersionInfo(raw: unknown): RemoteVersion | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const version = text(r.version);
  if (!version || !/^\d+(\.\d+)*$/.test(version)) return null;
  return {
    name: text(r.name),
    version,
    build: text(r.build),
    bytes: typeof r.bytes === 'number' && Number.isFinite(r.bytes) ? r.bytes : null,
    android: text(r.android),
    publishedAt: text(r.publishedAt),
  };
}

/** True when the published version is newer than the installed one. */
export function isNewerVersion(remote: string, installed: string): boolean {
  const a = remote.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const b = installed.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function fetchUpdate(): Promise<RemoteVersion | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const res = await fetch(UPDATE_URL, {
      signal: abort.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return parseVersionInfo(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Checked once when the screen mounts; `check()` runs it again on demand. */
export function useUpdate() {
  const [update, setUpdate] = useState<RemoteVersion | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const remote = await fetchUpdate();
      if (!remote) return { ok: false, newer: null as RemoteVersion | null };
      const newer = isNewerVersion(remote.version, INSTALLED_VERSION) ? remote : null;
      setUpdate(newer);
      return { ok: true, newer };
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return { update, checking, check };
}

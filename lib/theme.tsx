/**
 * The one place colors live. Daylight and Dark share the same keys, and
 * TypeScript fails the build if a key is added to one and not the other.
 * Screens never hard-code a color: they call makeStyles() or useTheme().
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, StatusBar, StyleSheet, useColorScheme } from 'react-native';

export const dark = {
  bg: '#0D1016', s1: '#151924', s2: '#1C2130', s3: '#252B3C', line: '#2A3043',
  t1: '#F3F5F9', t2: '#A3ABBD', t3: '#8B93A7',
  accent: '#5B4DF5', onAccent: '#FFFFFF', onAccentSoft: 'rgba(255,255,255,0.88)', onAccentTint: 'rgba(255,255,255,0.18)',
  accent2: '#8D84FF', accentTint: 'rgba(91,77,245,0.16)', accentInk: '#B3ACFF', accentLine: 'rgba(123,112,255,0.45)',
  okTint: 'rgba(47,191,113,0.14)', okInk: '#7FE0AA',
  danger: '#F4788A', dangerTint: 'rgba(240,89,107,0.12)',
  tabbar: '#11141D', brandBg: '#2B2F45',
  warn: '#F2B658', dangerFill: '#C42F47',
  toastBg: '#F3F5F9', toastInk: '#111111', scrim: 'rgba(8,10,16,0.82)',
};

export type Colors = typeof dark;

export const daylight: Colors = {
  bg: '#F4F5F9', s1: '#FFFFFF', s2: '#F1F3F8', s3: '#E6E9F1', line: '#E0E4ED',
  t1: '#0F1219', t2: '#434A5C', t3: '#596073',
  accent: '#5B4DF5', onAccent: '#FFFFFF', onAccentSoft: 'rgba(255,255,255,0.88)', onAccentTint: 'rgba(255,255,255,0.18)',
  accent2: '#4B3EE6', accentTint: 'rgba(91,77,245,0.10)', accentInk: '#4436D6', accentLine: 'rgba(91,77,245,0.40)',
  okTint: 'rgba(31,157,91,0.12)', okInk: '#0F6B3C',
  danger: '#B42336', dangerTint: 'rgba(180,35,54,0.08)',
  tabbar: '#FFFFFF', brandBg: '#ECEAFF',
  warn: '#8A5200', dangerFill: '#B42336',
  toastBg: '#141821', toastInk: '#FFFFFF', scrim: 'rgba(8,10,16,0.82)',
};

export type AppearanceMode = 'daylight' | 'dark' | 'match';
export const APPEARANCE_OPTIONS: { value: AppearanceMode; label: string }[] = [
  { value: 'daylight', label: 'Daylight' },
  { value: 'dark', label: 'Dark' },
  { value: 'match', label: 'Match phone' },
];
export const APPEARANCE_KEY = 'funnelswift.appearance';
export const DEFAULT_MODE: AppearanceMode = 'daylight';

const isMode = (v: unknown): v is AppearanceMode => v === 'daylight' || v === 'dark' || v === 'match';

type Theme = { colors: Colors; isDark: boolean; mode: AppearanceMode; setMode: (m: AppearanceMode) => void };
const ThemeContext = createContext<Theme>({ colors: daylight, isDark: false, mode: DEFAULT_MODE, setMode: () => {} });

/** Wrap the whole app in this, outside navigation and outside Login. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const phone = useColorScheme();
  const [mode, setModeState] = useState<AppearanceMode | null>(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(APPEARANCE_KEY)
      .catch(() => null)
      .then(v => { if (alive) setModeState(cur => cur ?? (isMode(v) ? v : DEFAULT_MODE)); });
    return () => { alive = false; };
  }, []);

  // Keeps the keyboard, system pop-ups and date pickers in the same mode.
  useEffect(() => {
    if (mode) Appearance.setColorScheme?.(mode === 'match' ? 'unspecified' : mode === 'dark' ? 'dark' : 'light');
  }, [mode]);

  const setMode = useCallback((m: AppearanceMode) => {
    setModeState(m);
    AsyncStorage.setItem(APPEARANCE_KEY, m).catch(() => {});
  }, []);

  const isDark = mode === 'dark' || (mode === 'match' && phone === 'dark');
  const value = useMemo<Theme>(
    () => ({ colors: isDark ? dark : daylight, isDark, mode: mode ?? DEFAULT_MODE, setMode }),
    [isDark, mode, setMode],
  );
  // Wait for the saved choice (a few ms) so a Dark user never sees a white flash.
  if (!mode) return null;
  return (
    <ThemeContext.Provider value={value}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);

/** const useStyles = makeStyles(c => ({ box: { backgroundColor: c.s1 } })); */
export function makeStyles<T extends StyleSheet.NamedStyles<T>>(build: (c: Colors) => T & StyleSheet.NamedStyles<any>) {
  const cache = new Map<Colors, T>();
  return function useStyles(): T {
    const { colors } = useTheme();
    let made = cache.get(colors);
    if (!made) { made = StyleSheet.create(build(colors)) as T; cache.set(colors, made); }
    return made;
  };
}

/** A divider that reads on both themes, for static StyleSheets. */
export const HAIRLINE = 'rgba(128,136,155,0.28)';

/**
 * The older color names most screens already use, all read from the two palettes above.
 * `primary` is for button backgrounds. For purple words and icons use `link`, which is
 * lighter in Dark so it can be read.
 */
const named = (c: Colors) => ({
  ...c,
  background: c.bg, surface: c.s1, surfaceLight: c.s2, border: c.line,
  text: c.t1, textMuted: c.t2,
  primary: c.accent, link: c.accent2,
  success: c.okInk, warning: c.warn, error: c.danger, errorFill: c.dangerFill,
});
const NAMED = new Map([[dark, named(dark)], [daylight, named(daylight)]]);
export function useNamedTheme() {
  const t = useTheme();
  return { colors: NAMED.get(t.colors)!, isDark: t.isDark };
}

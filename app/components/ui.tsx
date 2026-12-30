import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { makeStyles, useTheme } from '../../lib/theme';
import { Icon, type IconName } from './Icon';

/** The only title on a screen. Remove the navigator header or the old heading, not this. */
export function ScreenTitle({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.titleRow}>
      <View style={s.flex}>
        <Text style={s.h1} accessibilityRole="header">{title}</Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Section({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const s = useStyles();
  return (
    <View style={s.section}>
      <Text style={s.h2} accessibilityRole="header">{title}</Text>
      {action ? <LinkButton label={action} onPress={onAction} /> : null}
    </View>
  );
}

export function LinkButton({ label, onPress }: { label: string; onPress?: () => void }) {
  const s = useStyles();
  return <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button"><Text style={s.link}>{label}</Text></Pressable>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const s = useStyles();
  return <View style={[s.card, style]}>{children}</View>;
}

export function Button({ label, onPress, icon, kind = 'primary', disabled, busy, style }: {
  label: string; onPress?: () => void; icon?: IconName; kind?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const ink = kind === 'primary' ? c.onAccent : kind === 'danger' ? c.danger : c.t1;
  return (
    <Pressable
      onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      style={({ pressed }) => [s.btn, s[kind], (disabled || busy) && s.dim, pressed && s.pressed, style]}
    >
      {busy ? <ActivityIndicator color={ink} /> : icon ? <Icon name={icon} color={ink} /> : null}
      <Text style={[s.btnText, { color: ink }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, tone = 'plain', dot }: { label: string; tone?: 'plain' | 'accent' | 'ok'; dot?: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const ink = tone === 'ok' ? c.okInk : tone === 'accent' ? c.accentInk : c.t2;
  const bg = tone === 'ok' ? c.okTint : tone === 'accent' ? c.accentTint : c.s3;
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      {dot ? <View style={[s.dot, { backgroundColor: ink }]} /> : null}
      <Text style={[s.chipText, { color: ink }]}>{label}</Text>
    </View>
  );
}

export const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0] ?? '').join('').toUpperCase() || '?';

export function Avatar({ name }: { name: string }) {
  const s = useStyles();
  return <View style={s.avatar}><Text style={s.avatarText}>{initials(name)}</Text></View>;
}

export function Row({ title, sub, left, right, onPress, first }: {
  title: string; sub?: string; left?: React.ReactNode; right?: React.ReactNode; onPress?: () => void; first?: boolean;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable
      onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [s.row, !first && s.rowLine, pressed && s.pressed]}
    >
      {left}
      <View style={s.flex}>
        <Text style={s.rowTitle} numberOfLines={2}>{title}</Text>
        {sub ? <Text style={s.rowSub} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron" size={18} color={c.t3} /> : null)}
    </Pressable>
  );
}

export function IconTile({ name }: { name: IconName }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return <View style={s.iconTile}><Icon name={name} color={c.accent2} /></View>;
}

/** Every empty screen gets one of these. The action is required on purpose. */
export function EmptyState({ icon, title, body, action, onAction }: {
  icon: IconName; title: string; body: string; action: string; onAction: () => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Icon name={icon} size={32} color={c.accent2} /></View>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyBody}>{body}</Text>
      <Button label={action} onPress={onAction} style={s.emptyBtn} />
    </View>
  );
}

/**
 * The flash button. It sits in its own strip between the list and the tab bar,
 * not on top of the list, so it can never cover a row's arrow at any scroll position.
 * Render it as the last child of the screen area: <View flex:1>{screen}<FlashDock/></View>
 */
export function FlashDock({ onPress }: { onPress: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.dock}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Capture a lead" style={({ pressed }) => [s.fab, pressed && s.pressed]}>
        <Icon name="bolt" size={22} color={c.onAccent} />
      </Pressable>
    </View>
  );
}

export function Sheet({ visible, onClose, title, sub, children }: {
  visible: boolean; onClose: () => void; title: string; sub?: string; children: React.ReactNode;
}) {
  const s = useStyles();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.sheetWrap}>
        <Pressable style={s.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={s.sheet}>
          <View style={s.grab} />
          <Text style={s.sheetTitle} accessibilityRole="header">{title}</Text>
          {sub ? <Text style={s.sub}>{sub}</Text> : null}
          <ScrollView style={s.sheetBody}>{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** One accent only: New is purple, Won is green, every other stage is neutral. */
export function StagePill({ stage }: { stage: string }) {
  const k = stage.toLowerCase();
  return <Chip label={stage} tone={k === 'new' ? 'accent' : k === 'won' || k === 'closed won' ? 'ok' : 'plain'} />;
}

/** const [toast, showToast] = useToast(); render {toast} as the last child of a flex:1 View. */
export function useToast(): [React.ReactNode, (msg: string) => void] {
  const s = useStyles();
  const [msg, setMsg] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (m: string) => { setMsg(m); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(''), 2400); };
  return [msg ? (
    <View style={s.toast} pointerEvents="none" accessibilityLiveRegion="polite"><Text style={s.toastText}>{msg}</Text></View>
  ) : null, show];
}

const useStyles = makeStyles(c => ({
  flex: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  h1: { fontSize: 28, fontWeight: '700', letterSpacing: -0.4, color: c.t1 },
  h2: { fontSize: 17, fontWeight: '700', color: c.t1 },
  sub: { fontSize: 14, color: c.t2, marginTop: 2 },
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 10 },
  link: { fontSize: 14, fontWeight: '600', color: c.accent2 },
  card: { backgroundColor: c.s1, borderWidth: 1, borderColor: c.line, borderRadius: 16, overflow: 'hidden' },
  btn: { minHeight: 50, borderRadius: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primary: { backgroundColor: c.accent },
  ghost: { backgroundColor: c.s2, borderWidth: 1, borderColor: c.line },
  danger: { backgroundColor: c.dangerTint },
  btnText: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  dim: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, alignSelf: 'flex-start' },
  chipText: { fontSize: 12, fontWeight: '600' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.s3, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, fontWeight: '700', color: c.t1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 62 },
  rowLine: { borderTopWidth: 1, borderTopColor: c.line },
  rowTitle: { fontSize: 15, fontWeight: '600', color: c.t1 },
  rowSub: { fontSize: 13, color: c.t2, marginTop: 2 },
  iconTile: { width: 38, height: 38, borderRadius: 12, backgroundColor: c.accentTint, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 18 },
  emptyIcon: { width: 68, height: 68, borderRadius: 22, backgroundColor: c.accentTint, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 19, fontWeight: '700', color: c.t1, textAlign: 'center' },
  emptyBody: { fontSize: 14, lineHeight: 20, color: c.t2, textAlign: 'center', marginTop: 6, marginBottom: 20 },
  emptyBtn: { alignSelf: 'stretch', maxWidth: 280, width: '100%', marginHorizontal: 'auto' },
  dock: { alignItems: 'flex-end', paddingHorizontal: 18, paddingVertical: 6, backgroundColor: c.bg },
  fab: { width: 48, height: 48, borderRadius: 16, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.scrim },
  sheet: { backgroundColor: c.s1, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: c.line, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40, maxHeight: '92%' },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: c.s3, alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: c.t1 },
  sheetBody: { marginTop: 14, flexGrow: 0 },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 16, backgroundColor: c.toastBg, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  toastText: { color: c.toastInk, fontSize: 14, fontWeight: '600' },
}));

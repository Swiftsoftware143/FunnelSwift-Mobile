import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { makeStyles, useTheme } from '../../lib/theme';
import { Icon, type IconName } from './Icon';

/** Replaces the six rainbow buttons on Capture. The email field and Add Field chips stay below it. */
export function CaptureActions(p: {
  onScanCard: () => void; onLinkedIn: () => void; onBatch: () => void; onScanQr: () => void; onBulk: () => void; onNfc: () => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const tiles: [IconName, string, () => void][] = [
    ['linkedin', 'LinkedIn', p.onLinkedIn], ['batch', 'Batch', p.onBatch], ['qr', 'Scan QR', p.onScanQr],
    ['upload', 'Bulk', p.onBulk], ['nfc', 'NFC Event', p.onNfc],
  ];
  return (
    <View>
      <Pressable onPress={p.onScanCard} accessibilityRole="button" accessibilityLabel="Scan card" style={({ pressed }) => [s.hero, pressed && s.pressed]}>
        <View style={s.heroIcon}><Icon name="scan" size={28} color={c.onAccent} /></View>
        <View style={s.flex}>
          <Text style={s.heroTitle}>Scan card</Text>
          <Text style={s.heroSub}>Fields fill in by themselves</Text>
        </View>
        <Icon name="chevron" color={c.onAccent} />
      </Pressable>
      <View style={s.tiles}>
        {tiles.map(([icon, label, onPress]) => (
          <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.tile, pressed && s.pressed]}>
            <Icon name={icon} size={22} color={c.accent2} />
            <Text style={s.tileText} numberOfLines={2}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(c => ({
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  hero: { marginTop: 16, borderRadius: 20, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.accent },
  heroIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: c.onAccentTint, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 18, fontWeight: '700', color: c.onAccent },
  heroSub: { fontSize: 13, color: c.onAccentSoft, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 10 },
  tile: { flex: 1, minHeight: 72, backgroundColor: c.s1, borderWidth: 1, borderColor: c.line, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 2, alignItems: 'center', gap: 8 },
  tileText: { fontSize: 11.5, fontWeight: '600', color: c.t2, textAlign: 'center' },
}));

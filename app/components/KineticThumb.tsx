import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

export type ThumbKind = 'bio' | 'business' | 'popup' | 'page';

/** Maps the type name from the API ("bio_link", "Business Card", "popup_form"…) to a drawing. */
export function thumbKind(type: string | null | undefined): ThumbKind {
  const t = (type ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (t.includes('bio')) return 'bio';
  if (t.includes('business') || t.includes('vcard')) return 'business';
  if (t.includes('popup') || t.includes('form')) return 'popup';
  return 'page';
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * A small picture of the card itself. Like a photo, it looks the same in Daylight
 * and Dark, so these page colors are the one exception to lib/theme.tsx.
 */
export function KineticThumb({ type, color }: { type?: string | null; color?: string | null }) {
  const c = color && HEX.test(color) ? color : '#5B4DF5';
  const kind = thumbKind(type);
  const box = (key: string, style: ViewStyle) => <View key={key} style={[s.abs, style]} />;
  const line = (key: string, top: number, left: number, right: number, bg = '#D5D9E2') =>
    box(key, { top, left, right, height: 3, borderRadius: 2, backgroundColor: bg });

  return (
    <View testID={`thumb-${kind}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[s.thumb, kind === 'bio' && { backgroundColor: c }]}>
      {kind === 'bio' ? [
        box('photo', { top: 8, left: 22, width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff' }),
        line('n', 31, 18, 18, 'rgba(255,255,255,.8)'), line('h', 37, 23, 23, 'rgba(255,255,255,.55)'),
        ...[45, 56, 67, 78].map(top => box(`b${top}`, { top, left: 7, right: 7, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,.92)' })),
      ] : null}
      {kind === 'business' ? [
        box('band', { top: 0, left: 0, right: 0, height: 30, backgroundColor: c }),
        box('photo', { top: 18, left: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: '#C9CED8', borderWidth: 2, borderColor: '#fff' }),
        line('n', 45, 6, 22, '#3A4152'), line('r', 52, 6, 30),
        ...[6, 19, 32].map(left => box(`i${left}`, { top: 61, left, width: 9, height: 9, borderRadius: 3, backgroundColor: c, opacity: 0.25 })),
        <View key="save" style={[s.abs, s.save, { backgroundColor: c }]}><Text style={s.saveText} allowFontScaling={false}>Save contact</Text></View>,
      ] : null}
      {kind === 'popup' ? [
        box('nav', { top: 0, left: 0, right: 0, height: 14, backgroundColor: '#E9ECF2' }),
        ...[20, 26, 32, 72, 78, 84].map(top => line(`l${top}`, top, 6, 10)),
        box('dim', { top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,18,28,.55)' }),
        box('form', { top: 24, left: 8, right: 8, height: 50, borderRadius: 6, backgroundColor: '#fff' }),
        line('t', 30, 14, 22, '#3A4152'),
        ...[37, 46].map(top => box(`f${top}`, { top, left: 13, right: 13, height: 6, borderRadius: 2, borderWidth: 1, borderColor: '#CDD2DC' })),
        box('go', { top: 57, left: 13, right: 13, height: 9, borderRadius: 4, backgroundColor: c }),
      ] : null}
      {kind === 'page' ? [
        box('hero', { top: 0, left: 0, right: 0, height: 40, backgroundColor: c }),
        line('a', 9, 6, 16, 'rgba(255,255,255,.8)'), line('b', 16, 6, 26, 'rgba(255,255,255,.55)'),
        box('cta', { top: 25, left: 6, width: 26, height: 8, borderRadius: 4, backgroundColor: '#fff' }),
        box('g1', { top: 46, left: 6, width: 23, height: 18, borderRadius: 4, backgroundColor: '#E3E6EE' }),
        box('g2', { top: 46, right: 6, width: 23, height: 18, borderRadius: 4, backgroundColor: '#E3E6EE' }),
        line('c', 70, 6, 6), line('d', 76, 6, 18),
        box('end', { top: 84, left: 7, right: 7, height: 7, borderRadius: 4, backgroundColor: c }),
      ] : null}
    </View>
  );
}

const s = StyleSheet.create({
  thumb: { width: 64, height: 96, borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(128,136,155,.35)' },
  abs: { position: 'absolute' },
  save: { top: 77, left: 5, right: 5, height: 12, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontSize: 6.5, lineHeight: 8, fontWeight: '700', color: '#fff' },
});

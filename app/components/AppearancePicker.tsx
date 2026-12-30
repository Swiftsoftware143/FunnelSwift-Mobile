import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { APPEARANCE_OPTIONS, makeStyles, useTheme } from '../../lib/theme';
import { Icon } from './Icon';

const ICON = { daylight: 'sun', dark: 'moon', match: 'phone' } as const;

export function AppearancePicker() {
  const s = useStyles();
  const { mode, setMode, colors: c } = useTheme();
  return (
    <View style={s.seg} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
      {APPEARANCE_OPTIONS.map(o => {
        const on = o.value === mode;
        return (
          <Pressable key={o.value} onPress={() => setMode(o.value)} accessibilityRole="radio" accessibilityLabel={o.label}
            accessibilityState={{ checked: on }} style={[s.opt, on && s.on]}>
            <Icon name={ICON[o.value]} size={16} color={on ? c.accent2 : c.t2} />
            <Text style={[s.text, on && { color: c.t1 }]} numberOfLines={1} adjustsFontSizeToFit>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(c => ({
  seg: { flexDirection: 'row', backgroundColor: c.s3, borderRadius: 14, padding: 4 },
  opt: { flexGrow: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  on: { backgroundColor: c.s1, borderColor: c.accentLine },
  text: { fontSize: 14, fontWeight: '600', color: c.t2, flexShrink: 1 },
}));

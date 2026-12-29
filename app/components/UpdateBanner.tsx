// Shown on Home when https://funnelswift.net/app/version.json carries a newer build.
import React from 'react';
import { Linking, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import { DOWNLOAD_URL, useUpdate } from '../../lib/update';

export default function UpdateBanner() {
  const { colors } = useTheme();
  const { update } = useUpdate();
  if (!update) return null;
  const line = `Version ${update.version} is out. Tap to get it.`;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`New version available. ${line}`}
      onPress={() => void Linking.openURL(DOWNLOAD_URL).catch(() => {})}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginHorizontal: 16,
        marginBottom: 12,
        padding: 14,
        borderRadius: 12,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.primary,
      }}
    >
      <Ionicons name="refresh-outline" size={20} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>New version available</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{line}</Text>
      </View>
      <Ionicons name="open-outline" size={18} color={colors.primary} />
    </TouchableOpacity>
  );
}

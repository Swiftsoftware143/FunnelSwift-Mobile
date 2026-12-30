import { Ionicons } from '@expo/vector-icons';
import React from 'react';

const icons = {
  scan: 'scan-outline', qr: 'qr-code-outline', campaign: 'megaphone-outline', share: 'share-outline', user: 'person-outline',
  leads: 'people-outline', bolt: 'flash', chevron: 'chevron-forward', back: 'chevron-back', linkedin: 'logo-linkedin',
  batch: 'images-outline', upload: 'cloud-upload-outline', nfc: 'wifi', search: 'search', copy: 'copy-outline',
  message: 'chatbubble-outline', check: 'checkmark', close: 'close', bell: 'notifications-outline', help: 'help-circle-outline',
  signOut: 'log-out-outline', sun: 'sunny-outline', moon: 'moon-outline', phone: 'phone-portrait-outline', call: 'call-outline',
  mail: 'mail-outline', plus: 'add', web: 'open-outline', cloud: 'cloud-upload-outline', alert: 'alert-circle-outline',
} as const satisfies Record<string, keyof typeof Ionicons.glyphMap>;

export type IconName = keyof typeof icons;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return <Ionicons name={icons[name]} size={size} color={color} />;
}

import { Linking, Platform } from 'react-native';

/**
 * One phone number or null. If a lead's phone field holds two numbers
 * ("555-010-0101 / 555-010-0102") only the first is used, so a message can
 * never open as a group text.
 */
export function cleanPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.trim().split(/[,;/|\n]|\bor\b|\s*(?:ext\.?|x)\s*\d/i)[0] ?? '';
  const digits = first.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return (first.trim().startsWith('+') ? '+' : '') + digits;
}

export function smsUrl(phone: string, body: string, os: string = Platform.OS): string {
  return `sms:${phone}${os === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`;
}

/** Opens the phone's own Messages app with everything filled in. The user presses Send. */
export async function openMessages(rawPhone: string, body: string): Promise<void> {
  const phone = cleanPhone(rawPhone);
  if (!phone) throw new Error('This lead has no usable phone number');
  await Linking.openURL(smsUrl(phone, body));
}

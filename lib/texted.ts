/** Who was texted for each campaign, saved on this phone only. */
import AsyncStorage from '@react-native-async-storage/async-storage';

const key = (campaignId: string) => `funnelswift.texted.${campaignId}`;
type Marks = Record<string, number>;

export async function loadTexted(campaignId: string): Promise<Marks> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(key(campaignId))) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export async function saveTexted(campaignId: string, marks: Marks): Promise<void> {
  try { await AsyncStorage.setItem(key(campaignId), JSON.stringify(marks)); } catch { /* the screen still shows it */ }
}

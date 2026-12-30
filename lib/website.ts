import { Alert, Linking } from 'react-native';

/** Plans, connections, team and card editing all live on the website. */
export const WEBSITE_URL = 'https://funnelswift.net/login';

/** Free sign-up pages for the two campaign apps. */
export const SIGN_UP_URL = {
  incentiveswift: 'https://incentiveswift.com/signup',
  respondr: 'https://app.missedcallrespondr.com/register/',
} as const;

export function openLink(url: string): void {
  Linking.openURL(url).catch(() => Alert.alert('Could not open the link', url));
}
export const openWebsite = () => openLink(WEBSITE_URL);

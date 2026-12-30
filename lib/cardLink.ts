/**
 * The address people should share for a card. The server names it in `public_url` (kntcrd.com or the
 * customer's own domain). Until it does, the old address is used, which must keep redirecting.
 */
export function cardLink(row: any, slug: string | null | undefined): string | undefined {
  const url = typeof row?.public_url === 'string' ? row.public_url.trim() : '';
  if (/^https:\/\/[^\s/]+\.[^\s/]+/i.test(url)) return url;
  return slug ? `https://funnelswift.net/k/${slug}` : undefined;
}

/** "kntcrd.com/b/saas": short enough to read under a card's title. */
export const shortLink = (url: string): string => url.replace(/^https:\/\//i, '').replace(/\/$/, '');

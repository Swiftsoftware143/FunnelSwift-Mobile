import type { QrItem } from '../app/components/QrCodes';
import { cardLink } from './cardLink';

const ORIGIN = 'https://funnelswift.net';

/** GET /kinetic/qr answers a bare array. The picture is the server's own, so it matches printed copies. */
export function toQrItems(raw: unknown): QrItem[] {
  const rows: any[] = Array.isArray(raw) ? raw : Array.isArray((raw as any)?.data) ? (raw as any).data : [];
  return rows.filter(q => q?.id).map(q => {
    const scans = typeof q.download_count === 'number' ? `${q.download_count} ${q.download_count === 1 ? 'scan' : 'scans'}` : '';
    return {
      id: String(q.id),
      name: q.name || q.card_title || 'QR code',
      imageUrl: `${ORIGIN}/api/v1/kinetic/qr/${encodeURIComponent(String(q.id))}/png`,
      shareUrl: cardLink(q, q.card_slug),
      sub: [q.card_title, scans].filter(Boolean).join(' · ') || undefined,
    };
  });
}

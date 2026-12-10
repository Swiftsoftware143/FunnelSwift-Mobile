import { Ionicons } from '@expo/vector-icons';
import type { ActivityRow } from './http';

/**
 * Turning an activity row into the sentence a rep would say.
 *
 * The vocabulary is the app's own (measured live 2026-12-10 against a probe workspace and the
 * install's own log): `lead.created`, `stage_change`, `lead.archived`, `tag.created|updated`,
 * `page.created|updated|archived`, `web_to_lead.created`, `campaign.created|archived`,
 * `qr_code.created`, `webhook.*`, `funnel.created`, `api_key_*`, `admin_impersonate`.
 * Anything else falls back to its own words, so a new action never renders as a blank row.
 */

export type ActivityIcon = keyof typeof Ionicons.glyphMap;

export function human(value: string | null | undefined): string {
  if (!value) return '';
  const s = String(value).replace(/[_.]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + 'm ago';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours + 'h ago';
  const days = Math.floor(hours / 24);
  if (days < 7) return days + 'd ago';
  return new Date(iso).toLocaleDateString();
}

export function describeActivity(row: ActivityRow): { icon: ActivityIcon; title: string; sub: string } {
  const meta = row.metadata || {};
  const action = (row.action || '').toLowerCase();
  const name = typeof meta.name === 'string' ? meta.name : '';

  switch (action) {
    case 'lead.created':
      return {
        icon: 'person-add',
        title: name ? 'New lead — ' + name : 'New lead captured',
        sub: meta.source ? 'via ' + human(meta.source) : 'captured into this workspace',
      };
    case 'stage_change':
      return {
        icon: 'swap-horizontal',
        title: 'A lead moved to ' + (human(meta.new_stage) || 'a new stage'),
        sub: 'pipeline updated',
      };
    case 'lead.archived':
      return { icon: 'trash-bin', title: name ? 'Lead deleted — ' + name : 'A lead was deleted', sub: '' };
    case 'tag.created':
      return { icon: 'pricetag', title: 'Tag created — ' + (name || 'unnamed'), sub: '' };
    case 'tag.updated':
      return { icon: 'pricetag', title: 'Tag updated — ' + (name || 'unnamed'), sub: '' };
    case 'page.created':
      return { icon: 'albums', title: 'Card page created — ' + (name || 'unnamed'), sub: 'Kinetic Cards' };
    case 'page.updated':
      return { icon: 'albums', title: 'Card page updated — ' + (name || 'unnamed'), sub: 'Kinetic Cards' };
    case 'page.archived':
      return { icon: 'albums', title: 'Card page archived — ' + (name || 'unnamed'), sub: '' };
    case 'web_to_lead.created':
      return {
        icon: 'globe',
        title: 'Website form added — ' + (name || 'unnamed'),
        sub: 'leads captured here land in this workspace',
      };
    case 'campaign.created':
      return { icon: 'megaphone', title: 'Campaign created — ' + (name || 'unnamed'), sub: '' };
    case 'campaign.archived':
      return { icon: 'megaphone', title: 'Campaign archived — ' + (name || 'unnamed'), sub: '' };
    case 'qr_code.created':
      return { icon: 'qr-code', title: 'QR code created — ' + (name || 'unnamed'), sub: '' };
    case 'webhook.created':
    case 'webhook.updated':
    case 'webhook.archived':
      return { icon: 'git-network', title: human(row.action), sub: name };
    case 'funnel.created':
      return { icon: 'git-merge', title: 'Funnel created — ' + (name || 'unnamed'), sub: '' };
    case 'api_key_created':
      return { icon: 'key', title: 'API key created', sub: name };
    case 'api_key_revoked':
      return { icon: 'key', title: 'API key revoked', sub: name };
    case 'api_key_regenerated':
      return { icon: 'key', title: 'API key regenerated', sub: name };
    case 'api_key_revealed':
      return { icon: 'key', title: 'API key revealed', sub: name };
    case 'admin_impersonate':
      return { icon: 'shield-checkmark', title: 'Support signed in to view this workspace', sub: '' };
    default:
      return { icon: 'ellipse', title: human(row.action) || 'Workspace updated', sub: human(row.entity_type) };
  }
}

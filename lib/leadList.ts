import * as http from './http';
import { parseTime, type StatLead } from './leadStats';

const PER_PAGE = 100;

export type LeadPages = { leads: any[]; total: number; /** true when more leads exist than were read */ capped: boolean };

/** Reads GET /leads page by page, newest first, until `enough` says stop or there are no more. */
export async function readLeads(
  maxPages: number,
  enough: (lastPage: any[]) => boolean = () => false,
  onPage?: (leads: any[], total: number) => void,
): Promise<LeadPages> {
  const byId = new Map<string, any>();
  let total = 0, seen = 0;
  for (let page = 1; page <= maxPages; page++) {
    const res: any = await http.getLeads({ page, per_page: PER_PAGE });
    const rows: any[] = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
    seen += rows.length;
    rows.forEach(l => { if (l?.id) byId.set(String(l.id), l); });
    total = typeof res?.total === 'number' ? res.total : Math.max(total, seen);
    const leads = [...byId.values()];
    onPage?.(leads, total);
    if (!rows.length || seen >= total || enough(rows)) return { leads, total, capped: false };
  }
  return { leads: [...byId.values()], total, capped: true };
}

/** Home needs the last 14 days: 7 for the chart and 7 to compare with. */
export function readRecentLeads(now: Date = new Date()): Promise<LeadPages> {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 14).getTime();
  return readLeads(10, rows => {
    const oldest = rows[rows.length - 1]?.created_at;
    return !oldest || parseTime(String(oldest)).getTime() < from;
  });
}

export const leadName = (l: any): string => l?.name || [l?.first_name, l?.last_name].filter(Boolean).join(' ') || l?.email || l?.phone || 'Unnamed lead';

export const toHomeLead = (l: any): StatLead & { name: string; source: string } => ({
  id: String(l.id), createdAt: String(l.created_at ?? ''), name: leadName(l), source: l.source || l.company || '',
});

export const toPerson = (l: any) => ({
  id: String(l.id), name: leadName(l), company: l.company || undefined, phone: l.phone || null, event: l.source || undefined,
  keywords: Array.isArray(l.tags) ? l.tags.filter((t: unknown) => typeof t === 'string').join(' ') : '',
});

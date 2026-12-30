/**
 * Home's numbers and Home's activity list both come from this one function and
 * one list of leads, so they cannot disagree.
 */
export type StatLead = { id: string; createdAt: string };
export type DayCount = { label: string; count: number; isToday: boolean };

/** Server times without a zone are read as UTC. */
export function parseTime(raw: string): Date {
  let s = raw.trim().replace(' ', 'T');
  if (/^\d{4}-\d\d-\d\d$/.test(s)) s += 'T00:00:00';
  s = s.replace(/(\.\d{3})\d+/, '$1');
  if (!/(z|[+-]\d\d:?\d\d)$/i.test(s)) s += 'Z';
  return new Date(s);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayStart = (now: Date, back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime();

export function leadStats<L extends StatLead>(leads: L[], now: Date = new Date()) {
  const timed = leads
    .map(lead => ({ lead, t: parseTime(lead.createdAt).getTime() }))
    .filter(x => !Number.isNaN(x.t))
    .sort((a, b) => b.t - a.t);
  const between = (from: number, to: number) => timed.filter(x => x.t >= from && x.t < to);

  const days: DayCount[] = [];
  for (let back = 6; back >= 0; back--) {
    const from = dayStart(now, back);
    days.push({
      label: back === 0 ? 'Today' : DAYS[new Date(from).getDay()]!,
      count: between(from, dayStart(now, back - 1)).length,
      isToday: back === 0,
    });
  }
  const todayLeads = between(dayStart(now, 0), dayStart(now, -1)).map(x => x.lead);
  const week = days.reduce((sum, d) => sum + d.count, 0);
  const previousWeek = between(dayStart(now, 13), dayStart(now, 6)).length;
  return { today: todayLeads.length, todayLeads, week, previousWeek, days, recent: timed.map(x => x.lead) };
}

export function timeAgo(raw: string, now: Date = new Date()): string {
  const t = parseTime(raw).getTime();
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.floor((now.getTime() - t) / 60000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (t >= dayStart(now, 0)) return `${Math.floor(min / 60)}h ago`;
  if (t >= dayStart(now, 1)) return 'Yesterday';
  const days = Math.round((dayStart(now, 0) - new Date(new Date(t).setHours(0, 0, 0, 0)).getTime()) / 86400000);
  return `${days}d ago`;
}

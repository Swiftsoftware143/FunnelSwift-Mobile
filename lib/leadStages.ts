// The pipeline vocabulary the PHONE shows is the WORKSPACE's, not a copy of the defaults.
//
// Measured 2026-12-05: both stage pickers in the app carried the same seven hardcoded names
// (New … Closed Lost) while the console's "Lead Stages" screen writes the tenant's own list into
// `tenant_settings.lead_stages` and `GET /api/v1/leads?stage=` matches it EXACTLY. A workspace that
// renamed or added a stage therefore had a phone that could not reach its own columns — and could
// write a stage the workspace does not have, which lands the lead in no column on the console board.
//
// The server's list is the only source. The defaults remain ONLY as the honest fallback for a read
// that failed or a workspace that never customised (the API answers the default list in that case,
// so the fallback is what a first-run screen shows before the read lands).
//
// Pure and framework-free so the rule can be exercised without a device.
export const DEFAULT_LEAD_STAGES: string[] = [
  'New',
  'Contacted',
  'Qualified',
  'Proposal',
  'Negotiation',
  'Closed Won',
  'Closed Lost',
];

/** Short label for a stage chip: the well-known ones keep their familiar words, others their name. */
export function stageLabel(stage: string): string {
  switch (stage) {
    case 'Closed Won':
      return 'Won';
    case 'Closed Lost':
      return 'Lost';
    default:
      return stage;
  }
}

/**
 * The stage list to render, from the workspace's `lead_stages` setting.
 *
 * - `settings` is what `GET /api/v1/settings` answers (`{ [key]: value }`); the value may be an
 *   array or a JSON string (both shapes have been written by the console over time).
 * - `extra` is the stage the lead is ALREADY on. It is kept in the list even when the workspace's
 *   vocabulary no longer names it, so an old lead never loses its label and the picker never shows a
 *   selection that is not among its own options.
 * - A malformed/empty document falls back to the defaults rather than painting zero chips: a screen
 *   with no stages would look like a workspace with no pipeline.
 */
export function leadStagesFrom(
  settings: Record<string, any> | null | undefined,
  extra?: string | null,
): string[] {
  let raw: any = settings ? settings.lead_stages : null;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  let list: string[] = [];
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    for (const item of raw) {
      const name = String(item == null ? '' : item).trim();
      if (!name || name.length > 60 || seen.has(name)) continue;
      seen.add(name);
      list.push(name);
      if (list.length >= 12) break;
    }
  }
  if (list.length === 0) list = [...DEFAULT_LEAD_STAGES];

  const current = String(extra == null ? '' : extra).trim();
  if (current && !list.some(s => s.toLowerCase() === current.toLowerCase())) {
    list = [current, ...list];
  }
  return list;
}

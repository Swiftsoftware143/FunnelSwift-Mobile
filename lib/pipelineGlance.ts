/**
 * THE PIPELINE AT A GLANCE — the one thing the phone never showed.
 *
 * `GET /api/v1/dashboard/stats` has answered `leads_by_stage: [{ stage, count }]` since the
 * dashboard existed (`src/handlers/dashboard_handler.rs`, grouped by the lead's own `stage`
 * column). The console draws it; the Home screen only ever read `total_leads`, `leads_today` and
 * `leads_this_week`. So a rep standing in a customer's lobby could see "12 today" and nothing
 * about WHERE those twelve sit — the shape of the pipeline was a desk-only fact even though the
 * phone already had the data in hand.
 *
 * This module turns that answer into display rows. Pure and framework-free, like
 * `lib/leadStages.ts` and `lib/leadsQuery.ts`, so the rules can be exercised without a device:
 *
 *  - a stage with ZERO leads is not "at a glance" information and is dropped;
 *  - the ORDER is the WORKSPACE's own pipeline order (`tenant_settings.lead_stages`), never the
 *    server's `ORDER BY count DESC`, so the strip reads left-to-right like the console board;
 *  - a stage the workspace no longer names (an old lead still sitting on a retired column) is
 *    KEPT and sorted after the known ones by count, so no lead is invisible;
 *  - the server's `Uncategorized` (a lead whose `stage` is NULL) is shown in plain English.
 */

export type StageCount = { stage?: string | null; count?: number | null };

export type PipelineRow = {
  /** The stage exactly as the server/workspace names it — what `GET /leads?stage=` matches. */
  stage: string;
  /** The words on the chip. Equal to `stage` except for the un-filed bucket. */
  label: string;
  count: number;
  /**
   * True when this row can be used as a filter. A NULL `stage` comes back as `Uncategorized`,
   * which `GET /leads?stage=Uncategorized` does NOT match (the column is NULL, not that string),
   * so tapping it would promise rows and show an empty list.
   */
  filterable: boolean;
};

/** The narrowest honest strip: the top few columns, not the whole board. */
export const PIPELINE_MAX_ROWS = 5;

const UNFILED = 'Uncategorized';

function labelFor(stage: string): string {
  if (stage === UNFILED || stage === '') return 'No stage';
  return stage;
}

/**
 * Display rows from the dashboard's `leads_by_stage` plus the workspace's own stage order.
 *
 * `workspaceStages` is what `leadStagesFrom(...)` returns; pass the defaults when the settings read
 * failed — the strip then orders by the defaults, which is what a fresh workspace has anyway.
 * Returns at most `maxRows` rows and the number of stages that did not fit, so the header can say
 * "+3 more" instead of silently truncating the pipeline.
 */
export function pipelineRows(
  byStage: StageCount[] | null | undefined,
  workspaceStages: string[] | null | undefined,
  maxRows: number = PIPELINE_MAX_ROWS,
): { rows: PipelineRow[]; more: number } {
  const totals = new Map<string, { stage: string; count: number }>();

  for (const entry of Array.isArray(byStage) ? byStage : []) {
    if (!entry) continue;
    const raw = entry.stage == null ? UNFILED : String(entry.stage).trim();
    const stage = raw === '' ? UNFILED : raw;
    const n = Number(entry.count);
    if (!Number.isFinite(n) || n <= 0) continue; // a zero column is not glanceable information
    const key = stage.toLowerCase();
    const seen = totals.get(key);
    if (seen) seen.count += n;
    else totals.set(key, { stage, count: n });
  }

  if (totals.size === 0) return { rows: [], more: 0 };

  const order = new Map<string, number>();
  (Array.isArray(workspaceStages) ? workspaceStages : []).forEach((s, i) => {
    const k = String(s == null ? '' : s).trim().toLowerCase();
    if (k && !order.has(k)) order.set(k, i);
  });

  const all = Array.from(totals.values()).sort((a, b) => {
    const ai = order.get(a.stage.toLowerCase());
    const bi = order.get(b.stage.toLowerCase());
    if (ai != null && bi != null) return ai - bi;      // both known: the workspace's order
    if (ai != null) return -1;                          // a known stage always leads an unknown one
    if (bi != null) return 1;
    return b.count - a.count || a.stage.localeCompare(b.stage); // both unknown: biggest first
  });

  const limit = Math.max(1, Math.floor(Number(maxRows) || PIPELINE_MAX_ROWS));
  const rows = all.slice(0, limit).map(r => ({
    stage: r.stage,
    label: labelFor(r.stage),
    count: r.count,
    filterable: r.stage !== UNFILED && r.stage !== '',
  }));

  return { rows, more: Math.max(0, all.length - rows.length) };
}

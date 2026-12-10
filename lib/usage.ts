/**
 * HOW MUCH OF THE PLAN THIS WORKSPACE HAS USED — the phone's missing half of the plan line.
 *
 * `GET /api/v1/me/usage` has answered the counters AND their allowances since 2026-11-19
 * (`features::get_usage_json`, routed at `api_router.rs:275`):
 *
 *   { cards, leads, tags, forms, domains, team, qr_codes, ocr_scans,
 *     limits?: { cards, leads, tags, forms, domains, team, qr_codes, ocr_scans } }
 *
 * The web dashboard draws that strip. The phone did not call the route at all, so a rep in the
 * field could be refused mid-capture ("Your plan does not include more leads") by a ceiling they
 * had no way to see coming — and the Card Scanner, which spends a metered scan per upload, gave
 * no warning at all. Profile showed the plan's NAME and nothing about its headroom.
 *
 * Pure (no React, no network) like `lib/teamRoles.ts` and `lib/pipelineGlance.ts`, so the rules can
 * be exercised outside the app against a real payload.
 *
 * The ceiling semantics are the BACKEND's, read off `features::get_usage_json` and the gates that
 * call `resolved_limit` — they are not this module's invention:
 *
 *   - `limits` ABSENT entirely  -> the plan read failed. Nothing is known about any ceiling, so no
 *     row may claim a limit: every row reads "<n> used" and the card says so. This is what stops a
 *     failed read from telling a customer they have unlimited leads.
 *   - a limit of `null`         -> configured nowhere; every gate reads that as "nothing bounds it"
 *     (allow), so the row says "no limit set" rather than inventing one.
 *   - a limit of `-1`           -> unlimited on the plan.
 *   - a limit of `0`            -> the plan does not include the thing; a count above zero can only
 *     be leftovers from a higher tier, so it is shown, plainly, as not included.
 *   - `used >= limit`           -> full: the next write is refused.
 *   - `used >= 80% of limit`    -> near: the honest warning, because the gate is close.
 */

export type UsagePayload = {
  cards?: number | null;
  leads?: number | null;
  tags?: number | null;
  forms?: number | null;
  domains?: number | null;
  team?: number | null;
  qr_codes?: number | null;
  ocr_scans?: number | null;
  limits?: Partial<Record<UsageKey, number | null>> | null;
} | null;

export type UsageKey =
  | 'leads'
  | 'ocr_scans'
  | 'cards'
  | 'tags'
  | 'team'
  | 'qr_codes'
  | 'forms'
  | 'domains';

export type UsageState = 'unlimited' | 'ok' | 'near' | 'full' | 'not-included' | 'unknown';

export type UsageRow = {
  key: UsageKey;
  /** The words on the row: what the thing is called to a customer, never a column name. */
  label: string;
  /** How many the workspace holds right now. */
  used: number;
  /** The ceiling the GATE compares against; `null` when none bounds it. */
  limit: number | null;
  state: UsageState;
  /** The whole row in one sentence — "340 of 500 used", "Unlimited", "Not in this plan". */
  text: string;
  /** 0..1 for a progress bar; null when there is no meaningful ceiling. */
  progress: number | null;
};

/** The counters a person working from the PHONE can actually hit, in the order they matter. */
const ROWS: Array<{ key: UsageKey; label: string; drivesWarning: boolean }> = [
  { key: 'leads', label: 'Leads', drivesWarning: true },
  { key: 'ocr_scans', label: 'Card scans', drivesWarning: true },
  { key: 'cards', label: 'Cards', drivesWarning: true },
  { key: 'qr_codes', label: 'QR codes', drivesWarning: true },
  { key: 'tags', label: 'Tags', drivesWarning: true },
  // Seats are shown but never drive the warning: a solo workspace holds 1 of 1 seat BY DESIGN
  // (measured on a fresh signup 2026-12-10 — `team: 1`, `limits.team: 1`), so letting it raise the
  // banner would cry wolf on every phone that has one person in it. The Team screen owns seats and
  // already prints used/limit beside the invite door.
  { key: 'team', label: 'Team seats', drivesWarning: false },
];

/** The share of a ceiling at which the customer deserves a warning — the gate is close. */
export const NEAR_LIMIT_RATIO = 0.8;

function countOf(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/**
 * One row from a count and its ceiling. Exported because the screen renders rows built here and a
 * reader can check a single case without the whole payload.
 */
export function usageRow(
  key: UsageKey,
  label: string,
  usedRaw: unknown,
  limitRaw: number | null | undefined,
  limitsKnown: boolean,
): UsageRow {
  const used = countOf(usedRaw);

  // The plan read failed: the count is real, the ceiling is simply not known.
  if (!limitsKnown) {
    return { key, label, used, limit: null, state: 'unknown', text: `${used} used`, progress: null };
  }

  // null = configured nowhere; -1 = unlimited. Both mean "nothing bounds this", said two ways.
  if (limitRaw === null || limitRaw === undefined) {
    return { key, label, used, limit: null, state: 'unlimited', text: `${used} used · no limit set`, progress: null };
  }

  const limit = Math.floor(Number(limitRaw));
  if (!Number.isFinite(limit) || limit === -1) {
    return { key, label, used, limit: null, state: 'unlimited', text: `${used} used · unlimited`, progress: null };
  }

  if (limit <= 0) {
    return {
      key, label, used, limit: 0, state: 'not-included',
      text: used > 0 ? `${used} used · not in this plan` : 'Not in this plan',
      progress: null,
    };
  }

  const progress = Math.min(1, used / limit);
  const state: UsageState = used >= limit ? 'full' : used >= limit * NEAR_LIMIT_RATIO ? 'near' : 'ok';
  return {
    key, label, used, limit, state,
    text: `${used} of ${limit} used`,
    progress,
  };
}

/**
 * The whole card from the server's answer.
 *
 * `rows: []` means "nothing to show" (a failed or empty read) and the screen keeps the card away —
 * it must never paint an allowance nobody measured. The headline is the single sentence above the
 * rows, derived from the WORST row, so it can only ever say what a row already proves.
 */
export function usageCard(payload: UsagePayload): {
  rows: UsageRow[];
  headline: string;
  /** True when at least one ceiling is full or near — the card then offers the plans door. */
  warn: boolean;
} {
  if (!payload || typeof payload !== 'object') {
    return { rows: [], headline: '', warn: false };
  }

  const limitsKnown = !!payload.limits && typeof payload.limits === 'object';
  const limits: Partial<Record<UsageKey, number | null>> = limitsKnown ? (payload.limits as any) : {};

  // A counter the server did not send is not shown, and never becomes a 0: an answer that carries
  // no counters at all must paint nothing rather than six rows of "0 used".
  const rows = ROWS
    .filter(r => (payload as any)[r.key] !== undefined && (payload as any)[r.key] !== null)
    .map(r => usageRow(r.key, r.label, (payload as any)[r.key], limits[r.key], limitsKnown));
  if (rows.length === 0) return { rows: [], headline: '', warn: false };

  const drives = new Set(ROWS.filter(r => r.drivesWarning).map(r => r.key));

  const full = rows.filter(r => r.state === 'full' && drives.has(r.key));
  const near = rows.filter(r => r.state === 'near' && drives.has(r.key));

  let headline: string;
  if (full.length > 0) {
    headline = `${full.map(r => r.label).join(', ')} ${full.length === 1 ? 'is' : 'are'} at the limit — the next one will be refused.`;
  } else if (near.length > 0) {
    headline = `Close to the limit on ${near.map(r => r.label).join(', ')}.`;
  } else if (!limitsKnown) {
    headline = 'Your counts, read from the server. The plan’s allowances could not be read just now.';
  } else {
    // Says exactly what the rows above it prove — no claim about allowances a 0/0 row shows as
    // "not in this plan".
    headline = 'Nothing is near a limit.';
  }

  return { rows, headline, warn: full.length > 0 || near.length > 0 };
}

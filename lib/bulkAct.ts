/**
 * ACTING ON SEVERAL LEADS AT ONCE — the rule behind the Leads list's bulk stage and bulk tag.
 *
 * WHY THIS EXISTS (2026-12-10): the phone grew a multi-select on the Leads list so a rep could
 * clear duplicates in one go, but the ONLY thing a pick could do was delete. FunnelSwift's stage
 * and tag doors are per-lead routes —
 *   `POST /leads/:id/stage { stage }`  (records the move in `activity_log`, pushes `lead.updated`)
 *   `POST /leads/:id/tags  { tags: [names], remove: [names] }`  (runs the tag RULES, provisioning,
 *   affiliate attribution and the cross-app sync — `apply_lead_tags`)
 * — and both are exactly what a rep wants after an event: "everyone I met today is Contacted" and
 * "tag them all Trade Show". Doing that by hand is one screen per lead.
 *
 * The loop must not invent a result. Each lead is its own request to a real door, so the outcome is
 * counted from the ANSWERS: how many the server accepted, how many it refused, and the first reason
 * it gave. A run where nothing succeeded says nothing changed — it never reports a partial pick as
 * a success.
 *
 * Pure (no React, no network) like `lib/bulkSelect.ts` and `lib/usage.ts`, so the counting rules can
 * be executed outside the app against real payloads.
 */

/** What one lead's call answered. `ok` is the server's answer, not an assumption. */
export type BulkItemResult = {
  id: string;
  ok: boolean;
  /** The server's own sentence when it refused (ApiError.message), for the first failure only. */
  message?: string;
};

export type BulkOutcome = {
  total: number;
  changed: number;
  failed: number;
  /** True only when every lead's call was accepted. */
  complete: boolean;
  /** The dialog title: short, and never a claim the answers do not support. */
  title: string;
  /** The sentence under it: counts first, then the first refusal's own reason. */
  sentence: string;
};

/**
 * The ids a bulk action should attempt: trimmed, non-empty, de-duplicated, in pick order.
 * A pick can hold the same id twice only through a bug, but a duplicate would fire the same stage
 * move twice and write two activity rows, so it is removed here rather than trusted.
 */
export function pickIds(ids: string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(ids) ? ids : []) {
    const id = raw == null ? '' : String(raw).trim();
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** How many of the answers carry each verdict. Independently checkable from the answers list. */
export function tally(results: BulkItemResult[] | null | undefined): { total: number; changed: number; failed: number } {
  const rows = Array.isArray(results) ? results : [];
  let changed = 0;
  for (const r of rows) if (r && r.ok) changed += 1;
  return { total: rows.length, changed, failed: rows.length - changed };
}

/**
 * The plain-English result of a bulk action.
 *
 * `done` is the past tense the screen must use ("moved to Contacted", "tagged"), supplied by the
 * caller so this module never composes a promise about a door it does not know. The first refusal
 * is quoted because the server's own sentence is the only explanation the rep can act on.
 */
export function outcome(
  results: BulkItemResult[] | null | undefined,
  done: string,
): BulkOutcome {
  const counts = tally(results);
  const failedRows = (Array.isArray(results) ? results : []).filter(r => r && !r.ok);
  const firstReason = failedRows.length > 0 ? String(failedRows[0].message || '').trim() : '';
  const reason = firstReason ? firstReason.slice(0, 140) : '';

  if (counts.total === 0) {
    return {
      ...counts,
      complete: false,
      title: 'Nothing to change',
      sentence: 'No leads were picked, so nothing was sent.',
    };
  }

  if (counts.changed === counts.total) {
    return {
      ...counts,
      complete: true,
      title: 'Done',
      sentence:
        counts.total === 1
          ? `The lead was ${done}.`
          : `All ${counts.total} leads were ${done}.`,
    };
  }

  if (counts.changed === 0) {
    return {
      ...counts,
      complete: false,
      title: 'Nothing was changed',
      sentence:
        counts.total === 1
          ? `The lead was not ${done}${reason ? `: ${reason}` : '.'}`
          : `None of the ${counts.total} leads were ${done}${reason ? `: ${reason}` : '.'}`,
    };
  }

  return {
    ...counts,
    complete: false,
    title: 'Partly done',
    sentence:
      `${counts.changed} of ${counts.total} leads ${counts.changed === 1 ? 'was' : 'were'} ${done}. ` +
      `${counts.failed} could not be changed${reason ? `: ${reason}` : '.'}`,
  };
}

/** The label on the sheet's apply button, so the door says how many it will touch. */
export function applyLabel(count: number, verb: string): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (n === 0) return 'Nothing selected';
  return n === 1 ? `${verb} 1 lead` : `${verb} ${n} leads`;
}

type Settled<T> = { item: T; ok: boolean; value?: any; error?: string };

/**
 * Run one request per item, at most `limit` at a time, and report each verdict.
 *
 * Bounded on purpose: a rep can pick fifty leads and this phone shares one workspace's rate limit
 * with every other device in it. A burst of fifty parallel writes is how a session gets throttled
 * mid-way, so the pool is small and the answers are collected in pick order either way.
 */
export async function runLimited<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<any>,
): Promise<Settled<T>[]> {
  const list = Array.isArray(items) ? items : [];
  const width = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 4, 8));
  const results: Settled<T>[] = new Array(list.length);
  let next = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= list.length) return;
      const item = list[i];
      try {
        const value = await fn(item);
        results[i] = { item, ok: true, value };
      } catch (err: any) {
        results[i] = { item, ok: false, error: err?.message || 'The server refused it.' };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(width, list.length) }, worker));
  return results;
}

/** Turn the pooled answers into the rows `outcome` counts, keeping the server's own reason. */
export function toItemResults(settled: Settled<string>[] | null | undefined): BulkItemResult[] {
  return (Array.isArray(settled) ? settled : []).map(s => ({
    id: String(s?.item ?? ''),
    ok: !!s?.ok,
    message: s?.ok ? undefined : s?.error,
  }));
}

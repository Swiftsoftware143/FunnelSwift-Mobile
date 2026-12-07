/**
 * WHICH QUESTION THE LEADS LIST IS ASKING — the rule behind the search box and the stage chips.
 *
 * Measured 2026-12-07 against the 1.0.50 build: both controls set React state and NOTHING asked
 * the server again. A rep typed a name into search and the list did not move; a rep tapped a stage
 * chip, the chip highlighted, and the rows stayed the previous ones until the tab was left and
 * re-entered (the focus reload was the only thing that ever refreshed them). The server-side
 * filters were already right — `GET /leads` has filtered `search` and `stage` since 2026-10-18 —
 * the phone simply never sent them when the question changed.
 *
 * Kept pure (no React, no network) so the rule can be executed outside the app, the same way
 * lib/leadContract.ts, lib/leadOwner.ts and lib/leadStages.ts are: a reader can prove with a
 * matrix that a new question reloads page 1 and an unchanged one does not.
 */

export type LeadsFilter = {
  /** The typed search term, trimmed. '' means "no search". */
  search: string;
  /** A stage from the workspace's own pipeline, or 'all' for "every stage". */
  stage: string;
};

/** One page of GET /leads. The list asks for this many and never more. */
export const LEADS_PAGE_SIZE = 25;

/**
 * The filter a screen state means. `all` (and an empty string) is the unfiltered question, so a
 * chip called 'all' and the initial state can never look like two different filters.
 */
export function filterOf(
  search: string | null | undefined,
  stage: string | null | undefined,
): LeadsFilter {
  const s = (search || '').trim();
  const rawStage = (stage || '').trim();
  return { search: s, stage: rawStage === '' ? 'all' : rawStage };
}

/** True when `next` is a DIFFERENT question than `prev` — i.e. page 1 must be asked again. */
export function filterChanged(prev: LeadsFilter, next: LeadsFilter): boolean {
  return prev.search !== next.search || prev.stage !== next.stage;
}

/**
 * The params GET /leads takes. 'all' is "do not filter by stage" and must travel as absent, not as
 * the literal string, or the server would match a stage literally named "all" (it has none) and
 * answer an empty list.
 */
export function leadsParams(
  page: number,
  perPage: number,
  filter: LeadsFilter,
): { page: number; per_page: number; search?: string; stage?: string } {
  const p: { page: number; per_page: number; search?: string; stage?: string } = {
    page,
    per_page: perPage,
  };
  if (filter.search) p.search = filter.search;
  if (filter.stage !== 'all') p.stage = filter.stage;
  return p;
}

/**
 * WHICH LEADS THE REP HAS PICKED — the rule behind the Leads list's select mode.
 *
 * WHY THIS EXISTS (measured 2026-12-10): FunnelSwift has served a tenant-scoped bulk door since
 * the console's bulk bar shipped — `POST /api/v1/bulk/leads { ids: [...] }` answers
 * `{ deleted, message }` and deletes row by row inside the caller's own workspace
 * (`src/handlers/bulk_handler.rs`). The phone had no multi-select at all, so a rep who captured
 * forty badge scans at a show, or a stack of duplicates, had to open each lead and delete it one
 * at a time — a backend capability with no surface on the device the capture happened on.
 *
 * The rules the screen must not invent:
 *  - a selection is a set of lead IDS, never row indexes: the list is paginated and re-asked on
 *    focus, so "row 3" means a different lead a second later;
 *  - "select all" means every lead ON THE LOADED PAGES, never "all leads in the workspace" —
 *    the app only knows the rows it has been given;
 *  - the delete sentence is the SERVER's count, not the pick count: the door answers how many
 *    rows it actually removed, and a partial answer must say so instead of claiming success.
 *
 * Kept pure (no React, no network) so the rule can be executed outside the app, the same way
 * lib/leadsQuery.ts and lib/teamRoles.ts are.
 */

/** Add or remove one lead id. Order is stable (a pick appends, an unpick removes). */
export function toggleSelected(selected: string[], id: string): string[] {
  if (!id) return selected;
  return selected.includes(id) ? selected.filter(s => s !== id) : [...selected, id];
}

export function isSelected(selected: string[], id: string): boolean {
  return !!id && selected.includes(id);
}

/** The ids of the rows currently on screen, in list order, without blanks or duplicates. */
export function pageIds(rows: Array<{ id?: string | null } | null | undefined>): string[] {
  const out: string[] = [];
  for (const row of rows || []) {
    const id = row && row.id ? String(row.id) : '';
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** True when every row on screen is picked. An empty page is never "all selected". */
export function allOnPageSelected(selected: string[], ids: string[]): boolean {
  return ids.length > 0 && ids.every(id => selected.includes(id));
}

/**
 * "Select all" on the loaded rows. When every row is already picked, the same control clears
 * just those rows (rows picked on a previous page stay picked).
 */
export function toggleAllOnPage(selected: string[], ids: string[]): string[] {
  if (allOnPageSelected(selected, ids)) {
    return selected.filter(id => !ids.includes(id));
  }
  const out = [...selected];
  for (const id of ids) if (!out.includes(id)) out.push(id);
  return out;
}

/** The header line. One lead is singular; the pick count is the rep's, not the server's. */
export function selectionLabel(count: number): string {
  const n = Math.max(0, Math.floor(count || 0));
  if (n === 0) return 'Select leads';
  return n === 1 ? '1 lead selected' : `${n} leads selected`;
}

/**
 * The confirmation the rep must read before anything is deleted. Deletion is permanent — there
 * is no undo in the app — so the copy names the count and the workspace, and never softens it.
 */
export function deletePrompt(count: number): { title: string; message: string } {
  const n = Math.max(0, Math.floor(count || 0));
  const what = n === 1 ? '1 lead' : `${n} leads`;
  return {
    title: n === 1 ? 'Delete this lead?' : `Delete ${n} leads?`,
    message: `This permanently removes ${what} from this workspace. It cannot be undone.`,
  };
}

/**
 * What to tell the rep after the server answered.
 *
 * `deleted` is the door's own rows-affected count. A missing or non-numeric answer is UNKNOWN:
 * the copy then says the outcome could not be confirmed and the list must be refreshed, rather
 * than claiming rows are gone that may still be there. A partial delete names both numbers.
 */
export function deleteOutcome(
  requested: number,
  answer: unknown,
): { deleted: number | null; complete: boolean; sentence: string } {
  const asked = Math.max(0, Math.floor(requested || 0));
  const raw = (answer as { deleted?: unknown } | null | undefined)?.deleted;
  const deleted =
    typeof raw === 'number' && isFinite(raw) && raw >= 0 ? Math.floor(raw) : null;
  if (deleted === null) {
    return {
      deleted: null,
      complete: false,
      sentence: 'The server did not confirm how many were deleted. Pull to refresh to see what remains.',
    };
  }
  if (deleted >= asked) {
    return {
      deleted,
      complete: true,
      sentence: deleted === 1 ? 'Lead deleted.' : `${deleted} leads deleted.`,
    };
  }
  return {
    deleted,
    complete: false,
    sentence:
      `Deleted ${deleted} of ${asked}. The rest could not be removed — ` +
      'pull to refresh to see what remains.',
  };
}

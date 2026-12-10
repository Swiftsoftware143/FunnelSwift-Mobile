/**
 * EXPORT THE WORKSPACE'S LEADS FROM THE PHONE.
 *
 * WHY THIS FILE EXISTS (2026-12-10): FunnelSwift has streamed a real CSV from
 * `GET /api/v1/leads/export?format=csv` since the export was repaired (it used to answer a JSON body
 * for every format, so a `.csv` file held JSON). The web console has the button. The phone — where a
 * small-business owner actually works — had no export at all, so "get my leads out of here" meant
 * finding a desk. This is the pure half: the file's name, what a downloaded body means, and the two
 * sentences the screen shows, so the rules can be exercised without a device.
 *
 * MEASURED CONTRACT (proven live 2026-12-10 against funnelswift.net, probe workspace torn down):
 *   200  text/csv; charset=utf-8   -> the body IS the file, first line
 *                                     "Name,Email,Phone,Company,Source,Stage,Status,Score,Notes,Created"
 *   402  {"error": "...", "status": 402} -> the plan does not include `has_import_export`; the
 *                                     sentence already names the tier that does and points at Upgrade.
 *   200  with `q=`                 -> the FILE narrows exactly like the list's search box.
 */

export const CSV_HEADER =
  'Name,Email,Phone,Company,Source,Stage,Status,Score,Notes,Created';

/** `leads-2026-12-10.csv` — the same shape the server names the attachment. */
export function exportFilename(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `leads-${y}-${m}-${d}.csv`;
}

/**
 * How many LEADS the file carries: every non-empty line except the header.
 *
 * Counted from the body the server sent, never from the screen's `total` — the two disagree when a
 * search term is active (the file honours `q`, the list is paged), and the number the customer reads
 * must be the number in the file they now hold.
 */
export function countLeads(csv: string | null | undefined): number {
  if (!csv) return 0;
  const lines = csv.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length === 0) return 0;
  const hasHeader = lines[0].trim().toLowerCase().startsWith('name,');
  return Math.max(0, lines.length - (hasHeader ? 1 : 0));
}

/** True only when the body really is the CSV the export route streams. */
export function looksLikeCsv(csv: string | null | undefined): boolean {
  if (!csv) return false;
  return csv.trimStart().toLowerCase().startsWith('name,');
}

/**
 * The plan refusal. The server's own sentence is the one to show — it names the tier that includes
 * the export and the Upgrade door — so this only supplies a fallback for a bare 402 body.
 */
export function planRefusalSentence(serverSentence: string | null | undefined): string {
  const sentence = (serverSentence || '').trim();
  if (sentence) return sentence;
  return 'Lead export is not included in your current plan. Open Upgrade to see the plans that include it.';
}

/** What the customer reads once the file is on their phone. */
export function savedSentence(count: number, filename: string, where?: string): string {
  const leads = count === 1 ? '1 lead' : `${count} leads`;
  const place = (where || '').trim();
  return place
    ? `Saved ${leads} to ${filename} in ${place}.`
    : `Saved ${leads} to ${filename}.`;
}

/** What the screen says when the workspace (or the search) has nothing to put in a file. */
export function emptySentence(searching: boolean): string {
  return searching
    ? 'No lead matches that search, so there is nothing to export. Clear the search box and try again.'
    : 'This workspace has no leads yet, so there is nothing to export.';
}

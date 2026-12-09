/**
 * A WEBSITE FORM'S OWN ACTIONS — rename it, pause it, delete it.
 *
 * Measured 2026-12-09 against the 1.0.56 build: the Integrations screen could CREATE a website form
 * and show the code to paste, and nothing else. The API has carried
 * `PUT /api/v1/web-to-lead/configs/:id` (rename, and `is_active` to pause or resume) and
 * `DELETE /api/v1/web-to-lead/configs/:id` the whole time — `lib/http.ts` even ships
 * `updateWebToLeadConfig` / `deleteWebToLeadConfig` — but no screen ever called either. So a rep who
 * mistyped a form's name on the phone, or made a test form, could only fix it from a browser; and a
 * form switched OFF in the web console still read as live on the phone, so the customer kept pasting
 * a code that stores nothing while the screen implied every submission was saved.
 *
 * Kept pure (no React, no network) so the rules can be executed outside the app, the same way
 * lib/leadContract.ts, lib/leadStages.ts and lib/leadsQuery.ts are.
 */

/** One row of `GET /web-to-lead/configs` — the fields these rules read. */
export type WebForm = {
  id: string;
  name?: string;
  is_active?: boolean;
};

/**
 * The form's own column width — `web_to_lead_configs.name` is `varchar(255)`, the same cap the
 * server's own writer enforces (`security::lead_fields::TEXT_CHARS`).
 */
export const FORM_NAME_MAX = 255;

/**
 * The name to STORE, or null when there is nothing to store.
 *
 * Mirrors the server's rule rather than letting it answer 422: drop control characters (a NUL byte
 * cannot be stored in a Postgres text column at all), collapse runs of whitespace, trim, then cut to
 * the column width. A name that is empty after trimming is refused HERE — a nameless form is
 * indistinguishable from the next one in the list, which is the whole reason to rename.
 */
export function normaliseFormName(raw: string | null | undefined): string | null {
  const cleaned = (raw || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, FORM_NAME_MAX);
}

/**
 * A paused form saves nothing, and the API says so with `is_active: false`.
 *
 * Only an explicit `false` counts: an answer that omits the column must not paint "Paused" over a
 * live form, because this badge is the only thing telling the customer why the form on their own
 * site stopped producing leads.
 */
export function isFormPaused(form: WebForm | null | undefined): boolean {
  return !!form && form.is_active === false;
}

/**
 * The PUT body that flips the switch, plus the state it turns the form INTO.
 *
 * Paused resumes, live pauses. Derived from the row the server just sent, never from what the
 * screen last painted, so a change made elsewhere (the web console) cannot make the phone toggle
 * into the state it is already in.
 */
export function toggleFormActive(form: WebForm): { body: { is_active: boolean }; next: boolean } {
  const next = isFormPaused(form);
  return { body: { is_active: next }, next };
}

/** The PUT body for a rename, or null when the typed name shrinks to nothing. */
export function renameBody(raw: string | null | undefined): { name: string } | null {
  const name = normaliseFormName(raw);
  return name ? { name } : null;
}

/** What the row says about the form's state, in the customer's own words. */
export function formStateLine(form: WebForm): string {
  return isFormPaused(form)
    ? 'Paused — the code on your site still shows, but new visitors are NOT saved.'
    : 'Live — every submission is saved to your CRM as a lead.';
}

/**
 * The sentence a delete confirmation must carry.
 *
 * Deleting removes the row the public endpoint resolves by `public_key`, so the snippet on the
 * customer's page stops working the moment it succeeds — the honest sentence says that, says the
 * leads already captured are untouched, and says it cannot be undone.
 */
export function deleteWarning(form: WebForm): string {
  const name = (form.name || '').trim() || 'this form';
  return `“${name}” and its code stop working immediately. Leads already captured stay in your CRM. This cannot be undone.`;
}

/**
 * Build the body of `PUT /api/v1/leads/:id` from the Lead Detail edit form.
 *
 * Why this file exists (measured 2026-12-01): the stage selector on the lead screen wrote only
 * local state. Choosing "Closed Won" highlighted the chip, the save answered "Lead updated
 * successfully" — and the request carried no `stage` at all, so the server row never moved and the
 * next refresh painted the old stage. Moving a lead through the pipeline is the point of a CRM, so
 * the stage now travels with the same request as the edited fields.
 *
 * Kept as a pure function (no React, no network) so the payload can be executed and checked outside
 * the app as well as by the screen.
 */

import { tagWriteFor } from './tagIds';
export type LeadLike = Record<string, any>;

/**
 * The lead fields that are NOT columns on `leads`.
 *
 * `PUT /api/v1/leads/:id` deserialises `UpdateLeadRequest` (FunnelSwift src/models/lead.rs):
 * name, first_name, last_name, email, phone, company, status, stage, source, tags, notes,
 * assigned_to, score, custom_fields, tag_ids. serde DROPS any other key without an error, so a
 * value sent top-level as `website` answered 200 and was never stored — the rep read "Lead updated
 * successfully" and the edit was gone on the next refresh.
 *
 * The capture form already puts these four into `custom_fields` (a scanned business card's
 * website/address/title/social), so that is where an edit has to travel too — otherwise the two
 * halves of one field disagree: capture writes custom_fields, the lead screen wrote (and lost) a
 * top-level key, and nothing read the captured value back.
 */
export const CUSTOM_FIELD_KEYS = ['website', 'address', 'title', 'social'] as const;

/** The stage a lead is in, using the same fallback the screen paints. */
export function currentStageOf(lead: LeadLike): string {
  return (lead && (lead.stage || lead.status)) || 'New';
}

/**
 * One of the fields above, read where it actually lives.
 *
 * `custom_fields` wins because that is what the capture form writes. The top-level fallback keeps
 * a row written by an older build (or by hand) visible instead of silently blank.
 */
export function customValue(lead: LeadLike, key: string): string {
  const cf = lead && lead.custom_fields;
  if (cf && typeof cf === 'object' && cf[key] != null) return String(cf[key]);
  return lead && lead[key] != null ? String(lead[key]) : '';
}

export function buildLeadUpdate(
  lead: LeadLike,
  editForm: Record<string, string>,
  selectedTags: string[],
  // The workspace's tag catalogue (GET /api/v1/tags rows: {id,name}). Supplied so the payload can
  // carry `tag_ids`, which is the ONLY shape the server's tag writer acts on — a `tags` name list
  // is stored and then no rule, provisioning or attribution runs (measured 2026-12-07).
  tagCatalogue?: Array<{ id?: string; name?: string }> | null,
): Record<string, any> {
  const payload: Record<string, any> = {};
  // A null/undefined form value is NOT an edit: the live lead carries nulls for empty columns, and
  // spreading it into the form would otherwise send `company: null` — wiping data the rep never
  // touched. Only strings the rep actually has in a field count.
  const isEdit = (v: any) => v !== undefined && v !== null;
  const base = ['name', 'email', 'phone', 'company', 'source', 'notes'];
  for (const key of base) {
    if (isEdit(editForm[key]) && editForm[key] !== (lead[key] || '')) {
      payload[key] = editForm[key];
    }
  }

  // `first_name` / `last_name` ARE columns of `leads`, so they stay top-level.
  for (const key of ['first_name', 'last_name']) {
    if (isEdit(editForm[key]) && editForm[key] !== '' && editForm[key] !== (lead[key] || '')) {
      payload[key] = editForm[key];
    }
  }

  // Everything else the "Add Field" chips offer is NOT a column: it goes into `custom_fields`,
  // merged onto whatever the lead already carries so editing one does not wipe the others.
  const existingCustom =
    lead.custom_fields && typeof lead.custom_fields === 'object' && !Array.isArray(lead.custom_fields)
      ? { ...lead.custom_fields }
      : {};
  let customChanged = false;
  for (const key of CUSTOM_FIELD_KEYS) {
    // hasOwnProperty, not a truthiness test: clearing a field is a real edit, and an empty string
    // is how the rep says "this is no longer right".
    if (Object.prototype.hasOwnProperty.call(editForm, key) && editForm[key] !== customValue(lead, key)) {
      existingCustom[key] = editForm[key];
      customChanged = true;
    }
  }
  if (customChanged) {
    payload.custom_fields = existingCustom;
  }

  // The stage does NOT travel here. `PUT /leads/:id` writes the column with no side effects, so a
  // move sent this way never reached the workspace's activity feed and never synced to a connected
  // CoreSwift CRM (measured live 2026-12-07). `buildStageMove` returns the destination and the screen
  // sends it to the stage door, which does both. `stage` stays a field of the FORM and a display
  // value; it is not part of this body.

  const currentTags: string[] = Array.isArray(lead.tags) ? [...lead.tags] : [];
  const nextTags: string[] = [...selectedTags];
  if (JSON.stringify(currentTags.sort()) !== JSON.stringify(nextTags.sort())) {
    // IDs where the catalogue knows the name (the server acts on those), names only for freehand.
    Object.assign(payload, tagWriteFor(nextTags, tagCatalogue));
  }

  return payload;
}

/**
 * The stage the rep picked, when it differs from the one the lead is on — otherwise null.
 *
 * Sent to `POST /leads/:id/stage` (see `http.updateLeadStage`), never inside the field update:
 * that route is what writes the `stage_change` activity row and enqueues the CRM push, and a stage
 * moved silently through the field update is a move the workspace never learns about.
 */
export function buildStageMove(lead: LeadLike, editForm: Record<string, string>): string | null {
  const next = (editForm && editForm.stage) || '';
  if (!next) return null;
  return next === currentStageOf(lead) ? null : next;
}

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
export type LeadLike = Record<string, any>;

/** The stage a lead is in, using the same fallback the screen paints. */
export function currentStageOf(lead: LeadLike): string {
  return (lead && (lead.stage || lead.status)) || 'New';
}

export function buildLeadUpdate(
  lead: LeadLike,
  editForm: Record<string, string>,
  selectedTags: string[],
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

  const addable = ['first_name', 'last_name', 'website', 'address', 'title', 'social'];
  for (const key of addable) {
    if (isEdit(editForm[key]) && editForm[key] !== '' && editForm[key] !== (lead[key] || '')) {
      payload[key] = editForm[key];
    }
  }

  // The stage is a first-class edit, not a display-only chip.
  const nextStage = editForm.stage;
  if (nextStage && nextStage !== currentStageOf(lead)) {
    payload.stage = nextStage;
  }

  const currentTags: string[] = Array.isArray(lead.tags) ? [...lead.tags] : [];
  const nextTags: string[] = [...selectedTags];
  if (JSON.stringify(currentTags.sort()) !== JSON.stringify(nextTags.sort())) {
    payload.tags = nextTags;
  }

  return payload;
}

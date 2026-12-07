// WHO OWNS A LEAD — the phone's missing half of the CRM.
//
// Measured 2026-12-07 against the live API: the server serves both halves already —
//   GET  /api/v1/team/members -> { members: [{id, name, email, role, is_owner}], seats, you }
//   POST /api/v1/leads/:id/assign  { assigned_to: <uuid|null> } -> { message, assigned_to }
// — and the phone had neither: Lead Detail never showed `assigned_to` and nothing could set it.
// A rep capturing leads on site could not see whose lead they were about to work, and a manager
// could not hand one to a teammate from the phone at all.
//
// Kept pure (no React, no network) so the rule can be executed outside the app, the same way
// lib/leadUpdate.ts and lib/leadStages.ts are.

export type TeamMember = {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  is_owner?: boolean;
};

/** The members list from GET /team/members, or [] for a failed/odd read. */
export function teamMembersFrom(response: any): TeamMember[] {
  const rows = response && Array.isArray(response.members) ? response.members : [];
  return rows
    .filter((m: any) => m && typeof m.id === 'string' && m.id.trim() !== '')
    .map((m: any) => ({
      id: String(m.id),
      name: typeof m.name === 'string' ? m.name : '',
      email: typeof m.email === 'string' ? m.email : '',
      role: typeof m.role === 'string' ? m.role : '',
      is_owner: m.is_owner === true,
    }));
}

/** The lead's owner id, normalised: an empty or absent value is "nobody". */
export function ownerIdOf(lead: any): string | null {
  const raw = lead ? lead.assigned_to : null;
  if (raw == null) return null;
  const s = String(raw).trim();
  return s === '' ? null : s;
}

/**
 * The owner, in a person's words.
 *
 * - A member the list knows -> their name (or their email when they have no name).
 * - An id the list does not carry (a disabled login, or a stale assignment) -> "Assigned to a
 *   teammate". Never the raw uuid: an identifier on screen tells the rep nothing.
 * - Nobody -> "Unassigned".
 */
export function ownerLabelOf(lead: any, members: TeamMember[]): string {
  const id = ownerIdOf(lead);
  if (!id) return 'Unassigned';
  const match = members.find(m => m.id === id);
  if (!match) return 'Assigned to a teammate';
  const name = (match.name || '').trim();
  if (name) return name;
  return (match.email || '').trim() || 'Assigned to a teammate';
}

/** True when the rep picked a different owner than the lead currently carries. */
export function ownerChanged(lead: any, selection: string | null): boolean {
  const current = ownerIdOf(lead) || '';
  const next = selection == null ? '' : String(selection).trim();
  return current !== next;
}

/** The body of POST /leads/:id/assign: null is a real value (unassign), not "leave it". */
export function assignBody(selection: string | null): { assigned_to: string | null } {
  const s = selection == null ? '' : String(selection).trim();
  return { assigned_to: s === '' ? null : s };
}

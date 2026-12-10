/**
 * The workspace TEAM, as the phone must show it.
 *
 * WHY THIS FILE EXISTS (2026-12-09): the server has carried the whole team surface since
 * 2026-10-31 — invite, change role, remove, re-issue login details (`src/handlers/team_handler.rs`
 * on FunnelSwift). The mobile app only ever READ `GET /team/members` so a lead could be handed to a
 * teammate that already existed. A customer who hired somebody while away from a desk had no way to
 * add them: four backend routes with no surface on the phone, which is where a small-business owner
 * actually works.
 *
 * Everything here is pure (no React, no network) so the rules — which roles a customer may hand
 * out, who may manage the team, what the seat counter says, what the invite answer means — can be
 * exercised without a device.
 */

export type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  is_owner?: boolean;
};

export type TeamSeats = {
  used?: number | null;
  limit?: number | null;
  best_limit?: number | null;
};

export type TeamRoster = {
  members?: TeamMember[];
  you?: string;
  seats?: TeamSeats | null;
};

export type InviteOutcome = {
  id?: string;
  email?: string;
  name?: string;
  role?: string;
  credentials_emailed?: boolean;
  withheld?: boolean;
  handover_password?: string | null;
  detail?: string;
};

/**
 * The roles a CUSTOMER may hand out.
 *
 * `admin` is deliberately absent: on this fleet `users.role = 'admin'` is the PLATFORM operator and
 * opens every `/api/v1/admin/*` handler, so the server refuses it at the customer doors
 * (`customer_role` in team_handler.rs). Offering it here would be a button that always answers 400.
 */
export const CUSTOMER_ROLES: Array<{ value: string; label: string; hint: string }> = [
  { value: 'user', label: 'Member', hint: 'Works the leads they are given' },
  { value: 'business_user', label: 'Business user', hint: 'Works leads and forms' },
  { value: 'company_admin', label: 'Admin', hint: 'Manages the team and settings' },
];

/** A member's level in words. Never a bare `user` — the owner reads "Owner". */
export function roleLabel(member: Pick<TeamMember, 'role' | 'is_owner'> | null | undefined): string {
  if (!member) return '';
  if (member.is_owner) return 'Owner';
  switch (String(member.role || '').toLowerCase()) {
    case 'company_admin':
      return 'Admin';
    case 'business_user':
      return 'Business user';
    case 'user':
      return 'Member';
    case 'admin':
      return 'Admin';
    default:
      return member.role || 'Member';
  }
}

/**
 * Whether the signed-in person may add, change or remove teammates.
 *
 * The server decides with the same rule (`may_invite`): the workspace CREATOR (the oldest active
 * person, whom the roster marks `is_owner`), a `company_admin`, or the platform operator. Signup
 * writes the creator's role as `user`, so a role list alone would tell the workspace owner they may
 * not manage their own team — which is why `is_owner` from the roster is the decisive field.
 */
export function canManageTeam(roster: TeamRoster | null | undefined): boolean {
  const you = roster?.you;
  if (!you) return false;
  const me = (roster?.members || []).find(m => m && m.id === you);
  if (!me) return false;
  return me.is_owner === true || String(me.role || '').toLowerCase() === 'company_admin';
}

/** The caller's own row, so the screen never offers to remove or demote itself. */
export function selfMember(roster: TeamRoster | null | undefined): TeamMember | null {
  const you = roster?.you;
  if (!you) return null;
  return (roster?.members || []).find(m => m && m.id === you) || null;
}

/**
 * The seat counter, from the number the INVITE enforces (`remaining_headroom` server-side).
 *
 * `null` limit means unlimited (or not configured); the older code printed nothing at all, so a
 * full workspace only learned that by pressing Add and reading a refusal.
 */
export function seatLine(seats: TeamSeats | null | undefined, count: number): string {
  const used = typeof seats?.used === 'number' ? seats!.used! : count;
  const limit = seats?.limit;
  if (limit === null || limit === undefined) {
    return `${used} ${used === 1 ? 'person' : 'people'} on this workspace · unlimited seats`;
  }
  if (limit <= 0) return `${used} ${used === 1 ? 'person' : 'people'} on this workspace`;
  return `${used} of ${limit} ${limit === 1 ? 'seat' : 'seats'} used`;
}

/** Whether one more teammate fits under the plan's own allowance. */
export function hasSeatLeft(seats: TeamSeats | null | undefined, count: number): boolean {
  const used = typeof seats?.used === 'number' ? seats!.used! : count;
  const limit = seats?.limit;
  if (limit === null || limit === undefined) return true;
  if (limit <= 0) return false;
  return used < limit;
}

/** A plain address check, the same shape the server's normaliser accepts (something@domain.tld). */
export function validInviteEmail(email: string): boolean {
  const v = String(email || '').trim();
  if (!v || v.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

/** What the form must say before it posts; null means "send it". */
export function inviteProblem(input: { name?: string; email: string; role?: string }): string | null {
  const email = String(input.email || '').trim();
  if (!email) return 'Enter the email address you want to invite.';
  if (!validInviteEmail(email)) return 'That does not look like an email address.';
  const role = String(input.role || 'user').toLowerCase();
  if (!CUSTOMER_ROLES.some(r => r.value === role)) return 'Choose the level this person should have.';
  return null;
}

/**
 * The sentence after an invite, from the SERVER's answer — never a promise the app cannot keep.
 *
 * `credentials_emailed === true` means the provider accepted the message. `withheld` means the
 * address is a reserved/probe address and nothing was even attempted; otherwise the send failed.
 * In both non-delivered cases the response carries a `handover_password` the inviter must pass on,
 * so the copy names it instead of telling them to wait for an email that is not coming.
 */
export function inviteOutcomeCopy(outcome: InviteOutcome | null | undefined): {
  title: string;
  body: string;
  password: string | null;
} {
  const who = (outcome && (outcome.email || outcome.name)) || 'your teammate';
  if (outcome?.credentials_emailed) {
    return {
      title: 'Invitation sent',
      body: `Login details are on their way to ${who}. The password is theirs to change once they sign in.`,
      password: null,
    };
  }
  const pw = outcome?.handover_password || null;
  const reason = outcome?.withheld
    ? 'This address cannot receive mail, so nothing was sent.'
    : 'The login email could not be sent just now.';
  return {
    title: 'Account created — pass on the password',
    body: pw
      ? `${reason} Give ${who} this temporary password yourself; they can change it after signing in.`
      : `${reason} Send them a note to ask us for their login at support@funnelswift.net.`,
    password: pw,
  };
}

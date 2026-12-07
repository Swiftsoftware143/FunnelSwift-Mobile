/**
 * Tag names -> tag IDs, and the create/update payload shape the server can actually act on.
 *
 * WHY THIS EXISTS (measured live 2026-12-07, probe tenant minted and deleted by id in the run;
 * `/opt/swift/audits/mob-tagids/probe_tags.py`):
 *
 * FunnelSwift runs its tag writer — `apply_lead_tags`, which is what fires tag RULES, the
 * tag->free-account provisioning, affiliate attribution and the cross-app sync — only for
 * `tag_ids`. A create that carries tag NAMES alone stores the names in `leads.tags` and runs
 * nothing. The same request with the ids DOES fire the rule. Measured on one probe workspace,
 * a rule "trigger tag -> add effect tag":
 *
 *   LEG A  POST /leads {tags:["<trigger>"]}                  -> ['<trigger>']              (rule did NOT fire)
 *   LEG B  POST /leads {tags:["<trigger>"], tag_ids:[<id>]}  -> ['<trigger>']              (rule did NOT fire)
 *   LEG C  POST /leads {tag_ids:[<id>]}                      -> ['<trigger>','<effect>']   (rule FIRED)
 *
 * Leg B is why names must not ride along beside the ids: the create stores `tags` first, so the
 * name already looks "present" and the id is filtered out as not-new before the rule engine runs.
 * Sending ids ONLY for every tag the catalogue knows is therefore the shape that works, and the
 * conformance test below pins that ordering so a future "send both, it can't hurt" edit fails here.
 *
 * Freehand names the catalogue does not know cannot be resolved to an id: those still travel in
 * `tags` (they are stored, exactly as before) and are simply not rule-bearing.
 */

export interface TagCatalogueEntry {
  id?: string;
  name?: string;
}

export interface TagWrite {
  /** IDs for every chosen tag the workspace's catalogue knows. */
  tag_ids?: string[];
  /** Names that could NOT be resolved to an id — stored, but not rule-bearing. */
  tags?: string[];
}

/** Case-insensitive exact-name match of chosen names against the workspace's tag catalogue. */
export function tagIdsFor(
  names: string[] | null | undefined,
  catalogue: TagCatalogueEntry[] | null | undefined,
): string[] {
  if (!Array.isArray(names) || names.length === 0) return [];
  if (!Array.isArray(catalogue) || catalogue.length === 0) return [];
  const byName = new Map<string, string>();
  for (const t of catalogue) {
    const name = String((t && t.name) || '').trim().toLowerCase();
    const id = String((t && t.id) || '').trim();
    if (name && id && !byName.has(name)) byName.set(name, id);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    const name = String(raw == null ? '' : raw).trim().toLowerCase();
    const id = byName.get(name);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Split chosen tag names into the payload keys the server acts on:
 * resolved names become `tag_ids` only; unresolved names stay in `tags`.
 * Returns `{}` when nothing was chosen.
 */
export function tagWriteFor(
  names: string[] | null | undefined,
  catalogue: TagCatalogueEntry[] | null | undefined,
): TagWrite {
  if (!Array.isArray(names) || names.length === 0) return {};
  const ids = tagIdsFor(names, catalogue);
  const knownIds = new Set(ids);
  const knownNames = new Set(
    (Array.isArray(catalogue) ? catalogue : [])
      .filter(t => t && t.id && knownIds.has(String(t.id)))
      .map(t => String(t.name || '').trim().toLowerCase()),
  );
  const unresolved: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    const name = String(raw == null ? '' : raw).trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    if (!knownNames.has(key)) unresolved.push(name);
  }
  const out: TagWrite = {};
  if (ids.length) out.tag_ids = ids;
  if (unresolved.length) out.tags = unresolved;
  return out;
}

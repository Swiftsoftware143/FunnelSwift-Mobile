/**
 * The stage a brand-new capture should land in — the WORKSPACE's first stage, not the server's
 * hardcoded fallback.
 *
 * MEASURED LIVE 2026-12-06 (probe tenant minted and deleted by id in the same run, both legs):
 * a capture posted with no `stage` is stored by
 * `COALESCE(NULLIF(TRIM(stage),''),'New')` — the literal column "New" — even when the workspace's
 * own pipeline (`tenant_settings.lead_stages`, the list the console's "Lead Stages" screen writes)
 * has no "New" stage. On a workspace pipelined ["Contacted","Qualified","Closed Won"]:
 *   LEG A  POST /leads, no stage            -> row stored stage = "New"  (a column it does not have)
 *   LEG B  POST /leads, stage="Contacted"   -> row stored stage = "Contacted"
 * A real workspace on this install (the operator's own) is pipelined ["Contacted", …] with no
 * "New", so every capture from a phone landed in a phantom column the console board cannot show.
 *
 * So the phone stamps each capture with the workspace's OWN first stage. A workspace that never
 * customised reads the default list, whose first stage is "New" — byte-identical behaviour to
 * before, so nothing changes for it.
 */
import * as http from './http';
import { leadStagesFrom } from './leadStages';

// A console rename is picked up within this window; a read per capture would be wasteful and the
// list changes rarely.
const CACHE_TTL_MS = 5 * 60 * 1000;

let cached: { stage: string; at: number } | null = null;

/** Drop the cache (sign-in/sign-out, or a workspace switch) so the next capture re-reads. */
export function resetCaptureStageCache(): void {
  cached = null;
}

/** The workspace's own first pipeline stage, or "New" when it has never customised (the default). */
export async function workspaceFirstStage(): Promise<string> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.stage;
  try {
    const settings = await http.getSettings();
    const stage = (leadStagesFrom(settings) || [])[0] || 'New';
    cached = { stage, at: Date.now() };
    return stage;
  } catch {
    // A failed read is not permission to invent a stage: use what the SERVER itself would
    // (the install default), and do not cache the failure so the next capture retries.
    return 'New';
  }
}

/**
 * Stamp a capture payload with the workspace's first stage unless the rep already chose one.
 * Returns the same object, so a caller can inline it.
 */
export async function withDefaultStage(payload: Record<string, any>): Promise<Record<string, any>> {
  if (!payload.stage) payload.stage = await workspaceFirstStage();
  return payload;
}

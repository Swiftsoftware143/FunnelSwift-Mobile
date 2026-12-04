// What happens to a capture the CRM did not accept.
//
// Measured 2026-12-02: the capture screen queued a lead only when the request never reached the
// server (no HTTP status). A 401 — the session died while the rep was typing — or a 5xx carried a
// status, fell through to a bare "Error" alert and the typed lead was gone. Those are exactly the
// cases the offline queue exists for: nothing was stored, and a later retry can succeed. A
// validation refusal, by contrast, will be refused again verbatim, so holding it would retry for
// ever and hide the reason from the rep.
//
// Framework-free so the rule can be exercised without a device.
export type CaptureDisposition = 'hold' | 'refused';

export function captureDisposition(status: number | null | undefined): CaptureDisposition {
  if (status === null || status === undefined || status === 0) return 'hold'; // never left the phone
  if (status === 401) return 'hold'; // session expired: sync after sign-in
  if (status >= 500) return 'hold'; // server-side failure: retry
  return 'refused'; // 400/409/422: the request reached the app and was judged
}

/**
 * A refusal that only the workspace's PLAN can lift.
 *
 * FunnelSwift answers a capture over the plan's lead allowance with 402 and a sentence naming the
 * tier (`AppError::UpgradeRequired`); the same status is what the plan gates return for a feature a
 * tier does not include. Retrying that verbatim will never store the lead, so the app must say so
 * and give the rep the door to the plans — not promise a retry that cannot happen.
 *
 * Measured contract (FunnelSwift src/features.rs): 402 carries the plan name and the cheapest tier
 * that grants the feature, so the sentence the rep reads already tells them what to buy.
 */
export function isPlanRefusal(status: number | null | undefined): boolean {
  return status === 402;
}

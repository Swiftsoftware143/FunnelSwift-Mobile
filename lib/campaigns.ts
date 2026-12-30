/**
 * Campaign data. Nothing here sends a text: it only fetches the words.
 *
 * lib/http.ts is plugged in once at start-up, so auth headers and the base URL
 * (https://funnelswift.net/api/v1) stay in one place:
 *   configureCampaigns((path, init) => yourHttpHelper(path, init));
 */
export type CampaignSource = 'incentiveswift' | 'respondr';

export type Campaign = {
  id: string;
  source: CampaignSource;
  name: string;
  summary: string;
  /** Respondr only: the word the lead texts back. */
  keyword?: string;
};

export type CampaignList = { connected: boolean; /** It was connected, but the other app now refuses the key. */ needsReconnect?: boolean; campaigns: Campaign[]; respondrNumber?: string };

export type Request = (path: string, init?: { method?: 'GET' | 'POST'; body?: unknown }) => Promise<unknown>;

let request: Request | null = null;
export function configureCampaigns(r: Request) { request = r; }

function call(path: string, init?: Parameters<Request>[1]) {
  if (!request) return Promise.reject(new Error('configureCampaigns() was not called at start-up'));
  return request(path, init);
}

type Json = Record<string, any>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
/** Accepts both {…} and {data: {…}}. */
const unwrap = (v: unknown): unknown => (isObj(v) && v.data !== undefined && v.data !== null ? v.data : v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

export function parseCampaigns(source: CampaignSource, raw: unknown): CampaignList {
  const body = unwrap(raw);
  if (!isObj(body) || typeof body.connected !== 'boolean' || (body.connected && !Array.isArray(body.campaigns))) {
    // Never guess: a bad reply must show "try again", not a false "Not connected".
    throw new Error('Unexpected reply from the campaigns list');
  }
  if (!body.connected) return { connected: false, needsReconnect: body.needs_reconnect === true, campaigns: [] };
  const campaigns = (body.campaigns as unknown[]).filter(isObj).map(c => ({
    id: str(c.id),
    source,
    name: str(c.name),
    summary: str(c.summary),
    keyword: str(c.keyword) || undefined,
  })).filter(c => c.id && c.name);
  return { connected: true, campaigns, respondrNumber: str(body.respondr_number) || undefined };
}

export function parseMessage(raw: unknown): string {
  const body = unwrap(raw);
  const text = isObj(body) ? str(body.message) : '';
  if (!text) throw new Error('The campaign returned no message');
  return text;
}

export async function fetchCampaigns(source: CampaignSource): Promise<CampaignList> {
  return parseCampaigns(source, await call(`/campaigns?source=${source}`));
}

/** The message for one lead, already holding that lead's own link or keyword. */
export async function fetchCampaignMessage(campaignId: string, leadId: string): Promise<string> {
  return parseMessage(await call(`/campaigns/${encodeURIComponent(campaignId)}/message`, {
    method: 'POST', body: { lead_id: leadId },
  }));
}

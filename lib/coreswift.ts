// Connections are made on the website. The phone only reads whether CoreSwift is connected.
import { request } from './http';

export type CoreSwiftStatus = {
  provider: string;
  name: string;
  description: string;
  /** inbound = capture app -> CoreSwift (the hub owns the leads). */
  direction: string;
  connected: boolean;
  base_url: string;
  key_preview: string | null;
};

export function getCoreSwiftStatus() {
  return request<CoreSwiftStatus>('/integrations/coreswift/status');
}

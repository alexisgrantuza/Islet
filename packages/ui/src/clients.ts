import type { IsletClient } from './client';
import { desktop } from './desktop';
import { HttpClient } from './http-client';
import { LocalClient } from './local-client';

function pageToken(): string {
  const value = document.querySelector<HTMLMetaElement>('meta[name="islet-token"]')?.content ?? '';
  return value.startsWith('__') ? '' : value;
}

/** Connects to the local agent service when there is one, and falls back to the in-browser demo otherwise. */
export async function createClient(): Promise<IsletClient> {
  // The standalone demo file is built without any service to talk to.
  if (import.meta.env.VITE_DEMO_ONLY || new URLSearchParams(location.search).has('demo')) return LocalClient.create();
  try {
    const http = new HttpClient(desktop?.apiBase ?? '', desktop?.token ?? pageToken());
    await http.connect();
    return http;
  } catch {
    return LocalClient.create();
  }
}

/**
 * The prefix a proxy serves this app under (https://host/pastir/ → "/pastir"), or "" at an origin's root. The server
 * names it in the shell (server/base-path.ts) from the proxy's X-Forwarded-Prefix, and the proxy takes it off again
 * before a request reaches the server: so the app goes on naming its own paths ("/api/health", "/ws", "/icons/…") and
 * only what leaves the page is given the prefix, here.
 */
function readBase(): string {
  if (typeof document === "undefined") return "";
  const named = document.querySelector<HTMLMetaElement>('meta[name="pastir-base"]')?.content.replace(/\/+$/, "") ?? "";
  return /^(?:\/[A-Za-z0-9][A-Za-z0-9._~-]{0,63}){1,4}$/.test(named) ? named : "";
}

export const BASE_PATH = readBase();

function prefixed(pathname: string): boolean {
  return pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`);
}

/** One of the app's own root paths ("/api/x?y", "/icons/a.png") as the browser must ask for it. */
export function withBase(path: string): string {
  if (BASE_PATH === "" || !path.startsWith("/") || path.startsWith("//")) return path;
  const end = path.search(/[?#]/);
  return prefixed(end === -1 ? path : path.slice(0, end)) ? path : `${BASE_PATH}${path}`;
}

/** The same for a whole address (http, https, ws or wss) or a root path: another origin's is left as it is. */
export function urlWithBase(url: string): string {
  if (BASE_PATH === "" || typeof location === "undefined") return url;
  if (url.startsWith("/")) return withBase(url);
  let parsed: URL;
  try { parsed = new URL(url); } catch { return url; }
  if (parsed.host !== location.host || !/^(?:https?|wss?):$/.test(parsed.protocol) || prefixed(parsed.pathname)) return url;
  parsed.pathname = `${BASE_PATH}${parsed.pathname}`;
  return parsed.href;
}

/** The app's root, where a link back to it or a service worker's scope starts. */
export const APP_ROOT = `${BASE_PATH}/`;

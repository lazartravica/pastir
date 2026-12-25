/**
 * A PC served under a path of its origin (`https://shed.example/pastir/`: Pastir behind a reverse proxy that routes by
 * path, as the Toolshed's gatekeeper does): the scope the phone app saves it under, its origin plus the directory of
 * its path, as a relay PC is saved under `/s/<id>/` — so its next start lands on the PC, not on whatever the origin's
 * root is. Null for a PC at its origin's root, saved by the origin alone as before. A path that names a file
 * (`/pastir/index.html`) scopes to its folder. `app/web/shell.js` has the same reading for the app's own page.
 */
export function scopeOf(url: URL): string | null {
  const dir = url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1);
  return dir === "" || dir === "/" ? null : url.origin + dir;
}

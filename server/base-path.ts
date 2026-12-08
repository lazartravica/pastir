/**
 * Pastir behind a proxy that serves it under a prefix (https://host/pastir/, with the prefix taken off before the
 * request gets here): the proxy names the prefix in `X-Forwarded-Prefix`, and the page is told it, so everything the
 * page asks for goes back through the same prefix (src/lib/basePath.ts, public/sw.js). The build itself is relative
 * (vite.config.ts `base`), so its files need nothing.
 *
 * The header is believed from anyone: it decides only which addresses the asker's own page uses, and the shell is
 * never cached for another (REVALIDATE, and `Vary` below). One or more plain path segments, nothing else.
 */
const PREFIX = /^(?:\/[A-Za-z0-9][A-Za-z0-9._~-]{0,63}){1,4}$/;

export function basePathOf(value: string | null | undefined): string {
  const first = value?.split(",")[0]?.trim().replace(/\/+$/, "") ?? "";
  return PREFIX.test(first) && !first.split("/").includes("..") ? first : "";
}

export function requestBasePath(request: Request): string {
  return basePathOf(request.headers.get("x-forwarded-prefix") ?? process.env["PASTIR_BASE_PATH"]);
}

/** The shell telling its page the prefix (read by src/lib/basePath.ts). */
export function baseShell(html: string, base: string): string {
  return base === "" ? html : html.replace("</head>", () => `<meta name="pastir-base" content="${base}" />\n</head>`);
}

/** The manifest's own addresses under the prefix: its id, start and scope, and every icon. */
export function baseManifest(manifest: Record<string, unknown>, base: string): Record<string, unknown> {
  if (base === "") return manifest;
  const under = (value: unknown): unknown => typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? `${base}${value}` : value;
  const icons = Array.isArray(manifest["icons"])
    ? manifest["icons"].map((icon: unknown) => icon !== null && typeof icon === "object" ? { ...icon, src: under((icon as { src?: unknown }).src) } : icon)
    : manifest["icons"];
  return { ...manifest, id: under(manifest["id"]), start_url: under(manifest["start_url"]), scope: under(manifest["scope"]), ...(icons === undefined ? {} : { icons }) };
}

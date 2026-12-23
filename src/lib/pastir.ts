/**
 * What Pastir leaves out of Ovis, for now: the screens are still in the tree and are simply never mounted, so taking a
 * later Ovis release stays a matter of these few gates. The server refuses the same things on its own (server/dispatch.ts,
 * server/telemetry.ts, server/relay/service.ts, server/updater.ts): nothing here is the security boundary.
 */
export const PASTIR_OFFERS: { readonly pairing: boolean; readonly relay: boolean; readonly usageCounts: boolean; readonly selfUpdate: boolean; readonly upstreamLinks: boolean } = {
  /** another device let in by a code or a QR code; a device gets in through the proxy in front, the token or Tailscale */
  pairing: false,
  /** the relay and the account that goes with it */
  relay: false,
  /** anonymous usage counts and the notice about them */
  usageCounts: false,
  /** update notices and the update buttons: a hub's bundle updates itself from the fork's GitHub releases (server/bundle-updater.ts), the desktop app through its feed */
  selfUpdate: true,
  /** links to the Ovis website, store pages and community */
  upstreamLinks: false,
};

/** Conflicting values for each display, probe and obsolete opening key on these surfaces.
 * Account/relay databases and the current history entry intentionally do not live here. */
export function seedOpenCaches(local: Storage, tab: Storage, account: string, pc: string, endpoint: string): void {
  const now = Date.now();
  for (const [key, value] of Object.entries({
    "pastir:settings": JSON.stringify({ language: "en" }), [`pastir:pc-collapsed:shell-pc-${pc}`]: "1",
    "pastir-relay-versions": JSON.stringify([[pc, { version: "0.0.1", outdated: true }]]),
    "pastir-last-pc": pc, "pastir-account-pcs": JSON.stringify({ account, pcs: [{ server_id: pc, name: "obsolete" }] }),
    "pastir-removed-pcs": JSON.stringify({ [pc]: "hidden" }), [`pastir-new-pc:${pc}`]: String(now - 1),
    [`pastir:seen-pcs:${account}`]: JSON.stringify({ v: 1, account, pcs: { [endpoint]: { since: 1, last: 2, how: "none" } } }),
    [`pastir:declined-pc:${account}::${pc}`]: "", [`pastir-account-pc-retry:${pc}`]: JSON.stringify({ at: now, count: 8, pcs: { [pc]: now + 60000 } }),
    "pastir-pc-check-at": String(now), "pastir-pc-check-returned": `${now} ${now - 1}`, "pastir-pc-check-cursor": "7",
  })) local.setItem(key, value);
  for (const [key, value] of Object.entries({
    "pastir-launched-pc": pc, "pastir-launch-account": "1", "pastir-launch-tried": JSON.stringify([pc]),
    "pastir-launch-join": pc, "pastir-confirmed-pc": pc, "pastir-typed-join": pc, "pastir-typed-code": pc, "pastir-device-only-pc": pc,
    "pastir-confirmed-sign-in": JSON.stringify({ server_id: pc, sign_in_id: "obsolete" }), "pastir-add-pc-sheet": JSON.stringify({ server_id: pc, mode: "new" }),
    "pastir-pairing-return": JSON.stringify({ server_id: pc }), [`pastir-unseen-retry:launch-test:${pc}`]: "1", [`pastir-relay-hint:${pc}`]: "wss://relay-eu.pastir.invalid",
    "pastir-relay-versions": JSON.stringify([[pc, { version: "0.0.1", outdated: true }]]),
    "pastir:relay-skew-reloads": "[]", "pastir:shell-load-reload": "1",
  })) tab.setItem(key, value);
}

# Pastir: what the fork changes

Pastir is [Ovis](https://github.com/ovis-sh/ovis) (MIT, © devswha) with a new name, a few things
switched off and a few added. The fork is kept small on purpose, so Ovis's work can keep coming in.

## Keeping up with Ovis

Two scripts redo the mechanical part, so it is never merged by hand:

- `scripts/pastir-rename.sh` renames Ovis to Pastir in every tracked text file and path (env vars
  become `PASTIR_*`, the binary `pastir-server`), and points Ovis's own hosts at `pastir.invalid`.
- `scripts/pastir-brand.sh` draws the shepherd's staff and writes every icon and wordmark from it.

To take a new Ovis: merge or rebase onto `upstream/main`, run both scripts, then fix what the
commits after them touch.

## Switched off, not deleted

Each is one constant or one early return, with the code behind it left as it was:

| What | Where |
| --- | --- |
| Cloud relay | `server/relay/service.ts` (`PASTIR_NO_RELAY`), and `/api/relay*` answers 404 in `server/dispatch.ts` |
| Accounts, pairing by code or QR | `shared/web-policy.ts` (`accountServiceOff`), `/api/account/*` and `/api/devices/pair*` answer 404 |
| Usage counts | `server/telemetry.ts` (`PASTIR_NO_TELEMETRY`): nothing is counted, written or sent |
| Self-update | `server/updater.ts`, `app/electron/src/updates.ts` |
| Downloading the runtime bundle from GitHub | `server/remote-bundle.ts`: a local `remote-bundles/` or `PASTIR_BUNDLE_MANIFEST` only |
| Their screens | `src/lib/pastir.ts` (`PASTIR_OFFERS`) |

The **ssh bridge is kept**: the server Pastir installs on a remote machine to reach its herdr. It is
how one Pastir shows many machines, and it involves no third party.

## Added

- Serving under a proxy's path: `server/base-path.ts`, `src/lib/basePath.ts`, `public/sw.js`.
- herdr's keys on by default, with direct bindings and more actions: `shared/herdr-keys.ts`,
  `src/lib/herdrKeys.ts`.
- `scripts/pastir-release.sh`: the Linux bundle, and optionally a GitHub release of it.
- Copies between PCs from Files (`shared/transfers.ts`, `server/transfers.ts`, `server/transfer-routes.ts`,
  `src/components/TransferDialog.tsx`): the hub pipes `tar -cz` on the source PC into `tar -xz` on the
  destination over the ssh connections it already holds (`SshConnection.pipe`,
  `MachineManager.transferShell`), so no PC needs a road to another and nothing is installed on either.
  `/api/transfers` exists on the hub only; a bridge answers 404 like it does for `/api/machines`.

## Not done

Ovis's test suite has not been brought green: many tests pin the removed behaviour and Ovis's URLs.
The relay worker, push relay, telemetry worker and website directories are still in the tree, unused.

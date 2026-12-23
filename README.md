<p align="center">
  <img src="public/icons/icon-192.png" alt="Pastir" width="100">
</p>

<h1 align="center">Pastir</h1>

<p align="center">
  <strong>Your coding agents and terminals, on every machine you keep in herdr.</strong>
</p>

Pastir (a shepherd, in Serbian) is a fork of [Ovis](https://github.com/ovis-sh/ovis) by devswha, MIT
licensed like it ([LICENSE](LICENSE)). It is the same app: a browser and desktop UI over
[herdr](https://github.com/herdrdev/herdr), with chat and terminal views of the agents running in its
panes. See [docs/pastir.md](docs/pastir.md) for what the fork changes and how it is kept up with Ovis.

## What is different

- **No cloud relay, no account, no pairing by code or QR.** A server is reached over your own network
  or through your own reverse proxy. The code is still there, switched off in one place each.
- **No usage counts.** Nothing is sent anywhere. **It updates itself from this repository's releases**: a hub
  checks GitHub for the latest one and offers it, and installs it only when you press Update; the desktop app
  does the same through its own feed.
- **It serves under a path.** Behind a proxy that sends `X-Forwarded-Prefix: /pastir` (or with
  `PASTIR_BASE_PATH`), the page, its manifest, service worker, API and websocket all live under that path.
- **herdr's keys work from the start**: your prefix and bindings from herdr's `config.toml`, direct
  ones (`alt+right`) included.
- **Files move between machines.** In Files, every row and the folder shown have *Copy to another PC*:
  the server tars the item on the one machine and untars it on the other over the ssh connections it
  already holds, compressed on the wire, with progress and cancel. Nothing goes through the browser.
- **The sidebar is a tree.** A workspace, under it its branch or its worktrees, and under those every
  session: agents by name, shells with the terminal mark, a split tab as one row with its panes under it.
- **Machines come from herdr.** What `herdr machine list` knows shows up in the sidebar; Connect once
  and it reconnects by itself whenever the machine is online. This part is Ovis's own.

## Run it

```sh
mise install            # bun 1.4.4
bun install
bun run build
PASTIR_TOKEN=... bun run start     # http://127.0.0.1:7317
```

`scripts/pastir-release.sh` builds the self-contained Linux bundle (`remote-bundles/`): one compiled
server with the client, PTY host and herdr beside it. Run `pastir-server serve` from it with `HOST`,
`PORT`, `PASTIR_TOKEN` and `PASTIR_STATE_DIR`. Keep `remote-bundles/` beside the binary: it is what the
server installs on each machine it connects to over ssh, and Pastir downloads none.

The desktop app is `app/electron` (`bun run dist` there).

The rest of the documentation in `docs/` is Ovis's, renamed; where it describes the relay, accounts,
pairing or updates, it describes what is switched off here.

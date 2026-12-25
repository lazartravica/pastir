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
| Ovis's self-update of a source checkout | `server/updater.ts` (the fork updates its bundle and its desktop app its own way, below) |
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
- Self-update from the fork's releases (`server/bundle-updater.ts`, wired in `server/index.ts` for a server that
  runs compiled from a bundle with `bundle.json` beside it): GET `releases/latest` on GitHub, the manifest asset
  and the tag's commit make the offer the app's own update notice and Settings → About show (`PASTIR_OFFERS.selfUpdate`);
  Update downloads the bundle, checks its sha256, renames the install's files into `.prev/`, the new ones into
  place, keeps the bundle in `remote-bundles/` and exits for `devbox-pastir` to start the new one. `installed.json`
  beside the install says what the last update brought. The desktop app's feed is on again
  (`app/electron/src/updates.ts`): build it with `PASTIR_UPDATE_FEED=https://github.com/lazartravica/pastir/releases/latest/download`
  and put `latest-linux.yml` on the release beside the AppImage and the deb, which `scripts/pastir-release.sh` does
  when the installers are built. A release's tag must be `v` + package.json's version, which is the fork's own
  numbering since 0.4.0.
- Omarchy's theme, worn by Pastir on a PC that runs Omarchy (`shared/omarchy.ts`, `server/omarchy.ts`,
  `src/lib/omarchyTheme.ts`, `src/lib/omarchyFeed.ts`): the server reads `~/.config/omarchy/current/theme/colors.toml`
  and watches the folder `omarchy-theme-set` swaps, `GET /api/omarchy` and `/api/omarchy/events` tell the page, and
  the colours become the Base16 seeds an imported theme is made of, drawn through the same derivation. A card of
  its own in Settings → Appearance and an *Omarchy theme* switch, a device setting (`omarchyTheme`); a theme folder
  may carry a `pastir.json` theme file to say exactly what Pastir draws. docs/themes.md, *The PC's Omarchy theme*.
- The sidebar as a tree (`src/components/Sidebar.tsx`: `renderSessions`, `renderSplitRow`, `checkoutName`):
  workspace → its branch (the main checkout, or a git folder herdr did not mark) or its worktrees → every
  session, a shell too, with a split tab as one row over its panes. `sidebarAgentTree` defaults to on, and
  `src/lib/sidebarFilter.ts` searches every shell row drawn.
- Getting around the sessions, every key of it in Settings → Shortcuts:
  - **Recent sessions** (`src/lib/recentSwitcher.ts`, `useRecentSwitcher.ts`, `components/RecentSwitcher.tsx`),
    IntelliJ's Ctrl+Tab: hold the modifier, press the key to walk the sessions this device went to, newest first,
    release to land on the one shown; a press and release at once swaps to the last one, Ctrl+Shift+Tab walks
    backwards, the arrows walk too, Escape drops it. The list is every PC's, this PC's or this workspace's (*Walks*),
    and lands on the modifier's keyup or on Enter (*Opens the session*); opened from the palette, or by a chord
    with nothing to release, it stays until Enter. The sessions this device went to are one list for the palette's
    Recent and the switcher (`src/lib/recentTargets.ts`, the palette's `pastir:recent-targets` key). A browser tab
    never sees Ctrl+Tab — bind another key there; the installed app and the desktop app get it. Defaults that are
    a chord rather than Mod+Shift+key are `DEFAULT_CHORDS` in `src/lib/shortcuts.ts`, and Tab is a bindable key.
  - **Go to session** (Mod+P, herdr's Goto too): the palette as a session picker — the panes alone, the recent ones
    first — and a name no session has offers to make one (`src/lib/paletteCreate.ts`): *New workspace “…”* opens
    the dialog with the name filled in, *New worktree “…”* the worktree dialog with the branch, `name from main`
    (or `name @ main`) with the branch it starts from. The full palette offers the same rows where no pane matched.
  - **New worktree** (Mod+Shift+G) and **Open worktree…** are shortcuts of their own.
  - **Close tab** (Ctrl+Q on every platform, a chord default): the tab shown, through the tab strip's own close
    (`TabStrip.tsx` `requestClose`: outright with other tabs open and nothing at work, a confirmation otherwise).
    The desktop app's Quit is Ctrl+Shift+Q on Linux and Windows so the page gets Ctrl+Q; ⌘Q and ⌘W stay the Mac's.
    Outside a browser tab (`closeTabCtrlWHere`: the desktop or Mac app) Ctrl+W closes it too (`CLOSE_TAB_ALSO`),
    an override of Close tab replacing both; a browser tab keeps Ctrl+W.
  - The switcher's footer names the key that walks back, as bound (`shortcutDisplayKeys("recent-previous")`).
  - **Jump in the sidebar** (a lone Alt, `focus-tree`): the keyboard into the tree. `src/lib/treeNav.ts` is pure
    (`stepTree` over the rows on screen as a flat list with depth and fold state; `assignMnemonics`, a menu
    accelerator's rule over each row's name), `MachineSidebar.tsx` holds the mode (`treeRequest` from App's
    `focusTree`, the rows read off the document by `data-tree-*`, a `MutationObserver` keeping the letters),
    `TreeNav.tsx` draws the chips, the underlined letters and the line with the keys while the mode is on. Enter
    opens any row, a letter opens a session or lands on a workspace unfolded, Space or Shift+letter peeks, Esc hands
    the keyboard back — and so does the shortcut again. The letters are kept whether or not the mode is on (every
    name wears its underlined; `is-tree-nav` colours them), Tab onto a row turns it on (`onShellFocus`, a pointer's
    focus excepted), and the palette offers *Jump in the sidebar*. Nothing is written over the tree while the mode is
    off (since 0.8.2; 0.8.1 named the shortcut there).
  - **A modifier tapped on its own is a shortcut** (0.8.2): `src/lib/modifierTap.ts` (pure: a modifier's keydown with
    no other modifier held arms, any other key, click, blur or page hide disarms, its keyup fires) is read by
    `useShortcuts`, which prevents the armed keydown (a browser's lone-Alt menu stays away) and runs the shortcut on
    the keyup; `TAP_DEFAULTS` in `shortcuts.ts` binds `focus-tree` to `alt`, `tapShortcut` names the one a modifier
    runs, and an override — a chord, or nothing — replaces the tap (the recorder cannot take a bare modifier). The
    desktop app already keeps its menu bar away from a lone Alt (`keepMenuBarHidden` in `app/electron/src/main.ts`).
  - **Shift+click ranges** (0.8.5): `rangedMarks` in `sessionMarks.ts` lays the range between the anchor and the
    clicked row's panes over the base; `Sidebar.tsx` keeps the anchor and base in `rangeAnchor` (set by a plain or
    Ctrl click, read over `drawnPaneOrder()`, the `li[data-agent-pane]` rows in DOM order). Marked rows are a tint
    alone, no edge bar (the owner's rule).
  - **Several sessions at once** (0.8.4): `src/lib/sessionMarks.ts` is the store of the marked panes (one PC at a
    time, outside React so App.tsx's Close tab and Close pane shortcuts see it) and the pure rules — `toggledMarks`
    (the first Ctrl+click seeds with the pane shown), `prunedMarks`, `closePlan` (a tab whose every pane is marked
    closes as a tab, the rest as panes), `markedTabs`, `reorderPlan` (the sequence of herdr `tab.move` calls that
    puts the marked tabs together before or after a target, each index against the order the move before left) and
    the `SESSIONS_DRAG_TYPE` payload. `Sidebar.tsx` marks rows (`.is-marked`, Cmd on a Mac via `isMacPlatform`),
    gives a marked row's menu the group items, carries the marks on a drag (`beginSessionsDrag`; an unmarked row
    drags alone and drops the marks), takes a drop on a session row (`rowDragHandlers`, `data-drop` before/after)
    or a workspace row (`onDrop`, the `is-tab-drop` tint) into `dropSessions`, which moves tabs of other workspaces
    with `moveTabToWorkspace` and reorders with `moveTab`. `AppActions.closeSessionsOf` closes tabs then panes;
    `closeMarkedSessions` in App.tsx makes Ctrl+Q and the Close pane shortcut close the marks first.
  - **Shell at home** (0.8.3): `AppActions.openHomeShell(machineId)` in App.tsx creates a workspace on that PC with
    `cwd: "~"` and no agent (the PC's server expands `~` in `expandedDirectory`), selects the pane as it lands; the
    PC header's `.machine-shell` button (`MachineHeader.tsx`, hover-shown beside `.machine-new`, `Machines.css`) and
    the PC menu's *Shell at home* (`MachineSidebar.tsx`) call it.
  - **Close pane on a row** (0.8.3): `AppActions.closePaneOf` closes one pane outright; `Sidebar.tsx`'s session-row
    menu offers it for a pane of a split tab (a tab of one pane keeps *Close tab*).
  - **No close questions** (0.8.3): `PaneCanvas.tsx` (`requestClose`, `closeTabNow`) and `TabStrip.tsx`
    (`requestClose`) close at once; the ConfirmDialogs and their strings are gone, as is the
    `TabStrip.closeConfirm` test. The workspace row's *Close workspace* still confirms.
  - **No prefix note** (0.8.3): `useHerdrPrefixKeys` keeps no armed state and the header shows nothing for a held
    prefix.
  - **The session card reads the chat** (0.8.2): `SessionPeek.tsx` asks `fetchPaneConversation(pane, machine, {
    prompts: 2 })` for an agent's row and draws the turns through `src/lib/sessionPeek.ts` (`conversationPeekRows`:
    the prompt in one breath, the agent's text through `plainText`, a tool call as its summary with ✗ or …;
    `peekTail` keeps what fits in the card's last lines); a scrollback answer, a failure, or a shell's row read the
    screen through `fetchPaneTranscript` as before.
  - The switcher's and the palette's selected row: the accent tint and a bar at its edge (`RecentSwitcher.css`,
    `CommandPalette.css`), not the shared menu rule's hover tone alone.
- A shell with a command in front of it shows *working* (`server/shell-busy.ts`): the panes without an agent in
  every client snapshot are asked `pane.process_info` every 2.5 s — herdr answers it, and the herdr-core adapter
  does from the foreground hc tracks — and a foreground process group other than the shell's own marks the pane
  working, told as a `pane-status` like an agent's, back to what the runtime reports when the prompt returns.
  The sidebar's shell rows wear the mark only while it holds; the palette and the switcher show it as any status.
- How long an agent has worked, and a look at a session without opening it. The hub adds up each agent's working
  stretches from the status changes it sees (`server/agent-changes.ts`, `HerdrPane.worked_ms`, with `seen_at` for
  when the hub first saw the agent), and the sidebar row says it ("12m", "1h 05m") at its end when the list is wide
  enough (a container query on `.workspace-list`; `sidebarWorked` in Settings → Appearance → Sidebar). Resting the
  mouse on a session's row opens a card beside it (`src/components/SessionPeek.tsx`; `sidebarSessionPeek`): the
  title and status, kind, tab and branch, the folder, the time worked and seen, and the last lines of its screen,
  read from the PC through the chat's own `GET /api/pane/read` as the card opens. Mouse only, one card at a time,
  gone on leaving the row or pressing it. With the preview on, the row and its worked figure carry no `title`,
  so the browser's tooltip never sits beside the card.

## The desktop app on a Linux desktop

`app/electron` builds as upstream's does (`bun run dist` there; without a release tag the stage step
takes the Rust helpers from `bin/`, which `scripts/pty-sidecar.ts install` only fills from a release
that carries them, so a build from a checkout puts the cargo-built `pastir-pty-sidecar` and
`pastir-acp-keeper` into `app/electron/stage/server/bin` by hand before `bun scripts/build.ts package`).
electron-builder's last step, the update-feed metadata, fails in this fork because there is no feed;
the AppImage and the deb are complete by then. `scripts/pastir-desktop-install.sh` puts the AppImage
of a release into `~/Applications` with a launcher entry and the `pastir://` scheme, no root:

```sh
curl -fsSL https://raw.githubusercontent.com/lazartravica/pastir/main/scripts/pastir-desktop-install.sh | bash
```

The app runs its own Pastir server and its own herdr-core session on that desktop; the PCs in its
sidebar come from that desktop's `herdr machine list`, so a desktop that mirrors the hub's boxes
(toolshed's `hub:register`) sees them and connects to each over its own ssh.

## Putting a build on a hub

`scripts/pastir-release.sh` leaves the Linux bundle in `remote-bundles/` (and, given a tag, publishes it
as a GitHub release). A hub runs the unpacked bundle from `/opt/pastir`, started by toolshed's
`devbox-pastir`, which starts the server again whenever it exits. Since 0.4.0 the hub offers
the next release itself (Settings → About, or the notice at the top), and the way back after one is
`mv /opt/pastir/.prev/* /opt/pastir/` and a kill of the server. To move a hub by hand, as a first install or
for a build that is not a release, without touching the PCs it reaches (REMOTE_BUNDLE_VERSION unchanged, so
every PC's bridge stays as it is):

```sh
# on the Incus host, with the bundle and its manifest in /tmp
incus file push /tmp/herdr-web-ui-linux-x64.tgz devbox-lazar-hub/tmp/pastir-new.tgz --project devbox
incus file push /tmp/manifest-linux-x64.json devbox-lazar-hub/tmp/manifest-linux-x64.json --project devbox
incus exec devbox-lazar-hub --project devbox -- bash -c '
  set -e
  rm -rf /opt/pastir.new && mkdir /opt/pastir.new && tar xzf /tmp/pastir-new.tgz -C /opt/pastir.new
  mkdir -p /opt/pastir.new/remote-bundles
  cp /tmp/pastir-new.tgz /opt/pastir.new/remote-bundles/herdr-web-ui-linux-x64.tgz
  cp /tmp/manifest-linux-x64.json /opt/pastir.new/remote-bundles/
  chown -R dev:dev /opt/pastir.new
  mv /opt/pastir /opt/pastir.prev && mv /opt/pastir.new /opt/pastir
  pkill -f "pastir-server serv[e]"    # devbox-pastir starts the new one within 5 s; the brackets keep this bash -c off the match
  rm -f /tmp/pastir-new.tgz /tmp/manifest-linux-x64.json'
```

`/opt/pastir.prev` is the way back: swap the two directories and kill the server again. Open tabs
reconnect on their own.

## Not done

Ovis's test suite has not been brought green: many tests pin the removed behaviour and Ovis's URLs.
The relay worker, push relay, telemetry worker and website directories are still in the tree, unused.

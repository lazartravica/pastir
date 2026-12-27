# Native apps

Overview of the Android, iOS, macOS, Windows, and desktop wrappers under `app/`. Full historical design notes are preserved in Git history (`git log docs/native-app.md`).

## The app carries its client

The phone and desktop store apps bundle their own copy of the web client. Servers remain backward-compatible down to `MIN_SUPPORTED_CLIENT_VERSION` (`server/relay/client-floor.ts`).

## The bundled shell (Android)

The Android Capacitor wrapper (`app/android/`) bundles the hosted shell assets and bridges native auth, direct-LAN checks, and push registration.

## The shell inside the app (iOS)

The iOS Capacitor wrapper (`app/ios/`) embeds the hosted shell assets inside the app bundle and handles native auth, direct connections, and APNs push delivery.

### Checking cross-app paste on a signed iPhone

An in-app copy and paste does not test access to another app's clipboard. On a signed build, copy a known plain-text note from Notes, then a small image from Photos. Paste the text with the terminal input line both closed and open; paste the image into the open line. Use a test pane, not a live shell. Check the received text or attachment, not just whether a prompt appeared.

Repeat with **Paste from Other Apps** set to Ask, Allow and Deny when the setting is available. Record whether iOS prompted, what choice was made, and whether anything reached the pane. A denied or cancelled read must send nothing. `UIPasteboard` programmatic reads and a [system paste control](https://developer.apple.com/documentation/uikit/uipastecontrol) do not have the same permission flow. An empty result on an unsigned simulator does not establish that the source clipboard was empty or that a signed phone will show the same prompt.

## The app (app)

Platform wrappers, store metadata, and packaging scripts live in `app/` (`app/android`, `app/ios`, `app/electron`, `app/mac`, `app/windows`, `app/store`).

## Direct on the same network

Native wrappers probe direct LAN / Tailscale reachability before falling back to the end-to-end encrypted relay (`docs/relay.md`).

## Notifications

Native push notifications route through `push-relay/` and `server/push.ts`, delivering encrypted payloads without exposing terminal or chat content to the relay.

## Push in the app

The native wrappers lack Web Push service workers, so `src/lib/push.ts` and `src/lib/notifications.ts` ask the Capacitor `PastirPush` plugin for a `PushSubscription.toJSON()`-shaped registration and hand it to `server/push.ts` unchanged.

## A PC behind a sign-in (the shed build, Android)

A Pastir served under a path of a host that signs its visitors in first — the Toolshed's gatekeeper at
`https://shed.example/pastir/`, a reverse proxy that routes by path and holds the session — is a PC like any other to the
app, with three things added for it (2026-12-25):

- **A PC under a path is saved under that path.** The connect screen scopes an address with a directory in its path
  (`scopeOf` in `app/web/shell.js`: `https://shed.example/pastir/`) and the app saves the PC under that scope, as a
  relay PC is saved under `/s/<id>/`, so its next start lands on the PC and not on whatever the origin's root is
  (the sign-in's own pages, a library of other tools). `PCStore.check` asks the health under the scope
  (`<scope>api/health`), where the proxy routes to Pastir. A sign-in page the proxy answers with instead stays in the
  WebView, as any sign-in in front of a PC does, and its cookie lands in the WebView's store.
- **A pairing link hands the app the sign-in's cookie.** `pastir://pair?url=<the PC's https address>&cookie=<name=value>[&name=<label>]`
  (`PCStore.pairLink`, `pairLink` in `shell.js`) is what a page the person is already signed in to offers (the
  Toolshed's `/pastir-android`): a session minted for this phone, as the cookie the proxy reads. The app hands it to
  the connect screen like an app link, which opens the address with it; `HerdrShell.open` sets the cookie for the
  address's origin (https only, `Path=/`, `HttpOnly`) before the check — and only from the app's own page, with the
  address the link came with, since a PC's page has the bridge too. No password is typed on the phone; when the
  session dies the proxy's sign-in page shows in the WebView, and a sign-in there works as well as a new pairing.
  **The connect screen asks first** (`openAppLink` in `connect.js`, a confirm naming the origin): any app on the
  phone can send `pastir://pair` with no tap, and a page with one, and the page it opens holds the app's bridge. A
  pairing link is never opened unseen.
- **Capacitor's own paths are refused on a PC's origin.** Capacitor's local server answers
  `/_capacitor_file_/<path>` on whatever origin `server.url` names with any file the app can read — the WebView's
  cookie store with the sign-in among it, the SSH vault — and that is same-origin to the PC's page. `pageRequest`
  in `MainActivity` and the app's own service-worker client (`beforeFirstPage`; Capacitor's is switched off with
  `setResolveServiceWorkerRequests(false)`) answer any `/_capacitor_…` path (`PCStore.capacitorPath`) with a 404, as
  `BundledShell.route` already did for the hosted origin. The client asks for none of them.
- **The shed build type** (`assembleShed`, `app/android/shed.sh`; the installation's host, path, package and the
  private repository its releases go to in `app/android/local/shed.env`, gitignored — nothing of one installation is
  in this repository) is that PC's app: the store app's code as an app of
  its own (`PASTIR_SHED_APPLICATION_ID`), with `BuildConfig.HOLD_IN_BACKGROUND` on — `HoldService`,
  a foreground service with a partial wake lock, holds a PC's page alive from `onPause` to the next `onResume`, with
  *Disconnect* and the battery exemption on its notice — and a user agent tagged `PastirAndroid/<version>`, so the
  proxy can serve the app bare. `src/shed/AndroidManifest.xml` adds the permissions, the service and an https intent
  filter for the PC's path on `PASTIR_SHED_HOST`, so a link to a pane from the proxy's own pages lands in the app
  (`PCStore.savedKeyOf`: a view of a PC saved under a path). Only the shed build declares any of this; the store app
  and the Nightly are unchanged.
- **The page's alerts are the phone's notifications there.** A PC with no push to carry its alerts (no relay, no FCM in
  the build) would go silent exactly where the app exists to listen. The Android app offers `HerdrShell.notify`, and
  `src/lib/notifications.ts` hands a hidden page's alert to it (`appNotifies`) instead of a Web Notification, which a
  WebView has not: the permission is the app's (the push plugin's `checkPermissions`, `POST_NOTIFICATIONS`), one
  notification per pane by its tag, and a tap selects the pane on the page that is up or opens the PC at it
  (`PageAlerts`, `MainActivity.openPageAlert`), with the same proof a push's alert carries. The shed build registers
  `ShedShellPlugin`, HerdrShell with one more method, `pageAlertsOnly`, whose presence tells the page that this app
  shows its alerts itself and has no push: `pushSupported()` is false there, no subscription is asked of the push
  plugin (which has no Firebase in this build), and the alerts count as on once the app may notify, as the desktop
  app's do. For a PC page older than that client, behind the Toolshed's carrier, the build also defines
  `window.PastirAndroid.notify` on the PC's origin at document start, which the carrier's shim hands `Notification`
  to, over an origin-held web message listener (`PastirNotify`).

The version code of a shed release is this repository's commit count (`pastir-v<code>` on GitHub, never marked
latest), so the proxy's download picks the newest. The keystore and its properties are `app/android/local/`, outside
the repository: back them up, since an APK signed otherwise does not install over the one on the phone.

## Nightly Android APK (GitHub)

Daily signed Android APKs of `main` (`sh.pastir.app.nightly`, **Pastir Nightly**) are built and signed by `.github/workflows/beta.yml` (using the `nightly-signing` environment, separate from Google Play's upload key) and published on the `android-nightly` GitHub prerelease. Direct download and Obtainium tracking instructions live in [guide.md](guide.md#android-apk-without-google-play).

The Nightly updates itself with the preview build's updater (`PreviewUpdater`, `HerdrShell.previewUpdate`, Settings → About through `src/lib/previewAppUpdate.ts`). Its feed is `BuildConfig.PREVIEW_FEED` = `https://github.com/lazartravica/pastir/releases/download/android-nightly/` (`PASTIR_NIGHTLY_FEED` points a test build at another https folder). `android-publish` uploads the signed APK and its `.sha256` first, then `version.json` (`{"versionCode", "versionName", "apk", "sha256"}`, read from the signed APK with `aapt2`), so a reader never finds a `version.json` naming an APK that is not up yet. The updater follows GitHub's https redirect to its asset host, downloads the APK, checks its SHA-256 and hands it to the system installer; `REQUEST_INSTALL_PACKAGES` is in `src/nightly/AndroidManifest.xml` and `src/preview/AndroidManifest.xml` only. When the app opens it checks at most every half hour and offers a downloaded Nightly once. **Settings → About → Get beta updates** (the Nightly only, on by default) turns that check off; Check for updates still works by hand. A Nightly's version name carries its version code (`1.0.12-nightly.5540`), so About tells the running build from the one offered.

The store app never updates itself: `checkReleaseStoreUpdates` (`app/android/app/build.gradle`) fails every release build (assemble, bundle, package, install) whose merged manifest asks for `REQUEST_INSTALL_PACKAGES` or whose `PREVIEW_FEED` is not empty.

# Project artwork

The Pastir artwork is a shepherd's staff, cream on navy, drawn by `scripts/pastir-brand.sh` and
rendered by it into everything that shows it: the web app's icons and favicon (`public/`), the
desktop shells' icons (`app/assets/icon-*.png`, `app/mac/Resources`), the wordmark
(`src/assets/brand/logo-*.png`), the social preview, and since 2026-12-26 the phone apps too —
Android's adaptive launcher icon (`app/android/app/src/main/res/mipmap-*`), its splash screens
(`drawable-*/splash.png`, `app/assets/splash*.png`), the Play listing icon (`app/store/android`),
the iOS icon and the notification's small icon (`pastir-push/.../ic_stat_pastir.xml`). Run it with
`web` or `apps` for one half. The pairing screens draw the same tile inline (`src/lib/brandMark.ts`,
`src/components/BrandMark.tsx`, the boot in `src/lib/relay/boot.ts`), where upstream had its animated sheep. `pastir-staff.svg` here is the tile it draws. `icon-source.png` is the
earlier ram artwork, still read by `scripts/film/` until the film is made again; the sleeping sheep
that came before the staff is gone from every build.

Run `bun scripts/generate-brand.ts` to regenerate the web app's icons, favicon,
Apple touch icon, notification badge and social preview from them. This optional
asset task requires FFmpeg; it is not needed to run the app. Maskable icons
include extra padding for rounded and circular masks. Changed icon files need a
new `?v=` query and service worker cache (`src/conventions.test.ts`, "icon cache").

The [social preview](../../public/social-preview.png) is 1280 × 640 PNG,
under 1 MB. GitHub's repository preview is a separate setting: open
[repository settings](https://github.com/lazartravica/pastir/settings),
then **Social preview → Edit → Upload an image** and select that file.
See [GitHub's instructions](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview).

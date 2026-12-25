### Added
- The Android app opens a Pastir behind a sign-in proxy: a PC served under a path of its origin
  (`https://shed.example/pastir/`) is saved under that path and checked there, a `pastir://pair` link from a page the
  person is signed in to hands the app the sign-in's cookie, and the new shed build (`assembleShed`, `app/android/shed.sh`)
  holds such a PC's page alive off screen with a foreground service, shows the page's alerts as the phone's notifications
  (`HerdrShell.notify`) and opens every link into the PC's path on its host. The store app and the Nightly are unchanged.

# FunnelSwift Mobile — how to build the APK (no EAS, no Expo account)

The old instructions here told you to run `npx eas build`, which needs Expo credentials and a
network round-trip. It is not how the shipped APK was produced, and it is not needed.

## Build (containerised toolchain — the host has no JDK or Android SDK)

```bash
bash /opt/swift/scripts/build-mobile-apk.sh
```

That script:
1. restores the signing keystore (see `/opt/swift/keystores/README.md`) into `android/app/`
2. runs `./gradlew assembleRelease` inside `reactnativecommunity/react-native-android`
   with this repo bind-mounted at `/work` — nothing is installed on the host
3. leaves the APK at `android/app/build/outputs/apk/release/app-release.apk`
4. logs the whole build to `/var/log/funnelswift-mobile-build.log`

## Publish

```bash
python3 /opt/swift/scripts/publish-apk.py      # copies it to the URL the download page links
python3 /opt/swift/scripts/verify-apk-signature.py   # structural + v2/v3 signature + live download
```

The download page (`www-app/download-app.html`) links to
**https://funnelswift.net/funnelswift.apk**, served from `/opt/swift/nginx/www/funnelswift/`.
The APK is ~111 MB and is deliberately NOT committed to git (it was removed once before for size);
it lives on the web root.

## Facts worth knowing

- Release builds are signed with the durable **release** key
  `/opt/swift/keystores/funnelswift-mobile-release.keystore` (alias `funnelswift-release`,
  `CN=FunnelSwift`); the build script restores it, writes `android/keystore.properties` and wires
  `build.gradle`'s `release` buildType, and refuses to build if that buildType is ever debug-signed.
  It is the Google Play **upload key** — Play Console upload + Play App Signing enrollment are still
  pending (the developer account is not opened yet).
- **Uninstall before upgrading from a pre-1.0.70 (debug-signed) install:** Android refuses a
  different signing key. Anyone on an old sideload build must uninstall it once.
- The build takes a few minutes and produces 4 ABIs (arm64-v8a, armeabi-v7a, x86, x86_64).
- `android/` is gitignored/generated. Only edit it if you also fix the generator.
- **Permissions the app does NOT use are removed on purpose (1.0.53, 2026-12-08).** The app records
  no audio and draws no overlay, so `RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW` were stripped:
  `app.json → expo.android.permissions` no longer lists the microphone, and
  `android/app/src/main/AndroidManifest.xml` carries, for both:
  `<uses-permission android:name="android.permission.RECORD_AUDIO" tools:node="remove"/>`
  `<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"/>`
  (`SYSTEM_ALERT_WINDOW` is merged in from React Native's debug manifest; the `tools:node="remove"`
  line is what keeps it out of the release APK.) If `android/` is ever regenerated, re-apply those
  two lines and check the served APK with `deploy/verify-published-apk.py`, which now reads the
  permission list out of the manifest it actually serves.

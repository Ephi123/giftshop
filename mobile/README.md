# Mesob app (Android and iPhone)

The app shows the Mesob website (from `server.url` in `capacitor.config.json`) inside a phone app and
adds the camera, microphone, location and the Back button. Website changes show in the app at once;
a new app version is needed only when this folder changes.

## Address the app opens

`capacitor.config.json` → `server.url`. Today it is the ngrok test address. Before publishing, change it
to the real domain (e.g. `https://mesobgift.com`), add that domain to `allowNavigation`, then run
`npm run sync`.

`appId` (`com.mesobgift.app`) is the app's permanent id in Google Play and the App Store: choose it
before the first upload; it cannot change afterwards.

## Android

1. Install Android Studio (it brings Java and the Android SDK).
2. `cd mobile && npm install && npm run sync`
3. Test on a phone: turn on Developer options → USB debugging, plug it in, `npm run android`.
   Or `npm run android:open` and press Run in Android Studio.
4. For Google Play: in Android Studio, Build → Generate Signed App Bundle (.aab). Keep the keystore
   file and its password safe and private: every later update must be signed with it.

## iPhone

Needs a Mac with Xcode (or a cloud builder such as Codemagic) and an Apple Developer account.
On the Mac: `cd mobile && npm install && npx cap sync ios && npm run ios:open`, then Product → Archive.
(On Windows the iOS sync stops at its last step: that is expected.)

## Icons and splash

Pictures in `assets/` (made from `app/icon.svg`). After changing them: `npm run icons`.

## Inside the app, the website

- `<html class="in-app" data-platform="android|ios">`: style app-only differences with `.in-app`.
- `app/lib/nativeApp.ts`: `inNativeApp()`, `useInNativeApp()`, `nativePlugin(name)`.
- Google sign-in is hidden in the app (Google refuses embedded browsers); email and phone work.

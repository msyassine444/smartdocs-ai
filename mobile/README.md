# SmartDocs AI — Native Mobile App

This is a real React Native application built with Expo for Android and iOS. It is not a WebView wrapper and uses the existing Express API.

## Requirements
- Node.js 22.13 or newer
- Expo SDK 58
- Android Studio for Android emulators/builds
- macOS with Xcode for local iOS builds (or EAS Build)

## Setup
```bash
cd mobile
npm install
npx expo install --fix
```

Set the API URL when using a local backend. Use your computer's LAN IP, not localhost, when testing on a physical phone:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:5055/api
```

The app defaults to the deployed SmartDocs API if this variable is not set.

## Run
```bash
npm start
npm run android
npm run ios
npm run typecheck
```

## Current implementation scope
- Native sign-in and registration with secure token storage
- Password reset using the reset link received by email (paste the full link or token)
- Email verification and resend flow (paste the full verification link or token)
- Profile name update and password change
- Document listing, native file-picker upload, text preview, rename, and delete
- Document chat and Arabic summaries using the existing Server-Sent Events API
- Source/page citations and conversation history clearing
- Usage overview, storage usage, plan display, and sign-out

## Not yet implemented
- Native billing checkout and subscription management
- Native admin/owner management screens
- Full PDF page rendering and offline document access
- Incremental token-by-token rendering of the assistant response (the current client reads the completed SSE response before displaying it)

The responsive web app remains the full-featured interface for these workflows. CI checks TypeScript and exports Android/iOS bundles; this does not replace testing on physical devices or producing store-ready APK/AAB/IPA builds.


## Build installable apps with EAS

The repository includes `eas.json` profiles:
- Android internal test APK: `eas build --platform android --profile preview`
- iOS internal device build (requires Apple Developer Program membership and device registration): `eas build --platform ios --profile preview`
- Android production AAB: `eas build --platform android --profile production`
- iOS production archive: `eas build --platform ios --profile production`

Before the first build, install the EAS CLI, sign in to an Expo account, and run `eas build:configure` from this directory. This links the app to an EAS project and may add project metadata. Store distribution still requires the relevant Apple/Google developer accounts and store review. The preview iOS profile targets physical-device internal distribution; EAS/Apple may require registering device UDIDs and valid Apple signing credentials. For TestFlight/App Store distribution, use the production profile.

## Build a test APK with GitHub Actions

1. Open the repository's **Actions** tab.
2. Select **Android preview APK**.
3. Choose **Run workflow** and select `feature/native-app-responsive-redesign`.
4. When the run succeeds, open the run and download the `smartdocs-android-debug-apk` artifact.
5. Extract the ZIP and install `app-debug.apk` on an Android test device.

This is a debug/testing APK, not a Play Store release. It uses the production API URL configured in `mobile/src/api.ts` unless `EXPO_PUBLIC_API_URL` is set during the build. Do not use real sensitive documents during testing. The workflow builds the APK in GitHub Actions; it does not publish the app.

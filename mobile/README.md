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
- Native sign-in and secure token storage
- Document listing and native file picker upload
- Document chat and Arabic summaries using the existing SSE API
- Source/page citations in answers
- Dashboard-style usage overview and sign-out

Billing checkout, account recovery, admin management, and full document preview are not yet ported. They remain available in the responsive web app and will be added to the native app in later passes.

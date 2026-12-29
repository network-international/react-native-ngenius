# N-Genius React Native SDK - Demo Application

This is a demo/test application for the N-Genius Payment SDK React Native integration with Google Pay support.

## Quick Start

**For testers:** Use the one-line command to launch the Android app.

### Android (Google Pay Integration)
```bash
./start-android.sh
```

This script will automatically:
- Start the Android emulator
- Start Metro bundler
- Build and install the app
- Launch the application

## Full Documentation

See **[QUICK_START.md](./QUICK_START.md)** for:
- Detailed prerequisites
- Troubleshooting guide
- Manual setup instructions
- Testing instructions
- Screenshot/video capture instructions

## Setup

Payments need a merchant backend, which keeps the N-Genius API key and creates the orders. Set its HTTPS address and connect your shopper session in `src/backend-config.js`. Until then the pay buttons show a setup error.

See **[BACKEND.md](./BACKEND.md)** for the operations the backend has to provide. Never put an API key in the app.

## Project Structure

```
SimpleIntegration/
├── src/
│   ├── app.js              # Main application component
│   ├── backend-config.js   # Client-safe settings
│   ├── merchant-backend.js # Calls to your merchant backend
│   └── save-card-frame.js  # Card saving functionality
├── android/                # Android native code
├── start-android.sh        # Android quick start script
├── BACKEND.md              # Merchant backend contract
├── QUICK_START.md          # Detailed guide
└── README.md               # This file
```

## Development

### Install Dependencies
```bash
npm install
```

### Start Metro Bundler
```bash
npm start
```

### Run on Android
```bash
npm run android
```

### Build a signed Android release

Debug builds use the shared debug keystore and need no setup. Release APKs and AABs need a separate release or upload key. If the app already has an established release or upload key, keep using it.

Set these Gradle properties:

- `SIMPLE_INTEGRATION_RELEASE_STORE_FILE` (absolute path to the keystore)
- `SIMPLE_INTEGRATION_RELEASE_STORE_PASSWORD`
- `SIMPLE_INTEGRATION_RELEASE_KEY_ALIAS`
- `SIMPLE_INTEGRATION_RELEASE_KEY_PASSWORD`

Locally, put them in `~/.gradle/gradle.properties`. In CI, pass each secret as an environment variable named `ORG_GRADLE_PROJECT_<property>`. Never commit the keystore or the values, and do not add them to `android/gradle.properties`, which is in Git.

```bash
cd android
./gradlew :app:assembleRelease   # APK
./gradlew :app:bundleRelease     # AAB
```

Any task that packages a release, including `assemble` and `build`, stops with an error if a value is missing. Before publishing, compare the certificate with the expected one:

```bash
apksigner verify --print-certs app/build/outputs/apk/release/app-release.apk
keytool -printcert -jarfile app/build/outputs/bundle/release/app-release.aab
```

## Features

This demo app demonstrates:
- Card payment integration
- Google Pay integration (Android only)
- Payment processing flow

## Troubleshooting

### Quick fixes:

**Metro bundler issues:**
```bash
killall node
npm start -- --reset-cache
```

**Build issues:**
```bash
cd android && ./gradlew clean && cd ..
```

**Port conflicts:**
```bash
lsof -ti:8081 | xargs kill -9
```

For more troubleshooting, see [QUICK_START.md](./QUICK_START.md).

## Support

If you encounter issues:
1. Check [QUICK_START.md](./QUICK_START.md) troubleshooting section
2. Verify all prerequisites are installed
3. Check Metro bundler logs: `/tmp/metro-android.log`

---

**SDK Version:** See `package.json`  
**Last Updated:** January 2026

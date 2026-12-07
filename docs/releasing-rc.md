# SDK release candidate

The rehearsal uses `@network-international/react-native-ngenius@3.3.0-rc.1` as a packaged dependency. Publish the SDK tarball and checksum manifest to a matching GitHub prerelease before sharing a download link. This does not change npm `latest`.

## Prepare and install the same package

From the repository root:

```sh
npm run rc:prepare -- --install-demo
npm run rc:verify-demo
```

Preparation runs `npm pack`, checks the package contents and saves the versioned `.tgz` plus `manifest.json` in `artifacts/npm/`. The manifest includes its SHA-256 and SHA-512 integrity. Installation consumes that tarball in `SimpleIntegration/node_modules`; a link to the source checkout fails verification.

For a released artifact, download the `.tgz` and manifest from the GitHub prerelease into `artifacts/npm/`, check its SHA-256 against the release manifest, then run:

```sh
cd SimpleIntegration
yarn install --frozen-lockfile
cd ..
npm run rc:verify-demo
```

The package version, demo dependency and lockfile must name the same RC. Do not replace the dependency with `file:../` or add a Metro alias pointing at the SDK checkout. Metro resolves the installed package, and native autolinking uses that package's Android sources and iOS podspec.

## Build the installed RC

Install Android SDK/JDK and the iOS/Xcode/CocoaPods prerequisites for the demo first. The demo targets iOS 15 or later.

```sh
npm run rc:build-android
npm run rc:build-ios
```

`ANDROID_HOME` must identify the Android SDK and `JAVA_HOME` must identify a compatible JDK. The Android helper selects an installed Build Tools compiler for the legacy RN 0.70 demo and checks that native autolinking points into the installed package. The iOS helper runs CocoaPods and builds an arm64 simulator app with Xcode. Both helpers force a fresh JavaScript bundle, verify the installed package files after the build and save logs plus a build receipt in `artifacts/npm/`.

Install and launch those builds on Android and iOS before the rehearsal. Record the RC version, artifact checksum, platform and test results together. A local source build or a JavaScript bundle alone is not evidence that the packaged native integration works.

## Publish the prerelease

After review, use one Git commit/tag for the source, SDK tarball, checksum manifest and demo builds. Recreate the tarball from that exact source state before publishing. Leave the npm `latest` tag unchanged. A later npm RC publication needs an authorized npm maintainer and the `rc` dist-tag.

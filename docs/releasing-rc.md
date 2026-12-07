# SDK release candidate

The rehearsal uses `@network-international/react-native-ngenius@3.3.0-rc.1` as a packaged dependency. Distribute the versioned SDK tarball and checksum manifest through the [RN Implementation Notes](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5451218947). The source tag is `v3.3.0-rc.1`. This does not change npm `latest`.

## Prepare and install the same package

From the repository root:

```sh
npm run rc:prepare -- --install-demo
npm run rc:verify-demo
```

Preparation runs `npm pack`, checks the package contents and saves the versioned `.tgz` plus `manifest.json` in `artifacts/npm/`. The manifest includes its SHA-256 and SHA-512 integrity. Installation consumes that tarball in `SimpleIntegration/node_modules`; a link to the source checkout fails verification.

For the rehearsal, download the released `.tgz` and manifest from the RC attachments in RN Implementation Notes into `artifacts/npm/`. Save the checksum manifest as `manifest.json`, check the tarball's SHA-256 against it, then run:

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

The RN 0.70.3 demo still references a retired JFrog download for Boost. Before CocoaPods runs, the iOS helper changes only that download URL to Boost's official archive. It keeps Boost 1.76.0 and its upstream SHA-256 (`f0397ba6e982c4450f27bf32a2a83292aba035b827a5623a14636ea583318c41`) unchanged and stops if it finds an unexpected podspec. This is a demo build compatibility step, not a change to the SDK's dependencies. Sources: [RN 0.70.3 podspec](https://github.com/facebook/react-native/blob/v0.70.3/third-party-podspecs/boost.podspec), [Boost archive checksum](https://archives.boost.io/release/1.76.0/source/boost_1_76_0.tar.bz2.json).

Install and launch those builds on Android and iOS before the rehearsal. Record the RC version, artifact checksum, platform and test results together. A local source build or a JavaScript bundle alone is not evidence that the packaged native integration works.

## Publish the prerelease

Use one Git commit/tag for the source, SDK tarball, checksum manifest and demo builds. Recreate the tarball from that exact source state before publishing. Upload the versioned artifacts to RN Implementation Notes and verify their downloaded hashes. The same artifacts can also be attached to a GitHub prerelease. Leave npm `latest` unchanged. A later npm RC publication needs an authorized npm maintainer and the `rc` dist-tag.

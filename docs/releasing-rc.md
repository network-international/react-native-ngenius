# SDK rc_non_production release candidate

The rehearsal uses `@network-international/react-native-ngenius@3.3.0-rc-non-production.2` as a packaged dependency. Download the versioned SDK tarball and checksum manifest from the [rc_non_production release](https://github.com/network-international/react-native-ngenius/releases/tag/v3.3.0-rc-non-production.2). The [RN Implementation Notes](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5451218947) cover the integration. The source tag is `v3.3.0-rc-non-production.2`. This is a non-production release candidate for integration testing and demonstrations. The GitHub release must be marked as a prerelease and titled `rc_non_production | 3.3.0-rc-non-production.2`. This does not change npm `latest`.

## Download the merchant sample

The GitHub prerelease includes `ngenius-tokenization-merchant-sample-3.3.0-rc-non-production.2.zip`. It contains the standalone React Native merchant app, the exact SDK tarball in `vendor/`, a dependency lockfile and a README with installation and build steps. It does not need a sibling checkout of the SDK source. Extract it, install its dependencies and use its verification/build commands.

The same app is maintained in `SimpleIntegration` on `tokenization-integration`. The SDK is installed into its `node_modules` from the versioned package artifact; the merchant application does not compile JavaScript from a sibling SDK source directory.

## Prepare and install the same package

From the repository root:

```sh
npm run rc:prepare -- --install-demo
npm run rc:verify-demo
```

Preparation runs `npm pack`, checks the package contents and saves the versioned `.tgz` plus `manifest.json` in `artifacts/npm/`. The manifest includes its SHA-256 and SHA-512 integrity. Installation consumes that tarball in `SimpleIntegration/node_modules`; a link to the source checkout fails verification.

For the rehearsal, download the released `.tgz` and `manifest.json` from the GitHub prerelease into `artifacts/npm/`. Save the checksum manifest as `manifest.json`, check the tarball's SHA-256 against it, then run:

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

Use one Git commit/tag for the source, SDK tarball, checksum manifest and demo builds. Recreate the tarball from that exact source state before publishing. Verify the downloaded artifact hashes against the release manifest. Attach the SDK tarball, checksum manifest and verified demo artifacts to the GitHub prerelease. Leave npm `latest` unchanged. A later npm publication needs an authorized npm maintainer and the `rc_non_production` dist-tag configured in `package.json`. Do not publish this candidate as `latest`.


## Review branches

`tokenization-integration` is the shared review target, created from `master`. Tokenization pull requests target this branch; merging them into the integration branch is a separate review step. Do not merge a release preparation change into `master` as part of publishing this RC.

The RC is built from the exact source commit named by its immutable tag. Retargeting a pull request does not include it in the released SDK. Review the main SDK PR first, then the checkout follow-ups and the separate MCP work. A candidate containing further merged changes needs a new version and tag.

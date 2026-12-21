# Android demo verification

This demo uses React Native 0.70.3 and targets Android API 35. On Android 14 and
later, its legacy Debug reload receiver needs an explicit export flag.
`MainApplication` supplies that flag only for the single React Native Debug
reload action, matching the behavior in newer React Native versions. Other
receivers keep the platform's normal registration requirements. Release builds
do not enable this compatibility handling.

The instrumentation checks in `DebugReceiverCompatibilityTest` cover reload
registration, unrelated receivers, and system sticky broadcasts. Run them on an
Android 14 or later emulator/device with `:app:connectedDebugAndroidTest`.
The repository's RC Android build helper supplies the compiler setup required
by this older demo. Merchant apps should use a React Native version compatible
with their Android target SDK. Remove this demo workaround when upgrading to a
React Native version that supplies the receiver flags itself.

Reference: [Android 14 receiver export requirements](https://developer.android.com/about/versions/14/behavior-changes-14#runtime-receivers-exported).

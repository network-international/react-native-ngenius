# React Native SDK 3.2.10-rc.2

Includes optional Apple Pay shipping-address handling (NINGG-39593) and configured iOS authorization-label colour (NINGG-40193), based on SDK 3.2.9.

## iOS installation

The package includes NISdk 6.1.7-rc.1 source. Inside the application target in the Podfile, add:

```ruby
pod 'NISdk', :path => '../node_modules/@network-international/react-native-ngenius/native-ios'
```

Run `pod update NISdk react-native-ni-sdk --no-repo-update` and rebuild iOS.

Set `requireShippingAddress: false` to omit shipping-contact requirements. Set `NISdkColors.payPageLabelColor` before opening payment to apply the loading-label colour. Other customization options are documented in CUSTOMIZATION.md.

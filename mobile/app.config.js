// Test builds install next to the Play Store app instead of over it.
//
// The Play Store app (ng.bankerai.app) is the bankerai.ng TWA, signed by
// Play. A preview APK with the same package and a different signature cannot
// be installed while it is on the phone, so a tester had to uninstall the real
// app to try this one. The "preview" EAS profile sets APP_VARIANT and gets its
// own package id and name; production builds are unchanged.
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== "preview") return config;
  return {
    ...config,
    name: "BankerAI (test)",
    android: { ...config.android, package: "ng.bankerai.app.preview" },
    ios: { ...config.ios, bundleIdentifier: "ng.bankerai.app.preview" },
  };
};

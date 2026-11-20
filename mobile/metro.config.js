// Metro config for the BankerAI app.
//
// The app imports ../../shared/* (market labels and preference rules shared
// with the web app, so the two clients cannot drift). Metro only watches the
// project folder by default, so since e0bad09 (14 Nov 2026) every bundle
// failed with "Unable to resolve module ../../shared/markets". Watching
// shared/ as well fixes `expo start`, `expo export` and EAS builds; the
// repo-root .easignore must keep /shared in the EAS upload for the last one.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

config.watchFolders = [
  ...(config.watchFolders || []),
  path.resolve(__dirname, "../shared"),
];

module.exports = config;

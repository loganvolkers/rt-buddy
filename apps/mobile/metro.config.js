// Expo's default config already understands pnpm/yarn workspaces.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);

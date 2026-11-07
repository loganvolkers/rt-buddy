/** Component and screen tests. Run with: pnpm --filter @rt-buddy/mobile test */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/test/**/*.test.tsx'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
  // Core and its crypto dependencies ship as ESM/TypeScript, so Babel must transform them too.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@rt-buddy/.*|@noble/.*|@ethereum-attestation-service/.*|ethers|viem|ox|@adraffy/.*|abitype|multiformats|fflate|pdf-lib|@pdf-lib/.*))',
  ],
  testTimeout: 60000,
};

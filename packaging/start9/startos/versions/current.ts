import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

// Matches package.json's version and the image tag in manifest/index.ts; the
// release sets all three (scripts/release/bump.js).
export const current = VersionInfo.of({
  version: '1.0.1:0',
  releaseNotes: {
    en_US: "New icon: the pear on woven threads. Login screen: say where the password file is.",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})

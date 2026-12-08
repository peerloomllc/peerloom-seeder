import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

// Matches package.json's version and the image tag in manifest/index.ts; the
// release sets all three (scripts/release/bump.js).
export const current = VersionInfo.of({
  version: '1.0.2:0',
  releaseNotes: {
    en_US: "New Features. You can now set the seeder to always use the same network port, so you can forward that port on your router or VPN. Phones on strict mobile networks can then reach your seeder directly. On Linux, set SEEDER_DHT_PORT to the port you want. If that port is already in use, the seeder picks another one and says so in its log, and the dashboard shows which port it's using.",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})

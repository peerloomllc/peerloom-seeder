import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

// Matches package.json's version and the image tag in manifest/index.ts; the
// release sets all three (scripts/release/bump.js).
export const current = VersionInfo.of({
  version: '1.0.3:0',
  releaseNotes: {
    en_US: "Updates are now signed by PeerLoom, and the seeder checks that before it installs one. The seeder stops growing when your disk has only 5 GB left, so it can't fill up the computer. The dashboard is easier to read, and its buttons are easier to tap on a phone. On a Linux computer, `peerloom-seeder password` shows the dashboard password if you've forgotten it. Installing an update with `peerloom-seeder update` now asks for your computer's password. Without a dashboard password, the dashboard only...",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})

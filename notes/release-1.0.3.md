## What's Changed

### Improvements

- Updates are now signed by PeerLoom, and the seeder checks that before it installs one.
- The seeder stops growing when your disk has only 5 GB left, so it can't fill up the computer.
- The dashboard is easier to read, and its buttons are easier to tap on a phone.
- On a Linux computer, `peerloom-seeder password` shows the dashboard password if you've forgotten it. Installing an update with `peerloom-seeder update` now asks for your computer's password.
- Without a dashboard password, the dashboard only opens on the computer the seeder runs on.

### Bug Fixes

- If you stopped using the seeder for something and turned it on again, it wasn't backed up any more. Now it is. Anything still missing is fetched the next time your devices connect.
- Something that was just shared could stay without a backup until your phone connected again.
- Connecting to a seeder on the same network could take 13 seconds. It's quick again.

# Third-party library source

## qrcode

- Package: `qrcode@1.5.4`, pinned exactly in `package.json` and `package-lock.json`.
- Source package: <https://www.npmjs.com/package/qrcode/v/1.5.4>
- Exact npm archive: <https://registry.npmjs.org/qrcode/-/qrcode-1.5.4.tgz>
- Maintainer repository: <https://github.com/soldair/node-qrcode>
- License: MIT, included in the npm package as `license`.
- Runtime: `qrcode.bundle.js` is generated from `src/qrcode-entry.js` and the package's browser entry by `npm run build:qrcode` (also during release packaging).

For each AMO version, upload the matching `poqum-wallet-v<version>-source.zip`
from `release-artifacts/` in AMO's **Source code** field. The archive includes
the original source, lockfile, release build script, and the README's
prerequisites and commands for reproducing the Firefox package.

Also include the package and maintainer repository links above in that
version's **Notes for Reviewers** so Mozilla can verify the exact third-party
library release.

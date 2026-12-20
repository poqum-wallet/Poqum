# Poqum Wallet

[![Primary license: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue)](LICENSE)
[![PQSB portions: MIT](https://img.shields.io/badge/PQSB%20portions-MIT-green)](LICENSE-PQSB)
[![Extension CI](https://github.com/poqum-wallet/Poqum/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/poqum-wallet/Poqum/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/poqum-wallet/Poqum?label=Latest%20release)](https://github.com/poqum-wallet/Poqum/releases/latest)
[![Bitcoin networks](https://img.shields.io/badge/Bitcoin-Mainnet%20%7C%20Testnet%204-f7931a?logo=bitcoin&logoColor=white)](#supported-networks)
[![Chrome extension](https://img.shields.io/badge/Chrome-Extension-4285f4?logo=googlechrome&logoColor=white)](#install-in-chrome)
[![Firefox Add-on](https://img.shields.io/amo/v/poqum-wallet?label=Firefox%20Add-on&logo=firefoxbrowser)](https://addons.mozilla.org/en-US/firefox/addon/poqum-wallet/)

Poqum Wallet is a browser extension for creating and managing **Post-Quantum
Bitcoin Vaults**. It uses PQSB signatures and includes a Rust engine compiled
to WebAssembly.

## Features

- Create a wallet with a 24-word recovery phrase and an encryption password.
- Create PQSB vaults and sign spends in the extension.
- Restore a wallet from its recovery phrase or an encrypted backup.
- Export and import encrypted backups.
- View balances and transaction activity for saved vaults.
- Search derived addresses during recovery and restore matching vaults.

## Supported networks

The extension supports Bitcoin Mainnet and Testnet 4. Testnet 4 is selected by
default. Mainnet transactions use real bitcoin; review the network, recipient,
amount, inputs, and fee before signing or broadcasting.

PQSB vaults are single-use. A spend can combine multiple confirmed funding
outputs from separate vaults.

### On-chain examples

| Network | Inputs | Outputs | Transaction |
| --- | ---: | ---: | --- |
| Mainnet | 2 | 1 | [68486dc474e0f3eb6539d440ad039f999c6dd8cf4face4566f63a92716a302e7](https://mempool.space/tx/68486dc474e0f3eb6539d440ad039f999c6dd8cf4face4566f63a92716a302e7) |
| Testnet 4 | 6 | 2 | [4cbd330ad784f52b7628e47dabed9409d477e6a557c2022aeb9b1da9649a93fb](https://mempool.space/testnet4/tx/4cbd330ad784f52b7628e47dabed9409d477e6a557c2022aeb9b1da9649a93fb) |

Mainnet transactions use real bitcoin; Testnet 4 coins have no monetary value.

## Install in Chrome

Chrome 116 or later is required for the side panel.

1. Download or clone this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select this repository folder.

## Development

Node.js and npm are needed for the JavaScript build and client checks. The
compiled engine is included at `wasm/pqsb_core.wasm`, so it is not necessary to
build the Rust code just to load the extension.

Install the JavaScript dependencies with:

```sh
npm install
```

To rebuild the WebAssembly engine, install Rust toolchain 1.93.0 and its WASM
target, then run:

```sh
rustup +1.93.0 target add wasm32-unknown-unknown
npm run build:wasm
```

Run all JavaScript tests with Node's test discovery:

```sh
npm test
```

### Reproduce the Firefox release package

The source archive includes the compiled WebAssembly engine used by the
release build. With Node.js 26.13.0, npm, and the `zip` command-line utility installed, run:

```sh
npm ci
npm run build:release
```

The Firefox package is written to
`release-artifacts/poqum-wallet-v<version>-firefox.zip`, using the version in
`manifest.json`. To rebuild the WebAssembly engine from Rust source first,
install Rust 1.93.0 and its `wasm32-unknown-unknown` target. Then run:

```sh
rustup toolchain install 1.93.0
rustup +1.93.0 target add wasm32-unknown-unknown
npm run build:wasm
npm run build:release
```

## Wallet security and backups

Wallet data is encrypted locally with AES-256-GCM. The encryption key is
derived from the wallet password with PBKDF2-SHA-256. Keep the recovery phrase
and encrypted backups safe. Poqum Wallet cannot recover a forgotten password.

Balance, UTXO, and transaction lookups use Mempool.space. Fee estimates try
Mempool.space first and fall back to Blockstream Esplora if it is unavailable.
Recovery searches can also fall back to Blockstream Esplora. Both services can
see queried addresses and the request IP.

The dApp provider is injected automatically into HTTPS pages and local
development pages at `http://localhost` and `http://127.0.0.1`. Public HTTP
pages are not supported. A site can detect Poqum and request a connection, but
receives no wallet address until you approve it. Approval shares one fresh
receiving address on the selected network. Connected sites can separately
request a message signature or a payment; each request requires its own
approval. See the [dApp Developer Guide](https://github.com/poqum-wallet/Poqum/wiki/dApp-Developer-Guide)
for provider methods, events, examples, and local integration testing.

Preparing a dApp payment checks loaded vault addresses on the selected network
with the public explorers to find spendable funds. Those providers receive the
queried addresses and your request IP before you approve the payment. The
Privacy Policy describes this lookup and the local payment-recovery metadata.

## Privacy and license

See the [Privacy Policy](PRIVACY.md) for details about local storage, network
requests, and service providers. Poqum Wallet's original code is licensed
under the [Apache License 2.0](LICENSE). PQSB-derived portions are covered by
Espresso Systems' [MIT License](LICENSE-PQSB). Bundled third-party components
retain their own licenses; font license terms are listed in
[fonts/LICENSES.txt](fonts/LICENSES.txt).

# Security Review: extension

## Scope

Standard Codex Security static review of the current committed extension repository revision. Reviewed principal production trust boundaries and security-sensitive implementation paths; not every file in the 141-file target received line-by-line review.

- Scan mode: repository
- Target kind: git\_revision
- Target ID: target\_sha256\_7232dd37b9b7e3cfd08ae8710ff56d5b5d61f89a2c065721f0c9694890a77071
- Revision: c01a290ae0484a0fa977e2ef73f17f80213ec160
- Included paths: .
- Excluded paths: none
- Artifacts reviewed: manifest.json, src/worker.js, src/dapp-content.js, src/dapp-provider.js, src/dapp-origin.js, src/biometric-unlock.js, src/keyring-core.js, src/secure-random.js, src/pqsb-wasm.js, engine/src/lib.rs, scripts/package-release.mjs, src/sentry-ui-entry.js, popup.js, onboarding.js, dapp-payment.js, dapp-approval.js, PRIVACY.md, AGENTS.md

Limitations and exclusions:
- No runtime browser testing or transaction-signing reproduction.
- No dependency advisory database or network-backed vulnerability check was run.
- The generated wasm/pqsb\_core.wasm binary was not proven reproducible from the reviewed Rust source; custom PQSB cryptographic design and implementation were not independently cryptographically audited.
- Review covered principal security surfaces rather than every file in the full repository.

### Scan Summary

| Field | Value |
| --- | --- |
| Scan outcome | completed |
| Reportable findings | 0 |
| Severity mix | none |
| Confidence mix | none |
| Validation mode | Static source review with attacker-path and control validation; no independent baseline reviewer was available in this workflow. |

Canonical artifacts: `scan-manifest.json` and `findings.json`. This report is a deterministic projection of those files.

## Threat Model

Poqum is a Manifest V3 Bitcoin wallet extension. A background service worker stores the wallet keyring encrypted in extension local storage and manages a session unlock; extension UI pages create vaults, display transactions and approve dApp operations. A content script bridges page-world provider requests into runtime messages. Network lookups go to configured Bitcoin explorers and price/diagnostics services. Evidence: manifest.json:22-46; src/worker.js:1422-1443,1484-1500; src/dapp-content.js:53-107.

### Assets

- Recovery phrase, deterministic seed, vault signing material and wallet password (src/worker.js:1484-1500,1553-1583).
- Integrity and authorization of payment/signature approvals and signed transactions (src/worker.js:562-635,1282-1335,2080-2150).
- Wallet address and transaction privacy (PRIVACY.md:20-60).

### Trust Boundaries

- Web dApp page to content script/provider: provider checks message source/origin, bridge forwards only connect/signMessage/payment operations, worker validates supported top-level sender, connection and request fields (src/dapp-provider.js:190-215; src/dapp-content.js:53-107; src/dapp-origin.js:1-13; src/worker.js:562-618,865-912,1173-1207).
- Extension UI to background service worker: runtime handler checks sender extension ID; dApp approval and wallet-surface actions apply page-context checks at sensitive operations (src/worker.js:2313-2419,975-1003,1263-1285,2170-2172).
- Wallet secrets at rest and during unlock: AES-256-GCM ciphertext persisted in storage.local with PBKDF2-SHA-256 (600,000 iterations); session passphrase stored in storage.session with TRUSTED\_CONTEXTS access level (src/worker.js:1422-1443,1484-1500,1553-1583).
- Extension to external services: manifest host permissions constrain known hosts; address/history and broadcast requests disclose wallet-related data to explorers as described in PRIVACY.md (manifest.json:44; PRIVACY.md:42-60).

### Attacker Capabilities

- A malicious or compromised supported website can execute arbitrary script in its own origin, observe page-world provider responses, and request supported wallet operations; it should not obtain keys or cause signing/payment without explicit user approval.
- A malicious website may control request fields and timing and can attempt cross-frame, navigation-race, replay, malformed-input and resource-exhaustion attacks.
- A local attacker who can read the browser profile may obtain public lookup metadata and encrypted wallet ciphertext; whether they can unlock depends on password strength and local device protections.
- No assumption of extension-origin compromise or privileged host malware.

### Security Objectives

- Recovery secrets and private signing material remain encrypted at rest and are never disclosed to dApps or telemetry.
- Only intended extension UI contexts can read wallet state or change privileged wallet state; dApp requests stay bound to the approved origin, tab/document, connection and user confirmation.
- Transactions shown to the user match what is signed and broadcast; signing commitments prevent replay or conflicting payment substitution.
- External requests disclose only documented data to fixed intended endpoints; untrusted inputs cannot select arbitrary network destinations or execute code.

### Assumptions

- Static review of the current committed repository revision only; no runtime reproduction, browser installation, dependency advisory lookup or network interaction.
- AGENTS.md defines project workflow constraints; no SECURITY.md policy was found in the repository.
- Compiled WASM and bundled dependencies are repository artifacts, but their provenance and runtime behavior need separate supply-chain and cryptographic validation.

## Findings

### No findings

No findings were reported.

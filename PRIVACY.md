# Privacy Policy

**Effective date: December 17, 2026**

Poqum Wallet is a browser extension for creating and managing Bitcoin vaults. It
does not require an account with Poqum, and the project does not operate a
server that receives wallet data from the extension.

## Data stored on your device

The extension stores wallet settings, vault records, derived addresses, and
transaction history in your browser's extension storage. Your recovery phrase
and wallet secrets are encrypted before persistent storage using your wallet
password. The password is kept in session storage while the wallet is unlocked
and is not saved as a persistent wallet setting. Balance snapshots and the
Bitcoin price are cached locally to display recent information.

To recover an approved dApp payment after a restart, Poqum also stores a local
lookup record containing the dApp origin, payment key, recipient, amount,
network, and transaction ID outside the encrypted wallet. The signed
transaction bytes remain in the encrypted wallet. Someone with access to this
browser profile's extension storage can read the lookup record.

The extension does not send your recovery phrase, wallet password, private
keys, or backup files to Poqum or to the service providers listed below.

## dApp connections

The extension injects its provider automatically into HTTPS pages and local
development pages at `http://localhost` and `http://127.0.0.1`; public HTTP
pages are not supported.
Sites can detect Poqum and request a connection without first opening the
browser toolbar popup. A site receives no wallet information unless you approve
its connection request. If approved, Poqum shares one fresh receiving address
on the selected Bitcoin network. Sites can use public blockchain data to learn
activity associated with that address. Payment and signature requests require
separate approval. The extension does not keep a server-side connection log.

## Network requests and service providers

Balance, transaction, and unspent-output lookups use **Mempool.space**. Fee
estimates and recovery searches can fall back to **Blockstream Esplora** when
Mempool.space is unavailable or rate-limited. These services receive the
Bitcoin addresses being queried and normal request information, such as your
IP address. Recovery searches query derived addresses one by one.

When you review a dApp payment, Poqum checks loaded vault addresses on the
selected network with these explorers to prepare the spend. This can disclose
those queried addresses and your IP address before you approve or reject the
payment. Rejecting the request cannot undo a lookup that has already happened.

The extension requests the Bitcoin-to-USD price from **CoinGecko**. That
request asks for the general Bitcoin price; it does not include your wallet
addresses. CoinGecko receives normal request information, such as your IP
address.

When you choose to broadcast a transaction, the extension sends its signed
transaction to Mempool.space for the selected network. The transaction
contains its inputs, outputs, and amounts. Once broadcast, transaction details
are public on the Bitcoin network.

These services operate independently of Poqum. Their handling and retention of
requests are governed by their own policies. Poqum does not control their
servers or network logs.

## Camera and clipboard

QR scanning uses your camera only after you choose to scan. The QR code is read
in the extension; camera images are not sent to Poqum or the service providers.
Clipboard access for pasting an address is requested only when you choose the
paste action. Copy actions write the item you choose, such as an address,
transaction ID, or recovery phrase, to your clipboard.

## Support

If you choose **Support**, GitHub opens so you can contact the project. GitHub
receives normal website request information, and any issue you submit may be
public. Do not include recovery phrases, passwords, private keys, or other
sensitive wallet information in an issue.

## Optional diagnostics

In Chrome, diagnostics are enabled by default when you first open the wallet's
main page. A one-time notice explains this and lets you turn diagnostics off;
you can also change the setting anytime in Settings. In Firefox, diagnostics
start off unless the optional technical and interaction data permission has
already been granted. You can enable them in Settings and grant that permission
there. The extension sends error reports and masked session replays from its
own interface to Sentry, our diagnostics provider. Replay masks visible text
and form input,
blocks recovery words and wallet-address elements, and excludes network request
recordings. Error reports exclude fetch and XHR breadcrumbs, user information,
cookies, and request headers. Sentry receives the network connection's source
IP when the extension sends an event, but the SDK does not attach it to the
event as user information. Diagnostics are not required to use the wallet.
Firefox requires its optional technical and interaction data permission before
diagnostics can be enabled.

Locally stored wallet data remains in your browser profile until you erase the
wallet or remove the extension data. Exported backup files are saved where you
choose and are outside the extension's control. Third-party providers determine
how long they retain their own request data.

## Contact and changes

For privacy questions, use the [Poqum Wallet issue tracker](https://github.com/poqum-wallet/Poqum/issues).
Please do not post sensitive wallet information. This policy may be updated as
the extension's behavior changes; the effective date above will be revised
when it does.

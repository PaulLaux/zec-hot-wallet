# ZEC Hot Wallet

A Zcash web wallet for transparent addresses. Keys are generated, stored and used for signing inside the page, so it needs no extension or external signer.

Live at https://zec.hot-wallet.org

Background: the Zcash version of [BTC Hot Wallet](https://btc.hot-wallet.org) and [ETH Hot Wallet](https://eth.hot-wallet.org) ([how that was built](https://medium.freecodecamp.org/how-to-build-an-ethereum-wallet-web-app-ac77dcaac573), Medium).

## Features

- Transparent only: amounts and addresses are public, as on Bitcoin. Sends to t-addresses (t1 / t3, testnet tm / t2) and TEX addresses (ZIP-320); shielded and unified addresses are refused. Shielded funds of the same seed are not shown. For privacy, import the seed into a shielded wallet such as Zashi and shield the coins there
- BIP-39 seed (24 words; 12 also accepted on restore) and P2PKH addresses on the BIP-44 path (`m/44'/133'/0'/0/n`, testnet `m/44'/1'/0'/0/n`; change addresses `…/1/n`), so the seed also works in other wallets such as Zingo, Ledger Live or Zashi (Zashi takes 24 words and no passphrase)
- Restore also takes a BIP-39 passphrase (the "25th word", as on a Ledger); a wallet with one warns when it finds no used address on mainnet, the sign of a mistyped passphrase
- The seed and passphrase are stored in the browser, encrypted with your password (PBKDF2 + AES-GCM)
- Transactions (v5, ZIP-225) are built and signed in the page; you check the amount, both addresses and the fee before sending
- Fee: the ZIP-317 conventional fee, 1000 zats times the larger of the number of inputs and outputs, at least 2000 zats
- Change goes back to the sending address, or to the fee when it is below 54 zats (dust)
- Restoring a seed finds the receive and change addresses it used before: it checks until 20 unused addresses follow the last used one (the BIP-44 gap limit, as in Ledger Live). Change addresses are listed with a "change" tag, and hidden once empty
- Balances count mined transactions only: incoming coins and change show after the next block (about 25 seconds), and a send's coins are not spent again until then; balances are checked every minute
- Locks itself 15 minutes after unlocking
- Content Security Policy: the page runs only its own scripts and connects only to its lightwalletd proxies and CoinGecko
- Networks: Zcash, Zcash Testnet or offline
- Balances converted to USD and EUR
- Responsive layout for mobile

## Networks and APIs

- [lightwalletd](https://github.com/zcash/lightwalletd) over gRPC-web, no key and no server of our own: ChainSafe's public proxies `https://zcash-mainnet.chainsafe.dev` and `https://zcash-testnet.chainsafe.dev` (no fallback). To use your own (lightwalletd behind Envoy or another gRPC-web proxy), set `MAINNET_LWD` / `TESTNET_LWD` at build time
- [CoinGecko](https://www.coingecko.com/) for exchange rates

The wallet checks that each proxy serves the chosen network (its chain name). A signature covers every input's amount and script (ZIP-244), so wrong coin data from the proxy makes the transaction invalid rather than raising the fee. The proxy operator sees your IP address and every address the wallet looks up.

## Development

Requires Node.js 20.19+ or 22.12+.

| Command | |
| --- | --- |
| `npm start` | Dev server with live reload at http://localhost:3001 |
| `npm run build` | Production bundle in `build/` |
| `npm run preview` | Serve the production bundle locally |
| `npm test` | Run the tests (Vitest) |
| `npm run lint` | Lint (ESLint) |

### Deploy

GitHub Actions (`.github/workflows/ci.yml`) lints, tests and builds pull requests and pushes to `master` and `v*` tags; the pushes are also published to GitHub Pages at https://zec.hot-wallet.org: the repository's Pages settings use GitHub Actions as the source and `zec.hot-wallet.org` as the custom domain (`app/public/CNAME` names it too, though Actions deploys go by the setting).

Built with [@noble/curves](https://github.com/paulmillr/noble-curves) (secp256k1) and [@noble/hashes](https://github.com/paulmillr/noble-hashes) (BLAKE2b, SHA-256, RIPEMD-160), [@scure/base](https://github.com/paulmillr/scure-base) (Base58Check, Bech32m), [@scure/bip32](https://github.com/paulmillr/scure-bip32) and [@scure/bip39](https://github.com/paulmillr/scure-bip39), [react-boilerplate](https://github.com/react-boilerplate/react-boilerplate) (React, Redux, Redux-Saga, Reselect), [Ant Design](https://github.com/ant-design/ant-design) and [Vite](https://vite.dev). No Zcash library and no WebAssembly: the transparent parts of Zcash are written by hand and checked against the zcash-test-vectors.

### Code layout

- `app/utils/zcash.js`: the chains (mainnet, testnet), addresses, keys, the fee, building, serializing and signing v5 transactions (ZIP-244)
- `app/utils/lightwalletd.js`: network access (chain info, coins, used addresses, broadcast) over gRPC-web, protobuf by hand
- `app/utils/wallet.js`: seed and passphrase encryption, and the stored addresses
- `app/containers/HomePage`: wallet actions (create, restore, unlock, add address, save and load)
- `app/containers/Header`: all network communication (connect, restore scan, balances, sending, exchange rates) in `saga.js`; the networks in `network.js`
- `app/containers/Send`: state of the send dialog; checks and sending happen in Header

## License

MIT, see `LICENSE.md`.

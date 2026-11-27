// Each network is read from a lightwalletd gRPC-web proxy (see utils/lightwalletd.js): ChainSafe's, or your own with
// MAINNET_LWD / TESTNET_LWD set at build time. chain picks the addresses (utils/zcash.js); connect checks that
// the proxy serves it.
const Network = {
  Zcash: {
    group: 'Zcash',
    chain: 'main',
    lwd: process.env.MAINNET_LWD || 'https://zcash-mainnet.chainsafe.dev',
    tx_explorer: 'https://mainnet.zcashexplorer.app/transactions/',
  },
  'Zcash Testnet': {
    group: 'Zcash',
    chain: 'test',
    lwd: process.env.TESTNET_LWD || 'https://zcash-testnet.chainsafe.dev',
    tx_explorer: 'https://testnet.zcashexplorer.app/transactions/',
  },
  Offline: { group: 'Other', tx_explorer: null },
};

export default Network;

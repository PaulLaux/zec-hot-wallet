/* Auto generated password length */
export const generatedPasswordLength = 12;

// time in ms for check balances polling (a block every 25 s)
export const timeBetweenCheckbalances = 60 * 1000;

// an unlocked wallet locks itself after this time (ms)
export const autoLockTime = 15 * 60 * 1000;

/* offline mode is special case of error */
export const offlineModeString = 'Offline';
/* Default network to connect after wallet creation (see network.js) */
export const defaultNetwork = 'Zcash Testnet';

/* encrypted wallet (see utils/wallet.js) is saved to local storage under this key */
export const localStorageKey = 'zec-wallet';

// addresses:
export const github = 'https://github.com/PaulLaux/zec-hot-wallet';

// APIs:
// The CoinGecko ID of each coin (see chains in utils/zcash.js)
export const coinGeckoIds = { ZEC: 'zcash' };
// Keyless CoinGecko endpoint, queried with ?ids=<CoinGecko IDs>&vs_currencies=...
export const coinGeckoPriceApi = 'https://api.coingecko.com/api/v3/simple/price';

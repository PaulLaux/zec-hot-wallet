import { all, take, call, delay, put, select, takeLatest, race, fork } from 'redux-saga/effects';
import { message } from 'antd';

import {
  makeSelectKeystore,
  makeSelectPassword,
  makeSelectAddressMap,
} from 'containers/HomePage/selectors';
import {
  changeBalance,
  setExchangeRates,
  setAddresses,
  generateKeystoreSuccess,
  saveWallet,
} from 'containers/HomePage/actions';
import request from 'utils/request';

import {
  confirmSendTransactionSuccess,
  confirmSendTransactionError,
  sendTransactionSuccess,
  sendTransactionError,
} from 'containers/Send/actions';
import {
  makeSelectFrom,
  makeSelectTo,
  makeSelectAmount,
  makeSelectUnsignedTx,
} from 'containers/Send/selectors';
import {
  CONFIRM_SEND_TRANSACTION,
  SEND_TRANSACTION,
} from 'containers/Send/constants';

import {
  timeBetweenCheckbalances,
  offlineModeString,
  coinGeckoPriceApi,
  coinGeckoIds,
} from 'utils/constants';
import { timer } from 'utils/common';
import { openVault, keyFor } from 'utils/wallet';
import { chains, deriveAddresses, outputScript, toZats, fromZats, buildTx, signTx } from 'utils/zcash';
import { connect } from 'utils/lightwalletd';

import { makeSelectNetworkName } from './selectors';
import {
  loadNetworkSuccess,
  loadNetworkError,

  checkBalances,
  checkBalancesSuccess,
  CheckBalancesError,
  stopPollingBalances,

  getExchangeRates,
  getExchangeRatesSuccess,
  getExchangeRatesError,
} from './actions';

import {
  LOAD_NETWORK,
  CHECK_BALANCES,
  CHECK_BALANCES_SUCCESS,
  CHECK_BALANCES_ERROR,
  STOP_POLL_BALANCES,
  GET_EXCHANGE_RATES,
} from './constants';

import Network from './network';

// lightwalletd client of the connected network (utils/lightwalletd.js), null when offline
let net = null;
// coins ('<txid>:<index>') spent by this tab's sends, per chain, with the send's expiry height: not spent again while
// the proxy still lists them (until mined), unless the send expired (never mined: they can be spent again)
const pending = { main: new Map(), test: new Map() };
const outpoint = (coin) => `${coin.txid}:${coin.index}`;
// networks checked for used addresses in this session, per wallet: '<vault salt> <network name>'
const scanned = new Set();
/** The used ones of `addresses`, as a Set: one request each, one at a time */
async function usedAddresses(addresses) {
  const used = new Set();
  for (const address of addresses) if (await net.used(address)) used.add(address);
  return used;
}
// unused addresses in a row after the last used one that end the restore scan: the gap limit of BIP-44, as in Ledger Live
export const GAP = 20;
const longer = (a, b) => (a.length > b.length ? a : b);

/**
 * The addresses of a branch (utils/zcash.js) up to its last used one: checks them in blocks (usedAddresses),
 * until GAP unused addresses follow the last used one
 */
function* usedUpTo(seed, chain, branch) {
  const addresses = [];
  let count = 0; // the addresses up to the last used one
  while (addresses.length < count + GAP) {
    const block = deriveAddresses(seed, chain, addresses.length, count + GAP - addresses.length, branch);
    const used = yield call(usedAddresses, block);
    for (const address of block) {
      addresses.push(address);
      if (used.has(address)) count = addresses.length;
    }
  }
  return addresses.slice(0, count);
}

/**
 * After a restore, find the receive and change addresses the wallet used before (usedUpTo). Runs while the wallet
 * is unlocked (deriving addresses needs the seed), once per network and wallet per session. A mistyped passphrase opens a
 * valid but empty wallet: warns when a wallet with a passphrase has no used address on a main network.
 * @return {object|null} the keystore with the addresses up to the last used one of each branch, or null if it has them all
 */
export function* findUsedAddresses(networkName, chain, keystore) {
  const password = yield select(makeSelectPassword());
  const id = `${keystore.salt} ${networkName}`; // a wallet restored after Close wallet has another salt
  if (!password || scanned.has(id)) return null;
  try {
    const seed = yield call(openVault, keystore, password);
    const receive = yield* usedUpTo(seed, chain, 0);
    const change = yield* usedUpTo(seed, chain, 1);
    scanned.add(id);
    if (!receive.length && !change.length && keystore.hasPassphrase && chains[chain].coinType !== 1) { // coin type 1: test networks
      message.warning(`No used address on ${networkName}: if this wallet has coins there, check the passphrase`, 15);
    }
    // receive addresses added after the last used one stay
    if (receive.length <= keystore.addresses[chain].length && change.length <= keystore.change[chain].length) return null;
    return {
      ...keystore,
      addresses: { ...keystore.addresses, [chain]: longer(receive, keystore.addresses[chain]) },
      change: { ...keystore.change, [chain]: longer(change, keystore.change[chain]) },
    };
  } catch (err) {
    message.warning(`Could not check for used addresses: ${err.message}`, 10);
    return null;
  }
}

/**
 * Connect to the network's API, check that it serves this network, and show the network's addresses
 */
export function* loadNetwork(action) {
  try {
    const network = Network[action.networkName];
    if (!network) {
      throw new Error(`${action.networkName} network not found`);
    }

    if (action.networkName === offlineModeString) {
      net = null;
      yield put(stopPollingBalances());
      yield put(loadNetworkError(offlineModeString));
      return;
    }

    const keystore = yield select(makeSelectKeystore());
    if (!keystore) {
      throw new Error('keystore not initiated - Create wallet before connecting');
    }

    net = null;
    const newNet = connect(network);
    const { height } = yield call([newNet, newNet.info]);
    net = newNet;

    yield call(timer, 600);

    yield put(loadNetworkSuccess(height));
    const found = yield call(findUsedAddresses, action.networkName, network.chain, keystore);
    if (found) {
      yield put(generateKeystoreSuccess(found, network.chain)); // the keystore with the used addresses, shown
      yield put(saveWallet());
    } else {
      // the addresses of this network's chain, without the balances of the previous network
      yield put(setAddresses(keystore, network.chain));
    }

    // actions after successful network load :
    yield put(checkBalances());
    yield put(getExchangeRates());
  } catch (err) {
    yield put(loadNetworkError(err.message));
  }
}

/**
 * Build the transaction: fetch the coins of the source address and the chain tip, select the coins. The message
 * shows the transaction as its bytes say (zcash.js checkTx): amount, network, full addresses, change and fee.
 * The user checks it; SendTransaction then signs exactly this transaction.
 */
export function* confirmSendTransaction() {
  try {
    const from = yield select(makeSelectFrom());
    const amount = yield select(makeSelectAmount());
    const to = yield select(makeSelectTo());
    const networkName = yield select(makeSelectNetworkName());

    const zats = toZats(amount);
    if (!net) {
      throw new Error('Not connected to a network');
    }
    const { chain } = Network[networkName];
    outputScript(to, chain); // throws for shielded, unified and other networks' addresses

    const [coins, tip] = yield all([call([net, net.utxos], [from]), call([net, net.info])]);
    const spent = pending[chain];
    for (const [coin, expiry] of spent) if (tip.height >= expiry) spent.delete(coin); // no longer valid in the next block
    const { tx, outputs: [payment, change], fee, inputs } = buildTx(
      coins.filter((coin) => !spent.has(outpoint(coin))), from, to, zats, tip, chain
    );
    const { coin } = chains[chain];
    const msg = [
      `Send ${fromZats(payment.value)} ${coin} on ${networkName}`,
      `From: ${from}`,
      `To: ${to}`,
      // a TEX address (ZIP-320) is a t-address that asks for transparent funds only: show the t-address paid
      ...(to === payment.address ? [] : [`TEX address: pays ${payment.address}, it accepts transparent funds only`]),
      '', // a blank line between where the amount goes and the change and fee
      ...(change ? [`Change: ${fromZats(change.value)} ${coin} to ${change.address}`, ''] : []), // and a blank line before the fee
      `Fee: ${fromZats(fee)} ${coin} (${fee} zats, ${inputs} ${inputs === 1 ? 'coin' : 'coins'} spent)`,
      'Transparent: the amount and both addresses are public.',
    ].join('\n');
    yield put(confirmSendTransactionSuccess(msg, tx));
  } catch (err) {
    yield put(confirmSendTransactionError(err.message));
  }
}

/**
 * Sign the confirmed transaction locally and broadcast it
 */
export function* SendTransaction() {
  try {
    const keystore = yield select(makeSelectKeystore());
    const from = yield select(makeSelectFrom());
    const password = yield select(makeSelectPassword());
    const unsignedTx = yield select(makeSelectUnsignedTx());
    const networkName = yield select(makeSelectNetworkName());

    if (!password) {
      throw new Error('No password found - please unlock wallet before send');
    }
    if (!keystore) {
      throw new Error('No keystore found - please create wallet');
    }
    if (!net) {
      throw new Error('Not connected to a network');
    }
    const { chain } = Network[networkName];
    const key = keyFor(keystore, yield call(openVault, keystore, password), chain, from);
    const tx = signTx(unsignedTx, key, chain);
    yield call([net, net.send], tx.hex);
    unsignedTx.inputs.forEach((coin) => pending[chain].set(outpoint(coin), unsignedTx.expiry));

    yield put(sendTransactionSuccess(tx.id));
  } catch (err) {
    yield put(sendTransactionError(err.message));
  }
}


/* *************  Polling saga and polling flow for check balances ***************** */
/**
 * Balances in mined blocks of the addresses, in one request: the sum of their coins. Kept as decimal strings
 * (zats): Redux state must be serializable. An address with coins is used.
 */
export function* checkBalance(...addresses) {
  const coins = yield call([net, net.utxos], addresses);
  for (const address of addresses) {
    const balance = coins.filter((coin) => coin.address === address).reduce((sum, coin) => sum + BigInt(coin.value), 0n);
    yield put(changeBalance(address, String(balance), balance > 0n));
  }
}

export function* checkAllBalances() {
  try {
    yield call(checkBalance, ...Object.keys(yield select(makeSelectAddressMap())));
    yield put(checkBalancesSuccess());
  } catch (err) {
    yield put(CheckBalancesError(err.message));
  }
}

// Fetch data every X seconds
function* pollData() {
  try {
    // console.log('pollData');
    yield delay(timeBetweenCheckbalances);

    yield put(checkBalances());
  } catch {
    // console.log('pollData Error');
    // cancellation error -- can handle this if you wish
  }
}

// Start Polling when first call to checkAllBalances succeeded or fails
// Wait for successful response or fail, then fire another request
// Cancel polling on STOP_POLL_BALANCES
function* watchPollData() {
  while (true) {
    yield take([CHECK_BALANCES_SUCCESS, CHECK_BALANCES_ERROR]);
    yield race([
      call(pollData),
      take(STOP_POLL_BALANCES),
    ]);
  }
}
/* ******************************************************************************** */

/**
 * Price of each coin per currency from CoinGecko: { ZEC: { usd: 45.5, eur: 39.25 } }
 */
export function* getRates() {
  try {
    const prices = yield call(request, `${coinGeckoPriceApi}?ids=${Object.values(coinGeckoIds).join(',')}&vs_currencies=usd,eur`);
    yield put(setExchangeRates(Object.fromEntries(Object.entries(coinGeckoIds).map(([coin, id]) => [coin, prices[id] || {}]))));
    yield put(getExchangeRatesSuccess());
  } catch (err) {
    yield put(getExchangeRatesError(err.message));
  }
}


// Individual exports for testing
export default function* defaultSaga() {
  yield takeLatest(LOAD_NETWORK, loadNetwork);
  yield takeLatest(CONFIRM_SEND_TRANSACTION, confirmSendTransaction);
  yield takeLatest(SEND_TRANSACTION, SendTransaction);
  yield takeLatest(GET_EXCHANGE_RATES, getRates);

  /* poll check balances */
  yield all([
    fork(watchPollData),
    takeLatest(CHECK_BALANCES, checkAllBalances),
  ]);
  /* End of poll check balances */
}

/*
 * Home Actions
 *
 * Actions change things in your application
 * Since this boilerplate uses a uni-directional data flow, specifically redux,
 * we have these actions which are the only way your application interacts with
 * your application state. This guarantees that your state is up to date and nobody
 * messes it up weirdly somewhere.
 *
 * To add a new Action:
 * 1) Import your constant
 * 2) Add a function like this:
 *    export function yourAction(var) {
 *        return { type: YOUR_ACTION_CONSTANT, var: var }
 *    }
 */
import { message } from 'antd';
import {
  GENERATE_WALLET,
  GENERATE_WALLET_SUCCESS,
  GENERATE_WALLET_ERROR,
  GENERATE_WALLET_CANCEL,

  GENERATE_KEYSTORE,
  GENERATE_KEYSTORE_SUCCESS,
  GENERATE_KEYSTORE_ERROR,

  SHOW_RESTORE_WALLET,
  RESTORE_WALLET_CANCEL,
  CHANGE_USER_SEED,
  CHANGE_USER_PASSWORD,
  RESTORE_WALLET_FROM_SEED,
  RESTORE_WALLET_FROM_SEED_SUCCESS,
  RESTORE_WALLET_FROM_SEED_ERROR,

  CHANGE_BALANCE,

  SHOW_SEND,
  HIDE_SEND,

  SET_ADDRESSES,

  GENERATE_ADDRESS,
  GENERATE_ADDRESS_SUCCESS,
  GENERATE_ADDRESS_ERROR,

  LOCK_WALLET,
  UNLOCK_WALLET,
  UNLOCK_WALLET_SUCCESS,
  UNLOCK_WALLET_ERROR,

  SET_EXCHANGE_RATES,
  SELECT_CURRENCY,

  CLOSE_WALLET,

  CHECK_LOCAL_STORAGE,
  LOCAL_STORAGE_EXIST,
  LOCAL_STORAGE_NOT_EXIST,

  SAVE_WALLET,
  SAVE_WALLET_SUCCESS,
  SAVE_WALLET_ERROR,

  LOAD_WALLET,
  LOAD_WALLET_SUCCESS,
  LOAD_WALLET_ERROR,
} from './constants';


/* ********************************Generate Wallet ******************************* */

/**
 * Open generate wallet modal and generate new random seed and password
 *
 * @return {object}    An action object with a type of GENERATE_WALLET
 */
export function generateWallet() {
  return {
    type: GENERATE_WALLET,
  };
}
/**
 * New Seed and password generated successfully
 *
 * @param  {string} seed
 * @param  {string} password The current username
 *
 * @return {object}      An action object with a type of GENERATE_WALLET_SUCCESS passing the repos
 */
export function generateWalletSuccess(seed, password) {
  return {
    type: GENERATE_WALLET_SUCCESS,
    seed,
    password,
  };
}
/**
 * Dispatched when generating the seed / password fails
 *
 * @param  {object} error The error
 *
 * @return {object} An action object with a type of GENERATE_WALLET_ERROR passing the error
 */
export function generateWalletError(error) {
  message.error(error);
  return {
    type: GENERATE_WALLET_ERROR,
    error,
  };
}
/**
 * Generate wallet is canceled by user
 *
 * @return {object}    An action object with a type of GENERATE_WALLET_CANCEL
 */
export function generateWalletCancel() {
  return {
    type: GENERATE_WALLET_CANCEL,
  };
}

/** ****************** Restore wallet *************** */

/**
 * Show the restore wallet component
 *
 * @return {object}    An action object with a type of SHOW_RESTORE_WALLET
 */
export function showRestoreWallet() {
  return {
    type: SHOW_RESTORE_WALLET,
  };
}

/**
 * close restore wallet modal
 *
 * @return {object}    An action object with a type of RESTORE_WALLET_CANCEL
 */
export function restoreWalletCancel() {
  return {
    type: RESTORE_WALLET_CANCEL,
  };
}

/**
 * Changes the input field for user seed
 *
 * @param  {name} seed The new text of the input field
 *
 * @return {object}    An action object with a type of CHANGE_USER_SEED
 */
export function changeUserSeed(userSeed) {
  return {
    type: CHANGE_USER_SEED,
    userSeed,
  };
}

/**
 * Changes the input field for user password
 *
 * @param  {name} seed The new text of the input field
 *
 * @return {object}    An action object with a type of CHANGE_USER_SEED
 */
export function changeUserPassword(userPassword) {
  const password = userPassword;// .replace(/^\s+|\s+$/g, '');
  return {
    type: CHANGE_USER_PASSWORD,
    password,
  };
}

/**
 * Try to restore wallet from seed provided by user.
 *
 * @param  {string} passphrase BIP-39 passphrase, '' for none
 * @return {object}    An action object with a type of RESTORE_WALLET_FROM_SEED
 *
 */
export function restoreWalletFromSeed(passphrase = '') {
  return {
    type: RESTORE_WALLET_FROM_SEED,
    passphrase,
  };
}

/**
 * Valid seed provided by user
 *
 * @return {object}    An action object with a type of RESTORE_WALLET_FROM_SEED_SUCCESS
 */
export function restoreWalletFromSeedSuccess(userSeed, userPassword) {
  return {
    type: RESTORE_WALLET_FROM_SEED_SUCCESS,
    userSeed,
    userPassword,
  };
}

/**
 * Invalid seed provided by user
 *
 * @return {object}    An action object with a type of RESTORE_WALLET_FROM_SEED_ERROR
 */
export function restoreWalletFromSeedError(error) {
  message.error(error);
  return {
    type: RESTORE_WALLET_FROM_SEED_ERROR,
    error,
  };
}

/** ********************** Confirm seed and generate keystore ************ */

/**
 * Confirm seed and create new keystore
 *
 * @param  {string} passphrase BIP-39 passphrase of a restored seed, '' for none
 * @return {object}    An action object with a type of GENERATE_KEYSTORE
 */
export function generateKeystore(passphrase = '') {
  return {
    type: GENERATE_KEYSTORE,
    passphrase,
  };
}

/**
 * Address map for the address table: the chain's receive addresses, then its change addresses (marked change), in
 * order: { address: { balance: false }, ..., changeAddress: { balance: false, change: true }, ... }
 */
const createAddressMap = (keystore, chain) => Object.fromEntries([
  ...keystore.addresses[chain].map((address) => [address, { balance: false }]),
  ...keystore.change[chain].map((address) => [address, { balance: false, change: true }]),
]);

/**
 * The keystore is ready: show its addresses of the chain
 * @param {keystore} keystore The new keystore
 * @param {string} chain a key of chains in utils/zcash.js
 *
 * @return {object}      An action object with a type of GENERATE_KEYSTORE_SUCCESS
 */
export function generateKeystoreSuccess(keystore, chain) {
  return {
    type: GENERATE_KEYSTORE_SUCCESS,
    keystore,
    chain,
    addressMap: createAddressMap(keystore, chain),
  };
}

/**
 * Dispatched when generating the wallet fails
 *
 * @param  {object} error The error
 *
 * @return {object} An action object with a type of GENERATE_KEYSTORE_ERROR passing the error
 */
export function generateKeystoreError(error) {
  return {
    type: GENERATE_KEYSTORE_ERROR,
    error,
  };
}


/* **********************************Change balance ********************** */
/**
 * Changes the balance of an address; ignored if the address is not in the table
 *
 * @param  {string} address as string
 * @param  {string} balance in mined blocks, in zats, as a decimal string
 * @param  {boolean} used whether the address has coins (it stays used once seen so)
 *
 * @return {object} An action object with a type of CHANGE_BALANCE with address and balance
 */
export function changeBalance(address, balance, used) {
  return {
    type: CHANGE_BALANCE,
    address,
    balance,
    used,
  };
}

/* ******************* Show / hide SEND ***************************** */
/**
 * Show the Send container
 * @param  {string} address 't1..'
 *
 * @return {object} An action object with a type of SHOW_SEND
 */
export function showSend(address) {
  return {
    type: SHOW_SEND,
    address,
  };
}

/**
 * Hide the Send container
 *
 * @return {object}    An action object with a type of HIDE_SEND
 */
export function hideSend() {
  return {
    type: HIDE_SEND,
  };
}

/**
 * Show the keystore's addresses of a chain, without balances (after connecting to a network)
 * @param  {keystore} keystore
 * @param  {string} chain 'main' or 'test'
 *
 * @return {object}    An action object with a type of SET_ADDRESSES, the chain and the address map
 */
export function setAddresses(keystore, chain) {
  return {
    type: SET_ADDRESSES,
    chain,
    addressMap: createAddressMap(keystore, chain),
  };
}


/* ******************* Generate new address from existing keystore********** */
/**
 * Generate new address and attach it to store
 *
 *
 * @return {object} An action object with a type of GENERATE_ADDRESS
 */
export function generateAddress() {
  return {
    type: GENERATE_ADDRESS,
  };
}

/**
 * After successful address generation add it to the address table
 *
 * @param {object} keystore the keystore including the new address
 * @param {string} newAddress the new address
 *
 * @return {object} An action object with a type of GENERATE_ADDRESS_SUCCESS, keystore and newAddress
 */
export function generateAddressSuccess(keystore, newAddress) {
  return {
    type: GENERATE_ADDRESS_SUCCESS,
    keystore,
    newAddress,
  };
}

/**
 * Dispatched when generating new address fails
 *
 * @param  {object} error The error
 *
 * @return {object} An action object with a type of GENERATE_ADDRESS_ERROR passing the error
 */
export function generateAddressError(error) {
  message.error(error);
  return {
    type: GENERATE_ADDRESS_ERROR,
    error,
  };
}


/* **********************LOCK AND UNLOCK WALLET ***************************** */


/**
 * Lock wallet by removing encription password from state (syncronic)
 *
 * @return {object} An action object with a type of LOCK_WALLET
 */
export function lockWallet() {
  message.success('Wallet locked successfully');
  return {
    type: LOCK_WALLET,
  };
}

/**
 * Unlock wallet
 *
 * @return {object} An action object with a type of UNLOCK_WALLET
 */
export function unlockWallet() {
  return {
    type: UNLOCK_WALLET,
  };
}

/**
 * Password given is checked to successfully unlock the wallet
 *
 * @param  {keystore} password for unlocking the wallet
 *
 * @return {object}      An action object with a type of UNLOCK_WALLET_SUCCESS and the password
 */
export function unlockWalletSuccess(password) {
  message.success('Wallet unlocked successfully');
  return {
    type: UNLOCK_WALLET_SUCCESS,
    password,
  };
}

/**
 * Dispatched when password given by user is incorrect
 *
 * @param  {object} error
 *
 * @return {object} An action object with a type of GENERATE_ADDRESS_ERROR passing the error
 */
export function unlockWalletError(error) {
  message.error(error, 5);
  return {
    type: UNLOCK_WALLET_ERROR,
    error,
  };
}

/* ************************* Exchange Rates ************************************ */


/**
 * Store the price of each coin per currency
 *
 * @param  {object} rates example: { ZEC: { usd: 45.5, eur: 39.25 } }
 * @return {object} An action object with a type of SET_EXCHANGE_RATES and the rates
 */
export function setExchangeRates(rates) {
  return {
    type: SET_EXCHANGE_RATES,
    rates,
  };
}

/**
 * Change selected curency to convert to
 *
 * @param  {string} convertTo the currency to show balances in: 'usd', 'eur', ... or 'none'
 *
 * @return {object} An action object with a type of SELECT_CURRENCY and selected currency
 */
export function selectCurrency(convertTo) {
  return {
    type: SELECT_CURRENCY,
    convertTo,
  };
}

/* ********************* CLOSE WALLET **************************************** */


/**
 * Removes keystore from memory and closes wallet
 *
 * @return {object} An action object with a type of CLOSE_WALLET
 */
export function closeWallet() {
  message.success('Wallet removed from memory');
  return {
    type: CLOSE_WALLET,
  };
}

/* ********************* SAVE / LOAD WALLET To localstorage ******************* */
/**
 * check whether there is a stored wallet and update the state.
 *
 * @return {object} An action object with a type of CHECK_LOCAL_STORAGE
 */
export function checkLocalStorage() {
  return {
    type: CHECK_LOCAL_STORAGE,
  };
}

/**
 * Wallet found in local storage check.
 *
 * @return {object} An action object with a type of LOCAL_STORAGE_EXIST
 */
export function localStorageExist() {
  return {
    type: LOCAL_STORAGE_EXIST,
  };
}

/**
 * Wallet NOT found in storage check.
 *
 * @return {object} An action object with a type of LOCAL_STORAGE_NOT_EXIST
 */
export function localStorageNotExist() {
  return {
    type: LOCAL_STORAGE_NOT_EXIST,
  };
}


/**
 * Saves Wallet to local storage
 *
 * @return {object} An action object with a type of SAVE_WALLET
 */
export function saveWallet() {
  return {
    type: SAVE_WALLET,
  };
}
/**
 * Saves Wallet success
 *
 * @return {object} An action object with a type of SAVE_WALLET_SUCCESS
 */
export function saveWalletSuccess() {
  return {
    type: SAVE_WALLET_SUCCESS,
  };
}
/**
 * Saves Wallet error
 *
 * @return {object} An action object with a type of SAVE_WALLET_ERROR
 */
export function saveWalletError(error) {
  console.warn(error);
  return {
    type: SAVE_WALLET_ERROR,
    error,
  };
}

/**
 * Load Wallet from local storage
 *
 * @return {object} An action object with a type of LOAD_WALLET
 */
export function loadWallet() {
  return {
    type: LOAD_WALLET,
  };
}

/**
 * Load Wallet success
 *
 * @return {object} An action object with a type of LOAD_WALLET_SUCCESS
 */
export function loadWalletSuccess() {
  return {
    type: LOAD_WALLET_SUCCESS,
  };
}

/**
 * Load Wallet from local storage
 *
 * @return {object} An action object with a type of LOAD_WALLET_ERROR
 */
export function loadWalletError(error) {
  console.log(error);
  return {
    type: LOAD_WALLET_ERROR,
    error,
  };
}


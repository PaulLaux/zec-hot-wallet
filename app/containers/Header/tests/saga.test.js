import { put } from 'redux-saga/effects';
import { bech32m, hex } from '@scure/base';
import { mnemonicToSeedSync } from '@scure/bip39';
import { message } from 'antd';
import { loadNetwork, findUsedAddresses, confirmSendTransaction, SendTransaction, checkBalance } from '../saga';
import { confirmSendTransactionError, sendTransactionSuccess, sendTransactionError } from 'containers/Send/actions';
import { CONFIRM_SEND_TRANSACTION_SUCCESS } from 'containers/Send/constants';
import { changeBalance, setAddresses } from 'containers/HomePage/actions';
import { buildTx, deriveAddresses, outputScript, parseTx, txid } from 'utils/zcash';

// action creators show antd messages, which need a DOM
vi.mock('antd', () => ({ message: { success: () => {}, error: () => {}, warning: vi.fn() } }));

const seed = mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
// the first two testnet addresses of the seed; only the first is in the wallet
const [from, to] = ['tmF1xjfhsSzhy55dmhorzTnKjtHhZmPKzts', 'tmV1zYhR2xisn6VWdCNKHpeD4S7L1U1nPH6'];
const keystore = { addresses: { main: ['t1XVXWCvpMgBvUaed4XDqWtgQgJSu1Ghz7F'], test: [from] }, change: { main: [], test: [] } };
const tip = { height: 4671711, branchId: 0x77190ad9 };
// coins of `address` as lightwalletd.js utxos returns them, in funding transactions 'aa..a1', 'aa..a2', ...
const coinsOf = (address, values, first = 1) => values.map((value, i) => ({
  address, txid: `${first + i}`.padStart(64, 'a'), index: i, value: String(value), script: hex.encode(outputScript(address, 'test')), height: 1,
}));
const coins = coinsOf(from, [100000, 30000]);

// feeds a generator one value per yield (the first next() starts it); returns the last yielded effect
const run = (gen, ...values) => [undefined, ...values].map((v) => gen.next(v).value).pop();

// feeds the selected from, amount, to and network name; returns the resulting effect
const confirm = (amount, toAddress = to) => run(confirmSendTransaction(), from, amount, toAddress, 'Zcash Testnet');

describe('confirmSendTransaction', () => {
  it('rejects zero and amounts with more than 8 decimals', () => {
    expect(confirm('0')).toEqual(put(confirmSendTransactionError('Amount must be positive')));
    expect(confirm('0.000000001')).toEqual(put(confirmSendTransactionError('Amount must be a number with at most 8 decimals')));
  });

  it('needs a network to fetch coins and the tip', () => {
    expect(confirm('0.001')).toEqual(put(confirmSendTransactionError('Not connected to a network')));
  });
});

describe('on Zcash Testnet', () => {
  // connect: the test answers the network check with the tip and the scan with nothing found, so nothing goes to
  // the proxy
  let shown;
  beforeAll(() => { shown = run(loadNetwork({ networkName: 'Zcash Testnet' }), keystore, tip, undefined, undefined, null); });
  // the effect after feeding the coins and the tip to a confirmation
  const confirmWith = (amount, toAddress = to, coinList = coins, at = tip) => {
    const gen = confirmSendTransaction();
    const fetches = run(gen, from, amount, toAddress, 'Zcash Testnet');
    expect(fetches.payload.map((effect) => effect.payload.args)).toEqual([[[from]], []]); // the coins of from, the tip
    return gen.next([coinList, at]).value;
  };

  it('shows the addresses of the test chain', () => {
    expect(shown).toEqual(put(setAddresses(keystore, 'test')));
  });

  it('confirms the amount, network, full addresses, change and fee, from the transaction', () => {
    const { action } = confirmWith('0.0009').payload;
    expect(action.type).toBe(CONFIRM_SEND_TRANSACTION_SUCCESS);
    expect(action.msg).toBe([
      'Send 0.0009 ZEC on Zcash Testnet', `From: ${from}`, `To: ${to}`, '', `Change: 0.00008 ZEC to ${from}`, '',
      'Fee: 0.00002 ZEC (2000 zats, 1 coin spent)', 'Transparent: the amount and both addresses are public.',
    ].join('\n'));
    expect(action.unsignedTx).toEqual(buildTx(coins, from, to, 90000n, tip, 'test').tx);
  });

  it('shows a TEX address with its t-address, and no change when nothing is left', () => {
    const tex = bech32m.encode('textest', bech32m.toWords(outputScript(to, 'test').subarray(3, 23)));
    const lines = confirmWith('0.00128', tex).payload.action.msg.split('\n');
    expect(lines.slice(2, 6)).toEqual([
      `To: ${tex}`, `TEX address: pays ${to}, it accepts transparent funds only`, '', 'Fee: 0.00002 ZEC (2000 zats, 2 coins spent)',
    ]);
  });

  it('refuses shielded, unified and other networks\' addresses before fetching anything', () => {
    const mainAddress = 't1XVXWCvpMgBvUaed4XDqWtgQgJSu1Ghz7F';
    expect(confirm('0.001', mainAddress)).toEqual(put(confirmSendTransactionError(`Not a Zcash testnet address: ${mainAddress}`)));
    expect(confirm('0.001', 'utest1abc').payload.action.error).toMatch('Shielded and unified addresses are not supported');
  });

  it('signs exactly the confirmed transaction, broadcasts it, and spends its coins only once', () => {
    const { tx } = buildTx(coins, from, to, 120000n, tip, 'test');
    const gen = SendTransaction();
    // keystore, from, password, unsigned tx, network name, seed
    const broadcast = run(gen, keystore, from, 'password', tx, 'Zcash Testnet', seed);
    const signed = parseTx(hex.decode(broadcast.payload.args[0]));
    expect(signed.outputs.map((o) => [String(o.value), hex.encode(o.script)])).toEqual(tx.outputs.map((o) => [o.value, o.script]));
    expect(signed.inputs.map((i) => hex.encode(i.txid.slice().reverse()))).toEqual(tx.inputs.map((i) => i.txid));
    const id = txid(signed);
    expect(gen.next().value).toEqual(put(sendTransactionSuccess(id)));
    // the coin spent is not offered again while the proxy still lists it
    expect(confirmWith('0.0012').payload.action.error).toBe('Not enough funds for the amount and the fee');
    expect(confirmWith('0.0012', to, [...coins, ...coinsOf(from, [200000], 9)]).payload.action.unsignedTx.inputs[0].txid)
      .toBe('9'.padStart(64, 'a'));
    // still listed at the send's expiry height: never mined, offered again
    expect(confirmWith('0.0012', to, coins, { ...tip, height: tip.height + 119 }).payload.action.error).toBe('Not enough funds for the amount and the fee');
    expect(confirmWith('0.0012', to, coins, { ...tip, height: tip.height + 120 }).payload.action.unsignedTx.inputs).toHaveLength(2);
  });

  it('signs for a change address of the wallet', () => {
    const [change] = deriveAddresses(seed, 'test', 0, 1, 1);
    const withChange = { ...keystore, change: { ...keystore.change, test: [change] } };
    const { tx } = buildTx(coinsOf(change, [100000], 5), change, to, 50000n, tip, 'test');
    const broadcast = run(SendTransaction(), withChange, change, 'password', tx, 'Zcash Testnet', seed);
    expect(parseTx(hex.decode(broadcast.payload.args[0])).inputs).toHaveLength(1);
  });

  it('signs only for addresses of the wallet', () => {
    const { tx } = buildTx(coinsOf(to, [100000], 6), to, from, 50000n, tip, 'test');
    expect(run(SendTransaction(), keystore, to, 'password', tx, 'Zcash Testnet', seed))
      .toEqual(put(sendTransactionError(`Address ${to} is not in this wallet`)));
  });
});

describe('checkBalance', () => {
  it('sums the coins of each address in one request', () => {
    const gen = checkBalance(from, to);
    expect(gen.next().value.payload.args).toEqual([[from, to]]);
    expect(gen.next([...coins, ...coinsOf(from, [5], 7)]).value).toEqual(put(changeBalance(from, '130005', true)));
    expect(gen.next().value).toEqual(put(changeBalance(to, '0', false)));
    expect(gen.next().done).toBe(true);
  });
});

describe('findUsedAddresses', () => {
  const branches = [deriveAddresses(seed, 'test', 0, 60), deriveAddresses(seed, 'test', 0, 60, 1)]; // receive, change
  const [addresses, change] = branches;
  // feeds the password and seed, then the used ones of each block checked (by index, per branch);
  // returns the result and the size of each block, per branch (network names: once per wallet per session)
  const scan = (networkName, password, used = [[], []], ks = keystore) => {
    const gen = findUsedAddresses(networkName, 'test', ks);
    gen.next();
    let step = gen.next(password);
    if (step.done) return { result: step.value }; // locked, or this network was checked already
    step = gen.next(seed);
    const blocks = [[], []];
    const usedSet = new Set(used.flatMap((indexes, branch) => indexes.map((i) => branches[branch][i])));
    while (!step.done) {
      const block = step.value.payload.args[0];
      const branch = change.includes(block[0]) ? 1 : 0;
      const start = blocks[branch].reduce((sum, size) => sum + size, 0);
      expect(block).toEqual(branches[branch].slice(start, start + block.length)); // the next addresses, in order
      if (branch === 0) expect(blocks[1]).toEqual([]); // receive addresses first
      blocks[branch].push(block.length);
      step = gen.next(usedSet);
    }
    return { result: step.value, blocks };
  };

  it('does nothing while the wallet is locked', () => {
    expect(scan('Zcash Testnet, locked', false).result).toBe(null);
  });

  it('checks 20 addresses of each branch in one block, and keeps the keystore when none was used', () => {
    expect(scan('Zcash Testnet', 'password')).toEqual({ result: null, blocks: [[20], [20]] });
  });

  it('adds the addresses up to the last used one, checking until 20 unused ones follow it', () => {
    const { result, blocks } = scan('Zcash Testnet, one used', 'password', [[2], []]);
    expect(result.addresses).toEqual({ main: keystore.addresses.main, test: addresses.slice(0, 3) });
    expect(result.change).toEqual(keystore.change);
    expect(blocks).toEqual([[20, 3], [20]]);
  });

  it('continues past gaps shorter than 20, once per network and wallet', () => {
    const { result, blocks } = scan('Zcash', 'password', [[0, 19, 38], []]);
    expect(result.addresses.test).toEqual(addresses.slice(0, 39));
    expect(blocks).toEqual([[20, 20, 19], [20]]);
    expect(scan('Zcash', 'password').result).toBe(null); // already checked in this session
    // a wallet restored after Close wallet, in the same tab: checked again
    expect(scan('Zcash', 'password', [[], []], { ...keystore, salt: 'other' }).blocks).toEqual([[20], [20]]);
  });

  it('adds the change addresses other wallets used, keeping the receive addresses', () => {
    const { result, blocks } = scan('Zcash Testnet, change', 'password', [[], [1]]);
    expect(result.addresses).toEqual(keystore.addresses);
    expect(result.change).toEqual({ main: [], test: change.slice(0, 2) });
    expect(blocks).toEqual([[20], [20, 2]]);
  });

  it('warns when a wallet with a passphrase has no used address on mainnet', () => {
    // the texts of the warnings of a scan that finds no used address (network names: once per session)
    const warnings = (networkName, chain, hasPassphrase) => {
      message.warning.mockClear();
      const ks = { addresses: { ...keystore.addresses, [chain]: [] }, change: { [chain]: [] }, hasPassphrase };
      run(findUsedAddresses(networkName, chain, ks), 'password', seed, new Set(), new Set()); // receive, change
      return message.warning.mock.calls.map(([text]) => text);
    };
    expect(warnings('Zcash, passphrase', 'main', true)).toEqual(['No used address on Zcash, passphrase: if this wallet has coins there, check the passphrase']);
    expect(warnings('Zcash Testnet, passphrase', 'test', true)).toEqual([]);
    expect(warnings('Zcash, no passphrase', 'main', false)).toEqual([]);
  });
});

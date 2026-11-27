import createStore from '../store';
import { generateKeystoreSuccess, generateAddressSuccess, changeBalance, setAddresses, setExchangeRates } from 'containers/HomePage/actions';
import { makeSelectAddressMap, makeSelectChain, makeSelectCoin, makeSelectExchangeRates, makeSelectUnusedAtEnd } from 'containers/HomePage/selectors';

const keystore = {
  addresses: { main: ['t1XVXWCvpMgBvUaed4XDqWtgQgJSu1Ghz7F'], test: ['tmF1xjfhsSzhy55dmhorzTnKjtHhZmPKzts'] },
  change: { main: [], test: [] },
};
const [address] = keystore.addresses.test;
const added = 'tmV1zYhR2xisn6VWdCNKHpeD4S7L1U1nPH6'; // m/44'/1'/0'/0/1 of the same seed
const changeAddress = 'tmCLBk7PEpXGjfbrwHskM4iBCLsL3sPHsLn'; // m/44'/1'/0'/1/0

describe('store', () => {
  it('keeps addresses and balances as plain objects', () => {
    const store = createStore();
    store.dispatch(generateKeystoreSuccess(keystore, 'test'));
    store.dispatch(changeBalance(address, '5000000', true));
    store.dispatch(changeBalance(keystore.addresses.main[0], '1', true)); // not in the table: ignored

    expect(makeSelectAddressMap()(store.getState())).toEqual({ [address]: { balance: '5000000', used: true } });
  });

  it('shows the addresses of one chain at a time, without the old balances', () => {
    const store = createStore();
    store.dispatch(generateKeystoreSuccess(keystore, 'test'));
    store.dispatch(changeBalance(address, '5000000', true));
    store.dispatch(setAddresses(keystore, 'main'));
    expect(makeSelectChain()(store.getState())).toBe('main');
    expect(makeSelectAddressMap()(store.getState())).toEqual({ [keystore.addresses.main[0]]: { balance: false } });
  });

  it('shows the coin and the prices of the shown addresses', () => {
    const store = createStore();
    store.dispatch(setExchangeRates({ ZEC: { usd: 45.5, eur: 39.25 } }));
    expect(makeSelectExchangeRates()(store.getState())).toEqual({}); // no addresses shown yet
    store.dispatch(generateKeystoreSuccess(keystore, 'test'));
    expect(makeSelectCoin()(store.getState())).toBe('ZEC');
    expect(makeSelectExchangeRates()(store.getState())).toEqual({ usd: 45.5, eur: 39.25 });
  });

  it('lists change addresses after the receive ones, and drops them once empty', () => {
    const store = createStore();
    const map = () => makeSelectAddressMap()(store.getState());
    store.dispatch(generateKeystoreSuccess({ ...keystore, change: { ...keystore.change, test: [changeAddress] } }, 'test'));
    expect(Object.entries(map())).toEqual([[address, { balance: false }], [changeAddress, { balance: false, change: true }]]);
    store.dispatch(generateAddressSuccess(keystore, added)); // a receive address, added
    expect(Object.keys(map())).toEqual([address, added, changeAddress]);
    store.dispatch(changeBalance(changeAddress, '1000', true));
    expect(map()[changeAddress]).toEqual({ balance: '1000', used: true, change: true });
    store.dispatch(changeBalance(changeAddress, '0', false));
    store.dispatch(changeBalance(address, '0', false)); // an empty receive address stays
    expect(Object.keys(map())).toEqual([address, added]);
  });

  it('counts the receive addresses after the last one seen with coins', () => {
    const store = createStore();
    const unused = () => makeSelectUnusedAtEnd()(store.getState());
    store.dispatch(generateKeystoreSuccess({ ...keystore, change: { ...keystore.change, test: [changeAddress] } }, 'test'));
    expect(unused()).toBe(1); // not checked yet
    store.dispatch(changeBalance(changeAddress, '1000', true)); // change addresses don't count
    store.dispatch(generateAddressSuccess(keystore, added));
    expect(unused()).toBe(2);
    store.dispatch(changeBalance(address, '1000', true));
    store.dispatch(changeBalance(address, '0', false)); // spent: still used
    expect(unused()).toBe(1);
    store.dispatch(changeBalance(added, '1000', true));
    expect(unused()).toBe(0);
  });

  it('checks that state stays serializable: balances are strings, not bigint', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = createStore();
    store.dispatch(generateKeystoreSuccess(keystore, 'test'));
    store.dispatch(changeBalance(address, '150000000', true));
    expect(error).not.toHaveBeenCalled();
    store.dispatch(changeBalance(address, 1n, true));
    expect(error.mock.calls.some(([msg]) => msg.includes('non-serializable value was detected in the state'))).toBe(true);
    error.mockRestore();
  });
});

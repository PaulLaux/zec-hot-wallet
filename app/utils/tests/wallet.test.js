import { hex } from '@scure/base';
import { mnemonicToSeedSync } from '@scure/bip39';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { newMnemonic, isMnemonicValid, createVault, openVault, addAddress, keyFor } from '../wallet';
import { outputScript } from '../zcash';

// Standard test mnemonic, and its addresses m/44'/133'/0'/0/0 and testnet m/44'/1'/0'/0/{0,1}
const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const seed = mnemonicToSeedSync(mnemonic);
// BIP-39 test vector: the seed of the mnemonic with the passphrase TREZOR
const trezorSeed = 'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04';
const main0 = 't1XVXWCvpMgBvUaed4XDqWtgQgJSu1Ghz7F';
const test = ['tmF1xjfhsSzhy55dmhorzTnKjtHhZmPKzts', 'tmV1zYhR2xisn6VWdCNKHpeD4S7L1U1nPH6'];
// testnet change addresses m/44'/1'/0'/1/{0,1}
const testChange = ['tmCLBk7PEpXGjfbrwHskM4iBCLsL3sPHsLn', 'tmULghYvXfzu1649rVFxptKYYbPUycwWxce'];
// whether `key` is the key of the P2PKH `address`
const keyOf = (key, address) => hex.encode(outputScript(address, 'test')).includes(hex.encode(ripemd160(sha256(secp256k1.getPublicKey(key)))));

describe('wallet', () => {
  it('generates valid 24-word mnemonics, and accepts 12 words', () => {
    const generated = newMnemonic();
    expect(generated.split(' ')).toHaveLength(24);
    expect(isMnemonicValid(generated)).toBe(true);
    expect(isMnemonicValid(mnemonic)).toBe(true);
    expect(isMnemonicValid(mnemonic.replace('about', 'abandon'))).toBe(false);
  });

  it('encrypts the mnemonic and derives the first address of each chain', async () => {
    const vault = await createVault(mnemonic, 'password-123');
    expect(vault.addresses).toEqual({ main: [main0], test: [test[0]] });
    expect(vault.hasPassphrase).toBe(false);
    expect(JSON.stringify(vault)).not.toContain('abandon');
    expect(await openVault(vault, 'password-123')).toEqual(seed);
    await expect(openVault(vault, 'wrong-password')).rejects.toThrow('Invalid password');
  });

  it('encrypts a passphrase with the mnemonic: other addresses, the seed of both', async () => {
    const vault = await createVault(mnemonic, 'password-123', 'TREZOR');
    expect(vault.hasPassphrase).toBe(true);
    expect(vault.addresses.main[0]).not.toBe(main0);
    expect(JSON.stringify(vault)).not.toContain('TREZOR');
    expect(hex.encode(await openVault(vault, 'password-123'))).toBe(trezorSeed);
  });

  it('adds addresses per chain, and gives the signing key of each', async () => {
    const vault = addAddress(await createVault(mnemonic, 'password-123'), seed, 'test');
    expect(vault.addresses).toEqual({ main: [main0], test });
    expect(keyOf(keyFor(vault, seed, 'test', test[1]), test[1])).toBe(true);
    expect(() => keyFor(vault, seed, 'main', test[1])).toThrow('is not in this wallet');
    // the addresses are stored unencrypted: a changed list must not get a key for the wrong index
    const swapped = { ...vault, addresses: { ...vault.addresses, test: [test[1], test[0]] } };
    expect(() => keyFor(swapped, seed, 'test', test[1])).toThrow('is not in this wallet');
  });

  it('gives the signing key of a change address, found by the restore scan', async () => {
    const vault = await createVault(mnemonic, 'password-123');
    expect(vault.change).toEqual({ main: [], test: [] });
    expect(() => keyFor(vault, seed, 'test', testChange[1])).toThrow('is not in this wallet');
    const found = { ...vault, change: { ...vault.change, test: testChange } };
    expect(keyOf(keyFor(found, seed, 'test', testChange[1]), testChange[1])).toBe(true);
    // listed as a receive address, a change address gets no key
    const moved = { ...vault, addresses: { ...vault.addresses, test: [test[0], testChange[1]] } };
    expect(() => keyFor(moved, seed, 'test', testChange[1])).toThrow('is not in this wallet');
  });
});

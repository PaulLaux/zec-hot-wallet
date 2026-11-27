import { hex } from '@scure/base';
import { mnemonicToSeedSync } from '@scure/bip39';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  deriveAddresses, privateKey, outputScript, scriptAddress, toZats, fromZats, fee,
  parseTx, txid, sighash, buildTx, signTx,
} from '../zcash';
// zcash-test-vectors (c3057dd): zip_0244.json and zip_0320.json as published; zip_0244_transparent.json made with
// its code by zip_0244_transparent.py
import zip244 from './zip_0244.json';
import zip244Transparent from './zip_0244_transparent.json';
import zip320 from './zip_0320.json';

const rows = ([, header, ...data]) => {
  const names = header[0].split(', ');
  return data.map((row) => Object.fromEntries(names.map((name, i) => [name, row[i]])));
};

describe('addresses', () => {
  const tex = rows(zip320); // m/44'/133'/<account>'/0/<child_index> of the seed 00 01 .. 1f, mainnet

  it('derives P2PKH addresses on the BIP-44 path (ZIP-320 vectors, account 0)', () => {
    const seed = Uint8Array.from({ length: 32 }, (_, i) => i);
    const account0 = tex.filter((v) => v.account === 0);
    expect(deriveAddresses(seed, 'main', 0, account0.length)).toEqual(account0.map((v) => v.t_addr));
    expect(deriveAddresses(seed, 'main', 1, 1)).toEqual([account0[1].t_addr]);
    const [test] = deriveAddresses(seed, 'test', 0, 1);
    expect(test).toMatch(/^tm/);
    expect(deriveAddresses(seed, 'main', 0, 1, 1)[0]).not.toBe(account0[0].t_addr); // change branch
  });

  it('gives the key of each address', () => {
    const seed = mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    [['main', 0, 0], ['main', 3, 1], ['test', 2, 0]].forEach(([chain, index, branch]) => {
      const key = privateKey(seed, chain, index, branch);
      const [address] = deriveAddresses(seed, chain, index, 1, branch);
      expect(scriptAddress(outputScript(address, chain), chain)).toBe(address);
      const { tx } = buildTx([coin(address, 0, 100000, chain)], address, address, 50000n, tip, chain);
      expect(() => signTx(tx, key, chain)).not.toThrow(); // signTx checks the key's hash is the coins' script
    });
  });

  it('pays a TEX address as its P2PKH address (ZIP-320 vectors)', () => {
    tex.forEach((v) => {
      const script = outputScript(v.tex_addr, 'main');
      expect(hex.encode(script)).toBe(`76a914${v.p2pkh_bytes}88ac`);
      expect(outputScript(v.t_addr, 'main')).toEqual(script);
      expect(outputScript(v.tex_addr.toUpperCase(), 'main')).toEqual(script);
      expect(scriptAddress(script, 'main')).toBe(v.t_addr);
    });
  });

  it('accepts t-addresses and TEX of the chain, and nothing else', () => {
    const [t1, tex1] = [tex[0].t_addr, tex[0].tex_addr];
    const t3 = 't3Vz22vK5z2LcKEdg16Yv4FFneEL1zg9ojd'; // P2SH
    expect(hex.encode(outputScript(t3, 'main'))).toMatch(/^a914\w{40}87$/);
    expect(scriptAddress(outputScript(t3, 'main'), 'main')).toBe(t3);
    expect(() => outputScript(t1, 'test')).toThrow('Not a Zcash testnet address');
    expect(() => outputScript(tex1, 'test')).toThrow('Not a Zcash testnet address');
    expect(() => outputScript(t3, 'test')).toThrow('Not a Zcash testnet address');
    const [tm] = deriveAddresses(new Uint8Array(32), 'test', 0, 1);
    expect(() => outputScript(tm, 'main')).toThrow('Not a Zcash address');
    expect(() => outputScript(`${t1.slice(0, -1)}x`, 'main')).toThrow('Not a Zcash address'); // bad checksum
    expect(() => outputScript(`${tex1.slice(0, -1)}q`, 'main')).toThrow('Not a Zcash address');
    ['bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2', '', 't1']
      .forEach((a) => expect(() => outputScript(a, 'main')).toThrow('Not a Zcash address'));
    ['u1l8xunezsvhq8fgzfl7404m450nwnd76zshscn6nfys7vyz2ywyh4cc5daaq0c7q2su5lqfh23sp7fkf3kt27ve5948mzpfdvckzaect2jtte308mkwlycj2u0eac077wu70vqcetkxf',
      'zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9sly', 'utest1abc', 'ztestsapling1abc', 'zcabc']
      .forEach((a) => expect(() => outputScript(a, 'main')).toThrow('Shielded and unified addresses are not supported'));
  });
});

describe('amounts', () => {
  it('converts ZEC to zats exactly, never rounding', () => {
    expect(toZats('1.5')).toBe(150000000n);
    expect(toZats(' 0.00000001 ')).toBe(1n);
    expect(toZats('1.500000000')).toBe(150000000n); // trailing zeros are fine
    expect(toZats('21000000')).toBe(2100000000000000n);
    expect(toZats(2)).toBe(200000000n);
    ['0.000000001', '1e-8', '.5', '1.', '-1', '0x10', null, undefined]
      .forEach((a) => expect(() => toZats(a)).toThrow('at most 8 decimals'));
    expect(() => toZats('0')).toThrow('Amount must be positive');
  });

  it('shows zats as ZEC with every digit', () => {
    expect(fromZats(150000000n)).toBe('1.5');
    expect(fromZats('1')).toBe('0.00000001');
    expect(fromZats('0')).toBe('0');
    expect(fromZats(2100000000000000n)).toBe('21000000');
  });
});

describe('ZIP-244 digests', () => {
  // the coin each input spends, from the vector
  const withCoins = (v) => {
    const tx = parseTx(hex.decode(v.tx));
    tx.inputs.forEach((input, i) => Object.assign(input, { value: BigInt(v.amounts[i]), script: hex.decode(v.script_pubkeys[i]) }));
    return tx;
  };
  const transparentOnly = (v) => {
    try {
      return parseTx(hex.decode(v.tx)).inputs.length > 0 && v.sighash_all !== null; // not coinbase
    } catch {
      return false; // shielded parts
    }
  };
  const published = rows(zip244).filter(transparentOnly);

  it.each([...published, ...zip244Transparent].map((v, i) => [i, v]))('vector %i: txid and SIGHASH_ALL', (_, v) => {
    const tx = withCoins(v);
    expect(txid(tx)).toBe(hex.encode(hex.decode(v.txid).reverse()));
    expect(hex.encode(sighash(tx, v.transparent_input))).toBe(v.sighash_all);
  });

  it('has the vectors', () => {
    expect(published).toHaveLength(3);
    expect(zip244Transparent).toHaveLength(58);
    expect(new Set(zip244Transparent.map((v) => parseTx(hex.decode(v.tx)).branchId))).toEqual(new Set([0x77190ad9]));
  });
});

const tip = { height: 3611408, branchId: 0x77190ad9 };
const coin = (address, index, value, chain = 'main') => ({
  txid: `${index}`.padStart(64, 'a'), index, value: String(value), script: hex.encode(outputScript(address, chain)),
});

describe('transactions', () => {
  const seed = mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
  const [from, to] = deriveAddresses(seed, 'test', 0, 2);
  const key = privateKey(seed, 'test', 0);
  const coins = [coin(from, 0, 30000, 'test'), coin(from, 1, 100000, 'test'), coin(from, 2, 50000, 'test')];
  const build = (amount, list = coins) => buildTx(list, from, to, amount, tip, 'test');

  it('pays the amount from the largest coins, change back to the sender, the ZIP-317 fee', () => {
    const { tx, outputs, fee: paid, inputs } = build(120000n);
    expect(inputs).toBe(2);
    expect(tx.inputs.map((i) => i.index)).toEqual([1, 2]);
    expect(paid).toBe(2000n);
    expect(outputs).toEqual([{ address: to, value: 120000n }, { address: from, value: 150000n - 120000n - 2000n }]);
    expect(tx.expiry).toBe(tip.height + 120);
    expect(tx.branchId).toBe(0x77190ad9);
    expect(JSON.parse(JSON.stringify(tx))).toEqual(tx); // fits the Redux state
  });

  it('puts change below dust into the fee', () => {
    const { outputs, fee: paid } = build(100000n - 2000n - 53n);
    expect(outputs).toEqual([{ address: to, value: 100000n - 2053n }]);
    expect(paid).toBe(2053n);
    expect(build(100000n - 2000n - 54n).outputs).toHaveLength(2);
    expect(build(100000n - 2000n).outputs).toHaveLength(1);
  });

  it('charges one action per input from 3 inputs', () => {
    const many = Array.from({ length: 4 }, (_, i) => coin(from, i, 10000, 'test'));
    const { fee: paid, inputs } = build(35000n, many);
    expect({ paid, inputs }).toEqual({ paid: 4000n, inputs: 4 });
    expect(fee(1, 1)).toBe(2000n);
    expect(fee(3, 2)).toBe(3000n);
  });

  it('spends only coins with the sender\'s script', () => {
    const foreign = { ...coin(to, 9, 1000000, 'test') };
    expect(build(120000n, [...coins, foreign]).tx.inputs.map((i) => i.index)).toEqual([1, 2]);
    expect(() => build(200000n, [foreign])).toThrow('Not enough funds');
  });

  it('fails without funds for the amount and fee, or below dust', () => {
    expect(() => build(180000n - 2000n)).toThrow('Not enough funds'); // 3 inputs: fee 3000
    expect(build(180000n - 3000n).outputs).toHaveLength(1);
    expect(() => build(53n)).toThrow('Amount must be at least 0.00000054 ZEC');
    expect(() => buildTx(coins, from, 'zs1abc', 1000n, tip, 'test')).toThrow('Shielded');
  });

  it('signs every input: valid low-S signatures over the ZIP-244 hash, txid known before signing', () => {
    const { tx } = build(120000n);
    const signed = signTx(tx, key, 'test');
    const parsed = parseTx(hex.decode(signed.hex));
    expect(signed.id).toBe(txid(parsed));
    parsed.inputs.forEach((input, i) => Object.assign(input, { value: BigInt(tx.inputs[i].value), script: hex.decode(tx.inputs[i].script) }));
    parsed.inputs.forEach((input, i) => {
      const s = input.scriptSig;
      const signature = s.subarray(1, s[0]); // without the hash type
      expect(s[s[0]]).toBe(1); // SIGHASH_ALL
      const pubKey = s.subarray(s[0] + 2);
      expect(s[s[0] + 1]).toBe(33);
      expect(pubKey).toEqual(secp256k1.getPublicKey(key, true));
      expect(secp256k1.verify(signature, sighash(parsed, i), pubKey, { prehash: false, format: 'der' })).toBe(true);
      expect(input.sequence).toBe(0xffffffff);
    });
    expect(parsed.lockTime).toBe(0);
    expect(parsed.inputs[0].txid).toEqual(hex.decode(tx.inputs[0].txid).reverse()); // internal byte order
    expect(signTx(tx, key, 'test')).toEqual(signed); // deterministic (RFC 6979)
  });

  it('refuses to sign with another key, or a transaction with a wrong fee or output', () => {
    const { tx } = build(120000n);
    expect(() => signTx(tx, privateKey(seed, 'test', 1), 'test')).toThrow('The key does not match');
    const overpaid = { ...tx, outputs: [tx.outputs[0], { ...tx.outputs[1], value: '1000' }] };
    expect(() => signTx(overpaid, key, 'test')).toThrow('is not the ZIP-317 fee of 2000');
    const underpaid = { ...tx, outputs: [tx.outputs[0], { ...tx.outputs[1], value: String(BigInt(tx.outputs[1].value) + 1n) }] };
    expect(() => signTx(underpaid, key, 'test')).toThrow('is not the ZIP-317 fee');
    const dust = { ...tx, outputs: [...tx.outputs, { value: '53', script: tx.outputs[1].script }] };
    expect(() => signTx(dust, key, 'test')).toThrow('below the dust limit');
    const opReturn = { ...tx, outputs: [tx.outputs[0], { ...tx.outputs[1], script: '6a0568656c6c6f' }] };
    expect(() => signTx(opReturn, key, 'test')).toThrow('Not a P2PKH or P2SH script');
  });

  it('parses only transparent-only v5 transactions', () => {
    const bytes = hex.decode(signTx(build(120000n).tx, key, 'test').hex);
    expect(() => parseTx(bytes.subarray(0, bytes.length - 1))).toThrow('Transaction too short');
    expect(() => parseTx(Uint8Array.of(...bytes, 0))).toThrow('Not a transparent-only transaction');
    const v4 = bytes.slice();
    v4[0] = 4;
    expect(() => parseTx(v4)).toThrow('Not a v5 transaction');
  });
});

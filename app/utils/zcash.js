/**
 * Zcash transparent keys, addresses and transactions: P2PKH keys on the BIP-44 path, v5 transactions (ZIP-225)
 * signed with the ZIP-244 signature hash, the ZIP-317 fee. Pure, no I/O. Amounts are bigint zats.
 * Written on the @noble and @scure primitives only, no Zcash library (see plans/zec-plan.md).
 */
import { HDKey } from '@scure/bip32';
import { bech32m, createBase58check, hex } from '@scure/base';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Each chain: the coin type of its keys m/44'/<coin type>'/0'/<branch>/<index> (SLIP-44: 1 on testnet), the two
 * prefix bytes of its P2PKH (t1, tm) and P2SH (t3, t2) addresses, and the prefix of its TEX addresses (ZIP-320)
 */
export const chains = {
  main: { coin: 'ZEC', name: 'Zcash', coinType: 133, p2pkh: [0x1c, 0xb8], p2sh: [0x1c, 0xbd], tex: 'tex' },
  test: { coin: 'ZEC', name: 'Zcash testnet', coinType: 1, p2pkh: [0x1d, 0x25], p2sh: [0x1c, 0xba], tex: 'textest' },
};
export const MARGINAL_FEE = 1000n; // ZIP-317 Revision 2 (ZIP 2009): from height 3590000 on mainnet, 4465026 on testnet
export const EXPIRY_DELTA = 120; // blocks, ~50 minutes at 25 s: the default ZIP-203 recommends since NU7
export const DUST = 54n; // nodes (Zebra, zcashd) relay no P2PKH output worth less: smaller change goes to the fee

const VERSION = 0x80000005; // v5 with the Overwinter flag
const VERSION_GROUP = 0x26a7270a;
const SEQUENCE = 0xffffffff; // final: Zcash has no replace-by-fee
const SIGHASH_ALL = 1;

const base58check = createBase58check(sha256);
const hash160 = (bytes) => ripemd160(sha256(bytes));
const p2pkh = (hash) => concatBytes(Uint8Array.of(0x76, 0xa9, 20), hash, Uint8Array.of(0x88, 0xac));
const p2sh = (hash) => concatBytes(Uint8Array.of(0xa9, 20), hash, Uint8Array.of(0x87));
const tAddress = (prefix, hash) => base58check.encode(concatBytes(Uint8Array.from(prefix), hash));

// `seed`: the BIP-39 seed of the mnemonic and passphrase. `branch`: 0 receive addresses, 1 change addresses (this
// wallet sends change back to the sender: only other wallets use them)
const branchKeys = (seed, chain, branch) => HDKey.fromMasterSeed(seed).derive(`m/44'/${chains[chain].coinType}'/0'/${branch}`);

/** `count` P2PKH addresses of the branch, from index `from` */
export function deriveAddresses(seed, chain, from, count, branch = 0) {
  const keys = branchKeys(seed, chain, branch);
  return Array.from({ length: count }, (_, i) => tAddress(chains[chain].p2pkh, hash160(keys.deriveChild(from + i).publicKey)));
}

/** Private key of address `index` of the branch */
export const privateKey = (seed, chain, index, branch = 0) => branchKeys(seed, chain, branch).deriveChild(index).privateKey;

/**
 * Output script that pays `address`: t1 or t3 (tm or t2 on testnet), or TEX (ZIP-320: a P2PKH address that takes
 * transparent funds only, all this wallet sends). Throws for shielded, unified and other networks' addresses.
 */
export function outputScript(address, chain) {
  const { name, p2pkh: pkhPrefix, p2sh: shPrefix, tex } = chains[chain];
  if (/^(u|utest|zs|ztestsapling)1|^z[ct]/i.test(address)) {
    throw new Error('Shielded and unified addresses are not supported: send to a transparent (t) or TEX address');
  }
  try {
    if (address.toLowerCase().startsWith(`${tex}1`)) {
      const { prefix, bytes } = bech32m.decodeToBytes(address);
      if (prefix === tex && bytes.length === 20) return p2pkh(bytes);
    } else {
      const bytes = base58check.decode(address);
      const is = ([a, b]) => bytes.length === 22 && bytes[0] === a && bytes[1] === b;
      if (is(pkhPrefix)) return p2pkh(bytes.subarray(2));
      if (is(shPrefix)) return p2sh(bytes.subarray(2));
    }
  } catch { /* not valid: below */ }
  throw new Error(`Not a ${name} address: ${address}`);
}

/** The t-address an output script pays; throws unless it is P2PKH or P2SH */
export function scriptAddress(script, chain) {
  const s = hex.encode(script);
  const pkh = /^76a914(\w{40})88ac$/.exec(s);
  const sh = /^a914(\w{40})87$/.exec(s);
  if (pkh) return tAddress(chains[chain].p2pkh, hex.decode(pkh[1]));
  if (sh) return tAddress(chains[chain].p2sh, hex.decode(sh[1]));
  throw new Error(`Not a P2PKH or P2SH script: ${s}`);
}

/** Amount in ZEC to zats. Never rounds: more than 8 decimals is an error */
export function toZats(amount) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(amount).trim());
  const decimals = (m?.[2] || '').replace(/0+$/, '');
  if (!m || decimals.length > 8) throw new Error('Amount must be a number with at most 8 decimals');
  const zats = BigInt(m[1]) * 100000000n + BigInt(decimals.padEnd(8, '0'));
  if (zats <= 0n) throw new Error('Amount must be positive');
  return zats;
}

/** Zats (bigint or decimal string) to an amount in ZEC, every digit kept */
export function fromZats(zats) {
  const z = BigInt(zats);
  const decimals = String(z % 100000000n).padStart(8, '0').replace(/0+$/, '');
  return decimals ? `${z / 100000000n}.${decimals}` : String(z / 100000000n);
}

/**
 * ZIP-317 fee for P2PKH inputs (up to 150 bytes) and P2PKH or P2SH outputs (up to 34 bytes): one logical action
 * each, at least 2. Exact up to 74 inputs, a little above the exact fee from 75 on, never below it.
 */
export const fee = (inputs, outputs) => MARGINAL_FEE * BigInt(Math.max(2, inputs, outputs));

/* ********** v5 transactions without shielded parts: { branchId, lockTime, expiry, inputs, outputs } **********
 * inputs: [{ txid (32 bytes, internal order), index, scriptSig, sequence, value, script }]: value and script are of
 * the coin spent (for the signature hash, not serialized); outputs: [{ value, script }] */
const u32 = (n) => Uint8Array.of(n, n >> 8, n >> 16, n >> 24); // little-endian, each byte mod 256
const u64 = (n) => concatBytes(u32(Number(n & 0xffffffffn)), u32(Number(n >> 32n)));
const compactSize = (n) => {
  if (n > 0xffff) throw new Error('Transaction too large');
  return n < 0xfd ? Uint8Array.of(n) : Uint8Array.of(0xfd, n, n >> 8);
};
const withSize = (bytes) => concatBytes(compactSize(bytes.length), bytes);
const outpoint = (input) => concatBytes(input.txid, u32(input.index));
const txOut = (output) => concatBytes(u64(output.value), withSize(output.script));

function serialize(tx) {
  return concatBytes(
    u32(VERSION), u32(VERSION_GROUP), u32(tx.branchId), u32(tx.lockTime), u32(tx.expiry),
    compactSize(tx.inputs.length), ...tx.inputs.map((i) => concatBytes(outpoint(i), withSize(i.scriptSig), u32(i.sequence))),
    compactSize(tx.outputs.length), ...tx.outputs.map(txOut),
    Uint8Array.of(0, 0, 0), // no Sapling spends or outputs, no Orchard actions
  );
}

/** A v5 transaction without shielded parts; throws on anything else */
export function parseTx(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const take = (n) => {
    if (pos + n > bytes.length) throw new Error('Transaction too short');
    pos += n;
    return bytes.slice(pos - n, pos);
  };
  const uint32 = () => (take(4), view.getUint32(pos - 4, true));
  const size = () => {
    const n = take(1)[0];
    if (n === 0xfd) return (take(2), view.getUint16(pos - 2, true));
    if (n > 0xfd) throw new Error('Transaction too large');
    return n;
  };
  if (uint32() !== VERSION || uint32() !== VERSION_GROUP) throw new Error('Not a v5 transaction');
  const tx = { branchId: uint32(), lockTime: uint32(), expiry: uint32() };
  tx.inputs = Array.from({ length: size() }, () => ({ txid: take(32), index: uint32(), scriptSig: take(size()), sequence: uint32() }));
  tx.outputs = Array.from({ length: size() }, () => ({ value: (take(8), view.getBigUint64(pos - 8, true)), script: take(size()) }));
  if (size() || size() || size() || pos !== bytes.length) throw new Error('Not a transparent-only transaction');
  return tx;
}

// ZIP-244: BLAKE2b-256 digests, each with its own 16-byte personalization
const blake = (personalization, ...parts) => blake2b(concatBytes(...parts), { dkLen: 32, personalization });
const hashOf = (name, ...parts) => blake(utf8ToBytes(name), ...parts);

/** ZIP-244 digest of a transaction with inputs: its txid, or with `input` the SIGHASH_ALL signature hash of it */
function zip244(tx, input) {
  const prevouts = hashOf('ZTxIdPrevoutHash', ...tx.inputs.map(outpoint));
  const sequences = hashOf('ZTxIdSequencHash', ...tx.inputs.map((i) => u32(i.sequence)));
  const outputs = hashOf('ZTxIdOutputsHash', ...tx.outputs.map(txOut));
  const transparent = input
    ? hashOf('ZTxIdTranspaHash', Uint8Array.of(SIGHASH_ALL), prevouts,
      hashOf('ZTxTrAmountsHash', ...tx.inputs.map((i) => u64(i.value))),
      hashOf('ZTxTrScriptsHash', ...tx.inputs.map((i) => withSize(i.script))),
      sequences, outputs,
      hashOf('Zcash___TxInHash', outpoint(input), u64(input.value), withSize(input.script), u32(input.sequence)))
    : hashOf('ZTxIdTranspaHash', prevouts, sequences, outputs);
  return blake(concatBytes(utf8ToBytes('ZcashTxHash_'), u32(tx.branchId)),
    hashOf('ZTxIdHeadersHash', u32(VERSION), u32(VERSION_GROUP), u32(tx.branchId), u32(tx.lockTime), u32(tx.expiry)),
    transparent, hashOf('ZTxIdSaplingHash'), hashOf('ZTxIdOrchardHash'));
}

/** Transaction id, in the byte order explorers show. It doesn't cover the signatures: known before signing */
export const txid = (tx) => hex.encode(zip244(tx).reverse());

/** SIGHASH_ALL signature hash of input `i`: covers the amount and script of every coin spent */
export const sighash = (tx, i) => zip244(tx, tx.inputs[i]);

/*
 * The unsigned transaction between confirmation and signing, kept in the Redux state: plain JSON
 * { branchId, expiry, inputs: [{ txid, index, value, script }], outputs: [{ value, script }] }, amounts as decimal
 * strings, scripts in hex, txids in the byte order explorers show
 */
const fromJson = (tx) => ({
  branchId: tx.branchId,
  lockTime: 0,
  expiry: tx.expiry,
  inputs: tx.inputs.map((i) => ({
    txid: hex.decode(i.txid).reverse(), index: i.index, scriptSig: new Uint8Array(), sequence: SEQUENCE,
    value: BigInt(i.value), script: hex.decode(i.script),
  })),
  outputs: tx.outputs.map((o) => ({ value: BigInt(o.value), script: hex.decode(o.script) })),
});

/**
 * Check a transaction as its serialized bytes say, so the confirmation shows what gets signed: outputs P2PKH or
 * P2SH and not dust, and a fee (coins in minus outputs) of the ZIP-317 fee plus less than dust.
 * @return {object} { outputs: [{ address, value }], fee, inputs: count }
 */
export function checkTx(tx, chain) {
  const raw = fromJson(tx);
  const { outputs } = parseTx(serialize(raw));
  if (outputs.some((o) => o.value < DUST)) throw new Error('An output is below the dust limit');
  const sum = (items) => items.reduce((total, x) => total + x.value, 0n);
  const paid = sum(raw.inputs) - sum(outputs);
  const due = fee(raw.inputs.length, outputs.length);
  if (paid < due || paid >= due + DUST) throw new Error(`The fee, ${paid} zats, is not the ZIP-317 fee of ${due}`);
  return { outputs: outputs.map((o) => ({ address: scriptAddress(o.script, chain), value: o.value })), fee: paid, inputs: raw.inputs.length };
}

/**
 * Unsigned transaction that pays `amount` to `to` from the coins of `from`, largest first, with change back to `from`.
 * Coins with another script than `from`'s are skipped. The signature covers each coin's amount and script, so a
 * server that lies about them gets a transaction nodes reject, never a bigger fee.
 * @param {object[]} coins { txid, index, value (zats, bigint or decimal string), script (hex) }
 * @param {object} tip { height, branchId } of the chain tip
 * @return {object} { tx (JSON, for signTx), outputs, fee, inputs } (see checkTx)
 */
export function buildTx(coins, from, to, amount, { height, branchId }, chain) {
  const toScript = hex.encode(outputScript(to, chain));
  const fromScript = hex.encode(outputScript(from, chain));
  if (amount < DUST) throw new Error(`Amount must be at least ${fromZats(DUST)} ZEC`);
  const spendable = coins.filter((c) => c.script === fromScript).map((c) => ({ ...c, value: BigInt(c.value) }))
    .sort((a, b) => Number(b.value - a.value));
  const inputs = [];
  let total = 0n;
  for (const coin of spendable) {
    if (total >= amount + fee(inputs.length, 2)) break;
    inputs.push(coin);
    total += coin.value;
  }
  const change = total - amount - fee(inputs.length, 2);
  if (change < 0n) throw new Error('Not enough funds for the amount and the fee');
  const tx = {
    branchId,
    expiry: height + EXPIRY_DELTA,
    inputs: inputs.map((c) => ({ txid: c.txid, index: c.index, value: String(c.value), script: c.script })),
    outputs: [{ value: String(amount), script: toScript }, ...(change >= DUST ? [{ value: String(change), script: fromScript }] : [])],
  };
  return { tx, ...checkTx(tx, chain) };
}

/**
 * Sign every input of a buildTx transaction with `key`, the key of the address whose coins it spends, after checkTx
 * @return {object} { hex: the signed transaction, id: its txid }
 */
export function signTx(tx, key, chain) {
  checkTx(tx, chain);
  const raw = fromJson(tx);
  const pubKey = secp256k1.getPublicKey(key, true);
  const script = hex.encode(p2pkh(hash160(pubKey)));
  raw.inputs.forEach((input, i) => {
    if (hex.encode(input.script) !== script) throw new Error('The key does not match the coins spent');
    const signature = secp256k1.sign(sighash(raw, i), key, { prehash: false, format: 'der' }); // RFC 6979, low S
    // scriptSig: push <signature + hash type>, push <compressed public key> (both shorter than 76 bytes)
    input.scriptSig = concatBytes(withSize(concatBytes(signature, Uint8Array.of(SIGHASH_ALL))), withSize(pubKey));
  });
  return { hex: hex.encode(serialize(raw)), id: txid(raw) };
}

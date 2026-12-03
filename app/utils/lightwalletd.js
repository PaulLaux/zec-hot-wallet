/**
 * Network access over lightwalletd's gRPC-web API (see network.js). The gRPC-web frames and the few protobuf
 * fields used (lightwalletd's service.proto) are written by hand: no codegen, no gRPC library.
 */
import { hex } from '@scure/base';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

const SERVICE = 'cash.z.wallet.sdk.rpc.CompactTxStreamer';
const TIMEOUT = 15000; // ms for a whole call
const MAX_FRAME = 16 << 20; // bytes: a block is at most 2 MB, replies are far smaller
// The node already has the transaction (Zebra: in the mempool or mined; zcashd: mined): a resend after a timeout
const KNOWN = /already exists in mempool|was committed to the best chain|already in block chain/;

/* ********** protobuf: a message is a list of [field number, value]; a value is an unsigned integer (wire type 0),
 * bytes, a string or a nested message (wire type 2) ********** */
const varint = (n) => {
  const out = [];
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128);
  return Uint8Array.of(...out, n);
};
export const encode = (fields) => concatBytes(...fields.map(([number, value]) => {
  if (typeof value === 'number') return concatBytes(varint(number * 8), varint(value));
  const bytes = typeof value === 'string' ? utf8ToBytes(value) : Array.isArray(value) ? encode(value) : value;
  return concatBytes(varint(number * 8 + 2), varint(bytes.length), bytes);
}));

/** The fields of a message: { number: [values] }, a value a bigint (wire type 0) or bytes (wire type 2) */
export function decode(bytes) {
  const fields = {};
  let pos = 0;
  const next = (n) => {
    if (pos + n > bytes.length) throw new Error('Bad protobuf message');
    pos += n;
    return pos - n;
  };
  const readVarint = () => {
    let n = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const b = bytes[next(1)];
      n |= BigInt(b & 127) << shift;
      if (b < 128) return n;
    }
  };
  while (pos < bytes.length) {
    const key = Number(readVarint());
    const type = key & 7;
    if (type === 1 || type === 5) next(type === 1 ? 8 : 4); // fixed64, fixed32: not used
    else if (type === 0) (fields[key >> 3] ||= []).push(readVarint());
    else if (type === 2) (fields[key >> 3] ||= []).push(bytes.subarray(next(Number(readVarint())), pos));
    else throw new Error('Bad protobuf message');
  }
  return fields;
}
const text = (bytes) => new TextDecoder().decode(bytes); // '' for a missing field
const unpercent = (s) => { try { return decodeURIComponent(s); } catch { return s; } }; // grpc-message, if encoded

/* ********** gRPC-web: frames of a flag byte, a 4-byte big-endian length and the data; flag 0 a message, 0x80 the
 * trailer with grpc-status ********** */
async function* frames(body) {
  if (!body) return; // an empty reply
  const reader = body.getReader();
  let buf = new Uint8Array();
  try {
    for (;;) {
      while (buf.length >= 5) {
        const size = new DataView(buf.buffer, buf.byteOffset).getUint32(1);
        if (size > MAX_FRAME) throw new Error('gRPC-web reply too large');
        if (buf.length < 5 + size) break;
        yield { trailer: buf[0] & 0x80, data: buf.slice(5, 5 + size) };
        buf = buf.subarray(5 + size);
      }
      const { done, value } = await reader.read();
      if (done) {
        if (buf.length) throw new Error('Truncated gRPC-web reply');
        return;
      }
      buf = concatBytes(buf, value);
    }
  } finally {
    reader.cancel().catch(() => {}); // stops the download when the caller stops early
  }
}

/** Client for a network from network.js: { lwd: the gRPC-web URL, chain: 'main' or 'test' } */
export function connect({ lwd, chain }) {
  /** The reply messages of `method`, decoded; throws unless the trailer says grpc-status 0 */
  async function* call(method, request = []) {
    const message = encode(request);
    const n = message.length;
    const res = await fetch(`${lwd}/${SERVICE}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/grpc-web+proto', 'x-grpc-web': '1' },
      body: concatBytes(Uint8Array.of(0, n >>> 24, n >> 16, n >> 8, n), message), // one frame
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
    for await (const { trailer, data } of frames(res.body)) {
      if (trailer) {
        const status = /grpc-status:\s*(\d+)/.exec(text(data))?.[1];
        const error = /grpc-message:\s*(.*)/.exec(text(data))?.[1].trim();
        if (status !== '0') throw new Error(`${method}: ${error ? unpercent(error) : `gRPC status ${status}`}`);
        return;
      }
      yield decode(data);
    }
    throw new Error(`${method}: no gRPC status in the reply`); // headers only: the proxy hides them from the page
  }
  const one = async (method, request) => {
    const replies = [];
    for await (const reply of call(method, request)) if (replies.push(reply) > 1) break; // more is an error anyway
    if (replies.length !== 1) throw new Error(`${method}: ${replies.length} replies`);
    return replies[0];
  };

  return {
    /** Tip of the chain: { height, branchId } (for zcash.js buildTx); throws unless the server is on `chain` */
    async info() {
      const reply = await one('GetLightdInfo');
      const name = text(reply[4]?.[0]);
      if (name !== chain) throw new Error(`The server is on the ${name || 'unknown'} chain, not ${chain}`);
      return { height: Number(reply[7][0]), branchId: parseInt(text(reply[6]?.[0]), 16) };
    },
    /**
     * Unspent coins of `addresses` in mined blocks, for zcash.js buildTx: [{ address, txid (in the byte order
     * explorers show), index, value (zats, decimal string), script (hex), height }]
     */
    async utxos(addresses) {
      const reply = await one('GetAddressUtxos', [...addresses.map((a) => [1, a]), [2, 0], [3, 0]]); // 0: no limit
      return (reply[1] || []).map(decode).map((u) => ({
        address: text(u[6][0]),
        txid: hex.encode(u[1][0].slice().reverse()),
        index: Number(u[2]?.[0] ?? 0),
        value: String(u[4]?.[0] ?? 0),
        script: hex.encode(u[3][0]),
        height: Number(u[5]?.[0] ?? 0),
      }));
    },
    /** Whether `address` has a transaction (stops at the first: the replies are whole txs) */
    async used(address) {
      const range = [[1, [[1, 1]]]]; // from block 1; no end: to the tip
      for await (const _ of call('GetTaddressTransactions', [[1, address], [2, range]])) return true;
      return false;
    },
    /** Broadcast a signed transaction (hex); throws with the node's error, unless the node already has it */
    async send(txHex) {
      const reply = await one('SendTransaction', [[1, hex.decode(txHex)]]);
      const error = text(reply[2]?.[0]);
      if (reply[1]?.[0] && !KNOWN.test(error)) throw new Error(`Rejected: ${error}`);
    },
  };
}

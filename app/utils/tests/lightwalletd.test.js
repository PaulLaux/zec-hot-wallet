import { base64, hex } from '@scure/base';
import { concatBytes } from '@noble/hashes/utils.js';
import { connect, encode, decode } from '../lightwalletd';
import replies from './lightwalletd.json';

// lightwalletd.json: requests and replies captured from the ChainSafe proxies on 2026-11-27 (lightwalletd v0.6.0)
const lwd = (chain) => `https://zcash-${chain === 'test' ? 'testnet' : 'mainnet'}.chainsafe.dev`;
const testnet = connect({ lwd: lwd('test'), chain: 'test' });
const mainnet = connect({ lwd: lwd('main'), chain: 'main' });

const frame = (flag, data) => {
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, data.length);
  return Uint8Array.of(flag, ...size, ...data);
};
const ok = frame(0x80, new TextEncoder().encode('grpc-status: 0\r\n'));

// Stub fetch: a captured reply for a captured request (checks the request bytes), else `body` (bytes or a stream)
function stubFetch(body) {
  vi.stubGlobal('fetch', async (url, { body: request }) => {
    const message = hex.encode(request.subarray(5));
    const captured = replies.find((r) => url === `${lwd(r.chain)}/cash.z.wallet.sdk.rpc.CompactTxStreamer/${r.method}` && r.request === message);
    return new Response(captured ? base64.decode(captured.reply) : body);
  });
}
afterEach(() => vi.unstubAllGlobals());

describe('protobuf', () => {
  it('encodes and decodes varints, strings, bytes and nested messages', () => {
    const bytes = encode([[1, 'tm'], [2, 300], [2, 2 ** 40], [3, Uint8Array.of(1, 2)], [4, [[1, 1]]]]);
    expect(hex.encode(bytes)).toBe('0a02746d10ac02108080808080201a0201022202' + '0801');
    const fields = decode(bytes);
    expect(fields[2]).toEqual([300n, 2n ** 40n]);
    expect(decode(hex.decode('1080808080808080808001'))[2]).toEqual([2n ** 63n]); // int64 amounts: bigint
    expect(decode(fields[4][0])).toEqual({ 1: [1n] });
    expect(() => decode(Uint8Array.of(0x0a, 5, 1))).toThrow('Bad protobuf message');
  });
});

describe('lightwalletd', () => {
  it('reads the tip, and checks the chain', async () => {
    stubFetch();
    expect(await testnet.info()).toEqual({ height: 4671711, branchId: 0x77190ad9 });
    await expect(connect({ lwd: lwd('test'), chain: 'main' }).info()).rejects.toThrow('on the test chain, not main');
  });

  it('lists coins with the txid in the byte order explorers show', async () => {
    stubFetch();
    // the txid is the double SHA-256 of its v4 funding transaction, byte-reversed
    expect(await mainnet.utxos(['t1PjKd7v61gLamSEZ2uHvmyGL9ZrnYmdnxp'])).toEqual([{
      address: 't1PjKd7v61gLamSEZ2uHvmyGL9ZrnYmdnxp',
      txid: '388f2e22f68990c094c631286bb555bb21c5e28ee8d30e797de361fa9ff834dc',
      index: 141,
      value: '20694',
      script: '76a914403fc04b24df93672b2d3d7adfc70fdfcbc4777088ac',
      height: 1430868,
    }]);
    expect(await testnet.utxos(['tmF1xjfhsSzhy55dmhorzTnKjtHhZmPKzts'])).toEqual([]);
    await expect(testnet.utxos(['not an address'])).rejects.toThrow('GetAddressUtxos: checkTaddress: transparent address');
  });

  it('tells used addresses, reading only the first transaction', async () => {
    stubFetch();
    expect(await testnet.used('tmGf9zpCKEuyJqLcxX1kt4GdS4d5fMoLkyj')).toBe(false);
    const cancel = vi.fn();
    stubFetch(new ReadableStream({ start: (c) => c.enqueue(frame(0, encode([[1, Uint8Array.of(5)]]))), cancel }));
    expect(await testnet.used('tmF1xjfhsSzhy55dmhorzTnKjtHhZmPKzts')).toBe(true); // the stream never ends
    expect(cancel).toHaveBeenCalled();
  });

  it('reports a rejected transaction', async () => {
    stubFetch();
    await expect(testnet.send('0500008000')).rejects.toThrow('Rejected: io error: failed to fill whole buffer');
    stubFetch(concatBytes(frame(0, encode([])), ok));
    await expect(testnet.send('00')).resolves.toBeUndefined();
  });

  it('takes a resend of a transaction the node has as sent, not a conflicting one (Zebra\'s replies)', async () => {
    const reply = (error) => concatBytes(frame(0, encode([[1, 1], [2, error]])), ok);
    stubFetch(reply('transaction already exists in mempool'));
    await expect(testnet.send('00')).resolves.toBeUndefined();
    stubFetch(reply('any transaction with the same effects will be rejected from the mempool until a chain reset: transaction was committed to the best chain'));
    await expect(testnet.send('00')).resolves.toBeUndefined();
    const conflict = 'transaction rejected because another transaction in the mempool has already spent some of its inputs';
    stubFetch(reply(conflict));
    await expect(testnet.send('00')).rejects.toThrow(`Rejected: ${conflict}`);
  });

  it('fails without a gRPC status, on a truncated reply and on an HTTP error', async () => {
    stubFetch(frame(0, encode([])));
    await expect(testnet.send('00')).rejects.toThrow('SendTransaction: no gRPC status');
    stubFetch(ok.subarray(0, 10));
    await expect(testnet.send('00')).rejects.toThrow('Truncated gRPC-web reply');
    stubFetch(Uint8Array.of(0, 2, 0, 0, 0)); // a 32 MB frame
    await expect(testnet.send('00')).rejects.toThrow('gRPC-web reply too large');
    stubFetch(frame(0x80, new TextEncoder().encode('grpc-status: 14\r\n')));
    await expect(testnet.send('00')).rejects.toThrow('SendTransaction: gRPC status 14');
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    await expect(testnet.info()).rejects.toThrow('GetLightdInfo: HTTP 503');
  });
});


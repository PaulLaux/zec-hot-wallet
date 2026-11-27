# Generates zip_0244_transparent.json: ZIP-244 txid and SIGHASH_ALL vectors for v5 transactions with transparent
# inputs and no shielded parts, with the NU7 consensus branch ID, from zcash-test-vectors' own code
# (https://github.com/zcash/zcash-test-vectors, checked out at c3057dd). Deterministic. Run from that checkout:
#   .venv/bin/python <this file> > zip_0244_transparent.json
import json, os, sys
sys.path.insert(0, os.getcwd())
from zcash_test_vectors.transaction import TransactionV5
from zcash_test_vectors.zip_0244 import rand_gen, populate_test_vector

rand = rand_gen()
vectors = []
for _ in range(400):
    tx = TransactionV5(rand, 0x77190AD9)
    if tx.is_coinbase() or not tx.vin or tx.vSpendsSapling or tx.vOutputsSapling or tx.vActionsOrchard:
        continue
    out = []
    populate_test_vector(rand, out, tx)
    v = out[0]
    vectors.append({'tx': v['tx'].hex(), 'txid': v['txid'].hex(), 'amounts': v['amounts'],
                    'script_pubkeys': [s.hex() for s in v['script_pubkeys']],
                    'transparent_input': v['transparent_input'], 'sighash_all': v['sighash_all'].hex()})
json.dump(vectors, sys.stdout, indent=1)

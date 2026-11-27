/**
 * SeedPaths: an info icon whose tooltip lists the addresses a seed gives in this wallet (chains in utils/zcash.js)
 */
import React from 'react';
import { Tooltip } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import { chains } from 'utils/zcash';

const paths = (
  <>
    Transparent P2PKH (BIP-44) accounts:
    {Object.values(chains).map(({ name, coinType }) => <div key={name}>{`${name}: m/44'/${coinType}'/0'`}</div>)}
    Receive addresses …/0/n, change addresses …/1/n.
  </>
);

export default function SeedPaths() {
  return (
    <Tooltip title={paths} trigger={['hover', 'click']}>
      <InfoCircleOutlined aria-label="Derivation paths" style={{ cursor: 'help' }} />
    </Tooltip>
  );
}

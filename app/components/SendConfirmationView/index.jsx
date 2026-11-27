/**
*
* SendConfirmationView
*
*/

import React from 'react';
import { Alert, Button, Spin } from 'antd';
import { CloseOutlined, VerticalAlignTopOutlined } from '@ant-design/icons';
import styled from 'styled-components';

const Div = styled.div`
  margin-top: 22px;
`;

// one line each for amount, from, to, change and fee; full addresses wrap on narrow screens
const Msg = styled.div`
  white-space: pre-line;
  overflow-wrap: anywhere;
`;


function SendConfirmationView(props) {
  const {
    confirmationLoading,
    confirmationError,
    confirmationMsg,
    onSendTransaction,
    onAbortTransaction,
    isSendConfirmationLocked,
    sendError,
    coin,
  } = props;
  if (confirmationLoading) {
    return (
      <Div>
        <Spin
          spinning
          style={{ position: 'static' }}
          size="large"
          description="checking transaction...."
        >
          <br />
        </Spin>
      </Div>
    );
  }

  if (confirmationError !== false) {
    return (
      <Div>
        <Alert
          title="Transaction not created"
          description={confirmationError}
          type="error"
          showIcon
        />
      </Div>
    );
  }

  if (confirmationMsg !== false) {
    return (
      <Div>
        <Alert
          title="Check the transaction before sending"
          description={<Msg>{confirmationMsg}</Msg>}
          type="info"
        />
        <br />
        <Button icon={<VerticalAlignTopOutlined />} onClick={onSendTransaction} disabled={isSendConfirmationLocked} >
          {sendError ? 'Try again' : `Send ${coin}`}
        </Button>
        {' '}
        <Button icon={<CloseOutlined />} onClick={onAbortTransaction} disabled={isSendConfirmationLocked} >
          Back
        </Button>
      </Div>
    );
  }

  return (
    null
  );
}

export default SendConfirmationView;

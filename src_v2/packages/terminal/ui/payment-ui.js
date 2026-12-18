/**
 * @file payment-ui.js
 * @description 飞讯转账、红包、指纹验证与贝币钱包视图统一出口
 */

export {
  isPcWideModalMode,
  openFingerprintVerifyModal,
  openTransferFlow,
  openRedPacketFlow,
  openTransferPage,
  openRedPacketPage,
} from './payment-pages-ui.js';

export {
  openTransferActionModal,
  openRedPacketModal,
  openRedPacketDetailView,
} from './payment-modals-ui.js';

export {
  openWalletView,
  renderWalletView,
} from './wallet-view-ui.js';

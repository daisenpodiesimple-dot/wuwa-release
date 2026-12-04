/**
 * @file payment-ui.js
 * @description 微信风转账、红包、指纹验证与钱包视图统一出口
 */

export {
  openFingerprintVerifyModal,
  openTransferPage,
  openRedPacketPage,
} from './payment-pages-ui.js';

export {
  openTransferActionModal,
  openRedPacketModal,
  openRedPacketDetailView,
  openWalletView,
  renderWalletView,
} from './payment-modals-ui.js';

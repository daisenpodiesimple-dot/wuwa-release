/**
 * @file payment-icons.js
 * @description 微信风精绘矢量 SVG 图标库（红包、转账、指纹、手气最佳皇冠、钱包与地区委托线稿）
 */

/** 经典微信红袋金扣红包 SVG（用于聊天气泡、+抽屉瓷砖与发红包表单） */
export function buildWechatRedPacketSvg(width = 36, height = 40) {
  return `<svg width="${width}" height="${height}" viewBox="0 0 36 42" fill="none" aria-hidden="true">
    <rect x="2" y="2" width="32" height="38" rx="4.5" fill="#E3503E"/>
    <path d="M2 6.5C2 4.01 4.01 2 6.5 2H29.5C31.99 2 34 4.01 34 6.5V15.5C28.8 19.6 23.5 21.4 18 21.4C12.5 21.4 7.2 19.6 2 15.5V6.5Z" fill="#EC6350"/>
    <path d="M2 15.5C7.2 19.6 12.5 21.4 18 21.4C23.5 21.4 28.8 19.6 34 15.5" stroke="#F6C87A" stroke-width="1.2" stroke-opacity="0.72"/>
    <circle cx="18" cy="21.4" r="5.6" fill="#FBE09F" stroke="#F4C268" stroke-width="1"/>
    <path d="M18 18.2L20.6 21.4L18 24.6L15.4 21.4L18 18.2Z" fill="#D54635"/>
  </svg>`;
}

/** 微信转账圆环图标（支持 pending / accepted / refunded 三态） */
export function buildWechatTransferSvg(status = 'pending', size = 38) {
  if (status === 'accepted') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 38 38" fill="none" aria-hidden="true">
      <circle cx="19" cy="19" r="16.5" stroke="#FFFFFF" stroke-width="2" stroke-opacity="0.95"/>
      <path d="M12.2 19.3L16.9 24L26.2 14.5" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  if (status === 'refunded') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 38 38" fill="none" aria-hidden="true">
      <circle cx="19" cy="19" r="16.5" stroke="#FFFFFF" stroke-width="2" stroke-opacity="0.92"/>
      <path d="M15.5 14.5L11 19L15.5 23.5" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M11.8 19H23.2C25.4 19 27 20.6 27 22.8C27 24.6 25.7 26 23.9 26.2" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 38 38" fill="none" aria-hidden="true">
    <circle cx="19" cy="19" r="16.5" stroke="#FFFFFF" stroke-width="2" stroke-opacity="0.95"/>
    <path d="M12.5 15.6H25.2L21.8 12.2" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M25.5 22.4H12.8L16.2 25.8" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

/** 底部「+」抽屉转账瓷砖细线图标（与照片/位置瓷砖同一视觉重量） */
export const COMPOSER_TRANSFER_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="9"/>
  <path d="M8 10h8l-2.3-2.3"/>
  <path d="M16 14H8l2.3 2.3"/>
</svg>`;

/** 多层同心指纹 SVG（对照微信指纹验证参考图） */
export const WECHAT_FINGERPRINT_SVG = `<svg class="fx-fp-svg" width="46" height="46" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
  <path d="M13 15.5C15.8 12.2 19.7 10.5 24 10.5C28.3 10.5 32.2 12.2 35 15.5"/>
  <path d="M10.5 22.5C10.8 16.5 16.5 15 24 15C31.5 15 37.2 16.5 37.5 22.5C37.7 26.8 36.6 31.2 34.4 34.8"/>
  <path d="M15.2 20.5C17.2 18.8 20.3 18.2 24 18.2C29.4 18.2 33 20.6 33 25.2C33 29.8 31.5 33.8 28.8 37"/>
  <path d="M12.2 27.6C12.8 23.6 15.6 22 20.5 22C25.2 22 28.5 23.6 28.5 27.4C28.5 31.6 26.6 35.6 23.5 38.4"/>
  <path d="M15.8 33.8C16.8 29.8 18.5 26 22.2 26C24.2 26 24.4 27.5 24 29.8C23.5 32.4 21.8 35.4 19.2 37.6"/>
  <path d="M19.8 30.2C19.4 32.5 18.3 34.7 16.6 36.4"/>
</svg>`;

/** 指纹验证顶部绿色支付图标 */
export const WECHAT_PAY_BADGE_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M12 3.5C7 3.5 3 6.9 3 11.1C3 13.4 4.2 15.5 6.2 16.9L5.4 20.1L8.8 18.4C9.8 18.7 10.9 18.8 12 18.8C17 18.8 21 15.4 21 11.1C21 6.9 17 3.5 12 3.5Z" fill="#FFFFFF"/>
  <circle cx="9.2" cy="11.1" r="1.1" fill="#07C160"/>
  <circle cx="14.8" cy="11.1" r="1.1" fill="#07C160"/>
</svg>`;

/** 红包领取详情「手气最佳」金色小皇冠 SVG */
export const CROWN_BEST_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="#E6A23C" aria-hidden="true">
  <path d="M3 18h18l-1.6-10.5L15 11.5 12 5.5 9 11.5 4.6 7.5 3 18Zm0 2.2c0 .44.36.8.8.8h16.4a.8.8 0 0 0 .8-.8v-.8H3v.8Z"/>
</svg>`;

/** 发现页「地区委托」细线 SVG（21px，与好友动态/索拉论坛视觉重量一致） */
export const DISCOVER_BOUNTY_SVG = `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#e59a24" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M8 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h1Z"/>
  <path d="M8 4v13a3 3 0 0 1-3 3"/>
  <path d="M11.5 9h5"/>
  <path d="M11.5 13h4"/>
</svg>`;

/** 「我」页签「贝币钱包」细线 SVG（20px / stroke-width 1.7） */
export const ME_WALLET_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="3" y="5.5" width="18" height="13" rx="2.5"/>
  <path d="M15.5 12h5.5"/>
  <circle cx="15.5" cy="12" r="1.2" fill="currentColor" stroke="none"/>
</svg>`;

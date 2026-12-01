/**
 * @file feixun-log-format.js
 * @description 跨模块契约：飞讯写回聊天楼层的纯文本日志格式规范与常量正则
 *
 * 提供方：飞讯主脚本（06-physical-sync / 同步至楼层正文）
 * 消费方：[美化]飞讯记录小手机正则（解析 `$1` 玩家名与 `$2` 记录正文）
 */

/** 匹配单条表情包标签：`[表情: 组-名]` 或 `[表情：组-名]` */
export const FX_EMOJI_TAG_RE = /\[表情[：:]\s*([^\]]+)\]/g;

/** 判断整条消息是否仅由 1 个或多个表情包组成 */
export const FX_EMOJI_ONLY_RE = /^(\[表情[：:][^\]]+\]\s*)+$/;

/** 匹配引用回复后缀：`发送者 (回复 [#id] 目标「内容」)` */
export const FX_QUOTE_SENDER_RE = /^(.+?)\s+\(回复\s+(?:#?\S+\s+)?(.+?)「([\s\S]*?)」\)$/;

/**
 * 清理消息中的残余 `<emoji>` 包装标签
 * @param {string} rawContent
 * @returns {string}
 */
export function cleanFeixunMessageText(rawContent) {
  return String(rawContent || '').replace(/<\/?emoji>/g, '').trim();
}

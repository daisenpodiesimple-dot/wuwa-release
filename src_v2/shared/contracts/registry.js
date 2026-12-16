/**
 * @file registry.js
 * @description 全局挂载白名单登记表（Cross-Realm Global Registry）
 *
 * 规则：src_v2 下任何代码严禁随意向 window / window.parent / globalThis 挂载未登记属性。
 * 确需跨脚本或跨沙盒 iframe 通信的全局键名，必须在此处集中登记，verify.mjs 会扫描核验。
 */

export const ALLOWED_GLOBAL_KEYS = Object.freeze({
  /** 飞讯主脚本向楼层正则小手机暴露的只读资源解析器 */
  FEIXUN_ASSETS: '__FX_ASSETS__',

  /** V2 模块运行时实例注册表（用于热重载时自动调用旧实例 teardown 防泄漏） */
  WUWA_V2_RUNTIME: '__WUWA_V2_RUNTIME__',

  /** V2 云端同步中枢状态句柄（防并发重入） */
  WUWA_V2_SYNC_HUB: '__WUWA_V2_SYNC_HUB__',

  /** 变量结构脚本加载完成标记（供云端开局大厅 9 项环境自检探测） */
  WUWA_VARSTRUCT_LOADED: '__wuwa_varstruct_loaded__',

  /** V2 R2 Loader 各脚本当前激活版本元信息表与热检查重载钩子表 */
  WUWA_HOT_UPDATE_META: '__wuwaHotUpdateMeta',
  WUWA_HOT_UPDATE_CHECKERS: '__wuwaHotUpdateCheckers',

  /** 状态栏 ↔ 剧情逻辑联动锁：标记用户主动编辑了 NPC 漂泊者，放行剧情逻辑的防篡改拦截 */
  FX_USER_NPC_EDIT: '__fxUserNpcEdit',

  /** 状态栏 ↔ 剧情逻辑联动锁：标记用户主动编辑了主角身份与额外设定，放行剧情逻辑的防篡改拦截 */
  FX_USER_IDENTITY_EDIT: '__fxUserIdentityEdit',

  /** 状态栏 ↔ 剧情逻辑联动锁：标记用户主动切换了角色归属（牵绊/同伴），放行剧情逻辑的防误入拦截 */
  FX_USER_BOND_EDIT: '__fxUserBondEdit',

  /** 故事神谕 ↔ 剧情逻辑作用域令牌：仅在经过门禁校验的 parseMessage 期间临时放行支线/剧情指令 */
  FX_ORACLE_PATCH_ACTIVE: '__fxOraclePatchActive',

  /** 剧情数据库向全局与楼层开场白暴露的章节/伴星目录只读命名空间（含 STORY_MAP 与 COMPANION_MAP） */
  WUWA_SHARED: 'WuWaShared',

  /** 剧情逻辑向状态栏与开场白暴露的 MVU 派生重算函数（同时作为热更新加载器 verifyToken） */
  CALCULATE_STORY_LOGIC: 'calculateStoryLogic',

  /** 世界书控制向开场白环境自检暴露的配置常量（同时作为热更新加载器 verifyToken） */
  SWITCHER_CONFIG: 'SWITCHER_CONFIG',

  /** 世界书控制向漂泊行迹暴露的跨版本跳转临时梗概蓝灯联动桥 */
  WUWA_WB_CTRL: 'WUWA_WB_CTRL',

  /** 终端（原飞讯）向宿主暴露的队列心跳只读状态 */
  FEIXUN_SHARED: 'FeixunShared',

  /** 终端向世界书 EJS 与宿主暴露的正文联动只读上下文桥 */
  FEIXUN_MAINLINE: 'FeixunMainline',

  /** 终端（CG图鉴模块）向开场白环境自检与正文图卡暴露的公共接口 */
  OPEN_CG_GALLERY: 'openCGGallery',
  RECORD_CG_UNLOCK: 'recordCGUnlock',
  CG_SWITCH_IMG: 'cgSwitchImg',
  OPEN_CG_FULL: 'openCGFull',
  CG_IMG_ON_LOAD: 'cgImgOnLoad',
  MATCH_CG_CHARACTER: 'matchCGCharacter',
  CG_CHARACTERS: '__CG_CHARACTERS__',

  /** 独立状态栏脚本向宿主与预览容器暴露的就绪状态句柄（同时作为热更新加载器 verifyToken） */
  WUWA_STATUS_BAR_READY: '__WUWA_STATUS_BAR_READY__',

  /** V2 R2 Loader 向宿主挂载的清单预取通道 */
  WUWA_V2_MANIFEST_FETCH: '__wuwaV2ManifestFetch',

  /** CDN 容错测试与本地预览覆写开关 */
  WUWA_SIMULATE_BROKEN_CDN: '__WUWA_SIMULATE_BROKEN_CDN__',
  WUWA_ASSET_BASE_OVERRIDE: '__WUWA_ASSET_BASE_OVERRIDE__',

  /** 本地测试模式标识与内置开场数据包（仅 Dev 测试卡注入，卸载时清理防串卡） */
  WUWA_LOCAL_DEV_MODE: '__WUWA_LOCAL_DEV_MODE__',
  WUWA_LOCAL_OPENING: '__WUWA_LOCAL_OPENING__',
});

export const ALLOWED_GLOBAL_KEY_SET = new Set(Object.values(ALLOWED_GLOBAL_KEYS));

/**
 * `__WUWA_V2_RUNTIME__` 内禁止被 `mountSingletonRuntime` 覆写/当作普通实例挂载的跨重载持久状态桶键名
 */
export const RESERVED_RUNTIME_BUCKETS = Object.freeze([
  'terminalStoreKit',
  'terminalSharedState',
  '__syncHubLock',
]);

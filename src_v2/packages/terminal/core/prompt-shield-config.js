/**
 * @file prompt-shield-config.js
 * @description 终端加强破限子开关默认配置、归一化与有效开关快照计算
 */

export const DEFAULT_JB_ENHANCE_OPTIONS = Object.freeze({
  random_comment: true,
  keyword_split: true,
  whitespace_jitter: true,
  sampling_jitter: true,
  keyword_replace: true,
});

export const JB_ENHANCE_OPTION_KEYS = Object.freeze(Object.keys(DEFAULT_JB_ENHANCE_OPTIONS));

/** 归一化加强破限 5 项子开关（缺失对象或非布尔子项一律默认 true） */
export function normalizeJbEnhanceOptions(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const key of JB_ENHANCE_OPTION_KEYS) {
    out[key] = typeof src[key] === 'boolean' ? src[key] : true;
  }
  return out;
}

/** 构造全部关闭的有效开关快照（用于总开关关闭时统一阻断处理） */
export function createAllDisabledJbFlags() {
  return {
    masterEnabled: false,
    random_comment: false,
    keyword_split: false,
    whitespace_jitter: false,
    sampling_jitter: false,
    keyword_replace: false,
    anyEnabled: false,
  };
}

/**
 * 基于全局配置与调用侧覆写计算本轮请求的有效破限开关快照
 * @param {Record<string, any>|null|undefined} globalConfig
 * @param {{ enabled?: boolean, flags?: Partial<typeof DEFAULT_JB_ENHANCE_OPTIONS> }} [options]
 */
export function resolveEffectiveJbShieldFlags(globalConfig, options = {}) {
  const cfg = globalConfig && typeof globalConfig === 'object' ? globalConfig : {};
  const masterEnabled = typeof options.enabled === 'boolean'
    ? options.enabled
    : cfg.jb_enhance !== false;

  if (!masterEnabled) {
    return createAllDisabledJbFlags();
  }

  const normalized = normalizeJbEnhanceOptions(cfg.jb_enhance_options);
  const overrideFlags = options.flags && typeof options.flags === 'object' ? options.flags : null;
  const resolved = {};
  let anyEnabled = false;
  for (const key of JB_ENHANCE_OPTION_KEYS) {
    const val = overrideFlags && typeof overrideFlags[key] === 'boolean'
      ? overrideFlags[key]
      : normalized[key];
    resolved[key] = val;
    if (val) anyEnabled = true;
  }

  return {
    masterEnabled: true,
    ...resolved,
    anyEnabled,
  };
}

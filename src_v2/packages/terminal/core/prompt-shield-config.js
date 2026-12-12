/**
 * @file prompt-shield-config.js
 * @description 终端加强破限子开关默认配置、归一化与有效开关快照计算
 */

export const DEFAULT_JB_ENHANCE_OPTIONS = Object.freeze({
  tool_call: false,
  random_perturb: true,
  keyword_replace: true,
});

export const JB_ENHANCE_OPTION_KEYS = Object.freeze(Object.keys(DEFAULT_JB_ENHANCE_OPTIONS));

/** 归一化加强破限 3 项子开关，并平滑迁移老存档中的旧子开关 */
export function normalizeJbEnhanceOptions(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};

  const toolCall = typeof src.tool_call === 'boolean' ? src.tool_call : false;

  let randomPerturb;
  if (typeof src.random_perturb === 'boolean') {
    randomPerturb = src.random_perturb;
  } else {
    const hasRc = typeof src.random_comment === 'boolean';
    const hasWj = typeof src.whitespace_jitter === 'boolean';
    if (hasRc && hasWj) randomPerturb = src.random_comment || src.whitespace_jitter;
    else if (hasRc) randomPerturb = src.random_comment;
    else if (hasWj) randomPerturb = src.whitespace_jitter;
    else randomPerturb = true;
  }

  let keywordReplace;
  const hasKr = typeof src.keyword_replace === 'boolean';
  const hasKs = typeof src.keyword_split === 'boolean';
  if (hasKr && hasKs) {
    keywordReplace = src.keyword_replace || src.keyword_split;
  } else if (hasKr) {
    keywordReplace = src.keyword_replace;
  } else if (hasKs) {
    keywordReplace = src.keyword_split;
  } else {
    keywordReplace = true;
  }

  return {
    tool_call: toolCall,
    random_perturb: randomPerturb,
    keyword_replace: keywordReplace,
  };
}

/** 构造全部关闭的有效开关快照（用于总开关关闭时统一阻断处理） */
export function createAllDisabledJbFlags() {
  return {
    masterEnabled: false,
    tool_call: false,
    random_perturb: false,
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

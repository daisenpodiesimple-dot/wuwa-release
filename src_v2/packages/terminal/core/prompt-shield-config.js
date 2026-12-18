/**
 * @file prompt-shield-config.js
 * @description 终端加强破限子开关默认配置、归一化与有效开关快照计算
 */

export const TOOL_CALL_MODES = Object.freeze({
  OFF: 'off',
  LANGCHAO: 'langchao',
  MEOWSSIAH: 'meowssiah',
  TURING: 'turing',
});

/** 暂未取得小猫之神授权前关闭该渠道（保留全部底层逻辑；拿到授权后改为 true 即可一键恢复） */
export const DEFAULT_MEOWSSIAH_ENABLED = false;
let meowssiahToolModeEnabled = DEFAULT_MEOWSSIAH_ENABLED;

export const isMeowssiahToolModeEnabled = () => meowssiahToolModeEnabled;
export const setMeowssiahToolModeEnabled = (enabled) => {
  meowssiahToolModeEnabled = Boolean(enabled);
};

const VALID_ACTIVE_MODES = new Set([
  TOOL_CALL_MODES.LANGCHAO,
  TOOL_CALL_MODES.MEOWSSIAH,
  TOOL_CALL_MODES.TURING,
]);

function coerceEnabledToolCallMode(mode) {
  if (!meowssiahToolModeEnabled && mode === TOOL_CALL_MODES.MEOWSSIAH) {
    return TOOL_CALL_MODES.LANGCHAO;
  }
  return mode;
}

export const DEFAULT_JB_ENHANCE_OPTIONS = Object.freeze({
  tool_call: true,
  tool_call_mode: TOOL_CALL_MODES.LANGCHAO,
  random_perturb: true,
  keyword_replace: true,
});

export const JB_ENHANCE_OPTION_KEYS = Object.freeze(Object.keys(DEFAULT_JB_ENHANCE_OPTIONS));

/** 按当前模型名统一推导「工具调用方式 + 思维链模式」自动适配策略（唯一真源） */
export function detectModelAdaptProfile(modelName) {
  const raw = String(modelName || '').trim();
  const m = raw.toLowerCase();
  if (m.includes('gemini')) {
    if (/gemini[-_/\s]*4(?:\.\d+)?(?=$|[^0-9.])/i.test(m)) {
      return { family: 'gemini4', toolCallMode: TOOL_CALL_MODES.TURING, thinkingMode: 'gflash' };
    }
    if (/(?:2\.5|3\.0|3\.1)(?!\d)/.test(m) || /(?:^|[^0-9.])3(?:[^0-9.]|$)/.test(m)) {
      return { family: 'gemini_prefill', toolCallMode: TOOL_CALL_MODES.LANGCHAO, thinkingMode: 'gemini' };
    }
    return { family: 'gemini_noprefill', toolCallMode: TOOL_CALL_MODES.LANGCHAO, thinkingMode: 'gflash' };
  }
  if (m.includes('glm')) {
    return { family: 'glm', toolCallMode: TOOL_CALL_MODES.LANGCHAO, thinkingMode: 'glm' };
  }
  if (m.includes('deepseek')) {
    return { family: 'deepseek', toolCallMode: TOOL_CALL_MODES.LANGCHAO, thinkingMode: 'deepseek' };
  }
  return { family: m ? 'other' : 'unknown', toolCallMode: TOOL_CALL_MODES.LANGCHAO, thinkingMode: 'gflash' };
}

/** 推导「自动适配当前模型」开关：所有未显式关闭过该开关的新旧存档一律默认开启 */
export function resolveAutoAdaptModel(globalConfig) {
  const cfg = globalConfig && typeof globalConfig === 'object' ? globalConfig : {};
  return cfg.auto_adapt_model !== false;
}

/** 归一化工具调用模式（仅返回当前可用激活档位；未开启小猫之神时自动回落至 langchao） */
export function normalizeToolCallMode(rawMode, legacyOutputFlag) {
  if (typeof rawMode === 'string') {
    const key = rawMode.trim().toLowerCase();
    if (VALID_ACTIVE_MODES.has(key)) return coerceEnabledToolCallMode(key);
  }
  const fallback = legacyOutputFlag === true ? TOOL_CALL_MODES.MEOWSSIAH : TOOL_CALL_MODES.LANGCHAO;
  return coerceEnabledToolCallMode(fallback);
}

/** 归一化加强破限子开关，并平滑迁移老存档 */
export function normalizeJbEnhanceOptions(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};

  let toolCall;
  let toolCallMode;
  const rawModeKey = typeof src.tool_call_mode === 'string' ? src.tool_call_mode.trim().toLowerCase() : '';
  if (rawModeKey === TOOL_CALL_MODES.OFF) {
    toolCall = false;
    toolCallMode = TOOL_CALL_MODES.LANGCHAO;
  } else if (VALID_ACTIVE_MODES.has(rawModeKey)) {
    toolCall = typeof src.tool_call === 'boolean' ? src.tool_call : true;
    toolCallMode = coerceEnabledToolCallMode(rawModeKey);
  } else if (typeof src.tool_call_output === 'boolean') {
    toolCall = typeof src.tool_call === 'boolean' ? src.tool_call : true;
    toolCallMode = normalizeToolCallMode(undefined, src.tool_call_output);
  } else if (src.tool_call === true) {
    toolCall = true;
    toolCallMode = coerceEnabledToolCallMode(TOOL_CALL_MODES.MEOWSSIAH);
  } else {
    toolCall = true;
    toolCallMode = TOOL_CALL_MODES.LANGCHAO;
  }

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
    tool_call_mode: toolCallMode,
    random_perturb: randomPerturb,
    keyword_replace: keywordReplace,
  };
}

/** 构造全部关闭的有效开关快照（用于总开关关闭时统一阻断处理） */
export function createAllDisabledJbFlags() {
  return {
    masterEnabled: false,
    tool_call_mode: TOOL_CALL_MODES.OFF,
    tool_call: false,
    tool_call_output: false,
    is_turing_mode: false,
    uses_tool_output: false,
    random_perturb: false,
    keyword_replace: false,
    anyEnabled: false,
  };
}

/**
 * 基于全局配置与调用侧覆写计算本轮请求的有效破限开关快照
 * @param {Record<string, any>|null|undefined} globalConfig
 * @param {{ enabled?: boolean, flags?: Partial<typeof DEFAULT_JB_ENHANCE_OPTIONS> & { tool_call_output?: boolean } }} [options]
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
  const hasToolOverride = Boolean(
    overrideFlags && (
      typeof overrideFlags.tool_call === 'boolean'
      || typeof overrideFlags.tool_call_mode === 'string'
      || typeof overrideFlags.tool_call_output === 'boolean'
    )
  );
  const autoAdapt = !hasToolOverride && resolveAutoAdaptModel(cfg);

  let toolCall = overrideFlags && typeof overrideFlags.tool_call === 'boolean'
    ? overrideFlags.tool_call
    : normalized.tool_call;
  let activeMode = normalized.tool_call_mode;

  if (autoAdapt) {
    const autoMode = coerceEnabledToolCallMode(detectModelAdaptProfile(options.modelName).toolCallMode);
    if (autoMode === TOOL_CALL_MODES.OFF) {
      toolCall = false;
      activeMode = TOOL_CALL_MODES.LANGCHAO;
    } else {
      toolCall = true;
      activeMode = autoMode;
    }
  } else if (overrideFlags) {
    if (typeof overrideFlags.tool_call_mode === 'string') {
      const ovMode = overrideFlags.tool_call_mode.trim().toLowerCase();
      if (ovMode === TOOL_CALL_MODES.OFF) {
        toolCall = false;
        activeMode = TOOL_CALL_MODES.LANGCHAO;
      } else if (VALID_ACTIVE_MODES.has(ovMode)) {
        activeMode = coerceEnabledToolCallMode(ovMode);
      }
    } else if (typeof overrideFlags.tool_call_output === 'boolean') {
      activeMode = coerceEnabledToolCallMode(overrideFlags.tool_call_output ? TOOL_CALL_MODES.MEOWSSIAH : TOOL_CALL_MODES.LANGCHAO);
    }
  }

  activeMode = coerceEnabledToolCallMode(activeMode);

  const toolCallMode = toolCall ? activeMode : TOOL_CALL_MODES.OFF;
  const effectiveToolCall = toolCallMode !== TOOL_CALL_MODES.OFF;
  const toolCallOutput = toolCallMode === TOOL_CALL_MODES.MEOWSSIAH;
  const isTuringMode = toolCallMode === TOOL_CALL_MODES.TURING;
  const usesToolOutput = toolCallOutput || isTuringMode;
  const randomPerturb = overrideFlags && typeof overrideFlags.random_perturb === 'boolean'
    ? overrideFlags.random_perturb
    : normalized.random_perturb;
  const keywordReplace = overrideFlags && typeof overrideFlags.keyword_replace === 'boolean'
    ? overrideFlags.keyword_replace
    : normalized.keyword_replace;
  const anyEnabled = Boolean(effectiveToolCall || randomPerturb || keywordReplace);

  return {
    masterEnabled: true,
    tool_call_mode: toolCallMode,
    tool_call: effectiveToolCall,
    tool_call_output: toolCallOutput,
    is_turing_mode: isTuringMode,
    uses_tool_output: usesToolOutput,
    random_perturb: randomPerturb,
    keyword_replace: keywordReplace,
    anyEnabled,
  };
}

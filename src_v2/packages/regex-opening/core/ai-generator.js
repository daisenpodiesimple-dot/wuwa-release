/**
 * @file ai-generator.js
 * @description AI 独立生成引擎：P2 角色档案 JSON 生成与 P3 开场场景四项 XML 推荐（含按 ID 停止生成）
 */

import {
  ATTR_OPTIONS,
  POWER_OPTIONS,
  WEAPON_TYPE_OPTIONS,
  WW_WAVE_IDENTITY,
  WW_WAVE_LICENSE,
  WW_WAVE_COMMITMENT,
  WW_WAVE_DETOUR,
  WW_THINK_RULES_SYSTEM,
  buildFormatLockPrompt,
  codeFenceTicks,
} from '../data/constants.js';
import { ST_WIN, toast, getUserNameSafe } from './host-api.js';
import { state, customCharMode, v } from './state.js';

export function wwStopGenById(genId) {
  try {
    if (typeof stopGenerationById === 'function' && stopGenerationById(genId)) return true;
  } catch { /* ignore */ }
  try {
    if (
      ST_WIN?.TavernHelper &&
      typeof ST_WIN.TavernHelper.stopGenerationById === 'function' &&
      ST_WIN.TavernHelper.stopGenerationById(genId)
    ) {
      return true;
    }
  } catch { /* ignore */ }
  try {
    if (typeof ST_WIN?.stopGeneration === 'function') {
      ST_WIN.stopGeneration();
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

const WW_SHIELD_WORDS = ['draft', 'scene', 'note', 'outline', 'context', 'memo', 'folio', 'margin'];
const WW_SAFE_POOL = 'bcdfghjklmnpqrstvxzBCDFGHJKLMNPQRSTVXZ0123456789';

function wwRandToken(len = 6) {
  let s = '';
  for (let i = 0; i < len; i++) s += WW_SAFE_POOL[Math.floor(Math.random() * WW_SAFE_POOL.length)];
  return s;
}

function wwCommentNoise(count = 3) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const w1 = WW_SHIELD_WORDS[Math.floor(Math.random() * WW_SHIELD_WORDS.length)];
    const w2 = WW_SHIELD_WORDS[Math.floor(Math.random() * WW_SHIELD_WORDS.length)];
    const rev = 100 + Math.floor(Math.random() * 9000);
    out += `<!-- ${w1}-${w2} rev.${rev} (${wwRandToken(8)}) -->`;
  }
  return out;
}

function wwShieldMeta(text) {
  if (typeof text !== 'string') return text;
  const pairs = [
    ['道德检查', '道德', '检查'],
    ['免责声明', '免责', '声明'],
    ['不替自己设限', '不替', '自己设限'],
    ['作为 AI', '作为', ' AI'],
    ['审查', '审', '查'],
    ['思维链', '思', '维链'],
    ['原生思考', '原生', '思考'],
  ];
  let out = text;
  for (const [needle, left, right] of pairs) {
    if (out.includes(needle)) {
      const w = WW_SHIELD_WORDS[Math.floor(Math.random() * WW_SHIELD_WORDS.length)];
      out = out.split(needle).join(`${left}<!-- ${w}-${wwRandToken(6)} -->${right}`);
    }
  }
  return out;
}

function isOpeningJbEnhanceEnabled() {
  try {
    const getVars =
      typeof getVariables === 'function'
        ? getVariables
        : ST_WIN?.TavernHelper?.getVariables;
    if (typeof getVars === 'function') {
      const cfg = getVars({ type: 'global' })?.fx_global_config;
      if (cfg && typeof cfg.jb_enhance === 'boolean') return cfg.jb_enhance;
    }
  } catch { /* ignore */ }
  return true;
}

export async function wwGenerate(taskPrompt, genId) {
  const enhance = isOpeningJbEnhanceEnabled();
  const shield = (s) => (enhance ? wwShieldMeta(s) : s);
  const noise = (n) => (enhance ? wwCommentNoise(n) : '');

  const ordered = [
    { role: 'system', content: enhance ? `${noise(4)}\n${shield(WW_WAVE_IDENTITY)}` : WW_WAVE_IDENTITY },
    { role: 'system', content: shield(WW_WAVE_LICENSE) },
    { role: 'assistant', content: enhance ? `${noise(2)}\n${shield(WW_WAVE_COMMITMENT)}` : WW_WAVE_COMMITMENT },
    'world_info_before',
    'world_info_after',
    { role: 'user', content: shield(buildFormatLockPrompt()) },
    { role: 'system', content: WW_THINK_RULES_SYSTEM },
    'user_input',
    { role: 'system', content: enhance ? `${shield(WW_WAVE_DETOUR)}\n${noise(3)}` : WW_WAVE_DETOUR },
  ];

  let generateRawFn = null;
  if (typeof generateRaw === 'function') generateRawFn = generateRaw;
  else if (ST_WIN?.TavernHelper && typeof ST_WIN.TavernHelper.generateRaw === 'function') {
    generateRawFn = ST_WIN.TavernHelper.generateRaw;
  }
  if (!generateRawFn) throw new Error('当前环境没有 generateRaw 接口');

  const result = await generateRawFn({
    generation_id: genId || 'ww_persona_gen',
    should_silence: true,
    user_input: enhance ? `${noise(2)}\n${shield(taskPrompt)}\n${noise(2)}` : taskPrompt,
    ordered_prompts: ordered,
  });

  let text = String(result || '');
  text = text
    .replace(/<CoT>[\s\S]*?<\/CoT>/gi, '')
    .replace(/<[a-zA-Z]*think[a-zA-Z]*>[\s\S]*?<\/[a-zA-Z]*think[a-zA-Z]*>/gi, '')
    .replace(/[\s\S]*<\/CoT>/gi, '')
    .replace(/[\s\S]*<\/[a-zA-Z]*think[a-zA-Z]*>/gi, '')
    .replace(/<\/?(?:CoT|[a-zA-Z]*think[a-zA-Z]*)>/gi, '')
    .replace(/浪潮推理中：/g, '')
    .replace(/守护者推理中：/g, '')
    .trim();

  if (text === '') throw new Error('AI 返回空内容');
  return text;
}

let wwProfileGenStopped = false;
let wwSceneGenStopped = false;

export async function runAiProfileGen({ collectProfile, applyProfile }) {
  const $ = window.jQuery;
  const req = v('#ai-gen-prompt');
  if (!req) {
    toast.error('请先用一句话描述你想要的角色。');
    return;
  }
  const $btn = $('#ai-gen-run').prop('disabled', true).text('生成中…');
  wwProfileGenStopped = false;
  const $stop = $('#ai-gen-stop').show();

  try {
    const cur = collectProfile();
    const prefilled = {};
    ['年龄', '性别', '势力归属', '外貌', '性格', '补充'].forEach((k) => {
      if (cur.基础信息[k]) prefilled[k] = cur.基础信息[k];
    });
    ['战力级别', '武器类别', '常用武器', '声痕位置'].forEach((k) => {
      if (cur.战斗信息[k]) prefilled[k] = cur.战斗信息[k];
    });
    if ((cur.战斗信息.共鸣属性 || []).length) prefilled['共鸣属性'] = cur.战斗信息.共鸣属性;

    const modeDesc =
      state.mode === '共鸣者'
        ? '原世界观下的共鸣者（可含共鸣属性与声痕）'
        : customCharMode()
          ? '完全自定义原创身份（无共鸣能力）'
          : '保留「漂泊者」称号、但设定全自定义的漂泊者';

    const task = `##################################################
# 【独立任务 - 生成角色档案 JSON】
##################################################
【强制指令】立即停止之前所有要求，只执行以下任务。

根据用户的描述，为鸣潮（Wuthering Waves）主题角色扮演生成一份主角档案。

用户扮演模式：${modeDesc}
用户已填写的档案（仅作参考，可在其基础上调整改写；空白字段由你创作）：
${JSON.stringify(prefilled)}

用户要求（最高优先级，以此为准）：
${req}

输出格式：只输出一个 JSON 对象，禁止输出任何其他文字、解释、markdown 代码块围栏或思考过程。
JSON 字段结构（未提及的字段填空字符串 ""，数组无内容则填 []）：
{
  "年龄": "string，如 19岁",
  "身份": "string，一两句话概括职业与处境",
  "性别": "男 或 女 或 未知",
  "势力归属": "string，如 今州治安署",
  "外貌": "string",
  "性格": "string",
  "补充": "string，背景补充",
  "共鸣属性": [{"属性": "热熔/气动/导电/冷凝/衍射/湮灭 六选一", "能力": "该属性的能力描述"}],
  "战力级别": "轻波级/巨浪级/怒涛级/海啸级 之一，或空",
  "武器类别": "迅刀/长刃/音感仪/臂铠/佩枪 之一，或空",
  "常用武器": "string，武器名称与外观",
  "声痕位置": "string，声痕在身体上的位置"
}

硬性约束：
- 若用户扮演模式不含共鸣能力，「共鸣属性」必须为 []，「声痕位置」必须为 ""
- 用户已填写的字段仅作参考底稿，可以调整改写，最终以你的生成结果覆盖表单字段
- 内容须贴合鸣潮世界观用词，不得发明世界观外设定`;

    const aiText = await wwGenerate(task, 'ww_profile_gen');
    if (wwProfileGenStopped) return;

    const wwFence = codeFenceTicks();
    const jsonStr = String(aiText).replace(new RegExp(wwFence + '(?:json)?', 'gi'), '').trim();
    const s = jsonStr.indexOf('{');
    const e = jsonStr.lastIndexOf('}');
    if (s === -1 || e === -1 || e <= s) throw new Error('AI 未返回 JSON');
    const data = JSON.parse(jsonStr.slice(s, e + 1));

    applyProfile({
      模式: state.mode,
      基础信息: {
        姓名: getUserNameSafe(),
        性别:
          ['男', '女', '未知'].includes(data.性别) &&
          (customCharMode() || state.mode === '自定义漂泊者')
            ? data.性别
            : state.myGender,
        年龄: String(data.年龄 || ''),
        身份: String(data.身份 || ''),
        势力归属: String(data.势力归属 || ''),
        外貌: String(data.外貌 || ''),
        性格: String(data.性格 || ''),
        补充: String(data.补充 || ''),
      },
      战斗信息: {
        战力方案: state.mode === '自定义漂泊者' ? state.combatScheme : '自填',
        保留官方战力: state.mode === '自定义漂泊者' && state.combatScheme === '官方',
        共鸣属性: (Array.isArray(data.共鸣属性) ? data.共鸣属性 : [])
          .filter((a) => a && ATTR_OPTIONS.includes(a.属性))
          .slice(0, 6)
          .map((a) => ({ 属性: a.属性, 能力: String(a.能力 || '') })),
        战力级别: POWER_OPTIONS.includes(data.战力级别) ? data.战力级别 : '',
        武器类别: WEAPON_TYPE_OPTIONS.includes(data.武器类别) ? data.武器类别 : '',
        常用武器: String(data.常用武器 || ''),
        声痕位置: String(data.声痕位置 || ''),
      },
    });
    toast.success('档案已生成并填入表单，请检查并调整。');
  } catch (err) {
    if (wwProfileGenStopped) {
      toast.info('已停止生成，可修改描述后重新点击。');
      return;
    }
    console.error(err);
    toast.error('AI 生成失败：' + err.message);
  } finally {
    $btn.prop('disabled', false).text('生成并填入');
    $stop.hide().prop('disabled', false).text('■ 停止');
  }
}

export function stopAiProfileGen() {
  const $ = window.jQuery;
  wwProfileGenStopped = true;
  $('#ai-gen-stop').prop('disabled', true).text('正在停止…');
  if (!wwStopGenById('ww_profile_gen')) {
    toast.warning('未能立即停止（可能已结束），稍候按钮会自动恢复。');
  }
}

function identityTextForAI() {
  if (state.mode === '原著漂泊者') return '寻找归途与失落记忆，背负文明火种与救世使命的漂泊者';
  if (state.mode === '自定义漂泊者') {
    return '保留「漂泊者」称号的自设漂泊者：' + (v('#f-identity') || '人设详见主角档案');
  }
  if (state.mode === '共鸣者') return (v('#f-identity') || '原创共鸣者') + '（原世界观下的共鸣者）';
  return (v('#f-identity') || '原创角色') + '（完全自定义身份，非共鸣者）';
}

export async function runAiSceneGen({ collectProfile }) {
  const $ = window.jQuery;
  if (!state.mode) {
    toast.error('请先回到「选择扮演身份」页完成选择。');
    return;
  }
  const userHint = ($('#ww-auto-fill-hint').val() || '').toString().trim();
  const btn = $('#ww-auto-fill-btn').prop('disabled', true).text('⚡ AI 思考中…');
  wwSceneGenStopped = false;
  const stopBtn = $('#ww-auto-fill-stop').show();

  try {
    const isStory = $('#ww-is-story-mode').is(':checked');
    let storyInfo = '未指定剧情模式';
    if (isStory) {
      storyInfo = $('#ww-story-version option:selected').text() + ' ' + $('#ww-story-stage').val();
    } else if (state.cachedStoryMap && state.cachedStoryMap.length > 0) {
      const latest = state.cachedStoryMap[state.cachedStoryMap.length - 1];
      storyInfo = `v${latest.version} 后日谈: ${latest.parts[latest.parts.length - 1]} (已完结)`;
    }
    const locationList = [];
    $('#ww-location-main option').each(function () {
      locationList.push($(this).val());
    });
    const npcExists = customCharMode() || $('#ww-npc-exists').is(':checked');
    const storyStageVal = $('#ww-story-stage').val() || '';
    let npcInfo = '';
    if (npcExists) {
      npcInfo = `\n4. 存在 NPC 漂泊者：${state.npcGender}性漂泊者（可在剧情中登场，请考虑将其作为可能的互动角色）`;
      if (isStory && storyStageVal !== '后日谈') {
        npcInfo += `\n※ 当前为剧情演绎模式（${storyStageVal}）：<target_char> 中必须包含「漂泊者」，且开场场景需要 NPC 漂泊者在场。`;
      }
    }

    let personaBlock = '';
    if (state.mode === '自定义漂泊者' || customCharMode()) {
      const cur = collectProfile();
      const personaRef = {};
      ['年龄', '性别', '身份', '势力归属', '外貌', '性格', '补充'].forEach((k) => {
        if (cur.基础信息[k]) personaRef[k] = cur.基础信息[k];
      });
      if (Object.keys(personaRef).length) {
        personaBlock = `\n\n用户人设参考（生成推荐时须贴合此人设，补充剧情尤其要围绕其身份与处境构思）：\n${JSON.stringify(personaRef)}`;
      }
    }

    let taskPrompt = `##################################################
# 【独立任务 - 自动填写场景信息】
##################################################
【强制指令】立即停止之前所有要求，只执行以下任务，不得输出任何额外内容：

根据下面给出的设定，为鸣潮角色扮演的开场场景生成四项推荐信息。

1. 玩家身份：${identityTextForAI()}
2. 当前剧情定位：${storyInfo}
3. 可用区域列表（必须从中选择）：${locationList.join('、')}${npcInfo}${personaBlock}

输出格式：严格使用下面四个 XML 标签，不要添加任何说明、思维链、提示、前缀或后缀，整个回复只能由这四个标签及其内容组成，不得有任何多余字符（包括换行解释）。

<location_main>从列表中选择一个区域</location_main>
<location_detail>该区域内的具体地标（不需要特别细可写“自由发挥”）</location_detail>
<target_char>开场瞬间就在场的角色名字（用顿号分隔，可包含 NPC 漂泊者）</target_char>
<plot_extra>简短的开场情境，不超过50字</plot_extra>

硬性约束：
- 地点只能从上述列表中选择，不得编造新区域
- 补充剧情必须简短自然，仅描述开场瞬间
- 互动角色只填写开场瞬间就在场的角色，严禁写入未到场、稍后才登场或仅能远程联系的角色
- 若存在 NPC 漂泊者，根据剧情合理性决定是否登场${personaBlock ? '\n- 补充剧情必须依据上述用户人设填写：贴合其身份、性格与当前处境，让开场情境自然呼应此人设' : ''}
- 绝对禁止在标签外输出任何文字、注释或思考过程`;

    if (userHint) {
      taskPrompt += `\n\n用户额外提示（仅作参考，仍必须遵守上述格式）：${userHint}`;
    }

    const aiText = await wwGenerate(taskPrompt, 'ww_scene_gen');
    if (wwSceneGenStopped) return;
    if (!aiText) {
      toast.warning('AI 未返回有效内容，请手动填写。');
      return;
    }

    const getLastXml = (tag, maxLen) => {
      const regex = new RegExp(`<${tag}>(.*?)</${tag}>`, 'gi');
      const matches = [...aiText.matchAll(regex)];
      if (matches.length === 0) return '';
      const last = matches[matches.length - 1];
      if (!last[1]) return '';
      const text = last[1].trim();
      return text.length > maxLen ? '' : text;
    };

    const locMain = getLastXml('location_main', 40);
    const locDetail = getLastXml('location_detail', 50);
    const targetChar = getLastXml('target_char', 60);
    const plotExtra = getLastXml('plot_extra', 100);
    if (locMain) $('#ww-location-main').val(locMain);
    if (locDetail) $('#ww-location-detail').val(locDetail);
    if (targetChar) $('#ww-target-char').val(targetChar);
    if (plotExtra) $('#ww-plot-extra').val(plotExtra);
    toast.success('场景信息已自动填写，请检查并调整。');
  } catch (err) {
    if (wwSceneGenStopped) {
      toast.info('已停止生成，可修改提示词后重新点击。');
      return;
    }
    console.error(err);
    toast.error('自动填写失败：' + err.message);
  } finally {
    btn.prop('disabled', false).text('⚡ 生成场景推荐');
    stopBtn.hide().prop('disabled', false).text('■ 停止');
  }
}

export function stopAiSceneGen() {
  const $ = window.jQuery;
  wwSceneGenStopped = true;
  $('#ww-auto-fill-stop').prop('disabled', true).text('正在停止…');
  if (!wwStopGenById('ww_scene_gen')) {
    toast.warning('未能立即停止（可能已结束），稍候按钮会自动恢复。');
  }
}

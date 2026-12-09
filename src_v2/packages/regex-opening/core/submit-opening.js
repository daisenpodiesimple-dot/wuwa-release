/**
 * @file submit-opening.js
 * @description 开局提交落盘：写入聊天变量「主角档案」、0 楼 MVU 初始变量、[initvar]/[opening] 世界书条目与聊天框引导注入
 */

import { CHAT_PROTAGONIST_PROFILE_KEY } from '../../../shared/contracts/mvu-keys.js';
import { computeAutoCompletedCompanions } from '../../../shared/contracts/companion.js';
import { openXmlTag, closeXmlTag } from '../data/constants.js';
import {
  ST_WIN,
  toast,
  getVarFn,
  api_getVariables,
  api_updateVariablesWith,
  api_updateWorldbookWith,
  tryApplyStoryLogic,
  resolveUserName,
  getChatInput,
} from './host-api.js';
import {
  state,
  isRoverMode,
  customCharMode,
  formSkipped,
  resolveInitCredits,
  isAutoCompanionEnabled,
  v,
} from './state.js';
import {
  getActiveStoryMap,
  getActiveCompanionList,
  resolveLatestStoryVersion,
  injectCompanionFieldsIntoYaml,
} from './companion-init.js';

function safeReplace(yamlString, key, newValue) {
  const endAnchor = [36].map((c) => String.fromCharCode(c)).join('');
  const regex = new RegExp('(^\\s*' + key + '\\s*:)(.*)' + endAnchor, 'm');
  if (!regex.test(yamlString)) return yamlString;
  return yamlString.replace(regex, (_, prefixGroup) => prefixGroup + ' ' + newValue);
}

async function forceUpdateFloorZero(config, storyLocTitle, profile = null) {
  const MvuObj = ST_WIN.Mvu || globalThis.Mvu;
  const TH = ST_WIN.TavernHelper || globalThis.TavernHelper;
  if (!MvuObj && !TH) {
    toast.warning('未检测到 Mvu 框架');
    return;
  }

  let targetData = {};
  const useMvu = Boolean(MvuObj);
  try {
    if (useMvu) {
      const mData = await MvuObj.getMvuData({ type: 'message', message_id: 0 });
      targetData = mData.stat_data || {};
    } else {
      const vars = await TH.getVariables({ type: 'message', message_id: 0 });
      targetData = vars.stat_data || {};
    }
  } catch (e) {
    console.warn('0楼读取失败', e);
  }

  targetData._storyState = targetData._storyState || {};
  targetData._storyState.majorVerIdx = config.majorVerIdx;
  targetData._storyState.partIdx = config.partIdx;
  targetData._storyState.isPostScript = config.isPostScript;
  targetData._storyState._anchorVer = config.anchorVerStr;
  targetData._storyState._schemaVer = 4;
  targetData._storyState._companionAutoUnlock = Boolean(config.autoUnlockCompanion);
  targetData._storyState._companionMigrated = true;
  targetData._storyState._sideQuestMigrated = true;
  targetData._storyState.activeCompanion = null;
  targetData.指令 = {
    推进剧情: null,
    跳转版本: null,
    修改后日谈模式为: null,
    重置高潮计数_角色名: null,
  };

  targetData.世界 = targetData.世界 || {};
  if (!targetData.世界.当前时间) targetData.世界.当前时间 = '新历624年 1月1日 周一 00:00';
  if (!targetData.世界.天气) targetData.世界.天气 = '晴朗';
  if (!targetData.世界.环境状态) targetData.世界.环境状态 = '平静';
  targetData.世界.NPC漂泊者 = {
    是否存在: config.npcExists,
    性别: config.npcExists ? config.npcGender : (targetData.世界.NPC漂泊者?.性别 || '女'),
  };

  const B = profile?.基础信息 || {};
  const C = profile?.战斗信息 || {};
  const player = targetData.玩家 || {};
  player.是否是漂泊者 = config.isRover;
  player.性别 = config.myGender;
  player.身份与额外设定 = config.identityRaw || config.identity;
  if (B.年龄) player.年龄 = B.年龄;
  if (B.势力归属) player.势力归属 = B.势力归属;
  if (B.外貌) player.外貌 = B.外貌;
  if (B.性格) player.性格 = B.性格;
  if (C.声痕位置) player.声痕位置 = C.声痕位置;
  if (C.战力级别) player.战力级别 = C.战力级别;
  const weaponStr = [C.武器类别, C.常用武器].filter(Boolean).join(' · ');
  if (weaponStr) player.常用武器 = weaponStr;
  const attrs = Array.isArray(C.共鸣属性) ? C.共鸣属性.filter((a) => a && a.属性) : [];
  if (attrs.length > 0) {
    const abMap = {};
    attrs.forEach((a, idx) => {
      const key = attrs.length > 1 ? `${a.属性}${idx + 1}` : a.属性;
      abMap[key] = `属性[${a.属性}] | 共鸣能力 | ${a.能力 || '待补充'} | 熟练`;
    });
    player.共鸣能力 = abMap;
  } else if (config.isRover && (!player.共鸣能力 || Object.keys(player.共鸣能力).length === 0)) {
    const verNum = parseFloat(String(config.anchorVerStr || '3.0')) || 3.0;
    const roverAb = {
      衍射: '属性[衍射] | 时序权能 | 操控金色光芒，时序控制、范围时停与光能聚爆 | 熟练',
    };
    if (verNum > 1.0 || (verNum === 1.0 && config.isPostScript)) {
      roverAb.湮灭 = '属性[湮灭] | 暗影解放 | 幻化黑单翼高速机动，武器化作黑紫色巨镰释放毁灭性斩击 | 熟练';
    }
    if (verNum >= 2.2) {
      roverAb.气动 = '属性[气动] | 分离权能 | 左眼化风瞳，御风飞行、风刃斩击与风能疗愈 | 熟练';
    }
    if (verNum >= 3.5) {
      roverAb.导电 = '属性[导电] | 宿镜机关 | 借岁主信物宿镜于左臂具象紫雷模块化机关，近战圆盘雷爆与长剑、远程光束弓弩 | 熟练';
    }
    player.共鸣能力 = roverAb;
  } else if (!player.共鸣能力) {
    player.共鸣能力 = {};
  }
  if (config.isRover) {
    if (!player.声痕位置) player.声痕位置 = '右手手背延伸至手腕处，竖直分布';
    if (!player.战力级别) player.战力级别 = '海啸级·上位';
    if (!player.常用武器) {
      const verNum = parseFloat(String(config.anchorVerStr || '3.0')) || 3.0;
      player.常用武器 = verNum >= 2.2 ? '迅刀 · 血誓盟约（珍藏千古洑流）' : '迅刀 · 千古洑流';
    }
  }
  if (!player.身体状态) player.身体状态 = '健康';
  if (!player.物品栏) player.物品栏 = {};
  player.贝币 = config.initCredits;
  if (!player.债务 || typeof player.债务 !== 'object') player.债务 = {};
  if (!Array.isArray(player._贝币账本)) player._贝币账本 = [];
  if (!player.信物 || typeof player.信物 !== 'object') player.信物 = {};
  if (!player.资产 || typeof player.资产 !== 'object') player.资产 = {};
  if (!player.性爱状态) {
    player.性爱状态 = { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 };
  }
  targetData.玩家 = player;
  if (!targetData.角色) targetData.角色 = {};

  targetData.剧情 = targetData.剧情 || {};
  targetData.剧情.剧情显示 = storyLocTitle;
  targetData.剧情.是否为后日谈 = Boolean(config.isPostScript);
  targetData.剧情.已完成支线 = config.autoUnlockCompanion
    ? { ...(config.completedCompanions || {}) }
    : {};
  targetData.剧情.当前支线 = null;
  delete targetData.剧情.已完成伴星;
  delete targetData.剧情.当前伴星;
  if (!targetData.剧情.战斗状态) targetData.剧情.战斗状态 = '非战斗';
  if (!targetData.剧情.主线进度) targetData.剧情.主线进度 = {};
  if (!targetData.剧情.事件) targetData.剧情.事件 = {};
  if (!targetData.剧情.分歧) targetData.剧情.分歧 = {};
  if (!targetData.剧情.约定) targetData.剧情.约定 = {};
  if (!Array.isArray(targetData.剧情.剧情触发器)) targetData.剧情.剧情触发器 = [];
  if (!Array.isArray(targetData.剧情.伏笔)) targetData.剧情.伏笔 = [];

  targetData = tryApplyStoryLogic(targetData);
  try {
    if (useMvu) {
      await MvuObj.replaceMvuData({ stat_data: targetData }, { type: 'message', message_id: 0 });
    } else {
      await TH.updateVariablesWith(
        (vars) => {
          vars.stat_data = targetData;
          return vars;
        },
        { type: 'message', message_id: 0 }
      );
    }
  } catch (e) {
    toast.error('数据写入失败: ' + e.message);
  }
}

async function saveProfileToChatVar(profile) {
  const getVars = api_getVariables();
  const rv = getVarFn('replaceVariables');
  if (getVars && rv) {
    const vars = (await getVars({ type: 'chat' })) || {};
    vars[CHAT_PROTAGONIST_PROFILE_KEY] = profile;
    await rv(vars, { type: 'chat' });
    return true;
  }
  const updateWith = api_updateVariablesWith();
  if (updateWith) {
    await updateWith(
      (vars) => {
        vars[CHAT_PROTAGONIST_PROFILE_KEY] = profile;
        return vars;
      },
      { type: 'chat' }
    );
    return true;
  }
  return false;
}

export async function submitOpening(event, { collectProfile, goToPage, onStopMusic }) {
  const $ = window.jQuery;
  event?.preventDefault?.();
  onStopMusic?.();
  const $btn = $('#ww-start-btn').prop('disabled', true).text('正在写入开局数据…');

  try {
    const charTarget = v('#ww-target-char').replace(/[\r\n]+/g, ' ');
    if (!charTarget) {
      toast.error('❌ 初始化失败：必须填写「开局见到的角色」！', { escapeHtml: false });
      goToPage(3);
      $('#ww-target-char').focus().css('border-bottom-color', '#fc8181');
      return;
    }
    if (!state.mode) {
      toast.error('请先完成身份选择。');
      goToPage(1);
      return;
    }

    const finalName = await resolveUserName();
    if (finalName) $('#f-name').val(finalName);

    const profile = collectProfile();
    const staticProfile = {
      模式: profile?.模式 || state.mode,
      战力方案:
        state.mode === '自定义漂泊者'
          ? state.combatScheme
          : state.mode === '共鸣者'
            ? '自填'
            : '无',
      静态补充设定: String(profile?.基础信息?.补充 || '').trim(),
    };
    const saved = await saveProfileToChatVar(staticProfile);
    if (!saved) toast.warning('未能写入聊天变量（主角档案），静态档案条目将保持为空。');

    const anchorText = formSkipped() ? '' : v('#f-identity');
    const finalIdentity =
      state.mode === '原著漂泊者'
        ? '寻找归途与失落记忆，且背负着文明火种与救世使命的漂泊者。'
        : anchorText;

    const isStory = $('#ww-is-story-mode').is(':checked');
    const autoUnlockCompanion = isAutoCompanionEnabled();
    const activeStoryMap = getActiveStoryMap();
    let majorVerIdx = 11;
    let partIdx = 3;
    let isPostScript = true;
    let storyLocTitle = 'v3.0 Part 4 后日谈模式';
    let storyStageStr = '后日谈';
    let uiStoryVer = '';

    if (!isStory && activeStoryMap.length > 0) {
      const latestVer = activeStoryMap[activeStoryMap.length - 1];
      majorVerIdx = activeStoryMap.length - 1;
      partIdx = latestVer.parts.length - 1;
      isPostScript = true;
      const cleanTitle = String(latestVer.parts[partIdx] || '').replace(/\s*[（(](上|中|下)[）)]/g, '');
      storyLocTitle = `v${latestVer.version} 后日谈: ${cleanTitle} (已完结)`;
    }
    if (isStory) {
      uiStoryVer = String($('#ww-story-version').val() || '');
      const indices = uiStoryVer.split(',');
      if (indices.length === 2) {
        majorVerIdx = parseInt(indices[0], 10);
        partIdx = parseInt(indices[1], 10);
      }
      storyStageStr = String($('#ww-story-stage').val() || '后日谈');
      isPostScript = storyStageStr === '后日谈';
      storyLocTitle = $('#ww-story-version option:selected').text();
    }

    const targetVerObj = activeStoryMap[majorVerIdx] || null;
    const anchorVerStr = targetVerObj
      ? targetVerObj.version
      : resolveLatestStoryVersion(activeStoryMap);
    const completedCompanions = autoUnlockCompanion
      ? computeAutoCompletedCompanions(anchorVerStr, getActiveCompanionList())
      : {};
    const npcExists = customCharMode() || $('#ww-npc-exists').is(':checked');

    const config = {
      majorVerIdx,
      partIdx,
      isPostScript,
      anchorVerStr,
      autoUnlockCompanion,
      completedCompanions,
      isRover: isRoverMode(),
      myGender: state.myGender,
      identityRaw: finalIdentity,
      identity: finalIdentity.replace(/"/g, '\\"'),
      npcExists,
      npcGender: state.npcGender,
      initCredits: resolveInitCredits(),
    };
    const locMain = v('#ww-location-main');
    const locDetail = v('#ww-location-detail').replace(/[\r\n]+/g, ' ');
    const plotExtra = v('#ww-plot-extra').replace(/[\r\n]+/g, ' ');

    await forceUpdateFloorZero(config, storyLocTitle, profile);

    const updateWb = api_updateWorldbookWith();
    try {
      await updateWb(
        state.targetBookName,
        (entries) =>
          entries.map((entry) => {
            if (entry.uid === state.initEntryUid) {
              let c = entry.content || '';
              c = safeReplace(c, 'majorVerIdx', config.majorVerIdx);
              c = safeReplace(c, 'partIdx', config.partIdx);
              c = safeReplace(c, 'isPostScript', config.isPostScript);
              c = safeReplace(c, '_anchorVer', `"${config.anchorVerStr}"`);
              c = injectCompanionFieldsIntoYaml(c, {
                completedMap: config.completedCompanions,
                autoUnlock: config.autoUnlockCompanion,
              });
              const blocks = c.split('\n玩家:');
              if (blocks.length > 0) {
                const npcSplit = blocks[0].split('NPC漂泊者:');
                if (npcSplit.length > 1) {
                  npcSplit[1] = safeReplace(npcSplit[1], '是否存在', config.npcExists);
                  npcSplit[1] = safeReplace(npcSplit[1], '性别', `"${config.npcGender}"`);
                  blocks[0] = npcSplit.join('NPC漂泊者:');
                }
              }
              if (blocks.length > 1) {
                blocks[1] = safeReplace(blocks[1], '是否是漂泊者', config.isRover);
                blocks[1] = safeReplace(blocks[1], '性别', `"${config.myGender}"`);
                blocks[1] = safeReplace(blocks[1], '身份与额外设定', `"${config.identity}"`);
                blocks[1] = safeReplace(blocks[1], '贝币', config.initCredits);
              }
              return { ...entry, content: blocks.join('\n玩家:') };
            }
            if (state.openingEntryUid !== null && entry.uid === state.openingEntryUid) {
              const schemeStr =
                state.mode === '自定义漂泊者'
                  ? state.combatScheme
                  : state.mode === '共鸣者'
                    ? '自填'
                    : '无';
              const openingYaml = `UI_Mode: "${state.mode}"
UI_Profile_Start
${JSON.stringify(profile)}
UI_Profile_End
UI_CombatScheme: "${schemeStr}"
UI_PlayRover: ${isRoverMode()}
UI_MyGender: "${state.myGender}"
UI_NpcExist: ${npcExists}
UI_NpcGender: "${state.npcGender}"
UI_IsStoryMode: ${isStory}
UI_AutoUnlockCompanion: ${config.autoUnlockCompanion}
UI_StoryVer: "${uiStoryVer}"
UI_StoryStage: "${storyStageStr}"
UI_CustomIdentity: ""
所在区域: "${locMain}"
详细地点: "${locDetail.replace(/"/g, '\\"')}"
目标角色: "${charTarget.replace(/"/g, '\\"')}"
补充剧情: "${plotExtra.replace(/"/g, '\\"')}"`;
              return { ...entry, content: openingYaml };
            }
            return entry;
          }),
        { render: 'immediate' }
      );
    } catch (err) {
      toast.error('世界书写入异常: ' + err.message);
      return;
    }

    let identityLine = '';
    if (state.mode === '原著漂泊者') {
      identityLine =
        state.myGender + '性, 寻找归途与失落记忆，且背负着文明火种与救世使命的漂泊者。';
    } else if (state.mode === '自定义漂泊者') {
      identityLine = state.myGender + '性, ' + anchorText;
    } else if (state.mode === '共鸣者') {
      identityLine = state.myGender + '性, ' + anchorText + '。原世界观下的共鸣者。';
    } else {
      identityLine =
        state.myGender + '性, ' + anchorText + '。完全自定义的原创角色，无漂泊者身份。';
    }

    const locFinal = locDetail || '自由发挥';
    const plotFinal = plotExtra || '自由发挥';
    const npcLine = npcExists
      ? '6. NPC漂泊者：存在（' +
        state.npcGender +
        '性），' +
        (isRoverMode()
          ? '与主角互为命运共同体，共享「漂泊者」之名与主线命运。两人相遇时会对彼此的存在作何反应，请自行思考并自然呈现。'
          : '承担原著漂泊者的主线职责。') +
        '\n'
      : '';

    const finalPrompt =
      openXmlTag('status') +
      '\n[系统指令：生成开场剧情]\n' +
      '1. 剧情定位：' + storyLocTitle + ' (' + storyStageStr + ')\n' +
      '2. 地点：' + locMain + '-' + locFinal + '\n' +
      '3. 主角设定：' + identityLine + '\n' +
      '4. 初始情境：' + plotFinal + '\n' +
      '5. 互动角色：' + charTarget + '\n' +
      npcLine +
      '\n请根据上述设定，直接开始描写开场剧情。\n' +
      '请聚焦于环境描写、角色登场以及主角的感官体验。\n' +
      '如果前文没有特别要求，登场角色无论是谁，都应该穿着其默认装扮。\n' +
      '如果互动角色无法登场，请使用残响或留下消息等手段，制造无法登场的遗憾感。\n' +
      closeXmlTag('status');

    try {
      const inp = getChatInput();
      if (inp) {
        const cur = inp.value.trim();
        inp.value = cur ? cur + '\n' + finalPrompt : finalPrompt;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        toast.success('✅ 开局数据已就绪，情景引导已注入聊天框，请手动发送开始游戏！');
      } else {
        toast.warning('配置已保存，但未能定位到聊天输入框。');
      }
    } catch (err) {
      console.warn(err);
    }
  } catch (err) {
    console.error(err);
    toast.error('开局失败：' + err.message);
  } finally {
    $btn.prop('disabled', false).text('开启我的索拉里斯之旅');
  }
}

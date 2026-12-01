/**
 * @file submit-opening.js
 * @description 开局提交落盘：写入聊天变量「主角档案」、0 楼 MVU 初始变量、[initvar]/[opening] 世界书条目与聊天框引导注入
 */

import { CHAT_PROTAGONIST_PROFILE_KEY } from '../../../shared/contracts/mvu-keys.js';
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
import { state, isRoverMode, customCharMode, formSkipped, v } from './state.js';

function safeReplace(yamlString, key, newValue) {
  const endAnchor = [36].map((c) => String.fromCharCode(c)).join('');
  const regex = new RegExp('(^\\s*' + key + '\\s*:)(.*)' + endAnchor, 'm');
  if (!regex.test(yamlString)) return yamlString;
  return yamlString.replace(regex, (_, prefixGroup) => prefixGroup + ' ' + newValue);
}

async function forceUpdateFloorZero(config, storyLocTitle) {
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
  targetData.指令 = targetData.指令 || {};
  targetData.指令.推进剧情 = null;
  targetData.指令.跳转版本 = null;
  targetData.指令.修改后日谈模式为 = null;
  targetData.剧情显示 = storyLocTitle;
  targetData.是否为后日谈 = String(config.isPostScript);
  targetData.主角信息 = targetData.主角信息 || {};
  targetData.主角信息.是否是漂泊者 = config.isRover;
  targetData.主角信息.性别 = config.myGender;
  targetData.主角信息.身份与额外设定 = config.identity;
  targetData.NPC漂泊者 = targetData.NPC漂泊者 || {};
  targetData.NPC漂泊者.是否存在 = config.npcExists;
  if (config.npcExists) targetData.NPC漂泊者.性别 = config.npcGender;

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
    const saved = await saveProfileToChatVar(profile);
    if (!saved) toast.warning('未能写入聊天变量（主角档案），档案条目将保持为空。');

    const anchorText = formSkipped() ? '' : v('#f-identity');
    const finalIdentity =
      state.mode === '原著漂泊者'
        ? '寻找归途与失落记忆，且背负着文明火种与救世使命的漂泊者。'
        : anchorText;

    const isStory = $('#ww-is-story-mode').is(':checked');
    let majorVerIdx = 13;
    let partIdx = 3;
    let isPostScript = true;
    let storyLocTitle = 'v3.0 Part 4 后日谈模式';
    let storyStageStr = '后日谈';
    let uiStoryVer = '';

    if (!isStory && state.cachedStoryMap && state.cachedStoryMap.length > 0) {
      const latestVer = state.cachedStoryMap[state.cachedStoryMap.length - 1];
      majorVerIdx = state.cachedStoryMap.length - 1;
      partIdx = latestVer.parts.length - 1;
      isPostScript = true;
      const cleanTitle = latestVer.parts[partIdx].replace(/\s*[（(](上|中|下)[）)]/g, '');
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

    const targetVerObj = state.cachedStoryMap ? state.cachedStoryMap[majorVerIdx] : null;
    const anchorVerStr = targetVerObj
      ? targetVerObj.version
      : state.cachedStoryMap && state.cachedStoryMap.length > 0
        ? state.cachedStoryMap[state.cachedStoryMap.length - 1].version
        : '3.0';
    const npcExists = customCharMode() || $('#ww-npc-exists').is(':checked');

    const config = {
      majorVerIdx,
      partIdx,
      isPostScript,
      anchorVerStr,
      isRover: isRoverMode(),
      myGender: state.myGender,
      identity: finalIdentity.replace(/"/g, '\\"'),
      npcExists,
      npcGender: state.npcGender,
    };
    const locMain = v('#ww-location-main');
    const locDetail = v('#ww-location-detail').replace(/[\r\n]+/g, ' ');
    const plotExtra = v('#ww-plot-extra').replace(/[\r\n]+/g, ' ');

    await forceUpdateFloorZero(config, storyLocTitle);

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
              const blocks = c.split('NPC漂泊者:');
              if (blocks.length > 0) {
                blocks[0] = safeReplace(blocks[0], '是否是漂泊者', config.isRover);
                blocks[0] = safeReplace(blocks[0], '性别', `"${config.myGender}"`);
                blocks[0] = safeReplace(blocks[0], '身份与额外设定', `"${config.identity}"`);
              }
              if (blocks.length > 1) {
                blocks[1] = safeReplace(blocks[1], '是否存在', config.npcExists);
                blocks[1] = safeReplace(blocks[1], '性别', `"${config.npcGender}"`);
              }
              return { ...entry, content: blocks.join('NPC漂泊者:') };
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

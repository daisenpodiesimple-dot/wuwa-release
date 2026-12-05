/**
 * @file mvu-guards.js
 * @description MVU 变量更新防篡改守卫（离场角色折叠字段锁定 + 世界.NPC漂泊者 AI 篡改拦截）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { cloneDeep, getHostWin } from './host-env.js';

/**
 * 读取状态栏写入的用户主动编辑时间戳（兼容当前窗口与顶层宿主窗口）
 * @param {string} key
 */
function getRecentUserEditTimestamp(key) {
  let ts = 0;
  try {
    if (typeof window !== 'undefined' && Number(window[key]) > ts) ts = Number(window[key]);
  } catch {
    // ignore
  }
  try {
    const hostWin = getHostWin();
    if (hostWin && Number(hostWin[key]) > ts) ts = Number(hostWin[key]);
  } catch {
    // ignore
  }
  return ts;
}

function isPlaceholderText(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  return /^(?:无|未知|未明确|待补充|等待AI)/.test(s);
}

function isBlankPrivateModule(char) {
  if (!char || typeof char !== 'object') return true;
  const sex = char.性爱状态;
  if (sex && typeof sex === 'object') {
    if (sex.是否正在性爱 === true || String(sex.是否正在性爱).toLowerCase() === 'true') return false;
    if (Number(sex.高潮进度) > 0 || Number(sex.高潮计数) > 0) return false;
  }
  const priv = char.私密资料;
  if (priv && typeof priv === 'object') {
    if (priv.已经历初夜 === true || priv.是否经历初夜 === true) return false;
    const exp = String(priv.性爱经验 || '').trim();
    if (exp && exp !== '无') return false;
    const mark = String(priv.持久痕迹 || '').trim();
    if (mark && mark !== '无') return false;
    const logs = Array.isArray(priv.性爱日志)
      ? priv.性爱日志
      : priv.性爱日志 && typeof priv.性爱日志 === 'object'
        ? Object.values(priv.性爱日志)
        : [];
    if (logs.length > 0) return false;
  }
  return true;
}

function hasIntimateRelationLabel(char) {
  const rel = String(char?.对主角关系?.关系定位 || '').trim();
  return /(?:恋人|暧昧|伴侣|配偶|夫妻|道侣|情人|爱人)/.test(rel);
}

function mergePrivateInfo(oldPriv, newPriv) {
  const base = cloneDeep(
    oldPriv && typeof oldPriv === 'object'
      ? oldPriv
      : { 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [] }
  );
  if (base.已经历初夜 === undefined && base.是否经历初夜 !== undefined) {
    base.已经历初夜 = Boolean(base.是否经历初夜);
  }
  delete base.是否经历初夜;
  if (!newPriv || typeof newPriv !== 'object') return base;

  const oldFirst = Boolean(base.已经历初夜);
  const nextFirstRaw = newPriv.已经历初夜 !== undefined ? newPriv.已经历初夜 : newPriv.是否经历初夜;
  if (oldFirst) {
    base.已经历初夜 = true;
  } else if (nextFirstRaw !== undefined) {
    base.已经历初夜 = Boolean(nextFirstRaw);
  }

  if (newPriv.性爱经验 !== undefined && !(String(newPriv.性爱经验).trim() === '无' && base.性爱经验 && base.性爱经验 !== '无')) {
    base.性爱经验 = newPriv.性爱经验;
  }
  if (newPriv.持久痕迹 !== undefined) {
    base.持久痕迹 = newPriv.持久痕迹;
  }
  if (Array.isArray(newPriv.性爱日志)) {
    const oldLogs = Array.isArray(base.性爱日志) ? base.性爱日志 : [];
    if (!(oldLogs.length > 0 && newPriv.性爱日志.length === 0)) {
      base.性爱日志 = cloneDeep(newPriv.性爱日志);
    }
  }
  return base;
}

function mergeRelationUpdate(oldRel, newRel) {
  const base = cloneDeep(
    oldRel && typeof oldRel === 'object'
      ? oldRel
      : { 好感度: 20, 信任度: 20, 亲密度: 0, _对主角的态度: '', 关系定位: '陌生人', 对主角的称呼: '' }
  );
  if (!newRel || typeof newRel !== 'object') return base;
  if (newRel.好感度 !== undefined) base.好感度 = newRel.好感度;
  if (newRel.信任度 !== undefined) base.信任度 = newRel.信任度;
  if (newRel.亲密度 !== undefined) base.亲密度 = newRel.亲密度;
  if (newRel.关系定位 !== undefined) base.关系定位 = newRel.关系定位;
  if (newRel.对主角的称呼 !== undefined) base.对主角的称呼 = newRel.对主角的称呼;
  return base;
}

/**
 * 在 `Mvu.events.VARIABLE_UPDATE_ENDED` 中执行离场角色保护与世界.NPC漂泊者防篡改拦截
 * @param {Record<string, any>} vars
 * @param {Record<string, any>} oldVars
 */
export function protectMvuVariablesOnUpdate(vars, oldVars) {
  // 1. 离场角色折叠字段防清空保护
  try {
    const oldChars = oldVars?.stat_data?.角色;
    const newChars = vars?.stat_data?.角色;
    if (oldChars && newChars) {
      Object.keys(newChars).forEach((name) => {
        const oldCharData = oldChars[name];
        if (!oldCharData || typeof oldCharData !== 'object') return;
        if (oldCharData.是否在场 === true) return;

        const newCharData = newChars[name];
        const isBecomingPresent = newCharData?.是否在场 === true;
        const restoredChar = cloneDeep(oldCharData);

        if (isBecomingPresent) {
          restoredChar.是否在场 = true;
          if (newCharData && typeof newCharData === 'object') {
            if (newCharData.归属 === '牵绊' || newCharData.归属 === '同伴') restoredChar.归属 = newCharData.归属;
            if (newCharData.所在地 !== undefined) restoredChar.所在地 = newCharData.所在地;
            if (newCharData.当前活动 !== undefined) restoredChar.当前活动 = newCharData.当前活动;
            if (newCharData.联系方式 !== undefined) restoredChar.联系方式 = newCharData.联系方式;
            if (newCharData.当前穿着 && typeof newCharData.当前穿着 === 'object') {
              restoredChar.当前穿着 = { ...restoredChar.当前穿着, ...cloneDeep(newCharData.当前穿着) };
            }
            if (newCharData.身体状态 !== undefined) restoredChar.身体状态 = newCharData.身体状态;
            if (newCharData.心情 !== undefined) restoredChar.心情 = newCharData.心情;
            if (newCharData.携带物品 !== undefined) restoredChar.携带物品 = newCharData.携带物品;
            if (newCharData.内心想法 !== undefined) restoredChar.内心想法 = newCharData.内心想法;
            if (newCharData.对主角关系) {
              restoredChar.对主角关系 = mergeRelationUpdate(restoredChar.对主角关系, newCharData.对主角关系);
            }
            if (newCharData.外貌与声痕 !== undefined && !isPlaceholderText(newCharData.外貌与声痕)) {
              restoredChar.外貌与声痕 = newCharData.外貌与声痕;
            }
            if (newCharData.性爱状态 && typeof newCharData.性爱状态 === 'object') {
              restoredChar.性爱状态 = cloneDeep(newCharData.性爱状态);
            }
            if (newCharData.私密资料 && typeof newCharData.私密资料 === 'object') {
              restoredChar.私密资料 = mergePrivateInfo(restoredChar.私密资料, newCharData.私密资料);
            }
          }
        } else if (newCharData && typeof newCharData === 'object') {
          // 离场 → 仍离场：仅放行归属、所在地、当前活动、联系方式、身体状态与对主角关系变更，保护被折叠的穿着/内心/私密资料
          if (newCharData.归属 === '牵绊' || newCharData.归属 === '同伴') restoredChar.归属 = newCharData.归属;
          if (newCharData.所在地 !== undefined) restoredChar.所在地 = newCharData.所在地;
          if (newCharData.当前活动 !== undefined) restoredChar.当前活动 = newCharData.当前活动;
          if (newCharData.联系方式 !== undefined) restoredChar.联系方式 = newCharData.联系方式;
          if (newCharData.身体状态 !== undefined) restoredChar.身体状态 = newCharData.身体状态;
          if (newCharData.对主角关系) {
            restoredChar.对主角关系 = mergeRelationUpdate(restoredChar.对主角关系, newCharData.对主角关系);
          }
        }

        vars.stat_data.角色[name] = restoredChar;
      });
    }
  } catch (err) {
    console.warn('[StoryCtrl] 离场角色保护异常', err);
  }

  // 2. 在场角色私密资料 已经历初夜 单向锁定（true 不可被 AI 改回 false）
  try {
    const oldChars = oldVars?.stat_data?.角色;
    const newChars = vars?.stat_data?.角色;
    if (oldChars && newChars) {
      Object.keys(newChars).forEach((name) => {
        const oldPriv = oldChars[name]?.私密资料;
        const newPriv = newChars[name]?.私密资料;
        if (!oldPriv || !newPriv) return;
        const wasDone = Boolean(oldPriv.已经历初夜 ?? oldPriv.是否经历初夜);
        if (wasDone && !Boolean(newPriv.已经历初夜)) {
          newPriv.已经历初夜 = true;
        }
      });
    }
  } catch (err) {
    console.warn('[StoryCtrl] 初夜单向锁定异常', err);
  }

  // 3. 世界.NPC漂泊者 保护（仅放行状态栏 3 秒时间窗内的用户主动编辑）
  try {
    const oldNpc = oldVars?.stat_data?.世界?.NPC漂泊者;
    const newNpc = vars?.stat_data?.世界?.NPC漂泊者;
    if (oldNpc && newNpc && JSON.stringify(oldNpc) !== JSON.stringify(newNpc)) {
      const userEditTs = getRecentUserEditTimestamp(ALLOWED_GLOBAL_KEYS.FX_USER_NPC_EDIT);
      const isUserEdit = userEditTs && Date.now() - userEditTs < 3000;
      if (!isUserEdit) {
        console.warn('[StoryCtrl] 拦截 AI 修改 世界.NPC漂泊者，已还原:', newNpc, '->', oldNpc);
        vars.stat_data.世界.NPC漂泊者 = cloneDeep(oldNpc);
      }
    }
  } catch (err) {
    console.warn('[StoryCtrl] 世界.NPC漂泊者拦截异常', err);
  }

  // 4. 玩家.身份与额外设定 保护（已有实质内容时，仅放行状态栏 3 秒时间窗内的用户主动编辑）
  try {
    const oldId = oldVars?.stat_data?.玩家?.身份与额外设定;
    const newId = vars?.stat_data?.玩家?.身份与额外设定;
    if (!isPlaceholderText(oldId) && newId !== oldId) {
      const userEditTs = getRecentUserEditTimestamp(ALLOWED_GLOBAL_KEYS.FX_USER_IDENTITY_EDIT);
      const isUserEdit = userEditTs && Date.now() - userEditTs < 3000;
      if (!isUserEdit) {
        console.warn('[StoryCtrl] 拦截 AI 修改 玩家.身份与额外设定，已还原:', newId, '->', oldId);
        if (!vars.stat_data.玩家) vars.stat_data.玩家 = {};
        vars.stat_data.玩家.身份与额外设定 = oldId;
      }
    }
  } catch (err) {
    console.warn('[StoryCtrl] 玩家.身份与额外设定拦截异常', err);
  }

  // 5. 角色归属（牵绊 / 同伴）防误入纠偏与同伴空白私密模块清理
  try {
    const oldChars = oldVars?.stat_data?.角色 || {};
    const newChars = vars?.stat_data?.角色;
    if (newChars && typeof newChars === 'object') {
      const userBondTs = getRecentUserEditTimestamp(ALLOWED_GLOBAL_KEYS.FX_USER_BOND_EDIT);
      const isUserBondEdit = Boolean(userBondTs && Date.now() - userBondTs < 3000);
      Object.keys(newChars).forEach((name) => {
        const c = newChars[name];
        if (!c || typeof c !== 'object') return;
        const isInSex = c.性爱状态?.是否正在性爱 === true || String(c.性爱状态?.是否正在性爱).toLowerCase() === 'true';
        if (isInSex) {
          c.归属 = '牵绊';
          return;
        }
        const isNewlyAdded = !oldChars[name];
        const blankPriv = isBlankPrivateModule(c);
        // 5a. 新建男性角色未进入暧昧/恋人/实质亲密时，禁止被模板惯性误归为牵绊
        if (isNewlyAdded && !isUserBondEdit && c.性别 === '男' && !hasIntimateRelationLabel(c) && blankPriv) {
          if (c.归属 === '牵绊' || c.性爱状态 || c.私密资料) {
            console.warn('[StoryCtrl] 拦截新建男性角色误入牵绊，已自动归入同伴:', name);
          }
          c.归属 = '同伴';
          delete c.性爱状态;
          delete c.私密资料;
          return;
        }
        // 5b. 归属为同伴且未触发实质亲密时，剥离 AI 顺手多写的空白私密模块
        if (c.归属 === '同伴' && !isUserBondEdit && blankPriv && (c.性爱状态 || c.私密资料)) {
          delete c.性爱状态;
          delete c.私密资料;
        }
      });
    }
  } catch (err) {
    console.warn('[StoryCtrl] 角色归属防误入纠偏异常', err);
  }
}

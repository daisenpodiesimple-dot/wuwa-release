/**
 * @file mvu-editors.js
 * @description MVU V2 数据读写、剧情派生同步，以及世界/玩家/共鸣能力/物品栏编辑动作
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import {
  applyHostStoryLogic,
  CHAT_PROTAGONIST_PROFILE_KEY,
  getMvuApi,
  markUserIdentityEdit,
  markUserNpcRoverEdit,
} from '../../../shared/contracts/mvu-keys.js';
import { resolveApiFn } from './dom-scope.js';
import { openConfirmModal, openFormModal } from '../ui/edit-modal.js';
import { state, injectChangePrompt, triggerRerender, toast } from './state-settings.js';

export {
  addAppointment, toggleAppointmentStatus, editAppointment, deleteAppointment, deleteAllAppointments,
  addTrigger, editTrigger, deleteTrigger, deleteAllTriggers,
  addForeshadow, editForeshadow, deleteForeshadow, deleteAllForeshadows,
} from './mvu-editors-plot.js';

function getFallbackMessageId() {
  return typeof state.targetMessageId === 'number' && state.targetMessageId >= 0
    ? state.targetMessageId
    : -1;
}

function readSyncStatData(fn, msgId) {
  if (typeof fn !== 'function') return null;
  try {
    const res = fn({ type: 'message', message_id: msgId });
    return res && typeof res.then !== 'function' && res.stat_data ? res.stat_data : null;
  } catch {
    return null;
  }
}

export function getData() {
  try {
    const mvu = getMvuApi();
    const getMvuFn = mvu && typeof mvu.getMvuData === 'function' ? mvu.getMvuData.bind(mvu) : null;
    const gv = resolveApiFn('getVariables');
    const latestMvuStat = readSyncStatData(getMvuFn, -1);
    if (latestMvuStat) return latestMvuStat;
    const latestVarStat = readSyncStatData(gv, -1);
    if (latestVarStat) return latestVarStat;

    const fallbackId = getFallbackMessageId();
    if (fallbackId >= 0) {
      const floorMvuStat = readSyncStatData(getMvuFn, fallbackId);
      if (floorMvuStat) return floorMvuStat;
      const floorVarStat = readSyncStatData(gv, fallbackId);
      if (floorVarStat) return floorVarStat;
    }

    const gav = resolveApiFn('getAllVariables');
    if (gav) return gav()?.stat_data || {};
  } catch {
    // ignore
  }
  return {};
}

async function readTargetMvuEnvelope() {
  const mvu = getMvuApi();
  if (!mvu || typeof mvu.getMvuData !== 'function') return { mvu: null, mvuData: null, messageId: -1 };
  let usedId = -1;
  let mvuData = null;
  try {
    mvuData = await mvu.getMvuData({ type: 'message', message_id: -1 });
  } catch {
    mvuData = null;
  }
  if (!mvuData || !mvuData.stat_data) {
    const fallbackId = getFallbackMessageId();
    if (fallbackId >= 0) {
      usedId = fallbackId;
      try {
        mvuData = await mvu.getMvuData({ type: 'message', message_id: fallbackId });
      } catch {
        mvuData = null;
      }
    }
  }
  return { mvu, mvuData, messageId: usedId };
}

export async function getEditData() {
  const { mvuData } = await readTargetMvuEnvelope();
  return mvuData?.stat_data || getData();
}

function ensureStatDomains(sd) {
  if (!sd.世界 || typeof sd.世界 !== 'object') sd.世界 = {};
  if (!sd.玩家 || typeof sd.玩家 !== 'object') sd.玩家 = {};
  if (!sd.角色 || typeof sd.角色 !== 'object') sd.角色 = {};
  if (!sd.剧情 || typeof sd.剧情 !== 'object') sd.剧情 = {};
  if (!sd.剧情.主线进度 || typeof sd.剧情.主线进度 !== 'object') sd.剧情.主线进度 = {};
  if (!sd.剧情.事件 || typeof sd.剧情.事件 !== 'object') sd.剧情.事件 = {};
  if (!sd.剧情.分歧 || typeof sd.剧情.分歧 !== 'object') sd.剧情.分歧 = {};
  if (!sd.剧情.约定 || typeof sd.剧情.约定 !== 'object') sd.剧情.约定 = {};
}

export function tryApplyStoryLogic(statData) {
  let nextData = statData;
  let handled = false;
  const hostWin = getHostWindow();
  const calcCandidates = [
    typeof calculateStoryLogic === 'function' ? calculateStoryLogic : null,
    hostWin && typeof hostWin.calculateStoryLogic === 'function' ? hostWin.calculateStoryLogic : null,
  ];
  for (const fn of calcCandidates) {
    if (!fn) continue;
    try {
      nextData = fn(nextData);
      handled = true;
      break;
    } catch (e) {
      console.warn('[StatusBar] Story Logic Sync Failed:', e);
      handled = true;
      break;
    }
  }
  if (!handled) nextData = applyHostStoryLogic(nextData);
  try {
    Object.values(nextData?.角色 || {}).forEach((c) => {
      const rel = c?.对主角关系;
      if (!rel || typeof rel !== 'object') return;
      ['好感度', '信任度', '亲密度'].forEach((axis) => {
        if (rel[axis] !== undefined && rel[axis] !== null && rel[axis] !== '') {
          const n = Number(rel[axis]);
          if (!isNaN(n)) rel[axis] = Math.max(0, Math.min(100, n));
        }
      });
    });
  } catch { /* ignore */ }
  return nextData;
}

function emitStatusBarMvuUpdated(statData) {
  const hostWin = getHostWindow();
  const EvCtor = hostWin?.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
  if (!hostWin || typeof hostWin.dispatchEvent !== 'function' || !EvCtor) return;
  try {
    hostWin.dispatchEvent(
      new EvCtor('wuwa:mvu-updated', { detail: { stat_data: statData || null, source: 'status-bar' } })
    );
  } catch {
    // ignore
  }
}

export async function saveMvuAndRender(mutator) {
  const { mvu, mvuData, messageId } = await readTargetMvuEnvelope();
  if (!mvu || !mvuData || typeof mvu.replaceMvuData !== 'function') return null;
  if (!mvuData.stat_data) mvuData.stat_data = {};
  ensureStatDomains(mvuData.stat_data);
  const shouldSave = mutator(mvuData);
  if (shouldSave === false) return mvuData;
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await mvu.replaceMvuData(mvuData, { type: 'message', message_id: messageId });
  emitStatusBarMvuUpdated(mvuData.stat_data);
  return mvuData;
}

export async function applyMvuEdit(
  mutator,
  promptMsg,
  { toastType = 'success', toastMsg = '', force = false, beforeRerender = null } = {}
) {
  try {
    let aborted = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (mutator(md) === false) {
        aborted = true;
        return false;
      }
    });
    if (aborted || !mvuData) return null;
    if (typeof beforeRerender === 'function') await beforeRerender(mvuData);
    const resolvedPrompt = typeof promptMsg === 'function' ? promptMsg(mvuData) : promptMsg;
    if (resolvedPrompt) injectChangePrompt(resolvedPrompt, force);
    if (toastMsg) toast[toastType]?.(toastMsg);
    triggerRerender(mvuData.stat_data);
    return mvuData;
  } catch (e) {
    console.error(e);
    return null;
  }
}

const ITEM_TYPES = ['重要道具', '消耗品', '声骸', '武器', '材料', '杂物'];
const RES_ATTRS = ['衍射', '湮灭', '气动', '导电', '热熔', '冷凝', '其他'];
const PROG_SPECS = [['当前事件', '当前事件'], ['当前节点', '当前节点'], ['下一节点', '下一节点'], ['已完成事件', '上一事件'], ['已完成节点', '上一节点']];
const USER_META = {
  性格: { type: 'textarea', rows: 3, placeholder: '描述主角性格特征' }, 战力级别: { type: 'text', chips: ['轻波级', '巨浪级', '怒涛级', '海啸级'] },
  势力归属: { type: 'text', chips: ['黑海岸', '今州', '黎那汐塔', '星炬学院'] }, 年龄: { type: 'text', placeholder: '例如：20岁' }, 常用武器: { type: 'text', placeholder: '例如：迅刀 · 千古洑流' },
};
const injSub = () => (state.isInjectionEnabled ? '保存后将通知 AI 本次修改' : '');
const pickDiffs = (specs, src, values, allowEmpty = false) => specs.reduce((acc, [key, label]) => {
  const prev = String(src?.[key] ?? '').trim(), next = String(values[key] ?? '').trim();
  if (next !== prev && (allowEmpty || next)) acc.push({ key, label, next });
  return acc;
}, []);

async function runDictModal({ isEdit, existingName, title, dangerAction, confirmTitle, fields, getBox, buildEntry, onDeleteMsg, onSaveMsg, toastMsg }) {
  const res = await openFormModal({ title, subtitle: injSub(), submitText: isEdit ? '保存' : '添加', dangerAction: isEdit ? dangerAction : null, fields });
  if (!res) return;
  if (res.action === 'danger' && isEdit) {
    if (!(await openConfirmModal({ title: confirmTitle, message: `确定要彻底删除【${existingName}】吗？`, confirmText: '删除', danger: true }))) return;
    await applyMvuEdit((md) => { delete getBox(md)?.[existingName]; }, onDeleteMsg, { toastMsg: `已删除：${existingName}` });
    return;
  }
  if (res.action !== 'submit') return;
  const nextName = String(res.values.name || '').trim(), entry = buildEntry(res.values, nextName);
  if (!nextName || entry === null) return;
  await applyMvuEdit((md) => {
    const box = getBox(md, true);
    if (isEdit && nextName !== existingName) delete box[existingName];
    box[nextName] = entry;
  }, onSaveMsg(nextName, entry), { toastMsg: toastMsg(nextName) });
}

async function openItemModal(mode, existingName = '', item = null) {
  const isEdit = mode === 'edit', rawType = String(item?.类型 || '杂物').trim() || '杂物';
  await runDictModal({
    isEdit, existingName, title: isEdit ? '编辑物品' : '添加物品', dangerAction: '删除此项', confirmTitle: '删除物品',
    fields: [
      { name: 'name', label: '物品名称', type: 'text', value: existingName, required: true, placeholder: '请输入物品名称' },
      { name: 'type', label: '物品类型', type: 'select', value: rawType, options: ITEM_TYPES.includes(rawType) ? ITEM_TYPES : [rawType, ...ITEM_TYPES] },
      { name: 'count', label: '数量', type: 'number', value: isEdit ? Number(item?.数量 ?? 1) : 1, min: 0, step: 1, required: true, quickDeltas: [-5, -1, 1, 5] },
      { name: 'desc', label: '物品描述', type: 'textarea', rows: 3, value: item?.描述 || '', placeholder: '描述用途、外观或来源（可选）' },
    ],
    getBox: (md, init) => (init && !md.stat_data.玩家.物品栏 ? (md.stat_data.玩家.物品栏 = {}) : md.stat_data.玩家.物品栏),
    buildEntry: (v) => ({ 数量: Math.max(0, Math.round(Number(v.count ?? 1))), 描述: String(v.desc ?? '').trim(), 类型: String(v.type || '杂物').trim() || '杂物' }),
    onDeleteMsg: `玩家手动从物品栏中删除了物品【${existingName}】。主角失去了该物品。`,
    onSaveMsg: (n, e) => (isEdit ? `玩家手动修改了物品栏中【${n}】的信息。当前数量为：${e.数量}，类型：${e.类型}，描述更新为：“${e.描述}”。` : `玩家向主角物品栏中添加了新物品：【${n}】(数量:${e.数量}, 类型:${e.类型}, 描述:${e.描述})。`),
    toastMsg: (n) => `${isEdit ? '已更新' : '已添加'}物品：${n}`,
  });
}
export const manageItem = async (name) => { const it = (await getEditData()).玩家?.物品栏?.[name]; if (it) await openItemModal('edit', name, it); };
export const addItem = () => openItemModal('add');

function parseAbility(key, raw) {
  const p = String(raw || '').split('|').map((s) => s.trim()), m = p[0]?.match(/^属性\[([^\]]+)\]$/);
  const ha = m ? m[1] : (RES_ATTRS.includes(p[0]) ? p[0] : ''), attr = ha || RES_ATTRS.find((a) => String(key).startsWith(a)) || '其他';
  if (!ha || p.length < 2) return { attr, tag: '', desc: String(raw || '').trim(), mastery: '熟练' };
  return p.length >= 4 ? { attr, tag: p[1], desc: p.slice(2, -1).join(' | '), mastery: p[p.length - 1] } : { attr, tag: '', desc: p[1], mastery: p.length === 3 ? p[2] : '熟练' };
}

async function openAbilityModal(mode, existingName = '', rawVal = '') {
  const isEdit = mode === 'edit', parsed = isEdit ? parseAbility(existingName, rawVal) : { attr: '衍射', tag: '', desc: '', mastery: '熟练' };
  await runDictModal({
    isEdit, existingName, title: isEdit ? '编辑共鸣能力' : '添加共鸣能力', dangerAction: '删除此能力', confirmTitle: '删除共鸣能力',
    fields: [
      { name: 'name', label: '能力名称', type: 'text', value: existingName, required: true, placeholder: '例如：时序权能、光刃解放' },
      { name: 'attr', label: '共鸣属性', type: 'select', value: parsed.attr, options: RES_ATTRS.includes(parsed.attr) ? RES_ATTRS : [parsed.attr, ...RES_ATTRS] },
      { name: 'desc', label: '能力描述', type: 'textarea', rows: 3, value: parsed.desc, required: true, placeholder: '描述能力效果与表现' },
      { name: 'mastery', label: '掌握程度', type: 'text', value: parsed.mastery, chips: ['初学', '熟练', '精通', '觉醒'] },
    ],
    getBox: (md, init) => (init && !md.stat_data.玩家.共鸣能力 ? (md.stat_data.玩家.共鸣能力 = {}) : md.stat_data.玩家.共鸣能力),
    buildEntry: (v, nextName) => {
      const desc = String(v.desc || '').trim(), attr = String(v.attr || '').trim(), m = String(v.mastery || '').trim() || '熟练';
      if (!desc) return null;
      return attr && attr !== '其他' ? `属性[${attr}] | ${parsed.tag || nextName} | ${desc} | ${m}` : `${parsed.tag ? `${parsed.tag} | ` : ''}${desc} | ${m}`;
    },
    onDeleteMsg: `玩家删除了主角的共鸣能力【${existingName}】。`,
    onSaveMsg: (n, val) => (isEdit ? `玩家修改了主角共鸣能力【${n}】为：“${val}”。` : `玩家为主角添加了共鸣能力【${n}】：${val}。`),
    toastMsg: (n) => `${isEdit ? '已更新' : '已添加'}能力：${n}`,
  });
}
export const addAbility = () => openAbilityModal('add');
export const manageAbility = async (name) => { const cur = (await getEditData()).玩家?.共鸣能力?.[name]; if (cur !== undefined) await openAbilityModal('edit', name, cur); };

async function runTextGroupModal({ title, fields, specs, src, allowEmpty = false, write, singleMsg, multiMsg, toastMsg }) {
  const res = await openFormModal({ title, subtitle: injSub(), fields });
  if (!res || res.action !== 'submit') return;
  const changes = pickDiffs(specs, src, res.values, allowEmpty);
  if (!changes.length) return;
  await applyMvuEdit((md) => write(md, changes), changes.length === 1 ? singleMsg(changes[0]) : multiMsg(changes.map((c) => `${c.label}为“${c.next}”`).join('，')), { toastMsg: toastMsg(changes) });
}

async function editWorldInfo() {
  const w = (await getEditData()).世界 || {};
  await runTextGroupModal({
    title: '编辑环境信息', specs: [['当前时间', '当前时间'], ['所在地点', '当前地点'], ['天气', '当前天气'], ['环境状态', '环境状态']], src: w,
    fields: [
      { name: '当前时间', label: '当前时间', type: 'text', value: w.当前时间 || '', placeholder: '例如：新历624年 5月1日 周三 14:00' },
      { name: '所在地点', label: '当前地点', type: 'text', value: w.所在地点 || '', placeholder: '例如：今州城 · 边庭' },
      { name: '天气', label: '当前天气', type: 'text', value: w.天气 || '', chips: ['晴朗', '多云', '阴天', '小雨', '雷暴', '微风', '夜雾', '飘雪'], placeholder: '输入或点选天气' },
      { name: '环境状态', label: '环境状态', type: 'text', value: w.环境状态 || '', chips: ['平静', '肃杀', '喧闹', '悲鸣异象', '警戒'], placeholder: '例如：平静、悲鸣异象' },
    ],
    write: (md, cs) => { for (const c of cs) md.stat_data.世界[c.key] = c.next; },
    singleMsg: (c) => `玩家将${c.label}修改为了“${c.next}”。`, multiMsg: (s) => `玩家更新了环境信息：${s}。`,
    toastMsg: (cs) => (cs.length === 1 ? `已更新${cs[0].label.replace(/^当前/, '')}` : '已更新环境信息'),
  });
}
export const editLocation = editWorldInfo, editTime = editWorldInfo, editWeather = editWorldInfo, editEnvState = editWorldInfo;

async function editSingleField(title, fieldSpec, write, buildPrompt) {
  const res = await openFormModal({ title, subtitle: injSub(), fields: [{ name: 'val', ...fieldSpec }] });
  if (!res || res.action !== 'submit') return;
  const nextVal = String(res.values.val ?? '').trim();
  await applyMvuEdit((md) => write(md, nextVal), buildPrompt(nextVal));
}

export async function editStoryVar(key, label) {
  const plot = (await getEditData()).剧情 || {}, prog = plot.主线进度 || {};
  if (PROG_SPECS.some(([k]) => k === key)) {
    return runTextGroupModal({
      title: '编辑主线进度', specs: PROG_SPECS, src: prog, allowEmpty: true,
      fields: PROG_SPECS.map(([k, lbl]) => ({ name: k, label: lbl, type: 'text', value: prog[k] || '' })),
      write: (md, cs) => { for (const c of cs) md.stat_data.剧情.主线进度[c.key] = c.next; },
      singleMsg: (c) => `玩家将${c.label}手动修改为了“${c.next}”。`, multiMsg: (s) => `玩家修改了主线进度：${s}。`, toastMsg: () => '已更新主线进度',
    });
  }
  await editSingleField(`编辑${label}`, { label, type: 'textarea', rows: 3, value: plot[key] || '' }, (md, v) => { md.stat_data.剧情[key] = v; }, (v) => `玩家将${label}手动修改为了“${v}”。`);
}

export async function editGoal() {
  const cur = (await getEditData()).剧情?.当前长期目标 || '';
  await editSingleField('编辑长期目标', { label: '当前长期目标', type: 'textarea', rows: 3, value: cur }, (md, v) => { md.stat_data.剧情.当前长期目标 = v; }, (v) => `玩家将当前的长期目标修改为了“${v}”。请围绕这一新目标展开叙事。`);
}

async function syncChatProfileMode(isRover) {
  try {
    const gv = resolveApiFn('getVariables'), rv = resolveApiFn('replaceVariables');
    if (!gv || !rv) return;
    const cv = (await gv({ type: 'chat' })) || {}, oldP = cv[CHAT_PROTAGONIST_PROFILE_KEY] || {};
    cv[CHAT_PROTAGONIST_PROFILE_KEY] = { ...oldP, 模式: isRover ? (oldP.模式 === '自定义漂泊者' ? '自定义漂泊者' : '原著漂泊者') : (oldP.模式 === '共鸣者' ? '共鸣者' : '完全自定义') };
    await rv(cv, { type: 'chat' });
  } catch (e) { console.warn('[状态栏] 同步主角档案模式失败', e); }
}

async function openUserCoreModal(includeRes = false) {
  const u = (await getEditData()).玩家 || {};
  const curGender = ['男', '女', '未知'].includes(u.性别) ? u.性别 : '男', curRover = String(u.是否是漂泊者) === 'true';
  const curBody = String(u.身体状态 || '').trim() || '健康', curRes = String(u.共鸣状态 || '').trim();
  const showRes = includeRes || Boolean(curRes && !['无', '正常', '常态'].includes(curRes));
  const specs = [['性别', '性别'], ['身体状态', '身体状态'], ...(showRes ? [['共鸣状态', '共鸣状态']] : []), ['当前穿着', '当前穿着'], ['身份与额外设定', '身份设定']];
  const res = await openFormModal({
    title: '编辑主角状态与设定', subtitle: injSub(),
    fields: [
      { name: '性别', label: '性别', type: 'select', value: curGender, options: ['男', '女', '未知'] },
      { name: '是否是漂泊者', label: '漂泊者身份', type: 'toggle', value: curRover, onLabel: '漂泊者', offLabel: '原创' },
      { name: '身体状态', label: '身体状态', type: 'text', value: curBody, chips: ['健康', '疲惫', '轻伤', '重伤', '虚弱'] },
      ...(showRes ? [{ name: '共鸣状态', label: '共鸣状态', type: 'text', value: curRes, chips: ['正常', '轻度过载', '共鸣失稳'] }] : []),
      { name: '当前穿着', label: '当前穿着', type: 'textarea', rows: 2, value: u.当前穿着 || '', placeholder: '描述主角当前着装' },
      { name: '身份与额外设定', label: '身份设定', type: 'textarea', rows: 3, value: u.身份与额外设定 || '', placeholder: '身份背景与额外设定' },
    ],
  });
  if (!res || res.action !== 'submit') return;
  const nextRover = Boolean(res.values.是否是漂泊者), roverChanged = nextRover !== curRover;
  const changes = pickDiffs(specs, { ...u, 性别: curGender, 身体状态: curBody }, res.values, true);
  if (!changes.length && !roverChanged) return;
  const summary = [...(roverChanged ? [`是否为漂泊者为“${nextRover ? '是' : '否'}”`] : []), ...changes.map((c) => `${c.label}为“${c.next}”`)];
  const msg = changes.length === 1 && !roverChanged ? `玩家将主角的【${changes[0].label}】修改为了“${changes[0].next}”。`
    : roverChanged && !changes.length ? `玩家将主角【是否为漂泊者】的身份设定修改为了“${nextRover ? '是' : '否'}”。` : `玩家更新了主角状态：${summary.join('，')}。`;
  await applyMvuEdit((md) => {
    if (roverChanged) md.stat_data.玩家.是否是漂泊者 = nextRover;
    for (const c of changes) { md.stat_data.玩家[c.key] = c.next; if (c.key === '身份与额外设定') markUserIdentityEdit(); }
  }, msg, { toastMsg: '已更新主角状态', beforeRerender: roverChanged ? () => syncChatProfileMode(nextRover) : null });
}

export async function editUserField(field) {
  if (['身体状态', '当前穿着', '身份与额外设定', '共鸣状态'].includes(field)) return openUserCoreModal(field === '共鸣状态');
  const cur = ((await getEditData()).玩家 || {})[field] || '';
  await editSingleField(`编辑${field}`, { label: field, value: cur, ...(USER_META[field] || { type: 'text' }) }, (md, v) => { md.stat_data.玩家[field] = v; }, (v) => `玩家将主角的【${field}】修改为了“${v}”。`);
}
export const editUserGender = () => openUserCoreModal(false), editUserRover = editUserGender;

export async function toggleUserSexStatus() {
  const newVal = String((await getEditData()).玩家?.性爱状态?.是否正在性爱) !== 'true';
  if (!(await openConfirmModal({ title: '切换性爱状态', message: `确定将主角状态切换为「${newVal ? '性爱中' : '正常'}」吗？`, confirmText: newVal ? '进入性爱状态' : '恢复正常' }))) return;
  await applyMvuEdit((md) => {
    if (!md.stat_data.玩家.性爱状态) md.stat_data.玩家.性爱状态 = { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 };
    md.stat_data.玩家.性爱状态.是否正在性爱 = newVal;
  }, newVal ? '【系统指令】玩家已将主角判定为【进入性爱状态】。' : '【系统指令】玩家已将主角判定为【脱离性爱状态】。');
}

export async function editNPCRover() {
  const npc = (await getEditData()).世界?.NPC漂泊者 || {}, exists = String(npc.是否存在) === 'true', gender = npc.性别 === '男' ? '男' : '女';
  const res = await openFormModal({
    title: '编辑 NPC 漂泊者', subtitle: injSub(),
    fields: [{ name: 'exists', label: '是否登场存在', type: 'toggle', value: exists, onLabel: '存在', offLabel: '不存在' }, { name: 'gender', label: '性别设定', type: 'select', value: gender, options: ['女', '男'], hint: '仅在启用存在时生效' }],
  });
  if (!res || res.action !== 'submit') return;
  const newExists = Boolean(res.values.exists), newGender = res.values.gender === '男' ? '男' : '女';
  if (newExists === exists && (!newExists || newGender === gender)) return;
  await applyMvuEdit((md) => {
    if (!md.stat_data.世界.NPC漂泊者) md.stat_data.世界.NPC漂泊者 = {};
    md.stat_data.世界.NPC漂泊者.是否存在 = newExists;
    if (newExists) md.stat_data.世界.NPC漂泊者.性别 = newGender;
    markUserNpcRoverEdit();
  }, `玩家修改了【NPC漂泊者】的设定：${newExists ? `存在 (${newGender})` : '不存在'}。`, { toastMsg: '已更新 NPC 漂泊者' });
}

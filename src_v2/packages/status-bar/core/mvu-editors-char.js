/**
 * @file mvu-editors-char.js
 * @description 统一角色表（牵绊 / 同伴）MVU 变量单窗整合编辑、三轴关系、私密档案与开关动作
 */

import { markUserBondEdit } from '../../../shared/contracts/mvu-keys.js';
import { getAttitudeTag } from '../data/portraits.js';
import { openConfirmModal, openFormModal } from '../ui/edit-modal.js';
import { state } from './state-settings.js';
import { applyMvuEdit, getEditData } from './mvu-editors.js';

const DEFAULT_REL = () => ({ 好感度: 20, 信任度: 20, 亲密度: 0, _对主角的态度: '', 关系定位: '陌生人', 对主角的称呼: '' });
const DEFAULT_SEX = () => ({ 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 });
const DEFAULT_PRIV = () => ({ 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [] });
const DEFAULT_WEAR = () => ({ 上装: '', 下装: '', 饰品: '', 其它: '' });

const REL_POS_CHIPS = ['陌生人', '相识', '朋友', '战友', '挚友', '暧昧', '恋人'];
const MOOD_CHIPS = ['平静', '愉悦', '欣喜', '紧张', '失落', '警惕'];
const BODY_CHIPS = ['正常', '健康', '疲惫', '轻伤', '重伤'];
const ECO_CHIPS = ['拮据', '温饱', '小康', '宽裕', '富裕', '未知'];
const WEAR_SLOTS = ['上装', '下装', '饰品', '其它'];
const STATE_FIELDS = ['心情', '身体状态', '当前活动'];
const REL_TICKS = [30, 60, 80];

const injTip = () => (state.isInjectionEnabled ? '提示词注入已开启：保存后将通知 AI' : '当前为静默调整，不会通知 AI');
const charSub = (charName) => `${charName} · ${injTip()}`;
const clampAxis = (v, fb = 0) => (v != null && String(v).trim() !== '' && Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : fb);
const isBondChar = (c) => (c.归属 === '牵绊' ? true : c.归属 === '同伴' ? false : Boolean(c.私密资料 || c.性爱状态));
const relDelta = (v, init) => { const d = Math.round(v) - init; return d > 0 ? `+${d}` : d < 0 ? String(d) : ''; };
const favPreview = (v, init, isBond) => { const t = getAttitudeTag(v, isBond).text, d = relDelta(v, init); return d ? `${t} · ${d}` : t; };
const getCharOrNull = async (charName) => (charName ? (await getEditData()).角色?.[charName] || null : null);

const mutateChar = (charName, fn, promptMsg, opts) => applyMvuEdit((md) => {
  const target = md?.stat_data?.角色?.[charName];
  return target ? fn(target, md) : false;
}, promptMsg, opts);

async function openCharForm(charName, buildOpts) {
  const c = await getCharOrNull(charName);
  if (!c) return null;
  const res = await openFormModal(buildOpts(c));
  return res?.action === 'submit' ? { c, values: res.values } : null;
}

async function runCharConfirm(charName, cfg, fn, promptMsg, opts) {
  if (!cfg || !(await getCharOrNull(charName))) return;
  if (!(await openConfirmModal({ confirmText: '确定', danger: false, ...cfg }))) return;
  cfg.beforeApply?.();
  await mutateChar(charName, fn, promptMsg, opts);
}

async function toggleCharBool(charName, readCur, makeCfg, applyFn, makePrompt, makeOpts) {
  const c = await getCharOrNull(charName);
  if (!c) return;
  const next = !readCur(c);
  const cfg = makeCfg(next, c);
  if (!(await openConfirmModal({ confirmText: '确定', danger: false, ...cfg }))) return;
  cfg.beforeApply?.();
  await mutateChar(charName, (t) => applyFn(t, next), makePrompt(next), makeOpts(next));
}

export const resetClothing = (charName) => runCharConfirm(
  charName,
  { title: '重置角色着装', message: `确定要清空【${charName}】当前的着装，并通知 AI 重新撰写吗？\n\n该操作会直接注入提示词，不受静默开关影响。`, confirmText: '确定重置', danger: true },
  (c) => { c.当前穿着 = { 上装: '等待AI填入', 下装: '等待AI填入', 饰品: '等待AI填入', 其它: '等待AI填入' }; },
  `玩家重置了【${charName}】的着装信息。请根据其当前所在环境与剧情重新生成服装变量（上装、下装、饰品等）。`,
  { toastMsg: `已重置 ${charName} 的着装`, force: true }
);

export async function editRelationAxis(charName, _axis = '好感度') {
  let hasTag = false, hasStage = false;
  const out = await openCharForm(charName, (c) => {
    const rel = c.对主角关系 && typeof c.对主角关系 === 'object' ? c.对主角关系 : DEFAULT_REL();
    hasTag = Object.prototype.hasOwnProperty.call(rel, '关系标签');
    hasStage = Object.prototype.hasOwnProperty.call(rel, '关系阶段');
    const isBond = isBondChar(c), initFav = clampAxis(rel.好感度, 20), initTrust = clampAxis(rel.信任度, 20), initInt = clampAxis(rel.亲密度, 0);
    const fields = [
      { name: '好感度', label: '好感度', type: 'range', min: 0, max: 100, step: 1, value: initFav, accent: '#fb7185', ticks: REL_TICKS, livePreview: (v) => favPreview(v, initFav, isBond) },
      { name: '信任度', label: '信任度', type: 'range', min: 0, max: 100, step: 1, value: initTrust, accent: '#38bdf8', ticks: REL_TICKS, livePreview: (v) => relDelta(v, initTrust) },
      { name: '亲密度', label: '亲密度', type: 'range', min: 0, max: 100, step: 1, value: initInt, accent: '#c084fc', ticks: REL_TICKS, livePreview: (v) => relDelta(v, initInt) },
      { name: '关系定位', label: '关系定位', type: 'text', value: String(rel.关系定位 ?? '陌生人'), chips: REL_POS_CHIPS },
    ];
    if (hasTag) fields.push({ name: '关系标签', label: '关系标签', type: 'text', value: String(rel.关系标签 ?? '') });
    if (hasStage) fields.push({ name: '关系阶段', label: '关系阶段', type: 'text', value: String(rel.关系阶段 ?? '') });
    return { title: '编辑关系数值', subtitle: charSub(charName), fields };
  });
  if (!out) return;

  const fav = clampAxis(out.values.好感度, 20), trust = clampAxis(out.values.信任度, 20), intimacy = clampAxis(out.values.亲密度, 0);
  const relPos = String(out.values.关系定位 ?? '').trim();
  markUserBondEdit();
  await mutateChar(
    charName,
    (target) => {
      if (!target.对主角关系 || typeof target.对主角关系 !== 'object') target.对主角关系 = DEFAULT_REL();
      Object.assign(target.对主角关系, { 好感度: fav, 信任度: trust, 亲密度: intimacy });
      if (relPos) target.对主角关系.关系定位 = relPos;
      if (hasTag) target.对主角关系.关系标签 = String(out.values.关系标签 ?? '').trim();
      if (hasStage) target.对主角关系.关系阶段 = String(out.values.关系阶段 ?? '').trim();
    },
    `玩家将角色【${charName}】的关系调整为：好感度 ${fav}、信任度 ${trust}、亲密度 ${intimacy}${relPos ? `、关系定位「${relPos}」` : ''}。请结合三轴关系与派生态度在后续互动中体现。`,
    { toastMsg: `已更新 ${charName} 关系数值` }
  );
}

export const editAffection = (charName) => editRelationAxis(charName, '好感度');

export const editFirstNightStatus = (charName) => toggleCharBool(
  charName,
  (c) => String(c.私密资料?.已经历初夜 ?? c.私密资料?.是否经历初夜) === 'true',
  (nv) => ({ title: '修改初夜状态', message: `确定将【${charName}】的「已经历初夜」修改为「${nv ? '已经历' : '未经历'}」吗？`, confirmText: nv ? '设为已经历' : '设为未经历', danger: !nv }),
  (t, nv) => { if (!t.私密资料) t.私密资料 = DEFAULT_PRIV(); t.私密资料.已经历初夜 = nv; delete t.私密资料.是否经历初夜; },
  (nv) => `玩家将角色【${charName}】的「已经历初夜」修改为了“${nv ? '已经历' : '未经历'}”。`,
  () => ({ toastMsg: `已更新 ${charName} 初夜状态` })
);

export const editCharPresence = (charName) => toggleCharBool(
  charName,
  (c) => String(c.是否在场) === 'true',
  (nv) => ({ title: '切换在场状态', message: `确定将【${charName}】切换为「${nv ? '在场' : '离场'}」吗？`, confirmText: nv ? '设为在场' : '设为离场' }),
  (t, nv) => { t.是否在场 = nv; },
  (nv) => (nv ? `【系统指令】玩家已将角色【${charName}】切换为在场。` : `【系统指令】玩家已将角色【${charName}】切换为离场。`),
  (nv) => ({ toastMsg: `${charName} 已${nv ? '入场' : '离场'}` })
);

export const toggleCharContact = (charName) => toggleCharBool(
  charName,
  (c) => c.联系方式 === true,
  (nv) => ({ title: '切换飞讯联系方式', message: `确定将【${charName}】的飞讯联系方式设为「${nv ? '已加飞讯' : '未加飞讯'}」吗？`, confirmText: nv ? '设为已加飞讯' : '设为未加飞讯' }),
  (t, nv) => { t.联系方式 = nv; },
  (nv) => `玩家将角色【${charName}】的飞讯联系方式修改为了“${nv ? '已加飞讯' : '未加飞讯'}”。`,
  (nv) => ({ toastMsg: `${charName} 联系方式已设为：${nv ? '已加飞讯' : '未加飞讯'}` })
);

export async function editCharField(charName, field) {
  if (!['内心想法', '心情', '身体状态', '当前活动', '所在地', '身份', '经济状况'].includes(field)) return;
  if (STATE_FIELDS.includes(field)) {
    const out = await openCharForm(charName, (c) => {
      const map = {
        心情: { name: '心情', label: '心情', type: 'text', value: String(c.心情 || ''), chips: MOOD_CHIPS },
        身体状态: { name: '身体状态', label: '身体状态', type: 'text', value: String(c.身体状态 || ''), chips: BODY_CHIPS },
        当前活动: { name: '当前活动', label: '当前活动', type: 'text', value: String(c.当前活动 || '') },
      };
      return { title: '编辑角色状态', subtitle: charSub(charName), fields: [field, ...STATE_FIELDS.filter((f) => f !== field)].map((k) => map[k]) };
    });
    if (!out) return;
    const nextVals = Object.fromEntries(STATE_FIELDS.map((k) => [k, String(out.values[k] ?? '').trim()]));
    const summary = STATE_FIELDS.map((k) => `${k}：${nextVals[k] || '未填'}`).join('，');
    await mutateChar(charName, (target) => { Object.assign(target, nextVals); }, `玩家手动修改了【${charName}】的当前状态（${summary}）。`, { toastMsg: `已更新 ${charName} 状态` });
    return;
  }

  const out = await openCharForm(charName, (c) => ({
    title: `编辑${field}`,
    subtitle: charSub(charName),
    fields: [
      field === '内心想法'
        ? { name: 'val', label: '内心想法', type: 'textarea', rows: 4, value: String(c.内心想法 || ''), placeholder: '第一人称内心独白（20~50字）' }
        : field === '经济状况'
          ? { name: 'val', label: '经济状况', type: 'text', value: String(c.经济状况 || ''), chips: ECO_CHIPS, hint: '可点选档位，或补充说明如“温饱 · 打工学生”' }
          : { name: 'val', label: field, type: 'text', value: String(c[field] || '') },
    ],
  }));
  if (!out) return;
  const next = String(out.values.val ?? '').trim();
  await mutateChar(charName, (target) => { target[field] = next; }, `玩家手动修改了【${charName}】的${field}为：“${next}”。`, { toastMsg: `已更新 ${charName} ${field}` });
}

export async function editCharRelField(charName, field) {
  const allowed = ['关系定位', '对主角的称呼'];
  if (!allowed.includes(field)) return;
  const out = await openCharForm(charName, (c) => {
    const rel = c.对主角关系 && typeof c.对主角关系 === 'object' ? c.对主角关系 : DEFAULT_REL();
    const specMap = {
      关系定位: { name: '关系定位', label: '关系定位', type: 'text', value: String(rel.关系定位 || ''), chips: REL_POS_CHIPS },
      对主角的称呼: { name: '对主角的称呼', label: '对主角的称呼', type: 'text', value: String(rel.对主角的称呼 || ''), placeholder: '如：漂泊者 / 阁下 / 名字' },
    };
    return { title: '编辑关系称谓', subtitle: charSub(charName), fields: [field, ...allowed.filter((f) => f !== field)].map((k) => specMap[k]) };
  });
  if (!out) return;

  const pos = String(out.values.关系定位 ?? '').trim();
  const callName = String(out.values.对主角的称呼 ?? '').trim();
  await mutateChar(
    charName,
    (target) => {
      if (!target.对主角关系 || typeof target.对主角关系 !== 'object') target.对主角关系 = DEFAULT_REL();
      Object.assign(target.对主角关系, { 关系定位: pos, 对主角的称呼: callName });
    },
    `玩家手动修改了【${charName}】的关系定位（${pos || '未填'}）与对主角的称呼（${callName || '未填'}）。`,
    { toastMsg: `已更新 ${charName} 关系称谓` }
  );
}

export async function editCharWearField(charName, slot) {
  if (!WEAR_SLOTS.includes(slot)) return;
  const out = await openCharForm(charName, (c) => {
    const wear = c.当前穿着 && typeof c.当前穿着 === 'object' ? c.当前穿着 : DEFAULT_WEAR();
    return {
      title: '编辑当前衣着',
      subtitle: charSub(charName),
      fields: [slot, ...WEAR_SLOTS.filter((s) => s !== slot)].map((s) => ({ name: s, label: s, type: 'text', value: String(wear[s] || '') })),
    };
  });
  if (!out) return;

  const nextWear = Object.fromEntries(WEAR_SLOTS.map((s) => [s, String(out.values[s] ?? '').trim()]));
  const summary = WEAR_SLOTS.map((s) => `${s}：${nextWear[s] || '无'}`).join('，');
  await mutateChar(
    charName,
    (target) => {
      if (!target.当前穿着 || typeof target.当前穿着 !== 'object') target.当前穿着 = DEFAULT_WEAR();
      Object.assign(target.当前穿着, nextWear);
    },
    `玩家手动修改了【${charName}】的当前穿着（${summary}）。`,
    { toastMsg: `已更新 ${charName} 着装` }
  );
}

async function openGiftModal(charName, giftKey = '') {
  const c = await getCharOrNull(charName);
  if (!c || (giftKey && c.收到赠礼?.[giftKey] === undefined)) return;
  const res = await openFormModal({
    title: giftKey ? '编辑收到赠礼' : '添加收到赠礼',
    subtitle: charSub(charName),
    submitText: giftKey ? '保存' : '添加',
    dangerAction: giftKey ? '移除赠礼' : null,
    fields: [
      { name: 'name', label: '礼物名称', type: 'text', required: true, value: giftKey, placeholder: '输入礼物名称' },
      { name: 'desc', label: '礼物详情', type: 'textarea', rows: 3, value: giftKey ? String(c.收到赠礼[giftKey] || '') : '', placeholder: '获赠场合 | 外观与态度（留空默认“主角所赠”）' },
    ],
  });
  if (!res) return;
  if (res.action === 'danger' && giftKey) {
    await runCharConfirm(
      charName,
      { title: '移除赠礼', message: `确定移除【${charName}】的收到赠礼【${giftKey}】吗？`, confirmText: '移除', danger: true },
      (target) => { if (!target.收到赠礼) return false; delete target.收到赠礼[giftKey]; if (!Object.keys(target.收到赠礼).length) delete target.收到赠礼; },
      `玩家移除了【${charName}】的收到赠礼【${giftKey}】。`,
      { toastMsg: `已移除赠礼：${giftKey}` }
    );
    return;
  }
  if (res.action !== 'submit') return;

  const nextKey = res.values.name.trim(), nextDesc = res.values.desc.trim() || '主角所赠';
  await mutateChar(
    charName,
    (target) => {
      if (!target.收到赠礼 || typeof target.收到赠礼 !== 'object') target.收到赠礼 = {};
      if (giftKey && nextKey !== giftKey) delete target.收到赠礼[giftKey];
      target.收到赠礼[nextKey] = nextDesc;
    },
    giftKey ? `玩家修改了【${charName}】收到赠礼【${nextKey}】：${nextDesc}。` : `玩家为【${charName}】添加了收到赠礼【${nextKey}】：${nextDesc}。`,
    { toastMsg: giftKey ? `已更新赠礼：${nextKey}` : `已添加赠礼：${nextKey}` }
  );
}

export const addCharGift = (charName) => openGiftModal(charName);
export const manageCharGift = (charName, giftKey) => (charName && giftKey ? openGiftModal(charName, giftKey) : undefined);

export const toggleCharPrivateModule = (charName) => toggleCharBool(
  charName,
  isBondChar,
  (toBond) => ({
    title: toBond ? '移入牵绊分组' : '移回同伴分组',
    message: toBond ? `确定为【${charName}】开启私密档案并移入「牵绊」子页吗？` : `确定将【${charName}】移回「同伴」子页并移除私密与性爱档案吗？`,
    confirmText: toBond ? '移入牵绊' : '移回同伴',
    danger: !toBond,
    beforeApply: () => markUserBondEdit(),
  }),
  (t, toBond) => {
    if (!toBond) { t.归属 = '同伴'; delete t.私密资料; delete t.性爱状态; }
    else { t.归属 = '牵绊'; if (!t.性爱状态) t.性爱状态 = DEFAULT_SEX(); if (!t.私密资料) t.私密资料 = DEFAULT_PRIV(); }
  },
  (toBond) => (toBond ? `玩家已将角色【${charName}】划入「牵绊」分组。` : `玩家已将角色【${charName}】划回「同伴」分组。`),
  (toBond) => ({
    toastMsg: toBond ? `已将 ${charName} 移入牵绊` : `已将 ${charName} 移回同伴`,
    beforeRerender: () => { state.charSubTabUserPicked = true; state.charSubTab = toBond ? 'bond' : 'companion'; state.currentActiveChar = charName; },
  })
);

export const toggleCharSexStatus = (charName) => toggleCharBool(
  charName,
  (c) => String(c.性爱状态?.是否正在性爱) === 'true',
  (nv) => ({ title: '切换性爱状态', message: `确定将【${charName}】的性爱状态切换为「${nv ? '性爱中' : '正常'}」吗？`, confirmText: nv ? '设为性爱中' : '设为正常' }),
  (t, nv) => { if (!t.性爱状态) t.性爱状态 = DEFAULT_SEX(); t.性爱状态.是否正在性爱 = nv; },
  (nv) => (nv ? `【系统指令】玩家已将【${charName}】判定为进入性爱状态。` : `【系统指令】玩家已将【${charName}】判定为脱离性爱状态。`),
  () => ({ toastMsg: `${charName} 性爱状态已更新` })
);

export async function editCharItem(charName) {
  const out = await openCharForm(charName, (c) => ({
    title: '编辑携带物品',
    subtitle: charSub(charName),
    fields: [{ name: 'val', label: '携带物品', type: 'textarea', rows: 3, value: String(c.携带物品 || ''), placeholder: '填写随身携带的物品，无则填“无”' }],
  }));
  if (!out) return;
  const next = out.values.val.trim();
  await mutateChar(charName, (target) => { target.携带物品 = next; }, `玩家手动修改了【${charName}】的携带物品为：“${next}”。`, { toastMsg: `${charName} 携带物品已更新` });
}

export async function editCharSecret(charName, _field) {
  const out = await openCharForm(charName, (c) => {
    const priv = c.私密资料 || DEFAULT_PRIV();
    return {
      title: '编辑私密档案',
      subtitle: charSub(charName),
      fields: [
        { name: '已经历初夜', label: '已经历初夜', type: 'toggle', value: String(priv.已经历初夜 ?? priv.是否经历初夜) === 'true', onLabel: '已经历', offLabel: '未经历' },
        { name: '性爱经验', label: '性爱经验', type: 'textarea', rows: 2, value: String(priv.性爱经验 || ''), placeholder: '没有可填“无”' },
        { name: '持久痕迹', label: '持久痕迹', type: 'textarea', rows: 2, value: String(priv.持久痕迹 || ''), placeholder: '没有可填“无”' },
      ],
    };
  });
  if (!out) return;
  const nextFirst = Boolean(out.values.已经历初夜), nextExp = out.values.性爱经验.trim() || '无', nextMark = out.values.持久痕迹.trim() || '无';
  await mutateChar(
    charName,
    (target) => {
      if (!target.私密资料) target.私密资料 = DEFAULT_PRIV();
      Object.assign(target.私密资料, { 已经历初夜: nextFirst, 性爱经验: nextExp, 持久痕迹: nextMark });
      delete target.私密资料.是否经历初夜;
    },
    `玩家手动更新了【${charName}】的私密档案（初夜：${nextFirst ? '已经历' : '未经历'}，经验：${nextExp}，痕迹：${nextMark}）。`,
    { toastMsg: `${charName} 私密档案已更新` }
  );
}

export const resetCharacter = (charName) => runCharConfirm(
  charName,
  { title: '重置角色变量', message: `是否重置【${charName}】的变量信息并通知 AI 重新填写？\n\n该操作会直接注入提示词，不受静默开关影响。`, confirmText: '确定重置', danger: true },
  (c, md) => {
    const next = {
      性别: c.性别 || '女', 身份: c.身份 || '等待AI填入', 是否在场: true, 所在地: '等待AI填入', 当前活动: '等待AI填入',
      联系方式: c.联系方式 ?? null, 外貌与声痕: '等待AI填入', 身体状态: '正常', 心情: '平静', 携带物品: '等待AI填入',
      当前穿着: { 上装: '等待AI填入', 下装: '等待AI填入', 饰品: '等待AI填入', 其它: '等待AI填入' },
      对主角关系: c.对主角关系 || DEFAULT_REL(), 内心想法: '等待AI填入',
    };
    if (c.私密资料 || c.性爱状态) {
      next.性爱状态 = { 是否正在性爱: Boolean(c.性爱状态?.是否正在性爱), 高潮进度: 0, 高潮计数: 0, _高潮次数上限: c.性爱状态?._高潮次数上限 ?? 5 };
      next.私密资料 = { 已经历初夜: Boolean(c.私密资料?.已经历初夜 ?? c.私密资料?.是否经历初夜), 性爱经验: '等待AI填入', 持久痕迹: '等待AI填入', 性爱日志: [] };
    }
    md.stat_data.角色[charName] = next;
  },
  `请重新生成【${charName}】的完整角色状态，确保贴合当前最新剧情上下文。`,
  { toastType: 'info', toastMsg: `已重置 ${charName}`, force: true }
);

export const deleteCharacter = (charName) => runCharConfirm(
  charName,
  { title: '删除角色', message: `确定要删除角色【${charName}】的全部数据吗？此操作不可恢复。`, confirmText: '删除角色', danger: true },
  (_c, md) => { delete md.stat_data.角色[charName]; },
  `【系统指令】玩家已从变量表中删除了角色【${charName}】的数据。`,
  { toastType: 'warning', toastMsg: `已删除角色 ${charName}`, beforeRerender: () => { if (state.currentActiveChar === charName) state.currentActiveChar = null; } }
);

export async function editLog(charName, index) {
  const c = await getCharOrNull(charName);
  const oldLog = c?.私密资料?.性爱日志?.[index];
  if (!oldLog) return;
  const res = await openFormModal({
    title: '编辑性爱日志',
    subtitle: `${charName} · 第 ${index + 1} 条 · ${injTip()}`,
    dangerAction: '删除日志',
    fields: [
      { name: '时间', label: '时间', type: 'text', required: true, value: String(oldLog.时间 || '') },
      { name: '内容', label: '内容', type: 'textarea', rows: 3, required: true, value: String(oldLog.内容 || '') },
      { name: '结果', label: '结果', type: 'textarea', rows: 2, value: String(oldLog.结果 || '') },
    ],
  });
  if (!res) return;
  if (res.action === 'danger') { await deleteLog(charName, index); return; }
  if (res.action !== 'submit') return;

  const nextLog = { 时间: res.values.时间.trim(), 内容: res.values.内容.trim(), 结果: res.values.结果.trim() };
  await mutateChar(
    charName,
    (target) => { const logs = target.私密资料?.性爱日志; if (!logs || !logs[index]) return false; logs[index] = nextLog; },
    `玩家修改了角色【${charName}】的第 ${index + 1} 条性爱日志（时间：${nextLog.时间}，内容：${nextLog.内容}，结果：${nextLog.结果}）。`,
    { toastMsg: '日志已修改' }
  );
}

export async function deleteLog(charName, index) {
  const c = await getCharOrNull(charName);
  if (!c?.私密资料?.性爱日志?.[index]) return;
  let removed = null;
  await runCharConfirm(
    charName,
    { title: '删除性爱日志', message: `确定要删除【${charName}】的这条性爱日志吗？`, confirmText: '删除', danger: true },
    (target) => { const logs = target.私密资料?.性爱日志; if (!logs || !logs[index]) return false; removed = logs.splice(index, 1)[0]; },
    () => (removed ? `玩家删除了角色【${charName}】的一条性爱日志（原时间：${removed.时间 || '未知'}，内容：${removed.内容 || ''}）。` : ''),
    { toastMsg: '日志已删除' }
  );
}

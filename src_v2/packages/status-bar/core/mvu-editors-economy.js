/**
 * @file mvu-editors-economy.js
 * @description 状态栏经济与信物（贝币 / 债务 / 信物 / 资产）手动编辑动作
 */

import {
  clampShellCredits,
  resolvePlayerShellCredits,
  formatShellCredits,
} from '../../../shared/contracts/economy-constants.js';
import { openConfirmModal, openFormModal } from '../ui/edit-modal.js';
import { state } from './state-settings.js';
import { applyMvuEdit, getEditData } from './mvu-editors.js';

const injSubtitle = () => (state.isInjectionEnabled ? '保存后将通知 AI 本次修改' : '');

const PLAYER_RECORD_META = {
  信物: {
    label: '信物',
    hint: '参考：赠予者:角色名 | 场合 | 外观与意义',
    namePh: '例如：今汐的玉佩',
    detailPh: '赠予者、场合、外观与意义',
  },
  资产: {
    label: '资产',
    hint: '参考：所在地 | 简述',
    namePh: '例如：今州城别院',
    detailPh: '所在地与资产简述',
  },
  债务: {
    label: '债务',
    hint: '参考：金额 | 事由',
    namePh: '例如：黑海岸借款',
    detailPh: '金额与事由说明',
  },
};

/**
 * 编辑主角当前贝币余额（单窗含数字框与快捷增减胶囊）
 */
export async function editUserCredits() {
  const d = await getEditData();
  const cur = resolvePlayerShellCredits(d);
  const res = await openFormModal({
    title: '修改贝币余额',
    subtitle: injSubtitle(),
    fields: [
      {
        name: 'credits',
        label: '当前贝币',
        type: 'number',
        value: cur,
        min: 0,
        step: 1,
        unit: '贝币',
        required: true,
        quickDeltas: [-10000, -1000, 1000, 10000],
      },
    ],
  });
  if (!res || res.action !== 'submit') return;
  const next = clampShellCredits(res.values.credits, -1);
  if (next < 0) return;
  await applyMvuEdit(
    (md) => { md.stat_data.玩家.贝币 = next; },
    `玩家将主角当前的【贝币】余额手动修改为了 ${formatShellCredits(next)} 贝币。`,
    { toastMsg: `已更新贝币：${formatShellCredits(next)}` }
  );
}

async function openRecordModal(field, existingKey = '', existingDetail = '') {
  const meta = PLAYER_RECORD_META[field];
  if (!meta) return;
  const isEdit = Boolean(existingKey);
  const res = await openFormModal({
    title: `${isEdit ? '编辑' : '添加'}${meta.label}`,
    subtitle: injSubtitle(),
    submitText: isEdit ? '保存' : '添加',
    dangerAction: isEdit ? '删除此项' : null,
    fields: [
      {
        name: 'name',
        label: `${meta.label}名称`,
        type: 'text',
        value: existingKey,
        required: true,
        placeholder: meta.namePh,
      },
      {
        name: 'detail',
        label: '详情说明',
        type: 'textarea',
        rows: 3,
        value: isEdit ? String(existingDetail ?? '') : '',
        placeholder: meta.detailPh,
        hint: meta.hint,
      },
    ],
  });
  if (!res) return;

  if (res.action === 'danger' && isEdit) {
    const ok = await openConfirmModal({
      title: `删除${meta.label}`,
      message: `确定删除${meta.label}【${existingKey}】吗？`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    await applyMvuEdit(
      (md) => { if (md.stat_data.玩家[field]) delete md.stat_data.玩家[field][existingKey]; },
      `玩家移除了主角【${meta.label}】中的【${existingKey}】。`,
      { toastMsg: `已移除${meta.label}：${existingKey}` }
    );
    return;
  }

  if (res.action !== 'submit') return;
  const nextName = String(res.values.name || '').trim();
  if (!nextName) return;
  const nextDetail = String(res.values.detail || '').trim() || meta.label;
  const renamed = isEdit && nextName !== existingKey;
  const promptText = !isEdit
    ? `玩家在主角【${meta.label}】中添加了【${nextName}】：${nextDetail}。`
    : renamed
      ? `玩家将主角【${meta.label}】中的【${existingKey}】修改为【${nextName}】：${nextDetail}。`
      : `玩家修改了主角【${meta.label}】中【${nextName}】的详情为：“${nextDetail}”。`;

  await applyMvuEdit(
    (md) => {
      if (!md.stat_data.玩家[field] || typeof md.stat_data.玩家[field] !== 'object') {
        md.stat_data.玩家[field] = {};
      }
      if (renamed) delete md.stat_data.玩家[field][existingKey];
      md.stat_data.玩家[field][nextName] = nextDetail;
    },
    promptText,
    { toastMsg: `${isEdit ? '已更新' : '已添加'}${meta.label}：${nextName}` }
  );
}

/**
 * 添加主角信物 / 资产 / 债务记录
 * @param {'信物' | '资产' | '债务'} field
 */
export async function addPlayerRecord(field) {
  await openRecordModal(field);
}

/**
 * 编辑或删除主角信物 / 资产 / 债务记录
 * @param {'信物' | '资产' | '债务'} field
 * @param {string} key
 */
export async function managePlayerRecord(field, key) {
  if (!PLAYER_RECORD_META[field] || !key) return;
  const d = await getEditData();
  const cur = d.玩家?.[field]?.[key];
  if (cur === undefined) return;
  await openRecordModal(field, key, cur);
}

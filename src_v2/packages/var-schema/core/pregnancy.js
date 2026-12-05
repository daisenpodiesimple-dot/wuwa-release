import { phaseChances, normalizePhase } from '../../../shared/contracts/physiology.js';

export function pregnancyFields(z) {
  const phase=z.preprocess(value=>normalizePhase(value) ?? value,z.enum(Object.keys(phaseChances)));
  const term=z.object({受孕时间:z.string(),预产期:z.string(),原暗线:z.string().optional()});
  return {
    孕程:z.object({
      启用:z.boolean().prefault(false),当前阶段:phase.optional(),阶段确认时间:z.string().optional(),
      周期开始日:z.string().optional(), // 5.2 存档的旧字段。
      判定记录:z.record(z.string(),z.object({时间:z.string(),周期日:z.number().optional(),阶段:z.string(),概率:z.number(),点数:z.number(),受孕:z.boolean()})).prefault({}),
      用药记录:z.string().optional(),当前妊娠:term.optional(),历史孕程:z.array(term.extend({结束时间:z.string()})).prefault([])
    }).optional(),
    生理阶段请求:phase.optional(),
    孕程请求:z.object({存在受孕可能:z.boolean(),事件时间:z.string().optional(),事件阶段:phase.optional(),事件编号:z.string().max(120).optional()}).optional()
  };
}

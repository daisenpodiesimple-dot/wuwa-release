/**
 * @file schema-builder.js
 * @description MVU V2 二级分类变量结构 Zod Schema 纯装配器（世界 / 玩家 / 角色 / 剧情）
 */

import { migrateV1ToV2, needsFullV1Migration } from '../../../shared/migration/v1-to-v2.js';
import { migrateLegacyCompanionKeys } from '../../../shared/contracts/companion.js';
import { DEFAULT_SHELL_CREDITS } from '../../../shared/contracts/economy-constants.js';
import { createSchemaPrimitives } from './primitives.js';
import { createSubSchemas } from './sub-schemas.js';

/**
 * 使用宿主提供的 Zod (`z`) 构建完整鸣潮 MVU V2 变量图式
 * @param {any} z
 */
export function buildWuwaMvuSchema(z) {
  const primitives = createSchemaPrimitives(z);
  const { nonNegInt, smartBoolean, smartNullableBoolean, createLooseObject, anyValue } = primitives;
  const {
    SexStatusSchema,
    InventorySchema,
    CharacterSchema,
    TriggerSchema,
    ForeshadowSchema,
    ActiveCompanionSchema,
  } = createSubSchemas(z, primitives);

  const RootSchema = createLooseObject({
    _storyState: createLooseObject({
      majorVerIdx: z.number().prefault(0),
      partIdx: z.coerce.number().prefault(0),
      isPostScript: smartBoolean.prefault(false),
      _anchorVer: z.string().optional(),
      _schemaVer: z.number().prefault(2),
      _companionAutoUnlock: smartBoolean.optional(),
      _companionMigrated: smartBoolean.optional(),
      _sideQuestMigrated: smartBoolean.optional(),
      activeCompanion: ActiveCompanionSchema.nullable().prefault(null),
    }).prefault({ majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 }),

    指令: z
      .object({
        推进剧情: smartBoolean.nullable().prefault(null),
        跳转版本: z.string().nullable().prefault(null),
        跳转版本_选项: z
          .object({
            v: z.number(),
            p: z.number(),
            ps: smartBoolean,
          })
          .nullable()
          .prefault(null),
        修改后日谈模式为: smartBoolean.nullable().prefault(null),
        重置高潮计数_角色名: z.string().nullable().describe('输入角色名或"主角"').prefault(null),
        开启支线: createLooseObject({
          character: z.string(),
          stepIdx: z.coerce.number().optional(),
        })
          .nullable()
          .optional(),
        退出支线: z
          .preprocess(
            (val) => {
              if (val === true) return { markCompleted: false };
              if (val === false) return null;
              if (typeof val === 'string') {
                const lower = val.trim().toLowerCase();
                if (lower === 'true') return { markCompleted: false };
                if (lower === 'false') return null;
              }
              return val;
            },
            createLooseObject({ markCompleted: smartBoolean.nullable().optional() }).nullable().optional()
          ),
        设置支线完成: createLooseObject({
          character: z.string(),
          completed: smartBoolean,
        })
          .nullable()
          .optional(),
      })
      .prefault({}),

    世界: z
      .object({
        当前时间: z.string().describe('由AI维护的新历纯文本时间').prefault('新历624年 1月1日 周一 00:00'),
        所在地点: z.string().prefault('未知地点'),
        天气: z.string().prefault('晴朗'),
        环境状态: z.string().prefault('平静'),
        NPC漂泊者: z
          .object({
            是否存在: smartNullableBoolean.prefault(null),
            性别: z.enum(['男', '女']).prefault('女'),
          })
          .prefault({}),
      })
      .prefault({}),

    玩家: z
      .object({
        是否是漂泊者: smartNullableBoolean.prefault(null),
        性别: z.enum(['男', '女', '未知']).prefault('男'),
        年龄: z.string().optional(),
        势力归属: z.string().optional(),
        身份与额外设定: z.string().prefault(''),
        外貌: z.string().optional(),
        性格: z.string().optional(),
        声痕位置: z.string().optional(),
        战力级别: z.string().optional(),
        常用武器: z.string().optional(),
        共鸣能力: z.record(z.string(), z.string()).prefault({}),
        当前穿着: z.string().prefault(''),
        身体状态: z.string().prefault('健康'),
        共鸣状态: z.preprocess((val) => {
          if (typeof val === 'string') {
            const t = val.trim();
            if (t === '无' || t === '正常' || t === '常态') return '';
          }
          return val;
        }, z.string().optional()),
        物品栏: InventorySchema,
        贝币: nonNegInt(DEFAULT_SHELL_CREDITS).prefault(DEFAULT_SHELL_CREDITS),
        债务: z.record(z.string(), z.string()).prefault({}),
        _贝币账本: z
          .array(z.string())
          .readonly()
          .describe('由终端脚本维护的只读结算流水，AI不可修改')
          .prefault([]),
        信物: z.record(z.string(), z.string()).prefault({}),
        资产: z.record(z.string(), z.string()).prefault({}),
        性爱状态: SexStatusSchema,
      })
      .prefault({}),

    角色: z.record(z.string(), CharacterSchema).prefault({}),

    剧情: z
      .object({
        剧情显示: z.string().readonly().prefault('初始化中...'),
        剧情权重: z.number().readonly().prefault(0),
        是否为后日谈: smartBoolean.readonly().prefault(false),
        已完成支线: z
          .record(z.string(), smartBoolean)
          .readonly()
          .describe('已完成支线任务记录（包含9位角色支线与5个官方支线），只读')
          .prefault({}),
        当前支线: z
          .string()
          .nullable()
          .readonly()
          .describe('当前正在进行的支线任务键名（无进行中支线时为null），只读')
          .prefault(null),
        战斗状态: z.string().prefault('非战斗'),
        当前长期目标: z.string().optional(),
        章节终止条件: z.string().optional(),
        主线进度: z
          .object({
            已完成事件: z.string().optional(),
            已完成节点: z.string().optional(),
            当前事件: z.string().optional(),
            当前节点: z.string().optional(),
            下一节点: z.string().optional(),
          })
          .prefault({}),
        事件: z.record(z.string(), z.string()).prefault({}),
        分歧: z.record(z.string(), z.string()).prefault({}),
        约定: z.record(z.string(), z.string()).prefault({}),
        剧情触发器: z.array(TriggerSchema).prefault([]),
        伏笔: z.array(ForeshadowSchema).prefault([]),
      })
      .prefault({}),

    // 只读顶层兼容镜像：与 剧情.剧情权重 同步，供 140+ 世界书 EJS 无痛读取，不展示给 AI
    剧情权重: z.number().readonly().prefault(0),

    // 显式声明跨包透传可选字段（保留 looseObject 兜底兼容）
    插图系统: z
      .record(z.string(), anyValue())
      .nullable()
      .optional()
      .describe('由终端 CG 图鉴模块维护的解锁映射，透传保留'),
    _trans_prompt: z
      .string()
      .nullable()
      .optional()
      .describe('章节过渡期系统注入提示词，由 plot-logic 临时维护'),
    _trans_depth: z
      .number()
      .nullable()
      .optional()
      .describe('章节过渡期触发楼层深度，由 plot-logic 临时维护'),
    _backupContext: createLooseObject({})
      .nullable()
      .optional()
      .describe('章节跳转前状态快照，由 plot-logic 临时维护'),
  });

  // 防剥离兜底：先兼容未迁移的 V1 旧档，再将旧「伴星」键名无损迁移至正式「支线」键名
  return z.preprocess((val) => {
    const afterV1 = needsFullV1Migration(val) ? migrateV1ToV2(val) : val;
    return migrateLegacyCompanionKeys(afterV1);
  }, RootSchema);
}

/**
 * @file schema-builder.js
 * @description MVU V2 二级分类变量结构 Zod Schema 纯构造函数（世界 / 玩家 / 角色 / 剧情）
 */

import { migrateV1ToV2, needsFullV1Migration } from '../../../shared/migration/v1-to-v2.js';
import { DEFAULT_SHELL_CREDITS } from '../../../shared/contracts/economy-constants.js';

/**
 * 使用宿主提供的 Zod (`z`) 构建完整鸣潮 MVU V2 变量图式
 * @param {any} z
 */
export function buildWuwaMvuSchema(z) {
  const nonNegInt = (fallback = 0) =>
    z.preprocess((val) => {
      if (val === '' || val === null || val === undefined) return fallback;
      const n = Number(typeof val === 'string' ? val.replace(/[,，\s]/g, '') : val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(0, Math.round(n));
    }, z.number().min(0));
  const smartBoolean = z.preprocess((val) => {
    if (typeof val === 'string') {
      const lower = val.toLowerCase().trim();
      return lower === 'true' || lower === 'yes' || lower === '1';
    }
    if (typeof val === 'number') return val === 1;
    return val;
  }, z.boolean());

  const smartNullableBoolean = z.preprocess((val) => {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'string') {
      const lower = val.toLowerCase().trim();
      if (lower === 'null' || lower === 'none' || lower === '未知') return null;
      return lower === 'true' || lower === 'yes' || lower === '1';
    }
    if (typeof val === 'number') return val === 1;
    return val;
  }, z.boolean().nullable());

  const clampNumber = (min, max) =>
    z.preprocess((val) => {
      if (val === '' || val === null || val === undefined) return val;
      const n = Number(val);
      if (!Number.isFinite(n)) return val;
      return Math.max(min, Math.min(max, Math.round(n)));
    }, z.number().min(min).max(max));

  const SexStatusSchema = z
    .object({
      是否正在性爱: smartBoolean.prefault(false),
      高潮进度: clampNumber(0, 100).describe('0~100').prefault(0),
      高潮计数: z.coerce.number().min(0).describe('无上限，每次高潮+1').prefault(0),
      _高潮次数上限: z.coerce.number().prefault(5).describe('显示用的参考上限，可以被超过'),
    })
    .prefault({});

  const PrivateInfoSchema = z.preprocess(
    (val) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
      const copy = { ...val };
      if (copy.已经历初夜 === undefined && copy.是否经历初夜 !== undefined) {
        copy.已经历初夜 = copy.是否经历初夜;
      }
      delete copy.是否经历初夜;
      return copy;
    },
    z
      .object({
        已经历初夜: smartBoolean.prefault(false),
        性爱经验: z.string().prefault('无'),
        持久痕迹: z.string().prefault('无'),
        性爱日志: z
          .array(z.object({ 时间: z.string(), 内容: z.string(), 结果: z.string() }))
          .prefault([]),
      })
      .prefault({})
  );

  const InventorySchema = z
    .record(
      z.string(),
      z
        .object({
          数量: z.coerce.number().prefault(1),
          描述: z.string().prefault(''),
          类型: z.string().prefault('杂物'),
        })
        .prefault({})
    )
    .prefault({});

  const RelationSchema = z
    .object({
      好感度: clampNumber(0, 100).prefault(20),
      信任度: clampNumber(0, 100).prefault(20),
      亲密度: clampNumber(0, 100).prefault(0),
      _对主角的态度: z
        .string()
        .readonly()
        .describe('由逻辑控制器根据三轴关系数值自动派生，AI不可修改')
        .prefault(''),
      关系定位: z.string().prefault('陌生人'),
      对主角的称呼: z.string().prefault(''),
    })
    .prefault({});

  const CharacterSchema = z
    .object({
      归属: z.enum(['牵绊', '同伴']).optional(),
      性别: z.enum(['女', '男', '未知']).prefault('女'),
      身份: z.string().prefault(''),
      经济状况: z.string().optional(),
      是否在场: smartBoolean.prefault(false),
      所在地: z.string().prefault(''),
      当前活动: z.string().prefault(''),
      联系方式: smartNullableBoolean.prefault(null),
      外貌与声痕: z.string().prefault(''),
      当前穿着: z
        .object({
          上装: z.string().prefault(''),
          下装: z.string().prefault(''),
          饰品: z.string().prefault(''),
          其它: z.string().prefault(''),
        })
        .prefault({}),
      身体状态: z.string().prefault('正常'),
      心情: z.string().prefault('平静'),
      携带物品: z.string().prefault(''),
      对主角关系: RelationSchema,
      内心想法: z.string().prefault(''),
      收到赠礼: z.record(z.string(), z.string()).optional(),
      性爱状态: SexStatusSchema.optional(),
      私密资料: PrivateInfoSchema.optional(),
    })
    .prefault({});

  const TriggerSchema = z.object({
    事件类别: z.enum(['明线', '暗线']).prefault('明线'),
    事件简述: z.string().prefault(''),
    事件计时: z.string().prefault(''),
    状态: z.string().prefault('待触发'),
  });

  const ForeshadowSchema = z.object({
    伏笔内容: z.string().prefault(''),
    指向的预期结果: z.string().prefault(''),
  });

  const createRootObject =
    typeof z.looseObject === 'function'
      ? z.looseObject.bind(z)
      : (shape) => z.object(shape).passthrough();

  const ReturnMainSchema = createRootObject({
    majorVerIdx: z.number().prefault(0),
    partIdx: z.coerce.number().prefault(0),
    isPostScript: smartBoolean.prefault(false),
    _anchorVer: z.string().optional(),
    progress: createRootObject({}).nullable().optional(),
    longTermGoal: z.string().optional(),
    termCond: z.string().optional(),
  });

  const ActiveCompanionSchema = createRootObject({
    character: z.string(),
    sourceVer: z.string(),
    stepIdx: z.coerce.number().prefault(0),
    returnMain: ReturnMainSchema.optional(),
  });

  const RootSchema = createRootObject({
    _storyState: createRootObject({
      majorVerIdx: z.number().prefault(0),
      partIdx: z.coerce.number().prefault(0),
      isPostScript: smartBoolean.prefault(false),
      _anchorVer: z.string().optional(),
      _schemaVer: z.number().prefault(2),
      _companionAutoUnlock: smartBoolean.optional(),
      _companionMigrated: smartBoolean.optional(),
      _sideQuestMigrated: smartBoolean.optional(),
      activeCompanion: ActiveCompanionSchema.nullable().optional().prefault(null),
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
          .optional()
          .prefault(null),
        修改后日谈模式为: smartBoolean.nullable().prefault(null),
        重置高潮计数_角色名: z.string().nullable().describe('输入角色名或"主角"').prefault(null),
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
        共鸣状态: z
          .preprocess((val) => {
            if (typeof val === 'string') {
              const t = val.trim();
              if (t === '无' || t === '正常' || t === '常态') return '';
            }
            return val;
          }, z.string().optional())
          .optional(),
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
        已完成伴星: z
          .record(z.string(), smartBoolean)
          .readonly()
          .describe('已完成支线任务记录（包含9位角色支线与5个官方支线，仅兼容保留内部键名），只读')
          .prefault({}),
        当前伴星: z
          .string()
          .nullable()
          .readonly()
          .describe('当前正在进行的支线任务键名（无进行中支线时为null，仅兼容保留内部键名），只读')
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
  });

  // 防剥离兜底：若宿主直接拿 V2 Schema 校验未迁移（含被误打 _schemaVer:2）的 V1 旧档，先转为 V2 再校验
  return z.preprocess((val) => {
    if (needsFullV1Migration(val)) {
      return migrateV1ToV2(val);
    }
    return val;
  }, RootSchema);
}

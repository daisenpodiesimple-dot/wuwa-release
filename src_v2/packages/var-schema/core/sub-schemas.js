/**
 * @file sub-schemas.js
 * @description MVU V2 子域 Zod Schema（性爱状态 / 私密资料 / 物品栏 / 关系 / 角色 / 触发器 / 伏笔 / 状态机）
 */

const HAS_OWN = Object.prototype.hasOwnProperty;

/**
 * 构建 MVU V2 各子域 Schema 集合
 * @param {any} z
 * @param {ReturnType<import('./primitives.js').createSchemaPrimitives>} primitives
 */
export function createSubSchemas(z, primitives) {
  const { smartBoolean, smartNullableBoolean, clampIntSafe, createLooseObject } = primitives;

  const SexStatusSchema = z
    .object({
      是否正在性爱: smartBoolean.prefault(false),
      高潮进度: clampIntSafe(0, 100, 0).describe('0~100').prefault(0),
      高潮计数: z.coerce.number().min(0).describe('无上限，每次高潮+1').prefault(0),
      _高潮次数上限: z.coerce.number().prefault(5).describe('显示用的参考上限，可以被超过'),
    })
    .prefault({});

  // 热路径优化：仅当存在旧键 "是否经历初夜" 时才浅拷贝改名，常规 V2 数据零拷贝原样透传
  const PrivateInfoSchema = z.preprocess(
    (val) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
      if (!HAS_OWN.call(val, '是否经历初夜')) return val;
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
      好感度: clampIntSafe(0, 100, 20).prefault(20),
      信任度: clampIntSafe(0, 100, 20).prefault(20),
      亲密度: clampIntSafe(0, 100, 0).prefault(0),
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

  const ReturnMainSchema = createLooseObject({
    majorVerIdx: z.number().prefault(0),
    partIdx: z.coerce.number().prefault(0),
    isPostScript: smartBoolean.prefault(false),
    _anchorVer: z.string().optional(),
    progress: createLooseObject({}).nullable().optional(),
    longTermGoal: z.string().optional(),
    termCond: z.string().optional(),
  });

  const ActiveCompanionSchema = createLooseObject({
    character: z.string(),
    sourceVer: z.string(),
    stepIdx: z.coerce.number().prefault(0),
    returnMain: ReturnMainSchema.optional(),
  });

  return {
    SexStatusSchema,
    PrivateInfoSchema,
    InventorySchema,
    RelationSchema,
    CharacterSchema,
    TriggerSchema,
    ForeshadowSchema,
    ActiveCompanionSchema,
  };
}

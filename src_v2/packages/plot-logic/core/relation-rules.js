/**
 * @file relation-rules.js
 * @description 角色归属（牵绊/同伴）判定、亲密关系校验、新建男性角色防误入及初夜字段单向迁移规则（mvu-guards 与 story-state-v3 共用）
 */

export const INTIMATE_RELATION_RE = /(?:恋人|暧昧|伴侣|配偶|夫妻|道侣|情人|爱人)/;

/**
 * 判断文本是否为占位符或空白提示
 * @param {unknown} val
 * @returns {boolean}
 */
export function isPlaceholderText(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  return /^(?:无|未知|未明确|待补充|等待AI)/.test(s);
}

/**
 * 判断角色当前是否处于性爱进行态
 * @param {Record<string, any> | null | undefined} char
 * @returns {boolean}
 */
export function isActivelyInSex(char) {
  const flag = char?.性爱状态?.是否正在性爱;
  return flag === true || String(flag).toLowerCase() === 'true';
}

/**
 * 判断角色对主角关系定位是否已进入亲密/暧昧/伴侣范畴
 * @param {Record<string, any> | null | undefined} char
 * @returns {boolean}
 */
export function hasIntimateRelationLabel(char) {
  const rel = String(char?.对主角关系?.关系定位 || '').trim();
  return INTIMATE_RELATION_RE.test(rel);
}

/**
 * 判断角色的性爱与私密资料模块是否均为空白默认值（无任何实质亲密记录）
 * @param {Record<string, any> | null | undefined} char
 * @returns {boolean}
 */
export function isBlankPrivateModule(char) {
  if (!char || typeof char !== 'object') return true;
  if (isActivelyInSex(char)) return false;
  const sex = char.性爱状态;
  if (sex && typeof sex === 'object') {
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

/**
 * 单向迁移旧键 `是否经历初夜 → 已经历初夜` 并移除旧键
 * @param {Record<string, any> | null | undefined} priv
 * @returns {Record<string, any> | null | undefined}
 */
export function migrateFirstNightFlag(priv) {
  if (!priv || typeof priv !== 'object') return priv;
  if (priv.已经历初夜 === undefined && priv.是否经历初夜 !== undefined) {
    priv.已经历初夜 = Boolean(priv.是否经历初夜);
  }
  delete priv.是否经历初夜;
  return priv;
}

/**
 * 初夜单向锁：旧状态为 true 时禁止新状态回退为 false
 * @param {Record<string, any> | null | undefined} oldPriv
 * @param {Record<string, any> | null | undefined} newPriv
 */
export function lockFirstNightFlag(oldPriv, newPriv) {
  if (!oldPriv || !newPriv || typeof newPriv !== 'object') return;
  const wasDone = Boolean(oldPriv.已经历初夜 ?? oldPriv.是否经历初夜);
  if (wasDone && !Boolean(newPriv.已经历初夜)) {
    newPriv.已经历初夜 = true;
  }
}

/**
 * 在派生计算阶段归一化角色归属（牵绊/同伴）并迁移初夜字段
 * @param {Record<string, any>} char
 */
export function normalizeCharacterAffiliation(char) {
  if (!char || typeof char !== 'object') return;
  if (isActivelyInSex(char)) {
    char.归属 = '牵绊';
  } else if (char.归属 !== '牵绊' && char.归属 !== '同伴') {
    const hasPrivObj = Boolean(char.私密资料 || char.性爱状态);
    if (char.性别 === '男' && isBlankPrivateModule(char) && !hasIntimateRelationLabel(char)) {
      char.归属 = '同伴';
      delete char.性爱状态;
      delete char.私密资料;
    } else {
      char.归属 = hasPrivObj ? '牵绊' : '同伴';
    }
  }
  migrateFirstNightFlag(char.私密资料);
}

/**
 * 在 MVU 变量更新守卫中拦截新建男性角色误入牵绊并清理同伴空白私密模块
 * @param {Record<string, any>} char
 * @param {{ isNewlyAdded?: boolean, isUserBondEdit?: boolean, name?: string }} [opts]
 */
export function guardCharacterAffiliation(char, { isNewlyAdded = false, isUserBondEdit = false, name = '' } = {}) {
  if (!char || typeof char !== 'object') return;
  if (isActivelyInSex(char)) {
    char.归属 = '牵绊';
    return;
  }
  if (isUserBondEdit) return;
  const blankPriv = isBlankPrivateModule(char);
  if (!blankPriv) return;
  if (isNewlyAdded && char.性别 === '男' && !hasIntimateRelationLabel(char)) {
    if (char.归属 === '牵绊' || char.性爱状态 || char.私密资料) {
      console.warn('[StoryCtrl] 拦截新建男性角色误入牵绊，已自动归入同伴:', name);
    }
    char.归属 = '同伴';
    delete char.性爱状态;
    delete char.私密资料;
    return;
  }
  if (char.归属 === '同伴' && (char.性爱状态 || char.私密资料)) {
    delete char.性爱状态;
    delete char.私密资料;
  }
}

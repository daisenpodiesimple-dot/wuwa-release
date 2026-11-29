async function logicScanContext(localData, roundWb) {
  if (!window.TavernHelper) return;
  try {

    // 🔒 如果输入覆盖活跃（5.互动角色有内容），跳过变量上下文扫描
    // 保证 5.互动角色优先级高于变量在场形态
    if (typeof inputOverrideActive !== "undefined" && inputOverrideActive) {
      console.log("[WuWa Logic] 🛡️ 输入覆盖活跃中，跳过变量上下文扫描");
      return;
    }

    let maxProCount = 3;
    let tempLiteChars = [];
    let manualProSeenPresent = [];
    let tempLiteSeenPresent = []; // 记录暂时 Lite 角色是否已实际出场过
    let nextEventSeen = []; // 记录曾经被下一事件节点提及过的角色（用于降级判定）
    let nextEventEvictedAt = {}; // 记录角色变为 evictedNextEvent 的时间戳（毫秒），用于3分钟宽限期
    try {
      const globals = await getVariables({ type: "global" });
      if (globals && globals.wuwa_max_pro_count !== undefined) {
        maxProCount = parseInt(globals.wuwa_max_pro_count, 10);
      }
      if (globals && Array.isArray(globals.wuwa_temp_lite_chars)) {
        tempLiteChars = globals.wuwa_temp_lite_chars;
      }
      if (globals && Array.isArray(globals.wuwa_manual_pro_seen_present)) {
        manualProSeenPresent = globals.wuwa_manual_pro_seen_present;
      }
      if (globals && Array.isArray(globals.wuwa_temp_lite_seen_present)) {
        tempLiteSeenPresent = globals.wuwa_temp_lite_seen_present;
      }
      if (globals && Array.isArray(globals.wuwa_next_event_seen)) {
        nextEventSeen = globals.wuwa_next_event_seen;
      }
      if (
        globals &&
        globals.wuwa_next_event_evicted_at &&
        typeof globals.wuwa_next_event_evicted_at === "object"
      ) {
        nextEventEvictedAt = globals.wuwa_next_event_evicted_at;
      }
    } catch (e) {}

    const vars = await TavernHelper.getVariables({
      type: "message",
      message_id: -1,
    });
    const femaleChars = _.get(vars, "stat_data.女性角色") || {};
    const nextEventText =
      _.get(vars, "stat_data.即将进行的下一个事件节点", "") || "";
    const ops = [];
    const mode = SWITCHER_STATE.simpTradMode;

    const customRoverActive = await shouldBlockRoverEntries();

    // ========== 第一阶段：收集所有角色的在场状态和好感度 ==========
    const allCharInfos = []; // { char, isPresent, affinity, category }

    localData.pairs.forEach((char) => {
      // 🎭 自定义漂泊者模式：漂泊者词条已被「主角自设档案」取代，强制关闭并跳过
      if (customRoverActive && isRoverPairEntry(char)) {
        if (char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      // 🔤 简繁过滤：非当前模式的词条跳过，并确保关闭
      if (char.simpTrad === "simp" && mode === "trad") {
        // 繁体模式下，简体词条保持关闭
        if (char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      if (char.simpTrad === "trad" && mode === "simp") {
        // 简体模式下，繁体词条保持关闭
        if (char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: false });
        return;
      }

      // 如果角色的 Pro 和 Lite 都被用户手动关闭，自动逻辑完全跳过（不自动开启）
      if (!char.proEnabled && !char.liteEnabled && (char.proUid || char.liteUid)) {
        return;
      }
      const proKeys =
        char.proStrategy && Array.isArray(char.proStrategy.keys)
          ? char.proStrategy.keys
          : [];

      let isPresent = false;
      let affinity = 40;

      if (proKeys.length > 0) {
        const femaleNames = Object.keys(femaleChars);
        for (let name of femaleNames) {
          const nameLower = name.toLowerCase();
          if (proKeys.some((key) => nameLower.includes(key.toLowerCase()))) {
            const charData = femaleChars[name];
            let charPresent = _.get(charData, "是否在场", false);
            if (typeof charPresent === "string") {
              const lower = charPresent.toLowerCase();
              charPresent =
                lower === "true" || lower === "yes" || lower === "1";
            }
            if (charPresent) {
              isPresent = true;
              const charAffinity = Number(_.get(charData, "好感度", 40)) || 40;
              if (charAffinity > affinity) affinity = charAffinity;
            }
          }
        }
      } else {
        const charName = char.coreKey;
        let charData = femaleChars[charName];
        if (!charData) {
          const fuzzyKey = Object.keys(femaleChars).find(
            (key) => key.includes(charName) || charName.includes(key),
          );
          if (fuzzyKey) charData = femaleChars[fuzzyKey];
        }
        if (charData) {
          let present = _.get(charData, "是否在场", false);
          if (typeof present === "string") {
            const lower = present.toLowerCase();
            present = lower === "true" || lower === "yes" || lower === "1";
          }
          isPresent = present;
          affinity = Number(_.get(charData, "好感度", 40)) || 40;
        }
      }

      // 分类：
      // - pinned: ⭐永久Pro，不占名额
      // - manualPro: 🔒手动临时Pro，占名额，视为在场（优先级高于自动）
      // - autoCandidate: 在场但非pinned非manualPro → 自动候选
      // - tempLite: 在场但被手动锁定为Lite → 不参与Pro分配，离场后自动解除
      // - nextEventCandidate: 不在场但在"即将进行的下一个事件节点"中被提及 → 与在场候选共同竞争名额（在场优先）
      // - absentSticky: 不在场但当前是Pro（非pinned非manualPro）→ 粘性Pro
      // - evictedNextEvent: 曾被下一节点提及、本轮不再被提及、当前是Pro → 低于粘性，最易淘汰
      // - absentLite: 不在场且不是Pro
      let category = "autoCandidate";
      if (char.isPinned) {
        category = "pinned";
      } else if (char.isManualPro) {
        if (isPresent) {
          // 手动Pro角色实际在场 → 记录"已见在场"，保持manualPro
          category = "manualPro";
          if (!manualProSeenPresent.includes(char.coreKey)) {
            manualProSeenPresent.push(char.coreKey);
          }
        } else if (manualProSeenPresent.includes(char.coreKey)) {
          // 手动Pro角色已离场（曾经在场过）→ 降级，不再视为manualPro
          // 将在第二阶段附清理中从 wuwa_manual_pro_chars 和 seen_present 中移除
          category = char.proEnabled ? "absentSticky" : "absentLite";
        } else {
          // 手动Pro角色从未到场过 → 保持manualPro高优先级
          category = "manualPro";
        }
      } else if (isPresent && tempLiteChars.includes(char.coreKey)) {
        category = "tempLite"; // 在场但被手动锁定为Lite
        // 同时标记该角色已出场，用于后续退场清理
        if (!tempLiteSeenPresent.includes(char.coreKey)) {
          tempLiteSeenPresent.push(char.coreKey);
        }
      } else if (!isPresent) {
        // 检查是否在"即将进行的下一个事件节点"中被提及
        let mentionedInNextEvent = false;
        if (nextEventText) {
          if (proKeys.length > 0) {
            mentionedInNextEvent = proKeys.some((key) =>
              nextEventText.includes(key),
            );
          } else {
            mentionedInNextEvent =
              nextEventText.includes(char.coreKey) ||
              nextEventText.includes(char.displayName);
          }

          // [新增] 拦截：如果匹配成功，且当前词条为漂泊者，则检查 NPC漂泊者.是否存在 变量
          if (mentionedInNextEvent) {
            let isRoverEntry =
              char.coreKey.includes("漂泊者") ||
              char.displayName.includes("漂泊者") ||
              char.displayName.includes("男漂") ||
              char.displayName.includes("女漂");
            if (!isRoverEntry && proKeys.length > 0) {
              isRoverEntry = proKeys.some(
                (key) =>
                  key.includes("漂泊者") ||
                  key.includes("男漂") ||
                  key.includes("女漂"),
              );
            }
            if (isRoverEntry) {
              const npcRoverVar = _.get(vars, "stat_data.NPC漂泊者.是否存在");
              let isNpcRoverExist = true; // 默认假设存在，除非变量明确为 false
              if (
                npcRoverVar === false ||
                (typeof npcRoverVar === "string" &&
                  ["false", "no", "0"].includes(
                    npcRoverVar.toLowerCase().trim(),
                  ))
              ) {
                isNpcRoverExist = false;
              }
              if (!isNpcRoverExist) {
                mentionedInNextEvent = false;
                console.log(
                  `[WuWa Logic] 🛡️ 变量显示NPC漂泊者不存在，已拒绝下一节点中的漂泊者匹配`,
                );
              }
            }
          }
        }

        // evictedNextEvent 宽限期（毫秒）：被预告但未登场、预告消失后，给3分钟等它登场，到期强制 Lite
        const EVICTED_GRACE_MS = 3 * 60 * 1000;
        // 如果角色在暂时 Lite 锁定名单中，即使被下一事件节点提及也不能成为候选，强制归为 Lite
        // 同时清除其下一节点历史和降级计时（手动 Lite 即打入冷宫，不再保留预告记忆）
        if (tempLiteChars.includes(char.coreKey)) {
          category = "absentLite";
          const _tl = nextEventSeen.indexOf(char.coreKey);
          if (_tl >= 0) nextEventSeen.splice(_tl, 1);
          if (nextEventEvictedAt.hasOwnProperty(char.coreKey))
            delete nextEventEvictedAt[char.coreKey];
        } else if (mentionedInNextEvent) {
          category = "nextEventCandidate"; // 不在场但被下一事件节点提及（优先于粘性）
          if (!nextEventSeen.includes(char.coreKey))
            nextEventSeen.push(char.coreKey);
          // 重新被提及 → 清除降级计时（重置）
          if (nextEventEvictedAt.hasOwnProperty(char.coreKey))
            delete nextEventEvictedAt[char.coreKey];
        } else if (char.proEnabled && nextEventSeen.includes(char.coreKey)) {
          // 曾被下一节点提及、本轮不再被提及、当前是Pro → 进入降级宽限期
          const now = Date.now();
          const evictedAt = nextEventEvictedAt[char.coreKey];
          if (evictedAt && now - evictedAt >= EVICTED_GRACE_MS) {
            // 宽限期已过仍未登场 → 打入冷宫，强制 Lite
            category = "absentLite";
            // 惩罚执行完毕，清除历史标记
            const i1 = nextEventSeen.indexOf(char.coreKey);
            if (i1 >= 0) nextEventSeen.splice(i1, 1);
            if (nextEventEvictedAt.hasOwnProperty(char.coreKey))
              delete nextEventEvictedAt[char.coreKey];
            console.log(
              `[WuWa Logic] ⏰ 降级宽限期到期：${char.displayName} 已强制降为 Lite`,
            );
          } else {
            // 宽限期内：保持 Pro 但优先级最低（易被挤），并记录开始计时
            if (!evictedAt) nextEventEvictedAt[char.coreKey] = now;
            category = "evictedNextEvent";
          }
        } else if (char.proEnabled) {
          category = "absentSticky"; // 不在场但当前是Pro（粘性保留）
        } else {
          category = "absentLite"; // 不在场且不是Pro
        }
      }

      // 角色实际在场 → 洗白：从下一节点历史和降级计时中清除（登场即原谅）
      if (isPresent) {
        const _i = nextEventSeen.indexOf(char.coreKey);
        if (_i >= 0) nextEventSeen.splice(_i, 1);
        if (nextEventEvictedAt.hasOwnProperty(char.coreKey))
          delete nextEventEvictedAt[char.coreKey];
      }
      // 兜底：角色当前不是 Pro（含手动 Lite、被自动踢成 Lite 等）却在下一节点历史里 → 清除历史
      // 避免"手动开 Pro 又被 evictedNextEvent 自动踢"的循环
      if (!char.proEnabled && nextEventSeen.includes(char.coreKey)) {
        const _j = nextEventSeen.indexOf(char.coreKey);
        if (_j >= 0) nextEventSeen.splice(_j, 1);
        if (nextEventEvictedAt.hasOwnProperty(char.coreKey))
          delete nextEventEvictedAt[char.coreKey];
      }

      allCharInfos.push({ char, isPresent, affinity, category });
    });

    // ========== 第二阶段：队列式Pro分配（含淘汰机制）==========

    // 1. 永久Pro角色：全部Pro（不占名额）
    const pinnedChars = allCharInfos.filter((c) => c.category === "pinned");

    // 2. 手动Pro角色：按优先级排序后，受上限约束
    const allManualProChars = allCharInfos.filter(
      (c) => c.category === "manualPro",
    );
    // manualProIndex 越小 = 越晚加入 = 优先级越高 (LIFO)
    allManualProChars.sort(
      (a, b) => a.char.manualProIndex - b.char.manualProIndex,
    );
    // 受上限约束：最多保留 maxProCount 个手动Pro
    const manualProChars = allManualProChars.slice(0, maxProCount);
    const overflowedManualChars = allManualProChars.slice(maxProCount);
    const manualCount = manualProChars.length;

    // 溢出的手动Pro角色强制降级到自动候选池参与淘汰
    overflowedManualChars.forEach((c) => {
      c.category = "autoCandidate";
      c.isPresent = true; // 视为在场（本来就在队列里）
      allCharInfos.find(
        (info) => info.char.coreKey === c.char.coreKey,
      ).category = "autoCandidate";
    });

    // 3. 剩余可用名额
    const remainingSlots = Math.max(0, maxProCount - manualCount);

    // 4. 自动候选角色（在场，非pinned非manualPro，非暂时Lite）
    //    排序规则：好感度从高到低；同好感度按名字 A→Z（淘汰时从 Z 开始淘汰）
    const autoCandidates = allCharInfos.filter(
      (c) => c.category === "autoCandidate",
    );
    autoCandidates.sort((a, b) => {
      if (b.affinity !== a.affinity) return b.affinity - a.affinity;
      // 同好感度：A 在前（保留），Z 在后（淘汰）
      return a.char.displayName.localeCompare(b.char.displayName, "zh-CN");
    });

    // 4.5 下一事件节点候选角色（不在场但被"即将进行的下一个事件节点"提及）
    //     与在场候选共同竞争名额，但优先级低于在场角色
    const nextEventCandidates = allCharInfos.filter(
      (c) => c.category === "nextEventCandidate",
    );
    nextEventCandidates.sort((a, b) => {
      if (b.affinity !== a.affinity) return b.affinity - a.affinity;
      return a.char.displayName.localeCompare(b.char.displayName, "zh-CN");
    });

    // 4.6 降级候选：曾经被下一节点提及、本轮不再被提及、当前是Pro
    //     优先级低于粘性Pro，最易被淘汰
    const evictedNextEventChars = allCharInfos.filter(
      (c) => c.category === "evictedNextEvent",
    );
    evictedNextEventChars.sort((a, b) => {
      if (b.affinity !== a.affinity) return b.affinity - a.affinity;
      return a.char.displayName.localeCompare(b.char.displayName, "zh-CN");
    });

    // 5. 不在场但当前是Pro的粘性角色
    //    排序规则：好感度从高到低；同好感度按名字 A→Z（淘汰时从 Z 开始淘汰）
    const absentStickyChars = allCharInfos.filter(
      (c) => c.category === "absentSticky",
    );
    absentStickyChars.sort((a, b) => {
      if (b.affinity !== a.affinity) return b.affinity - a.affinity;
      return a.char.displayName.localeCompare(b.char.displayName, "zh-CN");
    });

    // 6. 不在场且不是Pro的角色（必然是Lite）
    const absentLiteChars = allCharInfos.filter(
      (c) => c.category === "absentLite",
    );

    // 7. 合并候选池：在场autoCandidate + 下一节点候选，共同竞争 remainingSlots
    //    优先级：在场角色 > 下一节点候选（同好感度时在场排前）
    const mergedCandidates = [...autoCandidates, ...nextEventCandidates];
    mergedCandidates.sort((a, b) => {
      // 在场优先：isPresent true 排前
      if (a.isPresent !== b.isPresent) return a.isPresent ? -1 : 1;
      if (b.affinity !== a.affinity) return b.affinity - a.affinity;
      return a.char.displayName.localeCompare(b.char.displayName, "zh-CN");
    });
    const mergedProChars = mergedCandidates.slice(0, remainingSlots);
    const mergedLiteCandidates = mergedCandidates.slice(remainingSlots);
    // 拆分回 auto/nextEvent 以兼容后续变量名
    const autoProChars = mergedProChars.filter(
      (c) => c.category === "autoCandidate",
    );
    const autoLiteCandidates = mergedLiteCandidates.filter(
      (c) => c.category === "autoCandidate",
    );
    let nextEventProChars = mergedProChars.filter(
      (c) => c.category === "nextEventCandidate",
    );
    let nextEventLiteChars = mergedLiteCandidates.filter(
      (c) => c.category === "nextEventCandidate",
    );

    // 8. 🔧 粘性Pro名额：合并候选填完后剩余名额给粘性，再剩余给降级候选
    const usedByMerged = mergedProChars.length;
    const stickySlots = Math.max(0, remainingSlots - usedByMerged);
    const stickyProChars = absentStickyChars.slice(0, stickySlots);
    const evictedStickyChars = absentStickyChars.slice(stickySlots); // 被淘汰的粘性角色 → 降级为Lite
    // 8.5 降级候选名额：粘性填完后仍有剩余，才保留降级候选的Pro
    const evictedNextRemainingSlots = Math.max(
      0,
      stickySlots - stickyProChars.length,
    );
    const evictedNextProChars = evictedNextEventChars.slice(
      0,
      evictedNextRemainingSlots,
    );
    const evictedNextLiteChars = evictedNextEventChars.slice(
      evictedNextRemainingSlots,
    );

    // ========== 第二阶段附：清理暂时Lite名单 + 手动Pro离场降级 ==========

    // 1. 暂时Lite清理：仅移除已出场且已离场的角色（必须经历完整 in→out 过程）
    const tempLiteToRemove = [];
    allCharInfos.forEach((info) => {
      if (
        tempLiteChars.includes(info.char.coreKey) &&
        !info.isPresent &&
        tempLiteSeenPresent.includes(info.char.coreKey)
      ) {
        tempLiteToRemove.push(info.char.coreKey);
      }
    });

    // 2. 手动Pro离场降级：检测曾经在场但现在离场的手动Pro角色

    const manualProToRemove = [];
    allCharInfos.forEach((info) => {
      if (
        info.char.isManualPro &&
        !info.isPresent &&
        manualProSeenPresent.includes(info.char.coreKey)
      ) {
        manualProToRemove.push(info.char.coreKey);
      }
    });

    // 3. 合并写入全局变量（统一处理所有需要持久化的变更）
    const updateVars = {};

    // 3a. 暂时Lite清理（同时清理已出场记录）
    if (tempLiteToRemove.length > 0) {
      tempLiteChars = tempLiteChars.filter(
        (k) => !tempLiteToRemove.includes(k),
      );
      tempLiteSeenPresent = tempLiteSeenPresent.filter(
        (k) => !tempLiteToRemove.includes(k),
      );
      updateVars.wuwa_temp_lite_chars = tempLiteChars;
      updateVars.wuwa_temp_lite_seen_present = tempLiteSeenPresent;
      console.log(
        "[WuWa Logic] 🧹 暂时Lite清理：已移除离场角色",
        tempLiteToRemove,
      );
    } else {
      // 没有要移除的角色，但仍需持久化 seen_present（可能有新增记录）
      // 此处在 3d 中无变化时不会写入，但我们仍需确保新增的 seen 记录被保存
    }

    // （在统一写入前）无条件检查 temp_lite_seen_present 是否需要持久化（无论清理与否）
    try {
      const gl = await getVariables({ type: "global" });
      const existingTempLiteSeen =
        gl && Array.isArray(gl.wuwa_temp_lite_seen_present)
          ? gl.wuwa_temp_lite_seen_present
          : [];
      const hasNewTempLiteSeen = tempLiteSeenPresent.some(
        (k) => !existingTempLiteSeen.includes(k),
      );
      const hasRemovedTempLiteSeen = existingTempLiteSeen.some(
        (k) => !tempLiteSeenPresent.includes(k),
      );
      if (hasNewTempLiteSeen || hasRemovedTempLiteSeen) {
        updateVars.wuwa_temp_lite_seen_present = tempLiteSeenPresent;
      }
    } catch (e) {}

    // 3b. 手动Pro离场降级
    if (manualProToRemove.length > 0) {
      let currentManualPro = [];
      try {
        const gl = await getVariables({ type: "global" });
        if (gl && Array.isArray(gl.wuwa_manual_pro_chars)) {
          currentManualPro = gl.wuwa_manual_pro_chars;
        }
      } catch (e) {}
      updateVars.wuwa_manual_pro_chars = currentManualPro.filter(
        (k) => !manualProToRemove.includes(k),
      );
      console.log("[WuWa Logic] 🔓 手动Pro离场降级：已移除", manualProToRemove);
    }

    // 3c. seen_present 持久化（无条件检查：新增记录或移除记录都需要写回）
    try {
      const gl = await getVariables({ type: "global" });
      const existing =
        gl && Array.isArray(gl.wuwa_manual_pro_seen_present)
          ? gl.wuwa_manual_pro_seen_present
          : [];
      // 计算最终值：本轮累积的 seen_present 减去需要移除的
      const finalSeenPresent = manualProSeenPresent.filter(
        (k) => !manualProToRemove.includes(k),
      );
      // 判断是否有变化（新增或移除）
      const hasNewEntries = finalSeenPresent.some((k) => !existing.includes(k));
      const hasRemovedEntries = existing.some(
        (k) => !finalSeenPresent.includes(k),
      );
      if (hasNewEntries || hasRemovedEntries) {
        updateVars.wuwa_manual_pro_seen_present = finalSeenPresent;
      }
    } catch (e) {}

    // 3c2. nextEventSeen / nextEventEvictedAt 持久化（用 updateVariablesWith 显式 set/unset，避免 lodash 深合并导致空对象无法清空旧键）
    // 【优化】内容无变化时跳过写入：这两者绝大多数轮次不变，消除每秒一次的全局变量硬写
    const nextEventSnap = JSON.stringify(nextEventSeen) + '|' + Object.keys(nextEventEvictedAt).sort().map((k) => k + ':' + nextEventEvictedAt[k]).join(',');
    if (nextEventSnap !== lastNextEventSnapshot) {
      lastNextEventSnapshot = nextEventSnap;
      try {
        await updateVariablesWith(
          (v) => {
            // nextEventSeen：以本轮内存为准整体替换
            _.set(v, "wuwa_next_event_seen", [...nextEventSeen]);
            // nextEventEvictedAt：以本轮内存为准整体替换（空对象时用 unset 彻底删除键，否则 set）
            if (Object.keys(nextEventEvictedAt).length === 0) {
              _.unset(v, "wuwa_next_event_evicted_at");
            } else {
              _.set(v, "wuwa_next_event_evicted_at", { ...nextEventEvictedAt });
            }
            return v;
          },
          { type: "global" },
        );
      } catch (e) {
        console.warn("[WuWa Logic] nextEventSeen/evictedAt 持久化失败:", e);
      }
    }

    // 3d. 一次性写入（用 updateVariablesWith + _.set 整体替换每个键，避免深合并导致数组/对象清不干净）
    if (Object.keys(updateVars).length > 0) {
      try {
        await updateVariablesWith(
          (v) => {
            for (const k in updateVars) {
              if (
                updateVars[k] === null ||
                (Array.isArray(updateVars[k]) && updateVars[k].length === 0)
              ) {
                _.unset(v, k);
              } else {
                _.set(v, k, updateVars[k]);
              }
            }
            return v;
          },
          { type: "global" },
        );
      } catch (e) {}
    }

    // ========== 第三阶段：生成 ops ==========
    // 需要开启Pro的角色：pinned + manualPro + autoPro + nextEventPro + stickyPro（受名额约束后）
    // 需要开启Lite的角色：autoLiteCandidates + nextEventLiteChars + absentLiteChars + evictedStickyChars + tempLite角色

    const shouldBePro = new Set([
      ...pinnedChars.map((c) => c.char.coreKey),
      ...manualProChars.map((c) => c.char.coreKey),
      ...autoProChars.map((c) => c.char.coreKey),
      ...nextEventProChars.map((c) => c.char.coreKey),
      ...stickyProChars.map((c) => c.char.coreKey),
      ...evictedNextProChars.map((c) => c.char.coreKey),
    ]);

    // 为所有角色生成 ops
    allCharInfos.forEach((info) => {
      const char = info.char;
      const shouldPro = shouldBePro.has(char.coreKey);

      if (shouldPro) {
        if (!char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: true });
        if (char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: false });
      } else {
        if (!char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: true });
        if (char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: false });
      }
    });

    if (ops.length > 0) {
      if (shouldAbortChange(localData, ops)) return;
      console.log(
        `[WuWa Loop] Variable Change Detected (Context): ${ops.length} 条更新 | 永久Pro:${pinnedChars.length} 手动Pro:${manualCount} 自动Pro:${autoProChars.length} 事件节点Pro:${nextEventProChars.length} 粘性Pro:${stickyProChars.length} 降级Pro:${evictedNextProChars.length} 淘汰粘性:${evictedStickyChars.length} 暂时Lite:${allCharInfos.filter((c) => c.category === "tempLite").length} 上限:${maxProCount}`,
      );

      if (roundWb) {
        ops.forEach((op) => roundWb.enables.set(op.uid, op.enable));
      } else {
        await applyChanges(localData.pairs[0].bookName, ops, true);
      }
    }
  } catch (error) {
    console.error("[WuWa Logic] Variable scan error:", error);
  }
}

let lastInputMemory = "";
let lastNextEventSnapshot = ""; // 3c2 持久化守卫：上一次写入的 nextEventSeen/evictedAt 快照
// [新增] 输入覆盖活跃标记：当5.互动角色有内容时置为 true，阻止变量上下文扫描改写Pro
let inputOverrideActive = false;


async function logicScanInput(localData) {
  const $input = $("#send_textarea");
  const val = $input.val();
  if (
    !val ||
    typeof val !== "string" ||
    !val.includes("[系统指令：生成开场剧情]")
  ) {
    if (lastInputMemory !== "" && (!val || val.trim() === "")) {
      lastInputMemory = "";
      inputOverrideActive = false; // 输入已清除，释放覆盖标记
    }
    return false;
  }

  // [新增] 开场指令触发时，清空手动Pro队列、暂时Lite名单和已见在场记录
  try {
    await updateVariablesWith(
      (v) => {
        _.set(v, "wuwa_manual_pro_chars", []);
        _.set(v, "wuwa_temp_lite_chars", []);
        _.set(v, "wuwa_manual_pro_seen_present", []);
        _.set(v, "wuwa_temp_lite_seen_present", []);
        _.set(v, "wuwa_next_event_seen", []);
        _.unset(v, "wuwa_next_event_evicted_at");
        return v;
      },
      { type: "global" },
    );
    console.log(
      "[WuWa Logic] 🧹 开场指令触发，已清空手动Pro队列、暂时Lite名单、已见在场记录、下一节点历史和降级计时",
    );
  } catch (e) {}

  const charMatch = val.match(/5\.\s*互动角色：(.*?)\n/);
  if (charMatch && charMatch[1]) {
    const targetStr = charMatch[1].trim();
    // 如果目标未变且非空，保持当前Pro状态，不重复操作
    if (targetStr === lastInputMemory) return true;
    // 如果互动角色为"暂无"或空，仍视为输入覆盖活跃（阻止变量扫描改写）
    if (targetStr === "暂无" || !targetStr) {
      inputOverrideActive = true;
      return true;
    }

    lastInputMemory = targetStr;
    inputOverrideActive = true; // 🔒 标记输入覆盖活跃，变量在场变化不改变Pro

    const targets = targetStr
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ops = [];
    const customRoverActive = await shouldBlockRoverEntries();
    const mode = SWITCHER_STATE.simpTradMode;
    localData.pairs.forEach((p) => {
      // 🎭 自定义漂泊者模式：漂泊者词条已被「主角自设档案」取代，强制关闭并跳过
      if (customRoverActive && isRoverPairEntry(p)) {
        if (p.proEnabled && p.proUid)
          ops.push({ uid: p.proUid, enable: false });
        if (p.liteEnabled && p.liteUid)
          ops.push({ uid: p.liteUid, enable: false });
        return;
      }
      // 🔤 简繁过滤：非当前模式的词条跳过，不参与匹配
      if (p.simpTrad === "simp" && mode === "trad") return;
      if (p.simpTrad === "trad" && mode === "simp") return;

      let isTarget = false;
      // 读取 Pro 条目的关键词列表
      const proKeys =
        p.proStrategy && Array.isArray(p.proStrategy.keys)
          ? p.proStrategy.keys
          : [];
      if (proKeys.length > 0) {
        // 有关键词：检查targets中的名字是否包含任意关键词
        isTarget = targets.some((t) => proKeys.some((key) => t.includes(key)));
      } else {
        // 无关键词：回退到原逻辑，使用条目名称核心词或显示名匹配
        isTarget = targets.some(
          (t) => p.displayName.includes(t) || p.coreKey.includes(t),
        );
      }

      if (isTarget) {
        // 🔓 5.互动角色不受Pro上限约束，直接开启Pro
        if (p.proUid) ops.push({ uid: p.proUid, enable: true });
        if (p.liteUid) ops.push({ uid: p.liteUid, enable: false });
      } else {
        if (p.liteUid) ops.push({ uid: p.liteUid, enable: true });
        if (p.proUid) ops.push({ uid: p.proUid, enable: false });
      }
    });
    if (ops.length > 0) {
      // 5.互动角色场景下跳过 shouldAbortChange 检查（不受全灭拦截）
      console.log(
        `[WuWa Logic] 🎯 开场指令接管：互动角色 [${targets.join(", ")}]，共${ops.length}条更新（不受Pro上限约束）`,
      );
      await applyChanges(localData.pairs[0].bookName, ops, true);
    }
    return true;
  }

  // 即使没匹配到 5.互动角色，只要命令仍在输入框就阻止变量扫描
  inputOverrideActive = true;
  return true;
}

// ==================== [新增] 楼层0强制同步 ====================
async function logicScanFloorZero(localData) {
  try {

    // 检查最新楼层是否为 0 层
    const latestMessages = getChatMessages(-1);

    if (!latestMessages || latestMessages.length === 0) return false;

    const latestMsg = latestMessages[0];
    if (latestMsg.message_id !== 0) return false;

    // 最新楼层是 0 层，读取该层变量中的角色在场状态
    const floorZeroVars = latestMsg.data || {};
    const femaleChars = _.get(floorZeroVars, "stat_data.女性角色") || {};

    // 检查是否有任何角色在场
    let hasPresent = false;
    for (let charName of Object.keys(femaleChars)) {
      const charData = femaleChars[charName];
      let present = _.get(charData, "是否在场", false);
      if (typeof present === "string") {
        const lower = present.toLowerCase();
        present = lower === "true" || lower === "yes" || lower === "1";
      }
      if (present) {
        hasPresent = true;
        break;
      }
    }

    if (!hasPresent) return false; // 无人在场，不需要干预

    // 有角色在场：清空手动Pro队列、暂时Lite名单和已见在场记录
    await updateVariablesWith(
      (v) => {
        _.set(v, "wuwa_manual_pro_chars", []);
        _.set(v, "wuwa_temp_lite_chars", []);
        _.set(v, "wuwa_manual_pro_seen_present", []);
        _.set(v, "wuwa_temp_lite_seen_present", []);
        _.set(v, "wuwa_next_event_seen", []);
        _.unset(v, "wuwa_next_event_evicted_at");
        return v;
      },
      { type: "global" },
    );
    console.log(
      "[WuWa Logic] 🏠 楼层0强制同步：已清空手动Pro队列、暂时Lite名单、已见在场记录、下一节点历史和降级计时",
    );

    const customRoverActive = await shouldBlockRoverEntries();

    // 强制只开启在场角色的Pro条目，其余一律Lite
    const ops = [];
    const mode = SWITCHER_STATE.simpTradMode;

    localData.pairs.forEach((char) => {
      // 🎭 自定义漂泊者模式：漂泊者词条已被「主角自设档案」取代，强制关闭并跳过
      if (customRoverActive && isRoverPairEntry(char)) {
        if (char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      // 🔤 简繁过滤
      if (char.simpTrad === "simp" && mode === "trad") return;
      if (char.simpTrad === "trad" && mode === "simp") return;
      // ⭐ 永久Pro角色不干预
      if (char.isPinned) return;

      const proKeys =
        char.proStrategy && Array.isArray(char.proStrategy.keys)
          ? char.proStrategy.keys
          : [];
      let isPresent = false;

      if (proKeys.length > 0) {
        const femaleNames = Object.keys(femaleChars);
        for (let name of femaleNames) {
          const nameLower = name.toLowerCase();
          if (proKeys.some((key) => nameLower.includes(key.toLowerCase()))) {
            const charData = femaleChars[name];
            let charPresent = _.get(charData, "是否在场", false);
            if (typeof charPresent === "string") {
              const lower = charPresent.toLowerCase();
              charPresent =
                lower === "true" || lower === "yes" || lower === "1";
            }
            if (charPresent) {
              isPresent = true;
              break;
            }
          }
        }
      } else {
        const charName = char.coreKey;
        let charData = femaleChars[charName];
        if (!charData) {
          const fuzzyKey = Object.keys(femaleChars).find(
            (key) => key.includes(charName) || charName.includes(key),
          );
          if (fuzzyKey) charData = femaleChars[fuzzyKey];
        }
        if (charData) {
          let present = _.get(charData, "是否在场", false);
          if (typeof present === "string") {
            const lower = present.toLowerCase();
            present = lower === "true" || lower === "yes" || lower === "1";
          }
          isPresent = present;
        }
      }

      if (isPresent) {
        if (!char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: true });
        if (char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: false });
      } else {
        if (!char.liteEnabled && char.liteUid)
          ops.push({ uid: char.liteUid, enable: true });
        if (char.proEnabled && char.proUid)
          ops.push({ uid: char.proUid, enable: false });
      }
    });

    if (ops.length > 0) {
      console.log(`[WuWa Logic] 🏠 楼层0强制同步：${ops.length} 条更新`);
      await applyChanges(localData.pairs[0].bookName, ops, true);
    }
    return true; // 返回 true 表示已接管，无需继续常规扫描
  } catch (e) {
    console.error("[WuWa Logic] Floor zero scan error:", e);
    return false;
  }
}

// ==================== 世界书写入串行队列 ====================
// 手动(条目tab/悬浮窗按钮)与自动(心跳)都可能调用 updateWorldbookWith，
// 该 API 每次调用都会深克隆整个世界书。若不串行，两个写会基于各自的旧快照并行，
// 造成丢失更新 + 内存峰值。统一走此队列，任何时刻只有一个写在执行。
let wbWriteChain = Promise.resolve();
function wbWriteQueue(fn) {
  const p = wbWriteChain.then(fn, fn);
  wbWriteChain = p.catch(() => {});
  return p;
}

// ==================== 全局心跳 (Master Loop) ====================
let masterLoopTimer = null;
let lastActiveStoryIds = "";

// 心跳轮内世界书合并写入：把一轮心跳里 Pro/Lite(enabled) 与蓝灯(strategy) 的改动
// 合并成一次 updateWorldbookWith（每次调用都会深克隆整个世界书，减少调用次数即减少卡顿）
async function flushRoundWorldbookPatch(roundWb) {
  if (!roundWb || (roundWb.enables.size === 0 && roundWb.strategies.size === 0)) return;
  let bookName = null;
  try {
    if (currentData && currentData.pairs && currentData.pairs.length > 0) {
      bookName = currentData.pairs[0].bookName;
    } else {
      const charBooks = getCharWorldbookNames("current");
      if (charBooks && charBooks.primary) bookName = charBooks.primary;
    }
  } catch (e) { return; }
  if (!bookName) return;
  try {
    await wbWriteQueue(() =>
      updateWorldbookWith(
        bookName,
        (entries) =>
          entries.map((e) => {
            let out = e;
            if (roundWb.enables.has(e.uid)) out = { ...out, enabled: roundWb.enables.get(e.uid) };
            if (roundWb.strategies.has(e.uid)) out = { ...out, strategy: roundWb.strategies.get(e.uid) };
            return out;
          }),
        { render: "immediate" },
      ),
    );
    setTimeout(() => {
      refreshFloatingWindowContent();
      refreshUIIfOpen();
    }, 300);
  } catch (e) {
    console.error("[WuWa Logic] 心跳轮内世界书合并写入失败:", e);
  }
}

// 🔤 简繁模式同步（独立函数）：用「術語糾正」词条开关状态作为世界书真实模式 ground truth，
// 与 SWITCHER_STATE.simpTradMode 不一致时触发一次全量切换。一致则不动，不干扰普通词条的手动开关。
// 供 masterLoop 在自动/非自动模式下都调用。
async function cleanupSimpTradEntries(cachedEntries) {
  try {
    // 用「術語糾正」词条的 enabled 作为世界书真实模式的 ground truth：开=繁体，关=简体
    let actualMode = null;
    try {
      const charBooks = getCharWorldbookNames("current");
      const myBook = charBooks && charBooks.primary;
      if (myBook) {
        // 优先用传入的缓存 entries，避免每秒重复拉世界书
        const entries = cachedEntries || await getWorldbook(myBook);
        const termEntry = entries && entries.find((e) => e.name && e.name.includes("術語糾正"));
        if (termEntry) actualMode = termEntry.enabled ? "trad" : "simp";
      }
    } catch (e) { /* 取不到就跳过本轮 */ }

    const expectMode = SWITCHER_STATE.simpTradMode;
    if (actualMode && actualMode !== expectMode) {
      // 世界书真实模式与期望模式不一致（被重置/重导入导致串台），触发一次全量切换
      console.log(`[WuWa 简繁] 🔄 检测到模式不一致(世界书=${actualMode === "simp" ? "简体" : "繁体"}, 期望=${expectMode === "simp" ? "简体" : "繁体"})，执行全量修正`);
      await executeSimpTradSwitch(expectMode, true);
    }

    // 扫描一次供 masterLoop 后续逻辑用最新数据
    const scanRes = await scanAndPairEntries();
    return scanRes.success ? scanRes : null;
  } catch (e) {
    console.warn("[WuWa 简繁] 心跳清理失败:", e);
    return null;
  }
}

// 心跳计数器：简繁/MVU 同步每 6 秒一次（masterLoop 3s 一次，每 2 tick）
let heartbeatTick = 0;

async function masterLoop() {
  let data = currentData;
  // 【修复】即使关闭自动模式，悬浮窗状态也要随剧情/手动开关刷新
  if (!SWITCHER_STATE.autoMode) {
    await floatScanAndRefresh(data);
    // 简繁/MVU 同步降频到每 6 秒一次（masterLoop 3s 一次，用计数器 mod）
    heartbeatTick = (heartbeatTick + 1) % 2;
    if (heartbeatTick === 0) {
      // 共享 entries：拉一次喂给简繁和 MVU，避免各拉一次
      let sharedEntries = null;
      try {
        const cb = getCharWorldbookNames("current");
        if (cb && cb.primary) sharedEntries = await getWorldbook(cb.primary);
      } catch (e) {}
      const cleanRes = await cleanupSimpTradEntries(sharedEntries);
      if (cleanRes) currentData = { pairs: cleanRes.pairs, stories: cleanRes.stories, summaries: cleanRes.summaries };
      await cleanupMvuModeEntries(sharedEntries);
    }
    return;
  }
  // 轮内世界书写入合并：本轮的 Pro/Lite 与蓝灯改动统一在轮末一次写入
  const roundWb = { enables: new Map(), strategies: new Map() };
  if (!data.pairs || data.pairs.length === 0) {
    const scanRes = await scanAndPairEntries();
    if (scanRes.success) {
      currentData = {
        pairs: scanRes.pairs,
        stories: scanRes.stories,
        summaries: scanRes.summaries,
      };
      data = currentData;
    } else return;
  }

  // 🔤 简繁清理 + 📦 MVU 同步：降频到每 6 秒一次，共享 entries
  heartbeatTick = (heartbeatTick + 1) % 2;
  if (heartbeatTick === 0) {
    let sharedEntries = null;
    try {
      const cb = getCharWorldbookNames("current");
      if (cb && cb.primary) sharedEntries = await getWorldbook(cb.primary);
    } catch (e) {}
    const cleanRes = await cleanupSimpTradEntries(sharedEntries);
    if (cleanRes) {
      currentData = { pairs: cleanRes.pairs, stories: cleanRes.stories, summaries: cleanRes.summaries };
      data = currentData;
    }
    await cleanupMvuModeEntries(sharedEntries);
  }

  // 🔒 如果输入框不再包含开场指令，释放输入覆盖标记
  const $input = $("#send_textarea");
  const currentInput = $input.val();
  if (
    inputOverrideActive &&
    (!currentInput ||
      typeof currentInput !== "string" ||
      !currentInput.includes("[系统指令：生成开场剧情]"))
  ) {
    inputOverrideActive = false;
    console.log("[WuWa Logic] 🔓 输入覆盖已释放，恢复变量上下文扫描");
  }

  // 优先级 1：开场剧情指令扫描（5.互动角色 > 变量在场形态）
  // 当检测到 [系统指令：生成开场剧情] 且 5.互动角色 有内容时，
  // 强制按互动角色设定Pro，不受Pro上限约束，且变量在场变化不改变Pro
  const inputOverride = await logicScanInput(data);
  if (!inputOverride) {
    // 优先级 2：楼层0强制同步（最新楼层为0层时清空队列，仅开启在场角色Pro）
    const floorZeroOverride = await logicScanFloorZero(data);
    if (!floorZeroOverride) {
      // 优先级 3：常规在场状态扫描（含名额上限淘汰机制）
      await logicScanContext(data, roundWb);
    }
  }

  // 剧情和梗概的悬浮窗扫描逻辑 (含自动蓝灯)
  try {
    const scanText = await getFullContextVar();
    const displayText = await getStoryDisplayText();
    // 首次进入：清理残留自动蓝灯（constant 但无记录的）
    if (!autoBlueInitDone) {
      autoBlueInitDone = true;
      const cleaned = await cleanupResidualAutoBlue(data);
      if (cleaned) {
        const scanRes0 = await scanAndPairEntries();
        if (scanRes0.success) {
          currentData = { pairs: scanRes0.pairs, stories: scanRes0.stories, summaries: scanRes0.summaries };
          data = currentData;
        }
      }
    }
    const autoBlueChanged = await syncAutoBlueStrategies(data, displayText, roundWb);
    if (autoBlueChanged) {
      const scanRes = await scanAndPairEntries();
      if (scanRes.success) {
        currentData = {
          pairs: scanRes.pairs,
          stories: scanRes.stories,
          summaries: scanRes.summaries,
        };
        data = currentData;
      }
    }
    await floatScanAndRefresh(data, scanText, displayText);
  } catch (e) {
    console.error("Loop check failed", e);
  }

  // 轮末：统一写入本轮世界书改动（一次 updateWorldbookWith 代替多次）
  await flushRoundWorldbookPatch(roundWb);
}

// 【修复】悬浮窗状态刷新：自动模式关闭时也由 masterLoop 调用，确保手动开关/剧情变化能即时反映
async function floatScanAndRefresh(data, scanText, displayText) {
  try {
    if (!scanText) scanText = await getFullContextVar();
    if (!displayText) displayText = await getStoryDisplayText();
    if (!data || !data.stories || !data.summaries) {
      // 手动模式下 currentData 可能为空，补扫一次
      const scanRes = await scanAndPairEntries();
      if (scanRes.success) {
        currentData = { pairs: scanRes.pairs, stories: scanRes.stories, summaries: scanRes.summaries };
        data = currentData;
      } else return;
    }
    const _mode = SWITCHER_STATE.simpTradMode;
    const activeStories = data.stories.filter(
      (s) =>
        s.enabled &&
        matchSimpTradMode(s.simpTrad, _mode) &&
        getStoryActivationState(s, scanText, displayText).active,
    );
    const activeSummaries = data.summaries.filter(
      (s) =>
        s.enabled &&
        matchSimpTradMode(s.simpTrad, _mode) &&
        getStoryActivationState(s, scanText, displayText).active,
    );

    const currentActiveIds = [
      ...activeStories.map((s) => s.uid),
      ...activeSummaries.map((s) => s.uid),
    ]
      .sort()
      .join(",");

    if (currentActiveIds !== lastActiveStoryIds) {
      lastActiveStoryIds = currentActiveIds;
      refreshFloatingWindowContent();
      refreshUIIfOpen();
    }
  } catch (e) {
    console.error("Float scan refresh failed", e);
  }
}

let floatProExpanded = false;

// ==================== UI & 悬浮窗 ====================


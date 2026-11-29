            // ===== 批量删除操作栏 =====
            p$('#fx-batch-selectall').on('click', function() {
                if (!pWindow.fxBatchMode) return;
                const sel = pWindow.fxBatchSelected;
                if (!sel) return;
                p$('#fx-chat-area .fx-msg-row[data-msgid], #fx-chat-area .fx-msg-poke-wrapper[data-msgid]').each(function() {
                    sel.add(p$(this).attr('data-msgid'));
                });
                p$('#fx-chat-area .fx-msg-row, #fx-chat-area .fx-msg-poke-wrapper').addClass('fx-batch-selected');
                updateBatchBar();
            });
            p$('#fx-batch-delete').on('click', () => { fxBatchDelete(); });
            p$('#fx-batch-cancel').on('click', function() {
                const charKey = pWindow.fxBatchCharKey;
                // 取消批量模式：保持滚动位置，渲染后恢复（doForceScroll 会拉到底）
                const _area = pWindow.document.getElementById('fx-chat-area');
                const _st = _area ? _area.scrollTop : 0;
                fxExitBatchMode();
                if (charKey) renderChatMessages(charKey, false, 1, false);
                if (_area) _area.scrollTop = _st;
            });
            p$('#fx-api-enable').on('change', function() {
                p$('#fx-api-fields').css('display', p$(this).is(':checked') ? 'flex' : 'none');
                saveApiSettings();
            });
            p$('#fx-api-url').on('input change', saveApiSettings);
            p$('#fx-api-key').on('input change', saveApiSettings);
            p$('#fx-api-model').on('input change', saveApiSettings);
            p$('#fx-api-temp').on('input change', function() {
                p$('#fx-api-temp-val').val(parseFloat(p$(this).val()).toFixed(1));
                saveApiSettings();
            });
            p$('#fx-api-think-auto').on('change', function() { updateThinkUI(); saveApiSettings(); });
            p$('#fx-api-stream').on('change', saveApiSettings);
            p$('#fx-api-think-select').on('change', saveApiSettings);
            // 模型名变化时刷新自动识别小字
            p$('#fx-api-model').on('input change', function() { updateThinkUI(); });
            p$('#fx-api-modelselect').on('change', function() {
                const m = p$(this).val();
                if (m) p$('#fx-api-model').val(m);
                saveApiSettings();
                updateThinkUI();
            });
            p$('#fx-api-fetchmodels').on('click', async () => {
                const url = p$('#fx-api-url').val();
                const key = p$('#fx-api-key').val();
                if (!url) { notify('warning', '请先填写API地址'); return; }
                p$('#fx-api-fetchmodels').text('...');
                try {
                    const models = await getModelList({ apiurl: url, key: key || undefined });
                    const $sel = p$('#fx-api-modelselect').empty().append('<option value="">选择模型</option>');
                    (models || []).forEach(m => $sel.append('<option value="' + m + '">' + m + '</option>'));
                    const cfg = getFxGlobalConfig();
                    if (cfg.fx_custom_api) { cfg.fx_custom_api.model_list = models || []; await saveFxGlobalConfig(cfg); }
                    notify('success', '获取到 ' + (models || []).length + ' 个模型');
                } catch (e) {
                    notify('error', '获取模型列表失败: ' + (e.message || e));
                } finally {
                    p$('#fx-api-fetchmodels').text('获取');
                }
            });

            
            p$('#fx-settings-modal input[type="range"]').on('input change', function() {
                // 【修复防溢出漏洞】基于 DOM 的 min 和 max 属性限制范围，杜绝数据错位
                const minVal = parseInt(this.min, 10) || 0;
                const maxVal = parseInt(this.max, 10) || 20;
                const val = Math.max(minVal, Math.min(maxVal, parseInt(p$(this).val(), 10)));
                p$(this).val(val);
                fxPaintSlider(this);
                p$(`#val-${this.id.split('-')[2]}`).text(val);
                // 连发上下限联动：拖动上限时若低于下限，自动抬升下限；拖动下限时若高于上限，自动压低上限
                if (this.id === 'fx-cfg-msgmax') {
                    const minSlider = p$('#fx-cfg-msgmin');
                    let minVal2 = parseInt(minSlider.val(), 10);
                    if (minVal2 > val) { minSlider.val(val); p$('#val-msgmin').val(val); fxPaintSlider(minSlider[0]); }
                } else if (this.id === 'fx-cfg-msgmin') {
                    const maxSlider = p$('#fx-cfg-msgmax');
                    let maxVal2 = parseInt(maxSlider.val(), 10);
                    if (maxVal2 < val) { maxSlider.val(val); p$('#val-msgmax').val(val); fxPaintSlider(maxSlider[0]); }
                }
                saveSettings();
            });
            // ====================================================


            p$('#fx-cfg-antimech').on('change', saveSettings);
            p$('#fx-cfg-thinkenhance').on('change', saveSettings);
            p$('#fx-cfg-hideinject').on('change', function() {
                const isHide = p$(this).is(':checked');
                // 先让出当前帧，让开关滑动动画丝滑完成，再异步保存并分片同步正文显示状态
                setTimeout(async () => {
                    const cur = getFxGlobalConfig();
                    cur.hide_injected_text = isHide;
                    await saveFxGlobalConfig(cur);
                    await toggleHideInjectedText(isHide);
                }, 0);
            });

            // 【新增】重构的模式切换与弹窗保护联动机制（正文 / 世界书 / 共存）
            p$('#fx-cfg-injectmode').on('change', async function() {
                const $input = p$(this);
                const newMode = $input.val() || 'chat';
                const prevMode = $input.data('prevMode') || getFxGlobalConfig().inject_mode || 'chat';
                const revertMode = () => {
                    $input.val(prevMode);
                    fxSyncSeg('fx-seg-inject', prevMode === 'worldbook' ? 'wb' : prevMode);
                };

                if (newMode === 'worldbook') {
                    if (!confirm("⚠️ 确定要切换为【世界书注入模式】吗？\n\n切换后：\n1. 新的通讯记录将静默写入角色绑定的世界书，条目以系统消息的形式注入在对话的指定深度处，正文保持干净。\n2. 代价：AI对飞讯内容的注意力会下降（深度数字越小注意力越强，可在下方注入深度中调整）。\n3. 之前已注入正文的消息保持不变，系统将自动为您开启【隐藏正文注入】开关。")) {
                        revertMode();
                        return;
                    }
                    // 切到世界书：UI高亮变更 -> 自动开启正文隐藏 -> 保存配置并同步处理
                    fxSyncSeg('fx-seg-inject', 'wb');
                    p$('#fx-injectdepth-row').css('display', 'flex');
                    p$('#fx-cfg-hideinject').prop('checked', true);
                    await saveSettings();
                    await toggleHideInjectedText(true);
                    await syncFeixunToWorldbook();
                    notify('success', '已切换至世界书模式并自动隐藏原正文气泡。');
                } else if (newMode === 'both') {
                    if (!confirm("⚠️ 确定要切换为【共存注入模式】吗？\n\n这是世界书和正文共存飞讯记录的模式：\n1. 通讯记录将同时注入正文楼层与角色绑定的世界书（可在下方调节世界书注入深度）。\n2. 此模式消耗 Token 最多，但能最大程度保留飞讯记忆。\n3. 切换后将自动为您关闭【隐藏正文注入】，并同步补齐世界书条目与正文未注入记录。\n\n您确定要继续吗？")) {
                        revertMode();
                        return;
                    }
                    // 切到共存：UI高亮变更 -> 显示注入深度 -> 关闭正文隐藏 -> 保存配置 -> 同时同步世界书和正文
                    fxSyncSeg('fx-seg-inject', 'both');
                    p$('#fx-injectdepth-row').css('display', 'flex');
                    p$('#fx-cfg-hideinject').prop('checked', false);
                    await saveSettings();
                    await toggleHideInjectedText(false);
                    await syncFeixunToWorldbook();
                    await syncAllPendingFeixunRecords();
                    notify('success', '已切换至正文与世界书共存模式！');
                } else {
                    if (!confirm("⚠️ 确定要切回【正文注入模式】吗？\n\n【高危提醒】：\n如果您在世界书模式下累积了大量新的通讯记录，切回该模式后，这些未被注入的记录将会【立刻】被【一次性全部物理追加】到当前最新楼层中！\n系统将自动为您关闭【隐藏正文注入】。\n\n您确定要继续吗？")) {
                        revertMode();
                        return;
                    }
                    // 切回正文：UI高亮变更 -> 自动解除正文隐藏 -> 保存配置 -> 卸载世界书条目
                    fxSyncSeg('fx-seg-inject', 'chat');
                    p$('#fx-injectdepth-row').css('display', 'none');
                    p$('#fx-cfg-hideinject').prop('checked', false);
                    await saveSettings();
                    await toggleHideInjectedText(false);
                    await removeFeixunWorldbook();
                    // 3. 【核心修复】立刻触发物理注入引擎，把积压的记录打进正文
                    await syncAllPendingFeixunRecords();
                    notify('success', '已切回正文注入模式，世界书已卸载，未同步记录已注入正文！');
                }
            });

            // ==========================================
            // 【重构】总结记录查看器与状态释放引擎
            // ==========================================
            // 独立的渲染函数，便于在删除后局部刷新
            const renderSummaryList = () => {
                if (!currentChatChar) return;
                const summaries = getFxSummaries()[currentChatChar] || [];
                const $list = p$('#fx-summary-list').empty();

                if (summaries.length === 0) {
                    $list.append(`<div style="text-align:center; padding:30px 0; color:var(--s-muted); font-size:12.5px;">暂无记忆归档记录<br><span style="font-size:11px; opacity:0.7;">(聊天记录达到阈值后将自动生成)</span></div>`);
                } else {
                    summaries.forEach(sum => {
                        $list.append(`
                            <div class="fx-set-card fx-summary-item" data-id="${sum.summaryId}">
                                <i class="fa-solid fa-trash-can fx-delete-sum" title="删除此归档，并将原消息退回“未总结”状态"></i>
                                <div class="fx-sum-meta">
                                    <div class="fx-sum-meta-row">
                                        <span><i class="fa-solid fa-flag"></i>起：${sum.startTime}</span>
                                        <span class="fx-sum-id">${sum.startMsgId}</span>
                                    </div>
                                    <div class="fx-sum-meta-row">
                                        <span><i class="fa-solid fa-flag-checkered"></i>止：${sum.endTime}</span>
                                        <span class="fx-sum-id">${sum.endMsgId}</span>
                                    </div>
                                </div>
                                <div class="fx-sum-content" title="点击修改总结内容">${sum.content}</div>
                            </div>
                        `);
                    });
                }
            };

            // 1. 打开面板时调用渲染
            p$('#fx-summary-btn').on('click', () => {
                renderSummaryList();
                p$('#fx-summary-modal').css('display', 'flex');
            });

            // 2. 关闭面板
            p$('#fx-close-summary').on('click', () => p$('#fx-summary-modal').hide());
			
			// 绑定未开场拦截弹窗的关闭按钮

            // 3. 强制扫描刷新逻辑
            p$('#fx-refresh-summary').on('click', () => {
                if (typeof checkAndEnqueueSummaries === 'function') {
                    checkAndEnqueueSummaries();
                    notify('success', '已触发重新扫描，若有符合条件的数据，将自动在后台进行记忆归档。');
                }
                p$('#fx-summary-modal').hide();
            });

            // 3.5 【新增】一键重置：清空当前聊天全部归档 + 回退所有总结锁 + 自动重新扫描归档
            p$('#fx-reset-summaries').on('click', async function() {
                const charKey = currentChatChar;
                if (!charKey) return;
                const sums = getFxSummaries()[charKey] || [];
                if (sums.length === 0) { notify('info', '当前聊天暂无归档记录，无需重置。'); return; }
                if (!confirm(`确定要重置当前聊天的全部记忆归档吗？\n\n将删除全部 ${sums.length} 条归档，把所有相关消息回退为「未总结」状态，并立即自动重新扫描与归档。`)) return;
                try {
                    await withStoreLock(async () => {
                        const allSummaries = getFxSummaries();
                        allSummaries[charKey] = [];
                        await saveFxSummaries(allSummaries);
                        const allLogs = getFeixunLogs();
                        if (allLogs[charKey]) {
                            allLogs[charKey].forEach(m => { m.isSummarized = false; });
                            await saveFeixunLogs(allLogs);
                        }
                    });
                    renderSummaryList();
                    notify('success', `已删除 ${sums.length} 条归档，全部消息回退为未总结，开始自动重新归档。`);
                    checkAndEnqueueSummaries();
                } catch (e) {
                    console.error('[飞讯] 归档重置失败', e);
                    notify('error', '归档重置失败：' + (e.message || e));
                }
            });

            // 4. 【全新逻辑】事件委托绑定删除按钮：物理删除并释放 isSummarized 锁
            p$('#fx-summary-list').on('click', '.fx-delete-sum', async function(e) {
                e.stopPropagation();
                if (!confirm('确定要删除这条记忆归档吗？\n\n删除后，其所包含的原始聊天记录将被退回“未总结”状态。系统将在下一次刷新时将其重新打包归档。')) return;

                const summaryId = p$(this).closest('.fx-summary-item').data('id');
                const charKey = currentChatChar;
                if (!charKey) return;

                let allSummaries = getFxSummaries();
                let charSummaries = allSummaries[charKey] || [];

                // 查找要删除的目标
                const targetIndex = charSummaries.findIndex(s => s.summaryId === summaryId);
                if (targetIndex !== -1) {
                    const coveredIds = charSummaries[targetIndex].coveredMsgIds || [];

                    await withStoreLock(async () => {
                        // 步骤A: 从归档数据库中抹除该条目（真源先行，锁内取最新快照）
                        const freshSummaries = getFxSummaries();
                        const freshList = freshSummaries[charKey] || [];
                        const idx = freshList.findIndex(s => s.summaryId === summaryId);
                        if (idx !== -1) freshList.splice(idx, 1);
                        await saveFxSummaries(freshSummaries);

                        // 步骤B: 去原始日志库里，将涵盖的记录身上的 isSummarized 标记摘除
                        const allLogs = getFeixunLogs();
                        if (allLogs[charKey]) {
                            allLogs[charKey].forEach(msg => {
                                if (coveredIds.includes(msg.globalMsgId)) {
                                    msg.isSummarized = false; // 解除总结锁
                                }
                            });
                            await saveFeixunLogs(allLogs);
                        }
                    });

                    notify('info', '已删除记忆归档，并成功释放相关的源聊天记录。');
                    renderSummaryList(); // 局部热更新视图，无需关闭面板
                }
            });

            // 5. 【新增】点击正文手动修改总结：行内切换编辑框，保存走 fx_summaries 聊天变量（与删除同一通道）
            p$('#fx-summary-list').on('click', '.fx-sum-content', function() {
                const $item = p$(this).closest('.fx-summary-item');
                if ($item.find('.fx-sum-edit-area').length) return; // 已在编辑态
                const summaryId = $item.data('id');
                const target = (getFxSummaries()[currentChatChar] || []).find(s => s.summaryId === summaryId);
                if (!target) return;
                const original = target.content;
                const escaped = String(original).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                $item.find('.fx-sum-content').replaceWith(`
                    <div class="fx-sum-edit-wrap">
                        <textarea class="fx-set-input fx-sum-edit-area">${escaped}</textarea>
                        <div class="fx-sum-edit-ops">
                            <button type="button" class="fx-set-btn" data-op="cancel">取消</button>
                            <button type="button" class="fx-set-btn acc" data-op="save">保存</button>
                        </div>
                    </div>
                `);
                const $area = $item.find('.fx-sum-edit-area').trigger('focus');
                $item.find('.fx-sum-edit-ops button').on('click', async function() {
                    if (p$(this).data('op') === 'cancel') { renderSummaryList(); return; }
                    const newText = String($area.val() || '').trim();
                    if (!newText) { notify('warning', '总结内容不能为空。'); return; }
                    if (newText === original) { renderSummaryList(); return; }
                    let edited = false;
                    await withStoreLock(async () => {
                        const freshSummaries = getFxSummaries();
                        const editTarget = (freshSummaries[currentChatChar] || []).find(s => s.summaryId === summaryId);
                        if (editTarget) {
                            editTarget.content = newText;
                            await saveFxSummaries(freshSummaries);
                            edited = true;
                        }
                    });
                    if (edited) notify('success', '总结已手动修改，下次注入上下文时生效。');
                    renderSummaryList();
                });
            });
            // ▲▲▲ 【重构结束】 ▲▲▲
			

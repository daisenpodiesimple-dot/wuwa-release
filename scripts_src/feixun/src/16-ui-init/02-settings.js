            // ==========================================
            // 【新增】终端全局设置面板逻辑
            // ==========================================
            const initSettingsUI = () => {
                const cfg = getFxGlobalConfig();
                p$('#fx-cfg-opacity').val(cfg.panel_opacity); p$('#val-opacity').val(cfg.panel_opacity);
                p$('#fx-cfg-fontsize').val(cfg.ui_font_size); p$('#val-fontsize').val(cfg.ui_font_size);
                fxApplyAppearanceConfig(cfg);
                p$('#fx-cfg-retain').val(cfg.retain_raw_count); p$('#val-retain').val(cfg.retain_raw_count);
                p$('#fx-cfg-exclude').val(cfg.exclude_summary_count); p$('#val-exclude').val(cfg.exclude_summary_count);
                p$('#fx-cfg-chunk').val(cfg.summary_chunk_size); p$('#val-chunk').val(cfg.summary_chunk_size);
                p$('#fx-cfg-msgmax').val(cfg.private_msg_count_max); p$('#val-msgmax').val(cfg.private_msg_count_max);
                p$('#fx-cfg-msgmin').val(cfg.msg_count_min); p$('#val-msgmin').val(cfg.msg_count_min);
                p$('#fx-cfg-grpresp').val(cfg.group_responder_max); p$('#val-grpresp').val(cfg.group_responder_max);
                p$('#fx-cfg-antimech').prop('checked', cfg.anti_mechanical);
                p$('#fx-cfg-thinkenhance').prop('checked', cfg.think_enhance !== false);
                p$('#fx-cfg-hideinject').prop('checked', !!cfg.hide_injected_text);
                p$('#fx-cfg-autofixtime').prop('checked', !!cfg.auto_fix_time);
                
                // 【新增】注入模式初始化 UI（正文 / 世界书 / 共存）
                const injectMode = (cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both') ? cfg.inject_mode : 'chat';
                const usesWb = injectMode === 'worldbook' || injectMode === 'both';
                p$('#fx-cfg-injectmode').val(injectMode);
                fxSyncSeg('fx-seg-inject', injectMode === 'worldbook' ? 'wb' : injectMode);
                p$('#fx-cfg-injectdepth').val(cfg.inject_depth ?? 4);
                p$('#fx-injectdepth-row').css('display', usesWb ? 'flex' : 'none');

                // 【主动消息】回填本聊天的主动消息设置（存聊天变量）
                const pros = getProactiveConfig();
                p$('#fx-cfg-proactive-enabled').prop('checked', !!pros.enabled);
                p$('#fx-cfg-proactive-aff').prop('checked', !!pros.affinity_weight);
                p$('#fx-cfg-affmin').val(typeof pros.affinity_threshold === 'number' ? pros.affinity_threshold : 50);
                p$('#fx-cfg-proactive-streak').prop('checked', !!pros.suppress_streak);
                p$('#fx-cfg-proactive-notify').prop('checked', getFxGlobalConfig().proactive_notify);
                const isCus = pros.mode === 'custom';
                p$('#fx-cfg-proactive-mode').prop('checked', isCus);
                fxSyncSeg('fx-seg-promode', isCus ? 'cus' : 'def');
                p$('#fx-cfg-profloor').val(pros.floor_gap); p$('#val-profloor').val(pros.floor_gap);
                p$('#fx-cfg-proprob').val(pros.probability); p$('#val-proprob').val(pros.probability);
                p$('#fx-cfg-profloor').off('input').on('input', function(){ p$('#val-profloor').val(p$(this).val()); });
                p$('#fx-cfg-proprob').off('input').on('input', function(){ p$('#val-proprob').val(p$(this).val()); });

                // 【状态监控】渲染主动消息触发状态
                const mp = getProactiveConfig();
                try { buildProactiveCandidates(mp); } catch (e) {}   // 刷新"因好感不足被跳过"计数
                const nextFloor = mp.last_floor + mp.floor_gap;
                const lastName = mp.last_result_name ? getDisplayName(mp.last_result_name) : '—';
                let resultText = '—';
                if (mp.last_result === 'hit') resultText = '成功（已发送）';
                else if (mp.last_result === 'miss_prob') resultText = '未中（概率未命中）';
                else if (mp.last_result === 'miss_nocand') resultText = '未中（无合格候选人）';
                p$('#fx-proactive-monitor').html(
                    '<span class="mm-k">上次触发楼层</span><b>' + mp.last_floor + '</b><span class="mm-sep">·</span>' +
                    '<span class="mm-k">下次触发楼层</span><b>' + nextFloor + '</b><br>' +
                    '<span class="mm-k">上次触发角色</span><b>' + lastName + '</b><span class="mm-sep">·</span>' +
                    '<span class="mm-k">上次结果</span><b>' + resultText + '</b><br>' +
                    '<span class="mm-k">好感门槛</span><b>' + (typeof mp.affinity_threshold === 'number' ? mp.affinity_threshold : 50) + '</b><span class="mm-sep">·</span>' +
                    '<span class="mm-k">因好感不足被跳过</span><b>' + pProactiveSkippedByAffinity + '</b> 人'
                );
                fxPaintSliders();   // 回填后给自绘滑道补上填充底色
            };

            const saveSettings = async () => {
                // 以当前配置为基底，只覆盖本页控件对应字段；
                // 其余字段（proactive / proactive_notify / fx_custom_api_presets 等）原样保留，防止整体覆盖被抹回默认
                const cur = getFxGlobalConfig();
                const newCfg = {
                    ...cur,
                    panel_opacity: Math.max(50, Math.min(100, parseInt(p$('#fx-cfg-opacity').val(), 10) || 100)),
                    ui_font_size: Math.max(11, Math.min(20, parseInt(p$('#fx-cfg-fontsize').val(), 10) || 13)),
                    retain_raw_count: parseInt(p$('#fx-cfg-retain').val(), 10),
                    exclude_summary_count: parseInt(p$('#fx-cfg-exclude').val(), 10),
                    summary_chunk_size: parseInt(p$('#fx-cfg-chunk').val(), 10),
                    // 连发上限滑块同步写入私聊/群聊两个字段（兼容老存档结构，UI 合并为一个滑块）
                    private_msg_count_max: parseInt(p$('#fx-cfg-msgmax').val(), 10),
                    group_msg_count_max: parseInt(p$('#fx-cfg-msgmax').val(), 10),
                    msg_count_min: parseInt(p$('#fx-cfg-msgmin').val(), 10),
                    group_responder_max: parseInt(p$('#fx-cfg-grpresp').val(), 10),
                    anti_mechanical: p$('#fx-cfg-antimech').is(':checked'),
                    think_enhance: p$('#fx-cfg-thinkenhance').is(':checked'),
                    hide_injected_text: p$('#fx-cfg-hideinject').is(':checked'),
                    auto_fix_time: p$('#fx-cfg-autofixtime').is(':checked'),
                    inject_mode: (() => { const m = p$('#fx-cfg-injectmode').val(); return (m === 'worldbook' || m === 'both') ? m : 'chat'; })(), // 【新增】同步保存（支持正文/世界书/共存）
                    fx_custom_api: cur.fx_custom_api || { enabled: false, apiurl: '', key_enc: '', model: '', source: 'openai', temperature: 1, model_list: [] }
                };
                await saveFxGlobalConfig(newCfg);
                // 【隐藏标记】保留条数等配置变化后，若正停留在某个聊天里，立即重绘以刷新“原文已隐藏”小图标
                if (currentChatChar) renderChatMessages(currentChatChar);
            };

            // ===== 救命的缺失代码：负责打开面板和绑定滑动条 =====
            p$('#fx-settings-btn').on('click', () => { initSettingsUI(); p$('#fx-settings-modal').css('display', 'flex'); });
            p$('#fx-close-settings').on('click', () => p$('#fx-settings-modal').hide());
            // 数字输入与滑块双向同步：可直接点击修改数字，非法值强制修正（整数、范围内；温度保留1位小数）
            const bindNumEdit = (sliderId, numId, min, max, isFloat) => {
                const $s = p$('#' + sliderId), $n = p$('#' + numId);
                const clamp = (v) => {
                    v = parseFloat(v);
                    if (isNaN(v)) v = parseFloat($s.val());
                    v = Math.min(max, Math.max(min, v));
                    return isFloat ? Math.round(v * 10) / 10 : Math.round(v);
                };
                $s.on('input change', function () { $n.val($s.val()); });
                $n.on('change', function () {
                    const v = clamp(p$(this).val());
                    p$(this).val(v);
                    $s.val(v).trigger('change');
                });
            };
            bindNumEdit('fx-cfg-opacity', 'val-opacity', 50, 100, false);
            bindNumEdit('fx-cfg-fontsize', 'val-fontsize', 11, 20, false);
            p$('#fx-cfg-opacity, #fx-cfg-fontsize').on('input', function () {
                fxPaintSlider(this);
                fxApplyAppearanceConfig({
                    panel_opacity: parseInt(p$('#fx-cfg-opacity').val(), 10) || 100,
                    ui_font_size: parseInt(p$('#fx-cfg-fontsize').val(), 10) || 13
                });
            }).on('change', function () {
                fxPaintSlider(this);
                fxApplyAppearanceConfig({
                    panel_opacity: parseInt(p$('#fx-cfg-opacity').val(), 10) || 100,
                    ui_font_size: parseInt(p$('#fx-cfg-fontsize').val(), 10) || 13
                });
                saveSettings();
            });
            bindNumEdit('fx-cfg-retain', 'val-retain', 5, 20, false);
            bindNumEdit('fx-cfg-exclude', 'val-exclude', 0, 20, false);
            bindNumEdit('fx-cfg-chunk', 'val-chunk', 5, 20, false);
            bindNumEdit('fx-cfg-msgmax', 'val-msgmax', 1, 5, false);
            bindNumEdit('fx-cfg-msgmin', 'val-msgmin', 1, 5, false);
            bindNumEdit('fx-cfg-grpresp', 'val-grpresp', 1, 4, false);
            bindNumEdit('fx-cfg-profloor', 'val-profloor', 2, 20, false);
            bindNumEdit('fx-cfg-proprob', 'val-proprob', 5, 100, false);
            bindNumEdit('fx-api-temp', 'fx-api-temp-val', 0, 2, true);
            // ===== 设置弹窗重设计的配套小工具：分段选择器同步 + 自绘滑块填充 =====
            function fxSyncSeg(segId, val) {
                p$('#' + segId + ' button').removeClass('on').filter('[data-val="' + val + '"]').addClass('on');
            }
            function fxPaintSlider(el) {
                const mn = parseFloat(el.min) || 0;
                const mx = parseFloat(el.max);
                const range = (isNaN(mx) ? 100 : mx) - mn;
                const pct = range > 0 ? ((parseFloat(el.value) - mn) / range) * 100 : 0;
                el.style.setProperty('--fill', Math.max(0, Math.min(100, pct)) + '%');
            }
            function fxPaintSliders() { p$('.fx-set-scope input[type="range"]').each(function () { fxPaintSlider(this); }); }
            // 分段选择按钮：写入隐藏域并派发 change；确认弹窗/联动/保存全在既有 change 处理器里
            p$('#fx-seg-inject button').on('click', function () {
                const rawVal = p$(this).attr('data-val');
                const targetMode = rawVal === 'wb' ? 'worldbook' : (rawVal === 'both' ? 'both' : 'chat');
                const $modeInput = p$('#fx-cfg-injectmode');
                const prevMode = $modeInput.val() || 'chat';
                if (prevMode === targetMode) return;
                $modeInput.data('prevMode', prevMode).val(targetMode).trigger('change');
            });
            p$('#fx-seg-promode button').on('click', function () {
                const wantCus = p$(this).attr('data-val') === 'cus';
                const $cb = p$('#fx-cfg-proactive-mode');
                if ($cb.is(':checked') === wantCus) return;
                $cb.prop('checked', wantCus).trigger('change');
            });
            p$('#fx-api-temp').on('input change', function () { fxPaintSlider(this); });
            // 自定义上下箭头：±step 后触发 change，由各输入的 change 处理器统一夹范围/取整并保存
            // 直绑（非委托）：.fx-num-up/.fx-num-dn 同时存在于设置弹窗与API弹窗，initUI 时均已建好
            try {
                p$('.fx-num-up, .fx-num-dn').off('click').on('click', function () {
                    const id = p$(this).attr('data-for');
                    const $n = p$('#' + id);
                    if (!$n || !$n.length) return;
                    const step = parseFloat($n.attr('step')) || 1;
                    let v = parseFloat($n.val());
                    if (isNaN(v)) v = 0;
                    v += p$(this).hasClass('fx-num-up') ? step : -step;
                    $n.val(v).trigger('change');
                });
            } catch (e) { console.error('[飞讯] 数字箭头绑定失败', e); }
            // 防御性重绑黑夜模式开关（off+on 幂等，防历史实例/意外解绑导致失效）
            try {
                p$('#fx-theme-switch').off('change').on('change', function () {
                    const newTheme = p$(this).is(':checked') ? 'dark' : 'light';
                    p$('#fx-main-panel').attr('data-theme', newTheme);
                    p$('.fx-set-scope').attr('data-theme', newTheme);
                    const fb = p$('#fx-floating-ball'); if (fb.length) fb.attr('data-theme', newTheme);
                    fxApplyAppearanceConfig();
                    try { insertOrAssignVariables({ fx_theme_mode: newTheme }, { type: 'global' }); } catch (e) {}
                });
            } catch (e) { console.error('[飞讯] 主题开关重绑失败', e); }

            // 注入深度：整数、0~20，改完即存并按新深度重注入
            p$('#fx-cfg-injectdepth').on('change', async function () {
                let v = parseInt(p$(this).val(), 10);
                if (isNaN(v)) v = 4;
                v = Math.max(0, Math.min(20, v));
                p$(this).val(v);
                const g = getFxGlobalConfig();
                g.inject_depth = v;
                await saveFxGlobalConfig(g);
                if (g.inject_mode === 'worldbook' || g.inject_mode === 'both') syncFeixunToWorldbook();
            });
            // 【主动消息】控件变更时保存到聊天变量
            const saveProactiveFromUI = async () => {
                const pros = getProactiveConfig();
                pros.enabled = p$('#fx-cfg-proactive-enabled').is(':checked');
                pros.affinity_weight = p$('#fx-cfg-proactive-aff').is(':checked');
                pros.affinity_threshold = Math.max(0, Math.min(100, parseInt(p$('#fx-cfg-affmin').val(), 10) || 0));
                p$('#fx-cfg-affmin').val(pros.affinity_threshold);   // 越界输入（如手输150）钳回合法值并回写显示
                pros.suppress_streak = p$('#fx-cfg-proactive-streak').is(':checked');
                // notify 走全局配置，下方单独处理
                pros.mode = p$('#fx-cfg-proactive-mode').is(':checked') ? 'custom' : 'default';
                pros.floor_gap = parseInt(p$('#fx-cfg-profloor').val(), 10) || 6;
                pros.probability = parseInt(p$('#fx-cfg-proprob').val(), 10) || 30;
                await saveProactiveConfig(pros);
            };
            p$('#fx-cfg-proactive-enabled,#fx-cfg-proactive-aff,#fx-cfg-proactive-streak,#fx-cfg-profloor,#fx-cfg-proprob,#fx-cfg-affmin').on('change', saveProactiveFromUI);
            // 【通知】走全局配置，默认开启
            p$('#fx-cfg-proactive-notify').on('change', async function(){
                const g = getFxGlobalConfig();
                g.proactive_notify = p$(this).is(':checked');
                await saveFxGlobalConfig(g);
            });
            // 【手动触发】立即触发一次主动消息，按当前模式选角
            p$('#fx-cfg-proactive-trigger').on('click', async () => {
                try { await triggerProactiveOnce(); } catch (e) { if (typeof notify === 'function') notify('error', '手动触发失败：' + (e.message || e)); }
            });
            p$('#fx-cfg-proactive-mode').on('change', async function(){
                const isCus = p$(this).is(':checked');
                fxSyncSeg('fx-seg-promode', isCus ? 'cus' : 'def');
                await saveProactiveFromUI();
            });

            // 【主动消息】白名单管理弹窗：排序与群聊邀请页一致(populateInviteList 同款排序)
            const populateProactiveWhitelist = () => {
                const pros = getProactiveConfig();
                const $list = p$('#fx-proactive-wl-list').empty();
                const plotW = getCurrentPlotWeight();
                const forced = getVariables({type: 'chat'})?.fx_forced_unlocks || [];
                const knownSet = getKnownCharSet(); // 【提前解锁】
                const pinnedChars = getVariables({type: 'chat'})?.fx_pinned_chars || [];
                const bottomChars = getVariables({type: 'chat'})?.fx_bottom_chars || [];
                const roverStatus = getRoverStatus();
                let available = [];
                Object.keys(FEIXUN_DB.characters).forEach(key => {
                    let isRoverValid = false;
                    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
                        if (roverStatus?.是否存在) {
                            if (roverStatus.性别 === '男' && key === '漂泊者（男）') isRoverValid = true;
                            if (roverStatus.性别 === '女' && key === '漂泊者（女）') isRoverValid = true;
                        }
                        if (!isRoverValid) return;
                    }
                    const data = FEIXUN_DB.characters[key];
                    if ((plotW > data.plotWeight) || forced.includes(key) || knownSet.has(key)) {
                        available.push({ key, data, isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key) });
                    }
                });
                available.sort((a, b) => {
                    if (a.isBottom !== b.isBottom) return a.isBottom ? 1 : -1;
                    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                    return b.data.plotWeight - a.data.plotWeight;
                });
                if (available.length === 0) {
                    $list.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">暂无可选角色。</div>');
                    return;
                }
                available.forEach(c => {
                    const wlChecked = (pros.whitelist || []).includes(c.key) ? 'checked' : '';
                    const blTag = (pros.blacklist || []).includes(c.key) ? '<span style="font-size:10px; color:#e53e3e;">（黑名单）</span>' : '';
                    $list.append('<label class="fx-modal-char"><input type="checkbox" value="' + c.key + '" ' + wlChecked + '><img src="' + c.data.avatar + '" style="width:30px;height:30px;border-radius:50%;object-fit:cover;"><span>' + getDisplayName(c.key) + blTag + '</span></label>');
                });
            };
            p$('#fx-cfg-proactive-whitelist').on('click', () => {
                populateProactiveWhitelist();
                p$('#fx-proactive-wl-modal').css('display', 'flex');
            });
            p$('#fx-proactive-wl-confirm').on('click', async () => {
                const selected = [];
                p$('#fx-proactive-wl-list input:checked').each(function(){ selected.push(p$(this).val()); });
                const pros = getProactiveConfig();
                const clash = selected.filter(n => (pros.blacklist || []).includes(n));
                if (clash.length) {
                    if (typeof notify === 'function') notify('warning', '以下角色已在黑名单，请先移出黑名单再勾选：' + clash.map(getDisplayName).join('、'));
                    return;
                }
                pros.whitelist = selected;
                await saveProactiveConfig(pros);
                p$('#fx-proactive-wl-modal').hide();
                if (typeof notify === 'function') notify('success', '白名单已保存：' + selected.length + ' 人');
            });

            // 黑名单管理：只列当前可触发主动消息的角色（含白名单成员，但白名单不可拉黑）；勾选即禁发
            const populateProactiveBlacklist = () => {
                const pros = getProactiveConfig();
                const $blist = p$('#fx-proactive-bl-list').empty();
                const whitelist = pros.whitelist || [];
                const blacklist = pros.blacklist || [];
                const th = (typeof pros.affinity_threshold === 'number') ? pros.affinity_threshold : 50;
                const femaleChars = getFemaleCharMap();
                let knownNames = [];
                try {
                    const mvuData = getVariables({ type: 'message', message_id: -1 });
                    if (Array.isArray(mvuData?.stat_data?._已知角色名单)) knownNames = mvuData.stat_data._已知角色名单.slice();
                } catch (e) {}
                if (knownNames.length === 0) knownNames = Object.keys(femaleChars);
                knownNames = Array.from(new Set(knownNames.concat(whitelist)));   // 白名单成员也要显示（灰掉不可勾）
                const pool = knownNames.filter(name => {
                    if (!isFeixunCharValid(name)) return false;
                    const cd = femaleChars[name];
                    if (cd && cd.是否在场 === true) return false;
                    if (whitelist.includes(name)) return true;   // 白名单成员也算可触发，但禁止拉黑
                    return th <= 0 || (getCharAffinity(name).isReal && getCharAffinity(name).value >= th);
                });
                if (pool.length === 0) { $blist.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">当前没有可以触发主动消息的角色。</div>'); return; }
                pool.forEach(name => {
                    const isWl = whitelist.includes(name);
                    const blChecked = blacklist.includes(name) ? 'checked' : '';
                    const dis = isWl ? 'disabled' : '';
                    const tag = isWl ? '<span style="font-size:10px; color:var(--fx-time);">（白名单，不可拉黑）</span>' : '';
                    $blist.append('<label class="fx-modal-char"><input type="checkbox" value="' + name + '" ' + blChecked + ' ' + dis + '><span>' + getDisplayName(name) + tag + '</span></label>');
                });
            };
            p$('#fx-cfg-proactive-blacklist').on('click', () => {
                populateProactiveBlacklist();
                p$('#fx-proactive-bl-modal').css('display', 'flex');
            });
            p$('#fx-proactive-bl-confirm').on('click', async () => {
                const selected = [];
                p$('#fx-proactive-bl-list input:checked:not(:disabled)').each(function(){ selected.push(p$(this).val()); });
                const pros = getProactiveConfig();
                pros.blacklist = selected;
                await saveProactiveConfig(pros);
                p$('#fx-proactive-bl-modal').hide();
                if (typeof notify === 'function') notify('success', '黑名单已保存：' + selected.length + ' 人');
            });

            // 未授权遮罩的「明白」按钮：关闭整个面板（遮罩挡住了 header 的关闭入口）
            p$('#fx-unauth-close-btn').on('click', function () {
                const $p = p$('#fx-main-panel');
                $p.removeClass('fx-anim-up').addClass('fx-anim-down');
                p$('#fx-backdrop').removeClass('fx-backdrop-show');
                fxSyncResetPill(true);
                setTimeout(function () { $p.hide().removeClass('fx-anim-down'); }, 250);
            });

            // ===== 飞讯主面板顶部栏拖动 + 独立复位胶囊 + 设置页重置按钮 =====
            fxBindPanelDrag();
            p$('#fx-panel-reset-pill').off('click.fxReset').on('click.fxReset', (e) => {
                e.stopPropagation();
                fxResetPanelPosition(true);
            });
            p$('#fx-reset-panel-pos').off('click.fxReset').on('click.fxReset', (e) => {
                e.stopPropagation();
                fxResetPanelPosition(true);
                p$('#fx-settings-modal').hide();
            });

            p$('#fx-reset-default-settings').off('click.fxResetDefaults').on('click.fxResetDefaults', async (e) => {
                e.stopPropagation();
                if (!confirm('⚠️ 确定要将终端全局设置全部恢复为默认值吗？\n\n将会重置：基础外观（透明度/字号）、记忆与上下文、回复行为、记录注入（切回正文模式并显示正文注入）、主动消息（含黑白名单）等所有设置项。\n（不会清除独立配置中的自定义 API 密钥与预设）')) {
                    return;
                }
                const cur = getFxGlobalConfig();
                const wasUsingWb = cur.inject_mode === 'worldbook' || cur.inject_mode === 'both';
                const wasHidingInject = !!cur.hide_injected_text;
                const defaultCfg = {
                    retain_raw_count: 10,
                    exclude_summary_count: 0,
                    summary_chunk_size: 10,
                    anti_mechanical: true,
                    hide_injected_text: false,
                    inject_mode: 'chat',
                    inject_depth: 4,
                    private_msg_count_max: 2,
                    group_msg_count_max: 2,
                    group_responder_max: 2,
                    msg_count_min: 1,
                    think_enhance: true,
                    auto_fix_time: false,
                    panel_opacity: 100,
                    ui_font_size: 13,
                    proactive_notify: true,
                    proactive: {
                        enabled: true,
                        mode: 'default',
                        whitelist: [],
                        blacklist: [],
                        affinity_threshold: 50,
                        floor_gap: 6,
                        probability: 30,
                        affinity_weight: true,
                        suppress_streak: true
                    },
                    fx_custom_api: cur.fx_custom_api || { enabled: false, apiurl: '', key_enc: '', model: '', source: 'openai', temperature: 1, thinking_mode: 'gemini', thinking_mode_auto: true, should_stream: false },
                    fx_custom_api_presets: cur.fx_custom_api_presets || {}
                };
                await saveFxGlobalConfig(defaultCfg);
                if (wasHidingInject) await toggleHideInjectedText(false);
                if (wasUsingWb) {
                    await removeFeixunWorldbook();
                    await syncAllPendingFeixunRecords();
                }
                initSettingsUI();
                if (currentChatChar) renderChatMessages(currentChatChar, false, 1, false);
                notify('success', '所有终端全局设置已恢复为默认设置！');
            });

            // ===== 清除图片缓存并重新加载 =====
            p$('#fx-clear-img-cache').on('click', async () => {
                p$('#fx-settings-modal').hide();
                // 1. 清空 IndexedDB + 内存缓存，并把 FEIXUN_DB 还原为原始直链
                await fxClearImageCache();
                // 2. 立即重渲列表（此时头像回到 jsdelivr 直链，确认删除生效）
                if (!currentChatChar) buildContactList();
                if (typeof notify === 'function') notify('info', '已清除图片缓存，正在重新加载...');
                // 3. 重新后台缓存（进度条会持续显示直到加载完成）；force 强制重载，若此时恰有下载在进行则排队串行
                await fxPreloadImages(true);
            });


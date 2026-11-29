            // ===== 飞讯独立API设置弹窗逻辑 =====
            const initApiUI = () => {
                const cfg = getFxGlobalConfig();
                const api = cfg.fx_custom_api || { enabled: false, apiurl: '', key_enc: '', model: '', temperature: 1 };
                p$('#fx-api-enable').prop('checked', !!api.enabled);
                p$('#fx-api-url').val(api.apiurl || '');
                p$('#fx-api-key').val(api.key_enc ? fxDecodeKey(api.key_enc) : '');
                p$('#fx-api-model').val(api.model || '');
                p$('#fx-api-temp-val').val(api.temperature ?? 1);
                p$('#fx-api-temp').val(api.temperature ?? 1);
                p$('#fx-api-fields').css('display', api.enabled ? 'flex' : 'none');
                fxPaintSliders();   // 温度滑块回填后补填充底色
                p$('#fx-api-stream').prop('checked', !!api.should_stream);
                p$('#fx-api-think-auto').prop('checked', api.thinking_mode_auto !== false);
                p$('#fx-api-think-select').val(['gemini', 'gflash', 'glm', 'deepseek'].includes(api.thinking_mode) ? api.thinking_mode : 'gemini');
                updateThinkUI();
                refreshPresetDropdown();
                const $sel = p$('#fx-api-modelselect').empty().append('<option value="">点击右侧获取</option>');
                if (api.model_list && Array.isArray(api.model_list)) {
                    api.model_list.forEach(m => $sel.append('<option value="' + m + '">' + m + '</option>'));
                    if (api.model) $sel.val(api.model);
                }
            };
            // ===== API 配置预设 =====
            const refreshPresetDropdown = (selected) => {
                const cfg = getFxGlobalConfig();
                const presets = cfg.fx_custom_api_presets || {};
                const $sel = p$("#fx-api-preset").empty().append('<option value="">— 未选预设 —</option>');
                Object.keys(presets).forEach((name) => $sel.append('<option value="' + name + '">' + name + '</option>'));
                if (selected) $sel.val(selected);
            };
            const applyPreset = async (name) => {
                if (!name) return;
                const cfg = getFxGlobalConfig();
                const preset = (cfg.fx_custom_api_presets || {})[name];
                if (!preset) return;
                cfg.fx_custom_api = Object.assign({}, preset);
                await saveFxGlobalConfig(cfg);
                initApiUI();
                p$("#fx-api-preset").val(name);
                notify('success', '已切换到预设：' + name);
            };
            const savePresetAs = async () => {
                const name = (pWindow.prompt || window.prompt)('输入预设名称：');
                if (!name || !name.trim()) return;
                const trimName = name.trim();
                const cfg = getFxGlobalConfig();
                if (!cfg.fx_custom_api_presets) cfg.fx_custom_api_presets = {};
                cfg.fx_custom_api_presets[trimName] = {
                    enabled: p$("#fx-api-enable").is(":checked"),
                    apiurl: p$("#fx-api-url").val() || "",
                    key_enc: fxEncodeKey(p$("#fx-api-key").val() || ""),
                    model: p$("#fx-api-model").val() || p$("#fx-api-modelselect").val() || "",
                    source: "openai",
                    temperature: parseFloat(p$("#fx-api-temp").val()) || 1,
                    thinking_mode_auto: p$("#fx-api-think-auto").is(":checked"),
                    should_stream: p$("#fx-api-stream").is(":checked"),
                    ...(p$("#fx-api-think-auto").is(":checked") ? {} : { thinking_mode: p$("#fx-api-think-select").val() || "gemini" }),
                    model_list: (cfg.fx_custom_api || {}).model_list || []
                };
                await saveFxGlobalConfig(cfg);
                refreshPresetDropdown(trimName);
                notify('success', '已保存预设：' + trimName);
            };
            const deletePreset = async () => {
                const name = p$("#fx-api-preset").val();
                if (!name) return;
                if (!(pWindow.confirm || window.confirm)('确认删除预设「' + name + '」？')) return;
                // 删除持久化变量：必须用 updateVariablesWith 在官方变量表上直接删键再返回
                // （insertOrAssignVariables 是深 merge，不会删掉已存在的键）
                try {
                    if (typeof updateVariablesWith === 'function') {
                        await updateVariablesWith(v => {
                            if (v.fx_global_config && v.fx_global_config.fx_custom_api_presets && v.fx_global_config.fx_custom_api_presets[name]) {
                                delete v.fx_global_config.fx_custom_api_presets[name];
                            }
                            return v;
                        }, { type: 'global' });
                    } else if (typeof deleteVariable === 'function') {
                        try { await deleteVariable('fx_global_config.fx_custom_api_presets.' + name, { type: 'global' }); } catch (e) {}
                    }
                } catch (err) { notify('error', '删除预设失败：' + (err.message || err)); }
                refreshPresetDropdown();
                notify('success', '已删除预设：' + name);
            };
            const updateThinkUI = () => {
                const autoOn = p$('#fx-api-think-auto').is(':checked');
                p$('#fx-api-think-manual').css('display', autoOn ? 'none' : 'flex');
                p$('#fx-api-think-auto-info').css('display', autoOn ? 'block' : 'none');
                if (autoOn) {
                    const src = fxAutoDetectModelSource();
                    const m = fxDetectThinkingMode(src.model);
                    p$('#fx-api-think-auto-info').text('当前自动模式为：' + (FX_THINK_MODE_NAMES[m] || m) + '（' + src.via + ' 模型：' + (src.model || '未设置') + '）');
                }
            };
            const saveApiSettings = async () => {
                const cfg = getFxGlobalConfig();
                cfg.fx_custom_api = {
                    enabled: p$('#fx-api-enable').is(':checked'),
                    apiurl: p$('#fx-api-url').val() || '',
                    key_enc: fxEncodeKey(p$('#fx-api-key').val() || ''),
                    model: p$('#fx-api-model').val() || p$('#fx-api-modelselect').val() || '',
                    source: 'openai',
                    temperature: parseFloat(p$('#fx-api-temp').val()) || 1,
                    thinking_mode_auto: p$('#fx-api-think-auto').is(':checked'),
                    should_stream: p$('#fx-api-stream').is(':checked'),
                    thinking_mode: p$('#fx-api-think-select').val() || 'gemini',
                    model_list: (cfg.fx_custom_api || {}).model_list || []
                };
                await saveFxGlobalConfig(cfg);
            };
            p$('#fx-api-preset').on('change', function() { applyPreset(p$(this).val()); });
            p$('#fx-api-preset-saveas').on('click', () => { savePresetAs(); });
            p$('#fx-api-preset-del').on('click', () => { deletePreset(); });
            p$('#fx-api-btn').on('click', () => { initApiUI(); p$('#fx-api-modal').css('display', 'flex'); fxStartThinkPolling(); });
            p$('#fx-api-close').on('click', () => { p$('#fx-api-modal').hide(); fxStopThinkPolling(); });
            // 【自动识别小字实时刷新】面板打开期间轮询：酒馆当前模型/设置变化时自动更新显示
            let fxThinkPollTimer = null;
            function fxStartThinkPolling() {
                fxStopThinkPolling();
                fxThinkPollTimer = setInterval(() => { try { updateThinkUI(); } catch (e) {} }, 2000);
            }
            function fxStopThinkPolling() {
                if (fxThinkPollTimer) { clearInterval(fxThinkPollTimer); fxThinkPollTimer = null; }
            }

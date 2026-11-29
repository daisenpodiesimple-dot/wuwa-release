            // ==========================================
            // 【新增】聊天区右滑返回上一级手势
            // ==========================================
            let touchStartX = 0;
            let touchStartY = 0;
            p$('#fx-view-chat').on('touchstart', (e) => {
                touchStartX = e.changedTouches[0].screenX;
                touchStartY = e.changedTouches[0].screenY;
            }).on('touchend', (e) => {
                const touchEndX = e.changedTouches[0].screenX;
                const touchEndY = e.changedTouches[0].screenY;
                const deltaX = touchEndX - touchStartX;
                const deltaY = Math.abs(touchEndY - touchStartY);
                
                if (deltaX > 60 && deltaY < 40) {
                    p$('#fx-back-btn').click();
                }
            });

            p$('#fx-search-input').on('input', () => { buildContactList(); fxToggleSearchClear(); });
            p$('#fx-search-clear').on('click', () => {
                const inp = p$('#fx-search-input');
                inp.val('').trigger('input');
                try { inp.focus(); } catch (e) {}
            });
            function fxToggleSearchClear() {
                const inp = p$('#fx-search-input');
                p$('#fx-search-clear').toggle(!!(inp.length && inp.val()));
            }

            p$('#fx-input').on('input', function() {
    this.style.height = 'auto';
    // 加上 2px 的上下边框补偿，彻底消除微小高度差
    this.style.height = Math.min(this.scrollHeight + 2, 120) + 'px';
    // 只有当高度真的达到或超过最大值 120px 时，才放出滚动条
    this.style.overflowY = this.scrollHeight > 118 ? 'auto' : 'hidden';
    doForceScroll(); updateSendButtonIcon();
});

            p$('#fx-back-btn').on('click', async () => { 
                currentChatChar = null; 
                renderContactList(); 
            });

            p$('#fx-close-btn, #fx-backdrop').on('click', executeCloseFeixun);
            
            p$('#fx-emoji-toggle').on('click', (e) => { e.stopPropagation(); const $ep = p$('#fx-emoji-panel'); const $mp = p$('#fx-mention-panel'); if ($ep.is(':visible')) { $ep.hide(); } else { $mp.hide(); fxEmojiManageMode = false; fxRenderEmojiPanel(currentChatChar); $ep.css('display', 'flex').show(); } });
            p$('#fx-mention-toggle').on('click', (e) => { e.stopPropagation(); const $mp = p$('#fx-mention-panel'); const $ep = p$('#fx-emoji-panel'); if ($mp.is(':visible')) { $mp.hide(); } else { $ep.hide(); $mp.css('display', 'flex').show(); } });
            p$(pWindow.document).on('click', (e) => {
                if (!p$(e.target).closest('#fx-emoji-panel, #fx-emoji-toggle').length) p$('#fx-emoji-panel').fadeOut(150);
                if (!p$(e.target).closest('#fx-mention-panel, #fx-mention-toggle').length) p$('#fx-mention-panel').fadeOut(150);
            });

            p$('#fx-header-time').off('click').on('click', (e) => { e.stopPropagation(); fxEditGlobalCurrentTime(); });
            fxInitBatteryStatus();
            updateCurrentTimeBarUI();
            p$('#fx-reply-bar-close').off('click').on('click', () => { fxClearPendingReply(); });

            p$('#fx-send-btn').on('click', () => {
                const text = p$('#fx-input').val().trim();
                const isGroup = currentChatChar && currentChatChar.startsWith('group_');
                const activeReply = (fxPendingReply && fxPendingReply.charKey === currentChatChar)
                    ? { msgId: fxPendingReply.msgId, senderName: fxPendingReply.senderName, content: fxPendingReply.content }
                    : null;
                if (text !== '' && currentChatChar) {
                    p$('#fx-input').val('').css('height', 'auto');
                    fxClearPendingReply();
                    // 按换行分割为多条依次发送（仅触发一次回复）
                    const parts = text.split(/\n+/).map(s => s.trim()).filter(s => s.length > 0);
                    if (parts.length <= 1) {
                        handleSendMessage(currentChatChar, text, activeReply);
                    } else {
                        handleSendMessageBatch(currentChatChar, parts, activeReply);
                    }
                    updateSendButtonIcon();
                } else if (text === '' && currentChatChar && fxGetQuietPending(currentChatChar).length > 0) {
                    // 输入框为空但本频道已有临时发出的消息：直接触发对方回复，不发新气泡也不触发群聊戳一戳
                    fxClearPendingReply();
                    handleTriggerQuietReplies(currentChatChar);
                    updateSendButtonIcon();
                } else if (isGroup && text === '') {
                    fxClearPendingReply();
                    handleGroupSendMessage(currentChatChar, "", true);
                }
            });

            p$('#fx-input').on('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); p$('#fx-send-btn').click(); }
            });
            // 临时发送按钮：仅发出消息并上屏落盘，不触发 AI 回复
            p$('#fx-newline-btn').on('click', () => {
                const $input = p$('#fx-input');
                const text = $input.val().trim();
                if (!text || !currentChatChar) return;
                const activeReply = (fxPendingReply && fxPendingReply.charKey === currentChatChar)
                    ? { msgId: fxPendingReply.msgId, senderName: fxPendingReply.senderName, content: fxPendingReply.content }
                    : null;
                $input.val('').css('height', 'auto');
                fxClearPendingReply();
                const parts = text.split(/\n+/).map(s => s.trim()).filter(s => s.length > 0);
                handleQuietSendMessage(currentChatChar, parts, activeReply);
                updateSendButtonIcon();
                if ((pWindow.document || document).activeElement !== $input[0]) $input.focus();
            });

            // 仅在本来就处于底部附近时（如手机端软键盘弹出压缩可视区），才自动贴底；避免切换浏览器窗口/点输入框时把正在翻旧消息的用户强拉回底
            const fxScrollIfNearBottom = () => {
                const area = pWindow.document.getElementById('fx-chat-area');
                if (!area) return;
                const distFromBottom = area.scrollHeight - area.scrollTop - area.clientHeight;
                if (distFromBottom < 80) doForceScroll();
            };
            if (pWindow.visualViewport && !pWindow.fxViewportAttached) {
                pWindow.visualViewport.addEventListener('resize', () => { fxScrollIfNearBottom(); setTimeout(fxScrollIfNearBottom, 150); });
                pWindow.fxViewportAttached = true;
            }

            // ===== 添加自定义角色 =====
            p$('#fx-show-add-char').on('click', () => {
                switchView('add-char');
                p$('#fx-header-title').text('添加自定义角色');
                p$('#fx-header-sign').hide();
                p$('#fx-back-btn, #fx-summary-btn, #fx-group-mgr-btn, #fx-theme-container').hide();
                p$('#fx-addchar-name').val('');
                p$('#fx-addchar-sig').val('');
                p$('#fx-addchar-avatar-input').val('');
                p$('#fx-addchar-avatar-preview').attr('src', '').hide();
                p$('#fx-addchar-avatar-placeholder .fa-camera').show();
            });

            p$('#fx-addchar-avatar-placeholder, #fx-addchar-avatar-preview').on('click', () => {
                p$('#fx-addchar-avatar-input')[0].click();
            });
            p$('#fx-addchar-avatar-input').on('change', function() {
                const file = this.files && this.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (e) => {
                    const img = new Image();
                    img.onload = () => {
                        // cover 裁剪：取图片中心 1:1 区域，不留边；输出 152x152
                        const canvas = document.createElement('canvas');
                        const W = 152, H = 152;
                        canvas.width = W; canvas.height = H;
                        const ctx = canvas.getContext('2d');
                        const srcSize = Math.min(img.width, img.height);
                        const sx = (img.width - srcSize) / 2;
                        const sy = (img.height - srcSize) / 2;
                        ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, W, H);
                        let dataUrl;
                        try { dataUrl = canvas.toDataURL('image/webp', 0.92); }
                        catch (e2) { dataUrl = canvas.toDataURL('image/png'); }
                        p$('#fx-addchar-avatar-preview').attr('src', dataUrl).show();
                        p$('#fx-addchar-avatar-placeholder .fa-camera').hide();
                    };
                    img.onerror = () => { if (typeof notify === 'function') notify('error', '图片加载失败'); };
                    img.src = e.target.result;
                };
                reader.readAsDataURL(file);
            });

            p$('#fx-addchar-cancel').on('click', () => { renderContactList(); });

            p$('#fx-addchar-confirm').on('click', async () => {
                const name = (p$('#fx-addchar-name').val() || '').trim();
                if (!name) { if (typeof notify === 'function') notify('warning', '请输入角色名字'); return; }
                if (FEIXUN_DB.characters[name]) {
                    if (typeof notify === 'function') notify('warning', '该角色名已存在：' + name);
                    return;
                }
                const previewSrc = p$('#fx-addchar-avatar-preview').attr('src');
                const avatar = previewSrc || getDefaultAvatarBase64();
                const sig = (p$('#fx-addchar-sig').val() || '').trim();
                const newChar = { name: name, avatar: avatar, signature: sig, plotWeight: 1 };
                FEIXUN_DB.characters[name] = newChar;
                try {
                    const customChars = getVariables({type: 'chat'})?.fx_custom_chars || {};
                    customChars[name] = newChar;
                    await insertOrAssignVariables({ fx_custom_chars: customChars }, { type: 'chat' });
                    // 同步写入全局变量（跨聊天可见）
                    const gCustomChars = getVariables({type: 'global'})?.fx_custom_chars || {};
                    gCustomChars[name] = newChar;
                    await insertOrAssignVariables({ fx_custom_chars: gCustomChars }, { type: 'global' });
                } catch (e) { console.warn('[飞讯] 持久化自定义角色失败', e); }
                try {
                    const pinnedChars = getVariables({type: 'chat'})?.fx_pinned_chars || [];
                    if (!pinnedChars.includes(name)) pinnedChars.unshift(name);
                    await insertOrAssignVariables({ fx_pinned_chars: pinnedChars }, { type: 'chat' });
                } catch (e) { console.warn('[飞讯] 置顶自定义角色失败', e); }
                if (typeof notify === 'function') notify('success', '已创建自定义角色：' + name);
                renderContactList();
            });

                        p$('#fx-show-create-group').on('click', () => {
                const $list = p$('#fx-group-members-list').empty();
                const plotW = getCurrentPlotWeight(); 
                const forced = getVariables({type: 'chat'})?.fx_forced_unlocks || [];
                const knownSet = getKnownCharSet(); // 【提前解锁】
                const pinnedChars = getVariables({type: 'chat'})?.fx_pinned_chars || [];
                const bottomChars = getVariables({type: 'chat'})?.fx_bottom_chars || [];
                const roverStatus = getRoverStatus(); // 【新增】获取漂泊者状态

                let availableChars = [];
                Object.keys(FEIXUN_DB.characters).forEach(key => {
                    // 【修复】移除暴力拦截，改为动态判断NPC漂泊者是否存在
                    let isRoverValid = false;
                    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
                        if (roverStatus?.是否存在) {
                            if (roverStatus.性别 === '男' && key === '漂泊者（男）') isRoverValid = true;
                            if (roverStatus.性别 === '女' && key === '漂泊者（女）') isRoverValid = true;
                        }
                        if (!isRoverValid) return; 
                    }
                    
                    const data = FEIXUN_DB.characters[key];
                    const isUnlocked = (plotW > data.plotWeight) || forced.includes(key) || knownSet.has(key);
                    if (isUnlocked) {
                        availableChars.push({ key, data, isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key) });
                    }
                });

                availableChars.sort((a, b) => {
                    if (a.isBottom !== b.isBottom) return a.isBottom ? 1 : -1; 
                    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                    return b.data.plotWeight - a.data.plotWeight;
                });

                availableChars.forEach(c => {
                    $list.append(`<label class="fx-modal-char"><input type="checkbox" value="${c.key}"><img src="${c.data.avatar}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;"><span>${getDisplayName(c.key)}</span></label>`);
                });

                p$('#fx-group-name').val(''); 
                p$('#fx-group-modal').css('display', 'flex');
                
                const $confirmBtn = p$('#fx-confirm-group');
                $confirmBtn.addClass('fx-disabled').css({ opacity: 0.4, cursor: 'not-allowed' });

                const validateCreateBtn = () => {
                    const hasName = p$('#fx-group-name').val().trim() !== '';
                    const hasMembers = p$('#fx-group-members-list input:checked').length >= 2;
                    if (hasName && hasMembers) {
                        $confirmBtn.removeClass('fx-disabled').css({ opacity: 1, cursor: 'pointer' });
                    } else {
                        $confirmBtn.addClass('fx-disabled').css({ opacity: 0.4, cursor: 'not-allowed' });
                    }
                };

                $list.find('input[type="checkbox"]').on('change', validateCreateBtn);
                p$('#fx-group-name').on('input', validateCreateBtn);

            });
            p$('#fx-cancel-group').on('click', () => p$('#fx-group-modal').hide());
            p$('#fx-confirm-group').on('click', async function() {
                const $btn = p$(this);
                if ($btn.prop('disabled')) return;
                const hasName = p$('#fx-group-name').val().trim() !== '';
                const $checked = p$('#fx-group-members-list input:checked');
                if (!hasName || $checked.length < 2) {
                    if (!hasName && $checked.length < 2) notify('warning', '请输入群聊名称并至少选择 2 位联系人');
                    else if (!hasName) notify('warning', '请先输入群聊名称');
                    else notify('warning', '请至少选择 2 位联系人');
                    return;
                }
                $btn.prop('disabled', true);
                try {
                    const groupName = p$('#fx-group-name').val().trim();
                    const selectedMembers = []; $checked.each(function() { selectedMembers.push(p$(this).val()); });
                    const members = [getPlayerName(), ...selectedMembers];
                    const groupId = `group_fx_${Date.now()}`;
                    // 先用默认头像秒建群并单次合并写盘，群头像在后台异步并行合成后静默刷新
                    const groupData = { groupId: groupId, name: groupName, avatar: getDefaultAvatarBase64(), members: members, createdAt: Date.now() };
                    await withStoreLock(async () => {
                        const allGroups = getFeixunGroups();
                        const allLogs = getFeixunLogs();
                        allGroups[groupId] = groupData;
                        if (!allLogs[groupId]) allLogs[groupId] = [];
                        allLogs[groupId].push({ msgId: `No.001`, globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: getCurrentGameTime(), isUser: false, senderName: '系统', content: `群聊"${groupName}"已由 ${getPlayerName()} 创建。`, type: 'poke', isInjected: false, injectedFloorId: null });
                        allLogs[groupId].push({ msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: getCurrentGameTime(), isUser: false, senderName: '系统', content: `群聊初始成员：${members.map(m => getDisplayName(m)).join('、')}。`, type: 'poke', isInjected: false, injectedFloorId: null });
                        await insertOrAssignVariables({ fx_groups: allGroups, feixun_logs: allLogs }, { type: 'chat' });
                    });
                    p$('#fx-group-modal').hide(); notify('success', '群聊创建成功！'); buildContactList();

                    // 后台异步合成拼图群头像并更新
                    generateGroupAvatar(members).then(async (avatarBase64) => {
                        if (!avatarBase64 || avatarBase64 === groupData.avatar) return;
                        await withStoreLock(async () => {
                            const freshGroups = getFeixunGroups();
                            if (freshGroups[groupId]) {
                                freshGroups[groupId].avatar = avatarBase64;
                                await saveFeixunGroups(freshGroups);
                            }
                        });
                        if (!currentChatChar) buildContactList();
                    }).catch(() => {});
                } finally {
                    $btn.prop('disabled', false);
                }
            });

            let lastAvatarClickTime = 0; let lastAvatarClickTarget = null;
            p$('#fx-chat-area').on('click', '.fx-msg-avatar', function(e) {
                if (pWindow.fxIsQueueRunning) return notify('warning', '后台任务处理中，请稍后再戳。');
                const now = Date.now();
                if (now - lastAvatarClickTime < 300 && lastAvatarClickTarget === this) {
                    const targetName = p$(this).data('sender');
                    if (targetName && currentChatChar) handlePokeAction(currentChatChar, targetName);
                }
                lastAvatarClickTime = now; lastAvatarClickTarget = this;
            });

            // 刷新群聊头部UI（群成员签名 + 艾特面板），邀请/踢人后调用
            const refreshGroupHeaderUI = (groupId) => {
                const group = getFeixunGroups()[groupId];
                if (!group) return;
                const signText = '群成员：' + group.members.map(m => getDisplayName(m)).join('、');
                const $sign = p$('#fx-header-sign');
                $sign.text(signText).show().removeClass('fx-marquee');
                setTimeout(() => {
                    const domNode = $sign[0];
                    if (domNode && domNode.scrollWidth > domNode.clientWidth + 2) {
                        $sign.html('<div class="fx-marquee-content"><span>' + signText + '</span><span style="padding-left: 30px;">' + signText + '</span></div>');
                        $sign.addClass('fx-marquee');
                    }
                }, 400);
                const $mentionPanel = p$('#fx-mention-panel').empty().hide();
                const $allItem = p$('<div class="fx-mention-item" style="color:#4a9eff;font-weight:bold;border-bottom:1px solid var(--fx-border);margin-bottom:3px;">@所有人</div>');
                $allItem.on('click', () => {
                    const $input = p$('#fx-input'); $input.val($input.val() + '@所有人 ').trigger('input'); p$('#fx-mention-panel').hide();
                });
                $mentionPanel.append($allItem);
                group.members.forEach(m => {
                    if (m !== getPlayerName()) {
                        const dName = getDisplayName(m);
                        const $mItem = p$('<div class="fx-mention-item">@' + dName + '</div>');
                        $mItem.on('click', () => {
                            const $input = p$('#fx-input'); $input.val($input.val() + '@' + dName + ' ').trigger('input'); p$('#fx-mention-panel').hide();
                        });
                        $mentionPanel.append($mItem);
                    }
                });
            };

            // ===== 群聊管理弹窗逻辑 =====
            let fxGrmMode = 'invite'; // 'invite' | 'kick'
            let fxGrmGroupId = null;

            // 切换确认按钮可用状态（没选人时灰掉）
            const updateGrmConfirmBtn = (mode) => {
                const checked = mode === 'invite' ? p$('#fx-grm-invite-list input:checked').length : p$('#fx-grm-kick-list input:checked').length;
                const $btn = mode === 'invite' ? p$('#fx-grm-invite-confirm') : p$('#fx-grm-kick-confirm');
                if (checked > 0) { $btn.prop('disabled', false).css({ opacity: 1, cursor: 'pointer' }); }
                else { $btn.prop('disabled', true).css({ opacity: 0.4, cursor: 'not-allowed' }); }
            };

            // 填充可邀请联系人列表（排除已在群内的），排序与联系人列表一致
            const populateInviteList = (groupId) => {
                const group = getFeixunGroups()[groupId];
                const $list = p$('#fx-grm-invite-list').empty();
                const plotW = getCurrentPlotWeight();
                const forced = getVariables({type: 'chat'})?.fx_forced_unlocks || [];
                const knownSet = getKnownCharSet(); // 【提前解锁】
                const pinnedChars = getVariables({type: 'chat'})?.fx_pinned_chars || [];
                const bottomChars = getVariables({type: 'chat'})?.fx_bottom_chars || [];
                const roverStatus = getRoverStatus();
                let available = [];
                Object.keys(FEIXUN_DB.characters).forEach(key => {
                    if (group.members.includes(key)) return;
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
                    $list.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">没有可邀请的联系人。</div>');
                    updateGrmConfirmBtn('invite');
                    return;
                }
                available.forEach(c => {
                    $list.append('<label class="fx-modal-char"><input type="checkbox" value="' + c.key + '"><img src="' + c.data.avatar + '" style="width:30px;height:30px;border-radius:50%;object-fit:cover;"><span>' + getDisplayName(c.key) + '</span></label>');
                });
                $list.find('input[type=checkbox]').on('change', () => updateGrmConfirmBtn('invite'));
                updateGrmConfirmBtn('invite');
            };

            // 填充可踢出成员列表（排除玩家自己）
            const populateKickList = (groupId) => {
                const group = getFeixunGroups()[groupId];
                const $list = p$('#fx-grm-kick-list').empty();
                const kickable = group.members.filter(m => m !== getPlayerName());
                if (kickable.length === 0) {
                    $list.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">没有可请出的成员。</div>');
                    updateGrmConfirmBtn('kick');
                    return;
                }
                kickable.forEach(m => {
                    const data = FEIXUN_DB.characters[m];
                    const av = data?.avatar || '';
                    $list.append('<label class="fx-modal-char"><input type="checkbox" value="' + m + '">' + (av ? '<img src="' + av + '" style="width:30px;height:30px;border-radius:50%;object-fit:cover;">' : '') + '<span>' + getDisplayName(m) + '</span></label>');
                });
                $list.find('input[type=checkbox]').on('change', () => updateGrmConfirmBtn('kick'));
                updateGrmConfirmBtn('kick');
            };

            // 触发随机群成员反应（1人，所有当前群成员均可被选中）
            const triggerRandomGroupReaction = (groupId, newlyInvitedKeys = []) => {
                const group = getFeixunGroups()[groupId];
                if (!group) return;
                const candidates = group.members.filter(m => m !== getPlayerName());
                if (candidates.length === 0) return;
                const speaker = candidates[Math.floor(Math.random() * candidates.length)];
                const gameTime = getCurrentGameTime();
                const config = getFxGlobalConfig();
                enqueueTask({
                    type: 'group', charKey: groupId,
                    payload: {
                        charKey: groupId, currentSpeaker: speaker, gameTime: gameTime, groupInfo: group,
                        emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => '[表情: ' + fxNormalizeEmojiName(k) + ']').join('、'),
                        msgCount: calcMsgCount(config, true),
                        hasSpoken: [getPlayerName()]
                    }
                });
            };

            // 打开群管理弹窗
            p$('#fx-group-mgr-btn').on('click', () => {
                if (!currentChatChar || !currentChatChar.startsWith('group_')) return;
                fxGrmGroupId = currentChatChar;
                fxGrmMode = 'invite';
                p$('#fx-grm-tab-invite').addClass('fx-btn-primary');
                p$('#fx-grm-tab-kick').removeClass('fx-btn-primary');
                p$('#fx-grm-invite-view').show();
                p$('#fx-grm-kick-view').hide();
                p$('#fx-grm-invite-confirm').show();
                p$('#fx-grm-kick-confirm').hide();
                populateInviteList(fxGrmGroupId);
                p$('#fx-grm-name-input').val(getFeixunGroups()[fxGrmGroupId]?.name || '');
                p$('#fx-group-mgr-modal').css('display', 'flex');
            });

            p$('#fx-grm-close').on('click', () => p$('#fx-group-mgr-modal').hide());

            p$('#fx-grm-name-save').on('click', async () => {
                const newName = p$('#fx-grm-name-input').val().trim();
                if (!newName) { notify('warning', '群名称不能为空'); return; }
                const allGroups = getFeixunGroups();
                const group = allGroups[fxGrmGroupId];
                if (!group) return;
                const oldName = group.name || '';
                if (newName === oldName) { p$('#fx-group-mgr-modal').hide(); return; }
                group.name = newName;
                await saveFeixunGroups(allGroups);
                await withStoreLock(async () => {
                    const allLogs = getFeixunLogs();
                    if (allLogs[fxGrmGroupId]) {
                        allLogs[fxGrmGroupId].push({ msgId: getNextMsgId(allLogs[fxGrmGroupId]), globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: getCurrentGameTime(), isUser: false, senderName: '系统', content: `群聊名称已由"${oldName}"修改为"${newName}"。`, type: 'poke', isInjected: false, injectedFloorId: null });
                        await saveFeixunLogs(allLogs);
                    }
                });
                p$('#fx-header-title').text(newName);
                refreshGroupHeaderUI(fxGrmGroupId);
                if (currentChatChar === fxGrmGroupId) renderChatMessages(fxGrmGroupId, true);
                p$('#fx-group-mgr-modal').hide();
                notify('success', '群名称已修改');
            });

            // 标签切换
            p$('#fx-grm-tab-invite').on('click', () => {
                fxGrmMode = 'invite';
                p$('#fx-grm-tab-invite').addClass('fx-btn-primary');
                p$('#fx-grm-tab-kick').removeClass('fx-btn-primary');
                p$('#fx-grm-invite-view').show();
                p$('#fx-grm-kick-view').hide();
                p$('#fx-grm-invite-confirm').show();
                p$('#fx-grm-kick-confirm').hide();
                populateInviteList(fxGrmGroupId);
            });
            p$('#fx-grm-tab-kick').on('click', () => {
                fxGrmMode = 'kick';
                p$('#fx-grm-tab-kick').addClass('fx-btn-primary');
                p$('#fx-grm-tab-invite').removeClass('fx-btn-primary');
                p$('#fx-grm-kick-view').show();
                p$('#fx-grm-invite-view').hide();
                p$('#fx-grm-kick-confirm').show();
                p$('#fx-grm-invite-confirm').hide();
                populateKickList(fxGrmGroupId);
            });

            // 确认邀请
            p$('#fx-grm-invite-confirm').on('click', async function() {
                if (p$(this).prop('disabled')) return;
                const selected = [];
                p$('#fx-grm-invite-list input:checked').each(function() { selected.push(p$(this).val()); });
                if (selected.length === 0) return;
                const groupId = fxGrmGroupId;
                const allGroups = getFeixunGroups();
                const group = allGroups[groupId];
                const gameTime = getCurrentGameTime();
                const userName = getPlayerName();
                selected.forEach(key => { if (!group.members.includes(key)) group.members.push(key); });
                // 合并为一条系统消息
                const names = selected.map(k => getDisplayName(k)).join('、');
                await saveFeixunGroups(allGroups);
                await withStoreLock(async () => {
                    const allLogs = getFeixunLogs();
                    if (!allLogs[groupId]) allLogs[groupId] = [];
                    allLogs[groupId].push({
                        msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(),
                        timestamp: Date.now(), gameTime: gameTime, isUser: false,
                        senderName: '系统', content: names + ' 被 ' + userName + ' 邀请进入了群聊',
                        type: 'poke', isInjected: false, injectedFloorId: null
                    });
                    await saveFeixunLogs(allLogs);
                });
                p$('#fx-group-mgr-modal').hide();
                notify('success', '已邀请 ' + selected.length + ' 位新成员入群。');
                if (currentChatChar === groupId) { renderChatMessages(groupId, true); refreshGroupHeaderUI(groupId); }
                triggerRandomGroupReaction(groupId, selected);
            });

            // 确认请出
            p$('#fx-grm-kick-confirm').on('click', async function() {
                if (p$(this).prop('disabled')) return;
                const selected = [];
                p$('#fx-grm-kick-list input:checked').each(function() { selected.push(p$(this).val()); });
                if (selected.length === 0) return;
                const groupId = fxGrmGroupId;
                const allGroups = getFeixunGroups();
                const group = allGroups[groupId];
                const gameTime = getCurrentGameTime();
                const userName = getPlayerName();
                // 先记录名字，再移除成员
                const names = selected.map(k => getDisplayName(k)).join('、');
                selected.forEach(key => { group.members = group.members.filter(m => m !== key); });
                await saveFeixunGroups(allGroups);
                await withStoreLock(async () => {
                    const allLogs = getFeixunLogs();
                    if (!allLogs[groupId]) allLogs[groupId] = [];
                    allLogs[groupId].push({
                        msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(),
                        timestamp: Date.now(), gameTime: gameTime, isUser: false,
                        senderName: '系统', content: names + ' 被 ' + userName + ' 请出了群聊',
                        type: 'poke', isInjected: false, injectedFloorId: null
                    });
                    await saveFeixunLogs(allLogs);
                });
                p$('#fx-group-mgr-modal').hide();
                notify('success', '已请出 ' + selected.length + ' 位成员。');
                if (currentChatChar === groupId) { renderChatMessages(groupId, true); refreshGroupHeaderUI(groupId); }
                triggerRandomGroupReaction(groupId);
            });


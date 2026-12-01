
    async function renderContactList() {
        switchView('list');
        p$('#fx-header-title').text('通讯终端 二创自@游星');
        p$('#fx-header-sign').hide();
        updateCurrentTimeBarUI();
        p$('#fx-back-btn, #fx-summary-btn, #fx-group-mgr-btn').hide(); // 新版隐藏逻辑
        p$('#fx-theme-container').show(); 
        buildContactList();
        fxPreloadImages();   // 后台预加载图片到 IndexedDB，不阻塞列表渲染
    }

    function buildContactList() {
        const $list = p$('#fx-contact-container').empty();
        const currentPlotWeight = getCurrentPlotWeight();
        const forcedUnlocks = getVariables({type: 'chat'})?.fx_forced_unlocks || [];
        const knownSet = getKnownCharSet(); // 【提前解锁】已知角色名单
        const pinnedChars = getVariables({type: 'chat'})?.fx_pinned_chars || [];
        const bottomChars = getVariables({type: 'chat'})?.fx_bottom_chars || [];
        const unreadCounts = getUnreadCounts();
        // 自定义角色判据：与启动回灌一致，同时看 global+chat，否则从 global 回灌的角色在别的聊天里删不掉
        const _gCustom = getVariables({type: 'global'})?.fx_custom_chars || {};
        const _cCustom = getVariables({type: 'chat'})?.fx_custom_chars || {};
        const customCharKeys = Object.keys(Object.assign({}, _gCustom, _cCustom));
        
        const searchTerm = p$('#fx-search-input').val()?.toLowerCase() || "";
        const allLogs = getFeixunLogs();
        const allGroups = getFeixunGroups();
        const roverStatus = getRoverStatus();
		
        let displayList = [];

        Object.entries(FEIXUN_DB.characters).forEach(([key, data]) => {
            let isRoverValid = false;
            if (key === '漂泊者（男）' || key === '漂泊者（女）') {
                if (roverStatus?.是否存在) {
                    if (roverStatus.性别 === '男' && key === '漂泊者（男）') isRoverValid = true;
                    if (roverStatus.性别 === '女' && key === '漂泊者（女）') isRoverValid = true;
                }
                if (!isRoverValid) return; 
            }
            displayList.push({ 
                key, isGroup: false, data, 
                isUnlocked: (currentPlotWeight > data.plotWeight) || forcedUnlocks.includes(key) || knownSet.has(key), 
                isForced: forcedUnlocks.includes(key), isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key), 
                isCustomChar: customCharKeys.includes(key) 
            });
        });

        Object.entries(allGroups).forEach(([key, groupData]) => {
            displayList.push({ key, isGroup: true, data: groupData, isUnlocked: true, isForced: false, isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key) });
        });

        displayList = displayList.map(c => {
            const logs = allLogs[c.key] || [];
            c.latestTime = 0; c.latestMsg = "";
            if (logs.length > 0) {
                const lastLog = logs[logs.length - 1];
                c.latestTime = lastLog.timestamp;
                if (lastLog.type === 'poke') c.latestMsg = `[系统] ${lastLog.content}`;
                else {
                    let prefix = c.isGroup && !lastLog.isUser ? `${getDisplayName(lastLog.senderName)}: ` : (c.isGroup && lastLog.isUser ? '我: ' : '');
                    c.latestMsg = prefix + fxWashEmojiTags(lastLog.content);
                }
            }
            return c;
        });

        if (searchTerm) displayList = displayList.filter(c => getDisplayName(c.key).toLowerCase().includes(searchTerm));

        displayList.sort((a, b) => {
            const aUnread = unreadCounts[a.key] || 0; const bUnread = unreadCounts[b.key] || 0;
            if (aUnread > 0 || bUnread > 0) { if (aUnread > 0 && bUnread === 0) return -1; if (bUnread > 0 && aUnread === 0) return 1; }
            if (a.isBottom !== b.isBottom) return a.isBottom ? 1 : -1; 
            if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
            if (a.isUnlocked !== b.isUnlocked) return a.isUnlocked ? -1 : 1;
            if (!a.isUnlocked) return b.data.plotWeight - a.data.plotWeight; 
            if (a.latestTime || b.latestTime) return (b.latestTime || 0) - (a.latestTime || 0);
            return b.data.plotWeight - a.data.plotWeight;
        });

        displayList.forEach(c => {
            const lockedClass = c.isUnlocked ? "" : "fx-locked";
            const displayName = getDisplayName(c.key);
            const latestMsgHtml = c.latestMsg ? `<div class="fx-contact-latest-msg">${c.latestMsg}</div>` : "";
            const unlockHtml = c.isForced ? `<i class="fa-solid fa-unlock fx-relock-btn" title="重新锁定角色" data-char="${c.key}"></i>` : "";
            const groupTagHtml = c.isGroup ? `<span class="fx-group-tag">群聊</span>` : "";
            const signature = c.isGroup ? `${c.data.members.length} 人` : (fxResolveSignature(c.key) || c.data.signature);
            
            const badgeCount = unreadCounts[c.key] || 0;
            const badgeHtml = badgeCount > 0 ? `<div class="fx-unread-badge">${badgeCount > 99 ? '99+' : badgeCount}</div>` : '';

            let actionsHtml = `<div class="fx-contact-actions">`;
            if (c.isUnlocked) {
                actionsHtml += `<i class="fa-solid fa-thumbtack fx-action-btn ${c.isPinned ? 'active-pin' : ''}" title="置顶" data-action="pin" data-char="${c.key}"></i>`;
                actionsHtml += `<i class="fa-solid fa-arrow-down fx-action-btn ${c.isBottom ? 'active-bottom' : ''}" title="沉底" data-action="bottom" data-char="${c.key}"></i>`;
                if (c.isGroup) actionsHtml += `<i class="fa-solid fa-trash-can fx-action-btn" title="解散群聊" data-action="delete-group" data-char="${c.key}"></i>`;
                if (c.isCustomChar) actionsHtml += `<i class="fa-solid fa-trash-can fx-action-btn" title="删除自定义角色" data-action="delete-char" data-char="${c.key}"></i>`;
            }
            actionsHtml += `</div>`;

            const $item = p$(`
                <div class="fx-contact-item fx-anim-fade-up ${lockedClass}">
                    <div style="position:relative;">
                        <img src="${fxResolveAvatar(c.key)}" class="fx-avatar-list" data-char="${c.key}">
                        ${badgeHtml}
                    </div>
                    <div class="fx-contact-info">
                        <div class="fx-contact-name"><span>${displayName}</span> ${groupTagHtml} ${unlockHtml}</div>
                        <div class="fx-contact-sign">${signature}</div>
                        ${latestMsgHtml}
                    </div>
                    ${actionsHtml}
                </div>
            `);
            
            $item.find('.fx-relock-btn').on('click', async function(e) {
                e.stopPropagation(); const char = p$(this).data('char'); const idx = forcedUnlocks.indexOf(char);
                if (idx > -1) { forcedUnlocks.splice(idx, 1); await insertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' }); notify('success', `已重新锁定：${getDisplayName(char)}`); buildContactList(); }
            });

            $item.find('.fx-action-btn').on('click', async function(e) {
                e.stopPropagation(); const action = p$(this).data('action'); const char = p$(this).data('char'); const dName = getDisplayName(char);
                if (action === 'pin') {
                    if (pinnedChars.includes(char)) { pinnedChars.splice(pinnedChars.indexOf(char), 1); notify('info', `已取消置顶：${dName}`); } 
                    else { pinnedChars.push(char); const i = bottomChars.indexOf(char); if(i>-1) bottomChars.splice(i, 1); notify('success', `已置顶：${dName}`); }
                    await insertOrAssignVariables({ fx_pinned_chars: pinnedChars, fx_bottom_chars: bottomChars }, { type: 'chat' });
                } else if (action === 'bottom') {
                    if (bottomChars.includes(char)) { bottomChars.splice(bottomChars.indexOf(char), 1); notify('info', `已取消沉底：${dName}`); } 
                    else { bottomChars.push(char); const i = pinnedChars.indexOf(char); if(i>-1) pinnedChars.splice(i, 1); notify('success', `已沉底：${dName}`); }
                    await insertOrAssignVariables({ fx_pinned_chars: pinnedChars, fx_bottom_chars: bottomChars }, { type: 'chat' });
                } else if (action === 'delete-group') {
                    if (confirm(`确定要解散群聊【${dName}】并删除所有记录吗？\n此操作将同步抹除正文中相关的通讯楼层！`)) {
                        let groupLogs = getFeixunLogs()[char] || [];
                        if (groupLogs.length > 0) {
                            notify('info', '正在清理物理通讯记录，请稍候...');
                            for (let i = 0; i < groupLogs.length; i++) await deletePhysicalFeixunMessage(char, groupLogs[i]);
                        }
                        try {
                            // 删除群聊相关变量：用 updateVariablesWith 在官方变量表上直接删键
                            if (typeof updateVariablesWith === 'function') {
                                await updateVariablesWith(v => {
                                    if (v.feixun_logs && v.feixun_logs[char]) delete v.feixun_logs[char];
                                    if (v.fx_groups && v.fx_groups[char]) delete v.fx_groups[char];
                                    return v;
                                }, { type: 'chat' });
                            } else if (typeof deleteVariable === 'function') {
                                await deleteVariable(`feixun_logs.${char}`, { type: 'chat' });
                                await deleteVariable(`fx_groups.${char}`, { type: 'chat' });
                            }
                        } catch (err) {}
                        notify('success', `已解散群聊：${dName}`); buildContactList(); 
                    }
                } else if (action === 'delete-char') {
                    if (confirm(`确定要删除自定义角色【${dName}】吗？\n其聊天记录将保留，可重新创建同名角色。`)) {
                        try {
                            delete FEIXUN_DB.characters[char];
                            // 删除持久化变量：必须用 updateVariablesWith 在官方变量表上直接删键再返回
                            // （insertOrAssignVariables 是深 merge，不会删掉已存在的键）
                            if (typeof updateVariablesWith === 'function') {
                                await updateVariablesWith(v => {
                                    if (v.fx_custom_chars && v.fx_custom_chars[char]) delete v.fx_custom_chars[char];
                                    return v;
                                }, { type: 'chat' });
                                await updateVariablesWith(v => {
                                    if (v.fx_custom_chars && v.fx_custom_chars[char]) delete v.fx_custom_chars[char];
                                    return v;
                                }, { type: 'global' });
                                // 清理所有群聊 members 里对该角色的引用（保留空群，不解散）
                                try {
                                    const _groups = getVariables({type: 'chat'})?.fx_groups || {};
                                    let groupChanged = false;
                                    Object.keys(_groups).forEach(gid => {
                                        const g = _groups[gid];
                                        if (g && Array.isArray(g.members) && g.members.includes(char)) {
                                            g.members = g.members.filter(m => m !== char);
                                            groupChanged = true;
                                        }
                                    });
                                    if (groupChanged) await insertOrAssignVariables({ fx_groups: _groups }, { type: 'chat' });
                                } catch (e) { console.warn('[飞讯] 清理群聊成员残留失败', e); }
                                await updateVariablesWith(v => {
                                    if (Array.isArray(v.fx_pinned_chars)) v.fx_pinned_chars = v.fx_pinned_chars.filter(x => x !== char);
                                    if (Array.isArray(v.fx_bottom_chars)) v.fx_bottom_chars = v.fx_bottom_chars.filter(x => x !== char);
                                    if (Array.isArray(v.fx_forced_unlocks)) v.fx_forced_unlocks = v.fx_forced_unlocks.filter(x => x !== char);
                                    return v;
                                }, { type: 'chat' });
                            } else {
                                try { await deleteVariable(`fx_custom_chars.${char}`, { type: 'chat' }); } catch (e) {}
                                try { await deleteVariable(`fx_custom_chars.${char}`, { type: 'global' }); } catch (e) {}
                            }
                        } catch (err) { console.warn('[飞讯] 删除自定义角色失败', err); }
                        notify('success', `已删除自定义角色：${dName}`);
                    }
                }
                buildContactList(); 
            });

            $item.on('click', async () => {
                if (!c.isUnlocked) {
                    if (confirm("当前角色未达到剧情解锁条件，是否强行提前解锁？")) {
                        forcedUnlocks.push(c.key); await insertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' }); openChat(c.key);
                    }
                } else openChat(c.key);
            });
            $list.append($item);
        });
    }

    async function openChat(charKey) {
        currentChatChar = charKey;
        fxLoadedCount[charKey] = fxPageSize; // 重置分页为最新的 N 条
        const isGroup = charKey.startsWith('group_');
        const displayName = getDisplayName(charKey);
        
        let unreads = getUnreadCounts();
        if (unreads[charKey]) {
            unreads[charKey] = 0;
            await saveUnreadCounts(unreads);
            updateFloatingBallBadge();
        }
        
        switchView('chat');
        p$('#fx-header-title').text(displayName);
        p$('#fx-back-btn, #fx-summary-btn').show(); // 新版显示逻辑
        p$('#fx-theme-container').hide(); 

        const $signContainer = p$('#fx-header-sign');
        let signText = "";
        
        if (isGroup) {
            const groupInfo = getFeixunGroups()[charKey];
            signText = `群成员：${groupInfo.members.map(m => getDisplayName(m)).join('、')}`;
            p$('#fx-mention-toggle').show();
            p$('#fx-group-mgr-btn').show();
            const $mentionPanel = p$('#fx-mention-panel').empty().hide();
            const $allItem = p$('<div class="fx-mention-item" style="color:#4a9eff;font-weight:bold;border-bottom:1px solid var(--fx-border);margin-bottom:3px;">@所有人</div>');
            $allItem.on('click', () => {
                const $input = p$('#fx-input'); $input.val($input.val() + '@所有人 ').trigger('input'); p$('#fx-mention-panel').hide();
            });
            $mentionPanel.append($allItem);
            groupInfo.members.forEach(m => {
                if (m !== getPlayerName()) {
                    const dName = getDisplayName(m);
                    const $mItem = p$(`<div class="fx-mention-item">@${dName}</div>`);
                    $mItem.on('click', () => {
                        const $input = p$('#fx-input'); $input.val($input.val() + `@${dName} `).trigger('input'); p$('#fx-mention-panel').hide();
                    });
                    $mentionPanel.append($mItem);
                }
            });
        } else {
            signText = fxResolveSignature(charKey) || "";
            p$('#fx-mention-toggle').hide(); p$('#fx-mention-panel').hide();
            p$('#fx-group-mgr-btn').hide();
        }

        $signContainer.text(signText).show().removeClass('fx-marquee');
        setTimeout(() => {
            const domNode = $signContainer[0];
            if (domNode && domNode.scrollWidth > domNode.clientWidth + 2) {
                $signContainer.html(`<div class="fx-marquee-content"><span>${signText}</span><span style="padding-left: 30px;">${signText}</span></div>`);
                $signContainer.addClass('fx-marquee');
            }
        }, 400); 
        
        fxActiveEmojiTabId = null;
        fxEmojiManageMode = false;
        p$('#fx-emoji-panel').empty().hide();

        updateSendButtonIcon();
        renderChatMessages(charKey, false);
    }

    function fxSyncChatEmojiFavButtons(fullKey, isFav) {
        if (!fullKey) return;
        p$('#fx-chat-area .fx-emoji-fav-btn').each(function () {
            if (p$(this).attr('data-emoji-key') !== fullKey) return;
            p$(this).toggleClass('is-fav', !!isFav).attr('title', isFav ? '取消收藏' : '加入收藏');
            p$(this).find('i').attr('class', `${isFav ? 'fa-solid' : 'fa-regular'} fa-star`);
        });
    }

    function fxConfirmForceUnlockEmojiGroup(chatKey, groupId, groupName) {
        if (!groupId) return;
        const modalId = 'fx-emoji-unlock-modal';
        if (p$('#' + modalId).length) p$('#' + modalId).remove();
        const safeName = fxEscapeHtml(groupName || groupId);
        p$('body').append(`
            <div class="fx-modal fx-set-scope" id="${modalId}" style="display:flex;" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
                <div class="fx-modal-content fx-set-shell" style="max-width:340px;">
                    <div class="fx-set-head">
                        <span class="rule"></span>
                        <div class="ttl"><h3>强制解锁表情组</h3></div>
                        <span class="rule"></span>
                    </div>
                    <div class="fx-modal-body fx-set-body">
                        <div class="fx-set-card" style="padding: 12px 14px; font-size: 13px; line-height: 1.6;">
                            表情组 <b>【${safeName}】</b> 在当前聊天中尚未解锁。<br>
                            是否强制解锁此组表情？确认后，该组全部表情将在当前聊天中立即可用。
                        </div>
                    </div>
                    <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end; gap:8px;">
                        <button type="button" class="fx-set-btn fx-eu-cancel">取消</button>
                        <button type="button" class="fx-set-done fx-eu-confirm">强制解锁</button>
                    </div>
                </div>
            </div>
        `);
        const $m = p$('#' + modalId);
        $m.on('click', (ev) => {
            ev.stopPropagation();
            if (ev.target === $m[0]) $m.remove();
        });
        $m.find('.fx-eu-cancel').on('click', (ev) => {
            ev.stopPropagation();
            $m.remove();
        });
        $m.find('.fx-eu-confirm').on('click', async (ev) => {
            ev.stopPropagation();
            const next = new Set(fxGetManualEmojiGroups());
            next.add(groupId);
            await fxSaveManualEmojiGroups([...next]);
            $m.remove();
            if (typeof notify === 'function') notify('success', `已强制解锁【${groupName || groupId}】组表情包`);
            fxRenderEmojiPanel(chatKey, true);
        });
    }

    function fxRenderEmojiPanel(chatKey, forceRebuildTabs = false, preserveMgrState = null) {
        const $panel = p$('#fx-emoji-panel');
        const activeList = fxGetActiveEmojiGroups(chatKey);
        const allGroups = (fxEmojiMap && Array.isArray(fxEmojiMap.groups)) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
        const manualSet = new Set(fxGetManualEmojiGroups());
        const activeIds = new Set(activeList.map(x => x.group.id));
        const tabsSignature = activeList.map(x => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || '');

        if (!fxActiveEmojiTabId || (fxActiveEmojiTabId !== '__recent__' && fxActiveEmojiTabId !== '__fav__' && !activeIds.has(fxActiveEmojiTabId))) {
            fxActiveEmojiTabId = activeList.length > 0 ? activeList[0].group.id : '__recent__';
        }

        // 切分组时取消上一组尚未挂载的异步分帧批次，且清空旧组未执行的后台缓存队列，只加载当前页面
        const renderSeq = ++fxEmojiRenderSeq;
        fxLazyCacheQueue.length = 0;

        const populateTabsBar = ($tabsEl, listToRender) => {
            $tabsEl.empty();
            // 最左侧：最近使用 Tab
            const $recentTab = p$('<button type="button" class="fx-emoji-tab" data-gid="__recent__" title="最近使用"><i class="fa-regular fa-clock"></i></button>');
            $recentTab.on('click', (ev) => {
                ev.stopPropagation();
                if (!fxEmojiManageMode && fxActiveEmojiTabId === '__recent__') return;
                fxEmojiManageMode = false;
                fxActiveEmojiTabId = '__recent__';
                fxRenderEmojiPanel(chatKey, false);
            });
            $tabsEl.append($recentTab);

            // 紧随最近使用之后：收藏夹 Tab
            const $favTab = p$('<button type="button" class="fx-emoji-tab" data-gid="__fav__" title="收藏夹"><i class="fa-solid fa-star"></i></button>');
            $favTab.on('click', (ev) => {
                ev.stopPropagation();
                if (!fxEmojiManageMode && fxActiveEmojiTabId === '__fav__') return;
                fxEmojiManageMode = false;
                fxActiveEmojiTabId = '__fav__';
                fxRenderEmojiPanel(chatKey, false);
            });
            $tabsEl.append($favTab);

            listToRender.forEach(({ group }) => {
                const iconOrig = fxEmojiFullUrl(group.icon);
                const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
                const $tab = p$(`<button type="button" class="fx-emoji-tab" data-gid="${group.id}" title="${group.name}"><img src="${iconSrc}" data-orig-src="${iconOrig}" loading="lazy" decoding="async" onload="window.fxEmojiImgLoad&&window.fxEmojiImgLoad(this)" onerror="window.fxEmojiImgError&&window.fxEmojiImgError(this)"></button>`);
                $tab.on('click', (ev) => {
                    ev.stopPropagation();
                    if (!fxEmojiManageMode && fxActiveEmojiTabId === group.id) return;
                    fxEmojiManageMode = false;
                    fxActiveEmojiTabId = group.id;
                    fxRenderEmojiPanel(chatKey, false);
                });
                $tabsEl.append($tab);
            });
            const $addBtn = p$(`<button type="button" id="fx-emoji-tab-add" class="fx-emoji-tab-add" title="手动解锁/管理其他表情包分组"><i class="fa-solid fa-plus"></i></button>`);
            $addBtn.on('click', (ev) => {
                ev.stopPropagation();
                fxEmojiManageMode = !fxEmojiManageMode;
                fxRenderEmojiPanel(chatKey, false);
            });
            $tabsEl.append($addBtn);
            $tabsEl.find('.fx-emoji-tab').each(function () {
                p$(this).toggleClass('active', !fxEmojiManageMode && p$(this).attr('data-gid') === fxActiveEmojiTabId);
            });
            $addBtn.toggleClass('active', fxEmojiManageMode);
        };

        // 1. 仅在首次打开、切换聊天或分组列表变化时构建骨架和底栏（切 Tab 绝不重建底栏图标！）
        if (forceRebuildTabs || $panel.attr('data-tabs-sig') !== tabsSignature || !$panel.find('.fx-emoji-tabs').length) {
            $panel.empty().attr('data-tabs-sig', tabsSignature);
            const $preview = p$('<div id="fx-emoji-preview" class="fx-emoji-preview"><img src="" alt=""><div class="fx-emoji-preview-name"></div></div>');
            const $inner = p$('<div class="fx-emoji-inner"></div>');
            const $header = p$(`<div class="fx-emoji-header"><span id="fx-emoji-hdr-title"></span><div class="fx-emoji-header-right"><span id="fx-emoji-hdr-tag" class="fx-emoji-header-tag"></span><button type="button" id="fx-emoji-refresh-btn" class="fx-emoji-refresh-btn" title="检查并更新表情包（当前 ${(fxEmojiMap && fxEmojiMap.version) || '-'}）"><i class="fa-solid fa-arrows-rotate"></i></button></div></div>`);
            $header.find('#fx-emoji-refresh-btn').on('click', (ev) => { ev.stopPropagation(); fxSyncEmojiMap(true); });

            const $body = p$('<div id="fx-emoji-body" style="flex:1;display:flex;flex-direction:column;overflow:hidden;"></div>');
            const $tabs = p$('<div class="fx-emoji-tabs"></div>');

            // 鼠标滚轮横向滚动底栏
            $tabs[0].addEventListener('wheel', function (e) {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.preventDefault();
                    this.scrollLeft += e.deltaY;
                }
            }, { passive: false });

            populateTabsBar($tabs, activeList);
            $inner.append($header, $body, $tabs);
            $panel.append($preview, $inner);
        }

        const LOCK_SVG = '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
        const $preview = $panel.find('#fx-emoji-preview').hide();
        const showPreview = (src, fullName, isLocked = false) => {
            $preview.find('img').attr('src', src);
            const $nameEl = $preview.find('.fx-emoji-preview-name');
            if (isLocked) {
                $nameEl.html(`<span class="fx-emoji-preview-lock">${LOCK_SVG}</span>${fxEscapeHtml(fullName)}`);
            } else {
                $nameEl.text(fullName);
            }
            $preview.css('display', 'flex');
        };
        const hidePreview = () => { $preview.hide(); };

        // 2. 更新底栏高亮状态 + 选中项自动滚入视野
        $panel.find('.fx-emoji-tab').each(function () {
            const isAct = !fxEmojiManageMode && p$(this).attr('data-gid') === fxActiveEmojiTabId;
            p$(this).toggleClass('active', isAct);
            if (isAct && typeof this.scrollIntoView === 'function') {
                try { this.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); } catch (e) {}
            }
        });
        $panel.find('#fx-emoji-tab-add').toggleClass('active', fxEmojiManageMode)
            .find('i').attr('class', `fa-solid ${fxEmojiManageMode ? 'fa-check' : 'fa-plus'}`);

        const $body = $panel.find('#fx-emoji-body').empty();

        // 3. 局部渲染当前选中分组（4 列大格 + 底部精简名称 + 悬停大图预览 + 分帧异步挂载）
        if (!fxEmojiManageMode) {
            let itemsToRender = [];
            if (fxActiveEmojiTabId === '__recent__') {
                const unlockedMap = new Map();
                activeList.forEach(({ group }) => {
                    group.items.forEach(it => {
                        const fk = `${group.name}-${it.name}`;
                        unlockedMap.set(fk, { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) });
                    });
                });
                itemsToRender = fxGetRecentEmojis().map(fk => unlockedMap.get(fk)).filter(Boolean);
                $panel.find('#fx-emoji-hdr-title').text(`最近使用 (${itemsToRender.length})`);
                $panel.find('#fx-emoji-hdr-tag').text('快捷');
            } else if (fxActiveEmojiTabId === '__fav__') {
                const favKeys = fxGetFavoriteEmojis();
                itemsToRender = favKeys.map(fk => {
                    const meta = fxFindEmojiMeta(fk);
                    if (!meta) return null;
                    return Object.assign({}, meta, {
                        isLocked: !!(meta.groupId && !activeIds.has(meta.groupId))
                    });
                }).filter(Boolean);
                const lockedCnt = itemsToRender.filter(x => x.isLocked).length;
                $panel.find('#fx-emoji-hdr-title').text(`收藏夹 (${itemsToRender.length})`);
                $panel.find('#fx-emoji-hdr-tag').text(lockedCnt > 0 ? `含 ${lockedCnt} 个未解锁` : '全局收藏');
            } else {
                const curEntry = activeList.find(x => x.group.id === fxActiveEmojiTabId) || activeList[0];
                const curGroup = curEntry ? curEntry.group : null;
                $panel.find('#fx-emoji-hdr-title').text(curGroup ? `${curGroup.name} (${curGroup.items.length})` : '暂无可用表情');
                $panel.find('#fx-emoji-hdr-tag').text(curEntry ? curEntry.reason : '');
                if (curGroup) {
                    itemsToRender = curGroup.items.map(it => {
                        const fk = `${curGroup.name}-${it.name}`;
                        return { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) };
                    });
                }
            }

            const $grid = p$('<div class="fx-emoji-grid"></div>');
            $grid.on('mouseleave', hidePreview);
            $body.append($grid);

            if (itemsToRender.length === 0) {
                const emptyText = fxActiveEmojiTabId === '__recent__'
                    ? '还没有最近使用过的表情，先去挑一个发送吧~'
                    : (fxActiveEmojiTabId === '__fav__' ? '还没有收藏的表情，点击聊天中表情旁的 ★ 即可收藏~' : '当前分组暂无表情');
                $grid.append(`<div class="fx-emoji-empty">${emptyText}</div>`);
            } else {
                const BATCH_SIZE = 4;
                let offset = 0;
                const docObj = pWindow.document || document;
                const panelFavSet = new Set(fxGetFavoriteEmojis());
                const mountNextBatch = () => {
                    if (renderSeq !== fxEmojiRenderSeq || !$grid[0] || !$grid[0].isConnected) return;
                    const frag = docObj.createDocumentFragment();
                    const end = Math.min(offset + BATCH_SIZE, itemsToRender.length);
                    for (let i = offset; i < end; i++) {
                        const it = itemsToRender[i];
                        const renderSrc = fxResolveEmojiRenderSrc(it.origUrl);
                        const card = docObj.createElement('div');
                        card.className = 'fx-emoji-card' + (it.isLocked ? ' is-locked' : '');
                        const slot = docObj.createElement('div');
                        slot.className = 'fx-emoji-slot';
                        const img = docObj.createElement('img');
                        img.className = 'fx-emoji-item';
                        img.loading = 'lazy';
                        img.decoding = 'async';
                        img.dataset.origSrc = it.origUrl;
                        img.src = renderSrc;
                        img.onload = function () { fxEmojiImgLoadHandler(this); };
                        img.onerror = function () { fxEmojiImgErrorHandler(this); };
                        const label = docObj.createElement('div');
                        label.className = 'fx-emoji-label';
                        label.textContent = it.shortName;
                        slot.appendChild(img);
                        if (it.isLocked) {
                            const lockBadge = docObj.createElement('span');
                            lockBadge.className = 'fx-emoji-lock-badge';
                            lockBadge.innerHTML = LOCK_SVG;
                            slot.appendChild(lockBadge);
                        }
                        const isCardFav = panelFavSet.has(it.fullKey);
                        const favBtn = docObj.createElement('button');
                        favBtn.type = 'button';
                        favBtn.className = 'fx-emoji-card-fav' + (isCardFav ? ' is-fav' : '');
                        favBtn.title = isCardFav ? '取消收藏' : '加入收藏';
                        favBtn.innerHTML = `<i class="${isCardFav ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
                        favBtn.onclick = async function (ev) {
                            ev.stopPropagation();
                            const res = await fxToggleFavoriteEmoji(it.fullKey);
                            if (res.added) panelFavSet.add(it.fullKey);
                            else panelFavSet.delete(it.fullKey);
                            fxSyncChatEmojiFavButtons(it.fullKey, res.added);
                            if (typeof notify === 'function') {
                                notify(res.added ? 'success' : 'info', res.added ? `已收藏表情「${it.fullKey}」` : `已取消收藏「${it.fullKey}」`);
                            }
                            if (fxActiveEmojiTabId === '__fav__') {
                                hidePreview();
                                fxRenderEmojiPanel(chatKey, false);
                            } else {
                                favBtn.classList.toggle('is-fav', res.added);
                                favBtn.title = res.added ? '取消收藏' : '加入收藏';
                                favBtn.innerHTML = `<i class="${res.added ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
                            }
                        };
                        slot.appendChild(favBtn);
                        card.appendChild(slot);
                        card.appendChild(label);
                        card.onmouseenter = function () {
                            if (img.dataset.fxBroken !== '1') {
                                showPreview(img.currentSrc || img.src, it.fullKey, !!it.isLocked);
                            }
                        };
                        card.onmouseleave = hidePreview;
                        card.onclick = function (ev) {
                            ev.stopPropagation();
                            if (fxEmojiManualRetry(img)) return;
                            if (it.isLocked) {
                                hidePreview();
                                fxConfirmForceUnlockEmojiGroup(chatKey, it.groupId, it.groupName);
                                return;
                            }
                            hidePreview();
                            fxRecordRecentEmoji(it.fullKey);
                            const $input = p$('#fx-input');
                            $input.val($input.val() + `[表情: ${fxNormalizeEmojiName(it.fullKey)}]`).trigger('input');
                            p$('#fx-emoji-panel').hide();
                        };
                        frag.appendChild(card);
                    }
                    $grid[0].appendChild(frag);
                    offset = end;
                    if (offset < itemsToRender.length) {
                        const raf = pWindow.requestAnimationFrame || window.requestAnimationFrame || ((cb) => setTimeout(cb, 16));
                        raf(mountNextBatch);
                    }
                };
                mountNextBatch();
            }
        } else {
            // 「+」管理页：三段置顶排序（已手动解锁 → 当前自动启用 → 其余未解锁）+ 保持搜索与滚动位置不跳动
            $panel.find('#fx-emoji-hdr-title').text('手动解锁表情包组');
            $panel.find('#fx-emoji-hdr-tag').text(`已手动 ${manualSet.size} 组`);

            const $mgr = p$('<div class="fx-emoji-mgr"></div>');
            const initKw = (preserveMgrState && preserveMgrState.kw) || '';
            const $search = p$(`<input type="text" class="fx-emoji-mgr-search" placeholder="搜索角色或分组名...">`).val(initKw);
            const $list = p$('<div class="fx-emoji-mgr-list"></div>');

            const renderMgrRows = (kw = '') => {
                $list.empty();
                const q = String(kw || '').trim().toLowerCase();
                const curW = typeof getCurrentPlotWeight === 'function' ? Number(getCurrentPlotWeight() || 0) : 0;
                const curManualSet = new Set(fxGetManualEmojiGroups());
                const curActiveList = fxGetActiveEmojiGroups(chatKey);
                const docObj = pWindow.document || document;
                const frag = docObj.createDocumentFragment();

                const secManual = [], secAuto = [], secLocked = [];
                allGroups.forEach(g => {
                    if (q && !g.name.toLowerCase().includes(q) && !(g.triggers || []).some(t => t.toLowerCase().includes(q))) return;
                    const autoOn = curActiveList.some(x => x.group.id === g.id && x.reason !== '手动解锁');
                    if (autoOn) secAuto.push(g);
                    else if (curManualSet.has(g.id)) secManual.push(g);
                    else secLocked.push(g);
                });

                const appendSection = (title, rows, isManualSec = false, isAutoSec = false) => {
                    if (rows.length === 0) return;
                    const $sec = p$(`<div class="fx-emoji-mgr-sec"><span>${title} (${rows.length})</span></div>`);
                    if (isManualSec) {
                        const $clr = p$('<button type="button" class="fx-emoji-mgr-clear">一键清空</button>');
                        $clr.on('click', async (ev) => {
                            ev.stopPropagation();
                            await fxSaveManualEmojiGroups([]);
                            $panel.find('#fx-emoji-hdr-tag').text('已手动 0 组');
                            const nextActive = fxGetActiveEmojiGroups(chatKey);
                            const nextSig = nextActive.map(x => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || '');
                            $panel.attr('data-tabs-sig', nextSig);
                            populateTabsBar($panel.find('.fx-emoji-tabs'), nextActive);
                            renderMgrRows($search.val());
                        });
                        $sec.append($clr);
                    }
                    frag.appendChild($sec[0]);
                    rows.forEach(g => {
                        const isChecked = isAutoSec || curManualSet.has(g.id);
                        const iconOrig = fxEmojiFullUrl(g.icon);
                        const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
                        const statusText = isAutoSec ? '自动启用' : (curManualSet.has(g.id) ? '已手动解锁' : (g.minWeight > curW ? '剧情未解锁' : `${g.items.length}张`));
                        const $row = p$(`<label class="fx-emoji-mgr-row"><input type="checkbox" ${isChecked ? 'checked' : ''} ${isAutoSec ? 'disabled' : ''}><img src="${iconSrc}" data-orig-src="${iconOrig}" loading="lazy" decoding="async" onload="window.fxEmojiImgLoad&&window.fxEmojiImgLoad(this)" onerror="window.fxEmojiImgError&&window.fxEmojiImgError(this)"><span>${g.name}</span><span class="fx-emoji-mgr-meta">${statusText}</span></label>`);
                        $row.on('click', (ev) => ev.stopPropagation());
                        $row.find('input').on('change', async function (ev) {
                            ev.stopPropagation();
                            const next = new Set(fxGetManualEmojiGroups());
                            if (this.checked) next.add(g.id);
                            else next.delete(g.id);
                            await fxSaveManualEmojiGroups([...next]);
                            // 原地更新状态文字、计数和底栏，不重排当前列表（等重新搜索或关闭再打开时才重排置顶）
                            const nextMeta = this.checked ? '已手动解锁' : (g.minWeight > curW ? '剧情未解锁' : `${g.items.length}张`);
                            $row.find('.fx-emoji-mgr-meta').text(nextMeta);
                            $panel.find('#fx-emoji-hdr-tag').text(`已手动 ${next.size} 组`);
                            const nextActive = fxGetActiveEmojiGroups(chatKey);
                            const nextSig = nextActive.map(x => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || '');
                            $panel.attr('data-tabs-sig', nextSig);
                            populateTabsBar($panel.find('.fx-emoji-tabs'), nextActive);
                        });
                        frag.appendChild($row[0]);
                    });
                };

                appendSection('已手动解锁', secManual, true, false);
                appendSection('当前自动启用', secAuto, false, true);
                appendSection('其他角色 / 表情组', secLocked, false, false);

                if (secManual.length + secAuto.length + secLocked.length === 0) {
                    const emptyEl = docObj.createElement('div');
                    emptyEl.className = 'fx-emoji-empty';
                    emptyEl.textContent = '没有匹配的表情包分组';
                    frag.appendChild(emptyEl);
                }
                $list[0].appendChild(frag);
            };

            $search.on('click', (ev) => ev.stopPropagation());
            $search.on('input', function () { renderMgrRows(this.value); });
            renderMgrRows(initKw);
            $mgr.append($search, $list);
            $body.append($mgr);
            if (preserveMgrState && typeof preserveMgrState.scrollTop === 'number' && $list[0]) {
                $list[0].scrollTop = preserveMgrState.scrollTop;
            }
        }
    }

    function renderChatMessages(charKey, animateLast = false, animateCount = 1, autoScroll = true) {
        // 【批量删除】切换聊天/渲染其他聊天时自动退出批量模式；切换聊天时清空待引用状态
        if (pWindow.fxBatchMode && pWindow.fxBatchCharKey !== charKey) {
            fxExitBatchMode();
        }
        if (fxPendingReply && fxPendingReply.charKey !== charKey) {
            fxClearPendingReply();
        }
        updateCurrentTimeBarUI();
        const logs = getFeixunLogs()[charKey] || [];
        const $area = p$('#fx-chat-area').empty();
        // 【隐藏标记】超出「保留最新的X条原文」范围的旧消息：原文不会进入AI上下文，行内以弱化小图标提示
        const fxRetainCount = Math.max(0, parseInt(getFxGlobalConfig().retain_raw_count, 10) || 0);
        const fxHiddenFromIdx = logs.length - fxRetainCount;
        // 【批量删除】批量模式下统一消息行左留白，勾选框固定窗口最左列
        $area.toggleClass('fx-batch-mode', !!(pWindow.fxBatchMode && pWindow.fxBatchCharKey === charKey));
        const userName = getPlayerName();
        const isGroup = charKey.startsWith('group_');
        // 分页：只渲染最近 N 条消息
        if (!fxLoadedCount[charKey]) fxLoadedCount[charKey] = fxPageSize;
        const showCount = Math.min(fxLoadedCount[charKey], logs.length);
        const startIdx = logs.length - showCount;
        
        if (logs.length === 0) {
            $area.append(`<div style="text-align: center; font-size: 11px; color: var(--fx-time); margin-top: 20px;">${isGroup ? '群聊创建成功，开始聊天吧！' : '我们已经是好友了，快来打个招呼吧！'}</div>`);
        }

        let lastUserIndex = -1;
        for (let i = logs.length - 1; i >= 0; i--) {
            if (logs[i].isUser && logs[i].type !== 'poke') { lastUserIndex = i; break; }
        }

        // 仅对本次新增的末尾 animateCount 条消息播放淡入动画，避免连发/临时发送时重复触发前序消息动画
        const safeAnimateCount = Math.max(1, parseInt(animateCount, 10) || 1);
        const animateFromIndex = animateLast ? Math.max(startIdx, logs.length - safeAnimateCount) : -1;

        // 加载更多提示（如果有更早的消息）
        if (startIdx > 0) {
            $area.append('<div class="fx-load-more" id="fx-load-more"><i class="fa-solid fa-chevron-up"></i> 上拉加载更多</div>');
        }
        const nowGameParsed = fxParseGameTime(getCurrentGameTime());
        const favEmojiSet = new Set(fxGetFavoriteEmojis());
        let lastValidTimeParsed = null;
        let lastShownDividerParsed = null;
        let msgsSinceLastDivider = 0;
        for (let i = startIdx; i < logs.length; i++) {
            const msg = logs[i];
            const isMine = msg.isUser;
            const displaySender = isMine ? userName : getDisplayName(msg.senderName);
            const animClass = (animateFromIndex >= 0 && i >= animateFromIndex) ? "fx-anim-fade-up" : "";
            const bm = pWindow.fxBatchMode && pWindow.fxBatchCharKey === charKey;

            const curTimeParsed = fxParseGameTime(msg.gameTime);
            const isTimeValid = !!curTimeParsed;
            if (isTimeValid && fxShouldShowTimeDivider(lastShownDividerParsed, lastValidTimeParsed, curTimeParsed, msgsSinceLastDivider)) {
                const shortTime = fxFormatShortGameTime(curTimeParsed, nowGameParsed);
                const fullTime = curTimeParsed.raw;
                const escShort = shortTime.replace(/"/g, '&quot;');
                const escFull = fullTime.replace(/"/g, '&quot;');
                $area.append(`<div class="fx-time-divider"><span class="fx-time-divider-pill" data-short="${escShort}" data-full="${escFull}" data-expanded="0" title="点击切换完整时间">${shortTime}</span></div>`);
                lastShownDividerParsed = curTimeParsed;
                msgsSinceLastDivider = 0;
            }
            if (isTimeValid) lastValidTimeParsed = curTimeParsed;
            msgsSinceLastDivider++;

            if (msg.type === 'poke') {
                const pSel = bm && pWindow.fxBatchSelected.has(msg.msgId);
                const pHiddenIcon = i < fxHiddenFromIdx ? `<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>` : '';
                $area.append(`
                    <div class="fx-msg-poke-wrapper ${animClass}${pSel ? ' fx-batch-selected' : ''}"${bm ? ` data-msgid="${msg.msgId}"` : ''}>
                        ${bm ? '<span class="fx-batch-check"></span>' : ''}
                        <span>${msg.content}${pHiddenIcon}</span>
                        ${bm ? `<div class="fx-batch-row-mask" data-msgid="${msg.msgId}"></div>` : `<i class="fa-solid fa-trash-can fx-poke-delete" onclick="fxDeleteMessage('${charKey}', '${msg.msgId}')" title="删除该记录"></i>`}
                    </div>
                `);
                continue;
            }

            // 【新增】剥离可能附带的 <emoji> 标签，并进行纯表情包独立透传判定
            const rawContent = msg.content.replace(/<\/?emoji>/g, '').trim();
            const isStandaloneEmoji = /^(\[表情[：:].*?\])+$/.test(rawContent);
            const bubbleClass = isStandaloneEmoji ? "fx-msg-bubble fx-msg-bubble-transparent" : "fx-msg-bubble";

            const displayContent = rawContent.replace(/\[表情[：:]\s*(.*?)\]/g, (fullMatch, eName) => {
                const matchedKey = fxMatchEmojiKey(eName);
                if (!matchedKey) return fullMatch;
                const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
                const renderSrc = fxResolveEmojiRenderSrc(origUrl);
                const escKey = fxEscapeHtml(matchedKey);
                const isFav = favEmojiSet.has(matchedKey);
                const starBtnHtml = !bm
                    ? `<button type="button" class="fx-emoji-fav-btn${isFav ? ' is-fav' : ''}" data-emoji-key="${escKey}" title="${isFav ? '取消收藏' : '加入收藏'}"><i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i></button>`
                    : '';
                const imgHtml = `<img src="${renderSrc}" data-orig-src="${origUrl}" class="feixun-emoji" title="${escKey}" onload="window.fxEmojiImgLoad&&window.fxEmojiImgLoad(this)" onerror="window.fxEmojiImgError&&window.fxEmojiImgError(this)" onclick="window.fxEmojiManualRetry&&window.fxEmojiManualRetry(this)">`;
                if (isStandaloneEmoji) {
                    return `<span class="fx-emoji-msg-unit ${isMine ? 'mine' : 'other'}"><span class="fx-emoji-img-box">${imgHtml}<span class="fx-emoji-hover-tip">${escKey}</span></span>${starBtnHtml}</span>`;
                }
                return `<span class="fx-emoji-inline-unit ${isMine ? 'mine' : 'other'}">${imgHtml}${starBtnHtml}</span>`;
            });

            const targetAvatar = isGroup ? fxResolveAvatar(msg.senderName) : fxResolveAvatar(charKey);
            const avatarHtml = !isMine ? `<img src="${targetAvatar || getDefaultAvatarBase64()}" class="fx-msg-avatar" title="双击戳一戳" data-sender="${msg.senderName}">` : ``;
            const editBtnHtml = (!bm && i === lastUserIndex) ? `<i class="fa-solid fa-rotate-right fx-msg-edit" onclick="fxEditMessage('${charKey}', '${msg.msgId}')" title="撤回并重新编辑"></i>` : "";
            const replyBtnHtml = !bm ? `<i class="fa-solid fa-quote-left fx-msg-reply" onclick="fxSetPendingReply('${charKey}', '${msg.msgId}')" title="引用此消息"></i>` : "";

            const hiddenIcon = i < fxHiddenFromIdx ? `<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>` : '';
            const timeHtml = `<span class="fx-msg-time${isTimeValid ? ' fx-time-hover-only' : ''}" style="cursor:pointer;" data-char="${charKey}" data-msgid="${msg.msgId}">${msg.gameTime || "未知时间"}${hiddenIcon}${!isTimeValid ? ' <i class="fa-solid fa-triangle-exclamation fx-time-fix" style="color:#e53e3e; cursor:pointer;" title="时间格式异常，点击修复" data-char="${charKey}" data-msgid="${msg.msgId}"></i>' : ''}</span>`;

            const headerHtml = `
                <div class="fx-msg-sender ${isMine ? 'mine' : ''}">
                    ${isMine ? timeHtml : ''}
                    ${!bm && isMine ? `<div class="fx-msg-actions">${replyBtnHtml} <i class="fa-solid fa-trash-can fx-msg-delete" onclick="fxDeleteMessage('${charKey}', '${msg.msgId}')" title="删除该记录"></i> ${editBtnHtml}</div>` : ''}
                    <span>${displaySender}</span>
                    ${!bm && !isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${editBtnHtml} <i class="fa-solid fa-trash-can fx-msg-delete" onclick="fxDeleteMessage('${charKey}', '${msg.msgId}')" title="删除该记录"></i></div>` : ''}
                    ${!isMine ? timeHtml : ''}
                </div>
            `;

            const quoteHtml = (msg.replyTo && msg.replyTo.content)
                ? `<div class="fx-msg-quote" data-char="${charKey}" data-target-msgid="${fxEscapeHtml(msg.replyTo.msgId || '')}" title="点击定位原消息"><span class="fx-msg-quote-sender">${fxEscapeHtml(getDisplayName(msg.replyTo.senderName || '未知'))}:</span>${fxEscapeHtml(fxWashEmojiTags(msg.replyTo.content))}</div>`
                : '';

            const isSel = bm && pWindow.fxBatchSelected.has(msg.msgId);
            $area.append(`
                <div class="fx-msg-row ${isMine ? 'mine' : 'other'} ${animClass}${isSel ? ' fx-batch-selected' : ''}" data-row-msgid="${msg.msgId}"${bm ? ` data-msgid="${msg.msgId}"` : ''}>
                    ${bm ? '<span class="fx-batch-check"></span>' : ''}
                    ${avatarHtml}
                    <div class="fx-msg-wrapper ${isMine ? 'mine' : 'other'}">
                        ${headerHtml}
                        <div class="${bubbleClass}">${displayContent}</div>
                        ${quoteHtml}
                    </div>
                    ${bm ? `<div class="fx-batch-row-mask" data-msgid="${msg.msgId}"></div>` : ''}
                </div>
            `);
        }

        // 【新增】底部判定：当前聊天窗口是否有尚未完成的生成任务
        if (pWindow.fxIsQueueRunning && pWindow.fxGenerationQueue && pWindow.fxGenerationQueue.length > 0) {
            const activeTask = pWindow.fxGenerationQueue[0];
            if (activeTask.charKey === charKey) {
                let tName = "系统";
                let tAvatar = getDefaultAvatarBase64();
                
                // 【精细化拆解】判断是群聊还是私聊/戳一戳，以提取正确的发信人信息
                if (activeTask.type === 'private' || activeTask.type === 'proactive') {
                    // proactive（主动消息）与 private 同源：charKey 即发信人
                    tName = getDisplayName(charKey);
                    tAvatar = fxResolveAvatar(charKey) || getDefaultAvatarBase64();
                } else if (activeTask.type === 'group') {
                    tName = activeTask.payload.currentSpeaker;
                    tAvatar = fxResolveAvatar(tName) || getDefaultAvatarBase64();
                } else if (activeTask.type === 'poke') {
                    // 【修复】戳一戳的回复者记录在 payload.targetName 中（不论是私聊还是群聊）
                    tName = activeTask.payload.targetName;
                    tAvatar = fxResolveAvatar(tName) || getDefaultAvatarBase64();
                }
                
                // 【优化】根据是否是跟随上一条新消息一起渲染，决定是否添加延迟类名，产生类似 iMessage 的视觉挤压感
                const typingAnimClass = animateLast ? "fx-anim-fade-up-delayed" : "fx-anim-fade-up";
                
                // 渲染正在输入的气泡，严格不加入多余换行
                $area.append(`
                    <div class="fx-msg-row other fx-typing-row ${typingAnimClass}">
                        <img src="${tAvatar}" class="fx-msg-avatar">
                        <div class="fx-msg-wrapper other">
                            <div class="fx-msg-sender"><span>${getDisplayName(tName)}</span></div>
                            <div class="fx-msg-bubble" style="display:flex;align-items:center;height:34px;">
                                <div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div>
                            </div>
                        </div>
                    </div>
                `);
            }
        }

        // 【新增】点击表情旁五角星：收藏 / 取消收藏表情（存入全局变量）
        p$('#fx-chat-area .fx-emoji-fav-btn').off('click').on('click', async function(e) {
            e.stopPropagation();
            const fullKey = p$(this).attr('data-emoji-key');
            if (!fullKey) return;
            const res = await fxToggleFavoriteEmoji(fullKey);
            fxSyncChatEmojiFavButtons(fullKey, res.added);
            if (typeof notify === 'function') {
                notify(res.added ? 'success' : 'info', res.added ? `已收藏表情「${fullKey}」` : `已取消收藏「${fullKey}」`);
            }
            if (p$('#fx-emoji-panel').is(':visible') && !fxEmojiManageMode && fxActiveEmojiTabId === '__fav__' && currentChatChar) {
                fxRenderEmojiPanel(currentChatChar, false);
            }
        });
        // 【新增】点击气泡下方引用条：定位原消息
        p$('#fx-chat-area .fx-msg-quote').off('click').on('click', function(e) {
            e.stopPropagation();
            fxJumpToQuotedMessage(p$(this).attr('data-char'), p$(this).attr('data-target-msgid'));
        });
        // 【新增】居中时间分隔条点击：简短时间 ↔ 完整时间切换
        p$('#fx-chat-area .fx-time-divider-pill').off('click').on('click', function(e) {
            e.stopPropagation();
            const $el = p$(this);
            const expanded = $el.attr('data-expanded') === '1';
            $el.text(expanded ? $el.attr('data-short') : $el.attr('data-full'));
            $el.attr('data-expanded', expanded ? '0' : '1');
        });
        // 【新增】悬浮时间与顶部操作图标统一短粘滞（120ms，同步显隐；切到其他消息行时立即收起旧行）
        p$('#fx-chat-area .fx-msg-row').off('mouseenter.fxTimeSticky mouseleave.fxTimeSticky')
            .on('mouseenter.fxTimeSticky', function() {
                if (pWindow.fxBatchMode) return;
                const el = this;
                p$('#fx-chat-area .fx-msg-row.fx-time-revealed').each(function() {
                    if (this !== el) {
                        if (this._fxTimeHideTimer) { clearTimeout(this._fxTimeHideTimer); this._fxTimeHideTimer = null; }
                        p$(this).removeClass('fx-time-revealed');
                    }
                });
                if (el._fxTimeHideTimer) { clearTimeout(el._fxTimeHideTimer); el._fxTimeHideTimer = null; }
                p$(el).addClass('fx-time-revealed');
            })
            .on('mouseleave.fxTimeSticky', function() {
                const el = this;
                if (el._fxTimeHideTimer) clearTimeout(el._fxTimeHideTimer);
                el._fxTimeHideTimer = setTimeout(() => {
                    el._fxTimeHideTimer = null;
                    p$(el).removeClass('fx-time-revealed');
                }, 120);
            });
        // 【新增】时间点击事件绑定
        p$('#fx-chat-area .fx-msg-time').off('click').on('click', function(e) {
            if (p$(e.target).hasClass('fx-time-fix')) {
                e.stopPropagation();
                fxFixTime(p$(this).data('char'), p$(this).data('msgid'));
            } else {
                fxEditTime(p$(this).data('char'), p$(this).data('msgid'));
            }
        });
        // 【批量删除】消息行透明遮罩：点击 = 勾选/取消该条（拦截行内一切原有点击）
        p$('#fx-chat-area .fx-batch-row-mask').off('click').on('click', function(e) {
            e.stopPropagation();
            if (!pWindow.fxBatchMode) return;
            const msgId = p$(this).attr('data-msgid');
            const sel = pWindow.fxBatchSelected;
            if (!msgId || !sel) return;
            if (sel.has(msgId)) sel.delete(msgId); else sel.add(msgId);
            p$(this).closest('.fx-msg-row, .fx-msg-poke-wrapper').toggleClass('fx-batch-selected', sel.has(msgId));
            updateBatchBar();
        });
        // 滚动检测：顶部自动加载 + 底部按钮显示/隐藏
        const $scrollBtn = p$('#fx-scroll-bottom-btn');
        const $chatArea = p$('#fx-chat-area');
        let fxScrollLoading = false;
        $chatArea.off('scroll.fxpag').on('scroll.fxpag', function() {
            const area = this;
            // 顶部自动加载
            if (area.scrollTop < 50 && startIdx > 0 && !fxScrollLoading) {
                fxScrollLoading = true;
                p$('#fx-load-more').html('<i class="fa-solid fa-spinner fa-spin"></i>');
                const prevHeight = area.scrollHeight;
                setTimeout(() => {
                    fxLoadedCount[charKey] = (fxLoadedCount[charKey] || fxPageSize) + fxPageSize;
                    renderChatMessages(charKey, false, 1, false);
                    const newHeight = p$('#fx-chat-area')[0].scrollHeight;
                    p$('#fx-chat-area')[0].scrollTop = newHeight - prevHeight;
                    fxScrollLoading = false;
                }, 100);
            }
            // 底部按钮显示/隐藏
            const distFromBottom = area.scrollHeight - area.scrollTop - area.clientHeight;
            if (distFromBottom > 200) { $scrollBtn.css('display', 'flex'); }
            else { $scrollBtn.css('display', 'none'); }
        });
        $scrollBtn.off('click').on('click', () => {
            $chatArea.animate({ scrollTop: $chatArea[0].scrollHeight }, 200);
            $scrollBtn.css('display', 'none');
        });
        // 【批量删除】批量模式下或显式禁止自动滚底时（如上拉加载更多/跳转定位），不强制滚到底
        if (autoScroll && !(pWindow.fxBatchMode && pWindow.fxBatchCharKey === charKey)) doForceScroll();
    }

    function updateSendButtonIcon() {
        const isGroup = currentChatChar && currentChatChar.startsWith('group_');
        const textVal = p$('#fx-input').val().trim();
        const hasQuietPending = currentChatChar ? fxGetQuietPending(currentChatChar).length > 0 : false;
        const $icon = p$('#fx-send-icon');
        if (isGroup && textVal === '' && !hasQuietPending) {
            $icon.removeClass('fa-paper-plane').addClass('fa-dice');
        } else {
            $icon.removeClass('fa-dice').addClass('fa-paper-plane');
        }
    }

    function triggerPokeShake() {
        const $panel = p$('#fx-main-panel');
        // 【修复】移除打开面板时的入场动画，防止 reflow (offsetWidth) 时重新触发上浮淡入
        $panel.removeClass('fx-anim-up fx-anim-down fx-anim-fade-up fx-poke-shake'); 
        void $panel[0].offsetWidth; 
        $panel.addClass('fx-poke-shake');
        setTimeout(() => { $panel.removeClass('fx-poke-shake'); }, 500);
    }

    function doForceScroll() {
        const area = pWindow.document.getElementById('fx-chat-area');
        if (area) area.scrollTop = area.scrollHeight;
        p$('#fx-scroll-bottom-btn').css('display', 'none');
    }

    function switchView(viewName) {
        // 【批量删除】离开聊天视图（返回列表/其他视图）时自动退出批量模式
        if (viewName !== 'chat' && pWindow.fxBatchMode) {
            fxExitBatchMode();
        }
        p$('.fx-view').removeClass('active fx-anim-fade-up');
        p$(`#fx-view-${viewName}`).addClass('active fx-anim-fade-up');
    }

async function executeCloseFeixun() {
        // 不再清除 fxActiveTaskId：关闭面板不影响后台队列运行，正在生成的任务照常完成
        
        // ===== 【新增修复】简单粗暴的兜底：只要关闭面板，强制清空遮罩并触发一次全局同步 =====
        pWindow.fxMaskedCharKey = null;
        await dispatchFeixunSync();
        // ==============================================================================

        const $panel = p$('#fx-main-panel');
        $panel.removeClass('fx-anim-up').addClass('fx-anim-down');
        p$('#fx-backdrop').removeClass('fx-backdrop-show');
        fxSyncResetPill(true);
        setTimeout(() => { $panel.hide().removeClass('fx-anim-down'); }, 250);
        currentChatChar = null; 
        // 【批量删除】关闭面板时自动退出批量模式
        fxExitBatchMode();
    }


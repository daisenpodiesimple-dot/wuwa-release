    // ========================================================================
    // 7. UI 控制与事件逻辑
    // ========================================================================
    let $floatingBall = null;
    // 【主动消息·未读红点】刷新悬浮球总未读徽章：累加所有频道未读，>0 显示数字，0 隐藏
    function updateFloatingBallBadge() {
        if (!$floatingBall) return;
        try {
            const unreads = getUnreadCounts();
            let total = 0;
            Object.values(unreads).forEach(n => { if (typeof n === 'number' && n > 0) total += n; });
            const $badge = $floatingBall.find('.fx-ball-badge');
            if (total > 0) {
                $badge.text(total > 99 ? '99+' : total).show();
            } else {
                $badge.hide();
            }
        } catch (e) {}
    }


    // ===== 悬浮球窗口尺寸变更自动修正（照抄双人成行 clampPetPos 思路）=====
    function fxBallViewport() {
        // visualViewport 才是真实可视区（系统栏/键盘会压缩它，innerWidth/Height 可能偏大）
        try { const vv = pWindow.visualViewport; if (vv && vv.width) return { w: Math.round(vv.width), h: Math.round(vv.height) }; } catch (e) {}
        return { w: pWindow.innerWidth, h: pWindow.innerHeight };
    }
    function fxClampBall(opt) {
        if (!$floatingBall) return;
        const vp = fxBallViewport(), BALL = 52, M = 0;
        const maxX = Math.max(M, vp.w - BALL - M), maxY = Math.max(M, vp.h - BALL - M);
        const l = parseFloat($floatingBall.css('left')) || M;
        const t = parseFloat($floatingBall.css('top')) || M;
        const nl = Math.max(M, Math.min(l, maxX)), nt = Math.max(M, Math.min(t, maxY));
        if (Math.round(nl) === Math.round(l) && Math.round(nt) === Math.round(t)) return;
        $floatingBall.css({ left: `${Math.round(nl)}px`, top: `${Math.round(nt)}px` });
        if (opt && opt.save) { try { insertOrAssignVariables({ fx_ball_position: { top: Math.round(nt), left: Math.round(nl) } }, { type: 'global' }); } catch (e) {} }
    }

    // ===== 飞讯主面板像素居中、拖动记忆与复位（方案 A）=====
    let fxPanelCustomPos = null;
    function fxLoadPanelPos() {
        try {
            const p = _.get(getVariables({ type: 'global' }), 'fx_panel_position');
            if (p && typeof p.left === 'number' && typeof p.top === 'number' && !isNaN(p.left) && !isNaN(p.top)) {
                fxPanelCustomPos = { left: Math.round(p.left), top: Math.round(p.top) };
                return fxPanelCustomPos;
            }
        } catch (e) {}
        fxPanelCustomPos = null;
        return null;
    }
    function fxSavePanelPos(pos) {
        fxPanelCustomPos = pos ? { left: Math.round(pos.left), top: Math.round(pos.top) } : null;
        try { insertOrAssignVariables({ fx_panel_position: fxPanelCustomPos }, { type: 'global' }); } catch (e) {}
    }
    function fxGetPanelSize($panel) {
        const vp = fxBallViewport();
        const w = ($panel && $panel.is(':visible') && $panel.outerWidth() > 0)
            ? Math.round($panel.outerWidth())
            : Math.min(400, Math.round(vp.w * 0.95));
        const h = ($panel && $panel.is(':visible') && $panel.outerHeight() > 0)
            ? Math.round($panel.outerHeight())
            : Math.min(1000, Math.round(vp.h * 0.9));
        return { w, h, vp };
    }
    function fxGetDefaultPanelPos($panel) {
        const { w, h, vp } = fxGetPanelSize($panel);
        const left = Math.max(0, Math.round((vp.w - w) / 2));
        const top = Math.max(0, Math.min(Math.max(0, vp.h - 48), Math.max(Math.round(vp.h * 0.05), Math.round((vp.h - h) / 2))));
        return { left, top };
    }
    function fxClampPanelPos(left, top, $panel) {
        const { w, vp } = fxGetPanelSize($panel);
        const keepVisibleX = Math.min(80, Math.max(48, Math.round(w * 0.25)));
        const minLeft = -(w - keepVisibleX);
        const maxLeft = vp.w - keepVisibleX;
        const minTop = 0;
        const maxTop = Math.max(0, vp.h - 48);
        return {
            left: Math.round(Math.max(minLeft, Math.min(left, maxLeft))),
            top: Math.round(Math.max(minTop, Math.min(top, maxTop)))
        };
    }
    function fxPositionResetPill() {
        const $pill = p$('#fx-panel-reset-pill');
        if (!$pill.length || !$pill.hasClass('fx-reset-show')) return;
        const vp = fxBallViewport();
        let offX = 0, offY = 0;
        try {
            const vv = pWindow.visualViewport;
            if (vv) { offX = Math.round(vv.offsetLeft || 0); offY = Math.round(vv.offsetTop || 0); }
        } catch (e) {}
        const pw = Math.round($pill.outerWidth()) || 120;
        const ph = Math.round($pill.outerHeight()) || 30;
        const left = Math.max(8, Math.round(offX + (vp.w - pw) / 2));
        const top = Math.max(8, Math.round(offY + vp.h - ph - 16));
        $pill.css({ left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
    }
    function fxSyncResetPill(forceHide) {
        const $pill = p$('#fx-panel-reset-pill');
        if (!$pill.length) return;
        const $panel = p$('#fx-main-panel');
        if (!forceHide && fxPanelCustomPos && $panel.length && $panel.is(':visible')) {
            $pill.addClass('fx-reset-show');
            fxPositionResetPill();
        } else {
            $pill.removeClass('fx-reset-show');
        }
    }
    function fxApplyPanelPosition(opt) {
        const $panel = p$('#fx-main-panel');
        if (!$panel.length) return;
        if (opt && opt.reload) fxLoadPanelPos();
        let target;
        if (fxPanelCustomPos) {
            target = fxClampPanelPos(fxPanelCustomPos.left, fxPanelCustomPos.top, $panel);
            if (target.left !== fxPanelCustomPos.left || target.top !== fxPanelCustomPos.top) {
                fxSavePanelPos(target);
            }
        } else {
            target = fxGetDefaultPanelPos($panel);
        }
        $panel.css({ left: `${target.left}px`, top: `${target.top}px`, right: 'auto', margin: '0' });
        fxSyncResetPill();
    }
    function fxResetPanelPosition(animate) {
        const $panel = p$('#fx-main-panel');
        fxSavePanelPos(null);
        if (!$panel.length) return;
        const def = fxGetDefaultPanelPos($panel);
        if (animate && $panel.is(':visible')) {
            $panel.addClass('fx-panel-snapping');
            $panel.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', margin: '0' });
            setTimeout(() => { $panel.removeClass('fx-panel-snapping'); }, 240);
        } else {
            $panel.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', margin: '0' });
        }
        fxSyncResetPill(true);
    }
    function fxBindPanelDrag() {
        const $panel = p$('#fx-main-panel');
        const $header = $panel.find('.fx-header');
        if (!$panel.length || !$header.length) return;

        const isInteractiveTarget = (target) => {
            if (!target) return false;
            return !!p$(target).closest('button, input, label, a, select, textarea, #fx-header-time, .fx-close-btn, .fx-back-btn, .fx-control-group, .fx-toggle, .fx-slider').length;
        };

        let lastTapTime = 0;
        const startDrag = (ev) => {
            if (isInteractiveTarget(ev.target)) return;
            const isTouch = ev.type === 'touchstart';
            if (!isTouch && ev.button !== 0) return;
            const pt = isTouch ? (ev.originalEvent.touches && ev.originalEvent.touches[0]) : ev;
            if (!pt) return;

            const rect = $panel[0].getBoundingClientRect();
            const originLeft = Math.round(rect.left);
            const originTop = Math.round(rect.top);
            const startX = pt.clientX;
            const startY = pt.clientY;
            let moved = false;
            let curLeft = originLeft;
            let curTop = originTop;

            const onMove = (mev) => {
                const mpt = mev.type === 'touchmove'
                    ? (mev.originalEvent.touches && mev.originalEvent.touches[0])
                    : mev;
                if (!mpt) return;
                const dx = mpt.clientX - startX;
                const dy = mpt.clientY - startY;
                if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
                    moved = true;
                    $panel.removeClass('fx-anim-up fx-anim-down fx-panel-snapping').addClass('fx-panel-dragging');
                }
                if (!moved) return;
                if (mev.cancelable) mev.preventDefault();
                const clamped = fxClampPanelPos(originLeft + dx, originTop + dy, $panel);
                curLeft = clamped.left;
                curTop = clamped.top;
                $panel.css({ left: `${curLeft}px`, top: `${curTop}px`, right: 'auto', margin: '0' });
            };

            const onEnd = () => {
                p$(pWindow.document).off('mousemove.fxPanelDrag touchmove.fxPanelDrag mouseup.fxPanelDrag touchend.fxPanelDrag touchcancel.fxPanelDrag');
                $panel.removeClass('fx-panel-dragging');
                if (moved) {
                    fxSavePanelPos({ left: curLeft, top: curTop });
                    fxSyncResetPill();
                } else if (isTouch) {
                    const now = Date.now();
                    if (now - lastTapTime < 320) {
                        lastTapTime = 0;
                        if (fxPanelCustomPos) fxResetPanelPosition(true);
                    } else {
                        lastTapTime = now;
                    }
                }
            };

            p$(pWindow.document)
                .on('mousemove.fxPanelDrag touchmove.fxPanelDrag', onMove)
                .on('mouseup.fxPanelDrag touchend.fxPanelDrag touchcancel.fxPanelDrag', onEnd);
        };

        $header.off('mousedown.fxPanelDrag touchstart.fxPanelDrag dblclick.fxPanelDrag')
            .on('mousedown.fxPanelDrag touchstart.fxPanelDrag', startDrag)
            .on('dblclick.fxPanelDrag', (ev) => {
                if (isInteractiveTarget(ev.target)) return;
                if (fxPanelCustomPos) fxResetPanelPosition(true);
            });
    }

    function initFloatingBall() {
        if ($floatingBall) return;
        $floatingBall = p$('<div>').attr('id', 'fx-floating-ball').html(`
            <div class="fx-ball-inner"><i class="fa-solid fa-comment-dots"></i></div>
            <div class="ball-ring" style="position:absolute; width:52px; height:52px; border-radius:50%; border:2px solid #718096; opacity:0.4; transition:all 0.3s ease; z-index:1;"></div>
            <div class="fx-unread-badge fx-ball-badge" style="display:none;"></div>
        `).css({ position: 'fixed', zIndex: 9999, width: '52px', height: '52px', cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' });

        let savedPos = { top: 100, left: -1 };
        try { const pos = _.get(getVariables({ type: 'global' }), 'fx_ball_position'); if (pos) savedPos = pos; } catch (e) {}
        if (savedPos.left === -1) savedPos.left = pWindow.innerWidth - 80;
        if (savedPos.left < 0 || savedPos.left > pWindow.innerWidth - 52) savedPos.left = pWindow.innerWidth - 80;
        if (savedPos.top < 0 || savedPos.top > pWindow.innerHeight - 52) savedPos.top = 100;
        $floatingBall.css({ left: `${savedPos.left}px`, top: `${savedPos.top}px` });

        try { const vars = getVariables({type: 'global'}); if (vars?.fx_theme_mode) $floatingBall.attr('data-theme', vars.fx_theme_mode); } catch(e){}

        let isDragging = false; let startPos = { x: 0, y: 0 };
        $floatingBall.draggable({
            cursor: 'move', distance: 3,
            start: function(e, ui) { isDragging = false; startPos = { x: ui.position.left, y: ui.position.top }; },
            drag: function(e, ui) {
                if (Math.abs(ui.position.left - startPos.x) > 5 || Math.abs(ui.position.top - startPos.y) > 5) isDragging = true;
                ui.position.left = Math.max(0, Math.min(ui.position.left, pWindow.innerWidth - 52));
                ui.position.top = Math.max(0, Math.min(ui.position.top, pWindow.innerHeight - 52));
            },
            stop: function(e, ui) {
                if (isDragging) try { insertOrAssignVariables({ fx_ball_position: { top: ui.position.top, left: ui.position.left } }, { type: 'global' }); } catch(e) {}
                setTimeout(() => { isDragging = false; }, 100);
            }
        });

        $floatingBall.on('click', () => {
            if (!isDragging) {
                // 【未授权改造】开场状态检测：未正式开局时照常打开面板，但盖毛玻璃遮罩（界面可见、含 header 全员不可点）
                let fxUnauth = false;
                try {
                    const msg0 = getChatMessages(0);
                    const msgLatest = getChatMessages(-1);
                    if (msg0 && msg0.length > 0) {
                        const firstMsg = String(msg0[0].message || '');
                        // 开局索引页：终端同样视为未授权
                        if (firstMsg.includes('data-opening-index-panel') || firstMsg.includes('AI_HIDE_OPENING_INDEX_START')) {
                            fxUnauth = true;
                        } else if (firstMsg.includes('[角色创建与故事开场]')) {
                            // 如果最新楼层是 0 或者是 1，均视为未正式开始游戏
                            if (msgLatest && msgLatest.length > 0 && msgLatest[0].message_id <= 1) fxUnauth = true;
                        }
                    }
                } catch (e) {
                    console.warn("[飞讯] 开局状态检测异常，跳过检测", e);
                }
                p$('#fx-unauth-mask').css('display', fxUnauth ? 'flex' : 'none');
                const $panel = p$('#fx-main-panel');
                if ($panel.is(':hidden')) {
                    p$('#fx-backdrop').addClass('fx-backdrop-show'); 
                    $panel.removeClass('fx-anim-up fx-anim-down');
                    $panel.css('display', 'flex');
                    fxApplyPanelPosition({ reload: true });
                    void $panel[0].offsetWidth; 
                    $panel.addClass('fx-anim-up');
                    
                    // 【修改点】：不再记忆上次聊天的窗口，强制置空当前选择并渲染主列表
                    currentChatChar = null; 
                    renderContactList();
                    
                    updateGlobalBannerUI();
                }
            }
        });
        p$('body').append($floatingBall);
        // 窗口尺寸变更时自动把悬浮球和主面板 clamp 回可视区（visualViewport 覆盖系统栏/键盘压缩场景）
        const onViewportResize = function () {
            fxClampBall({ save: true });
            const $panel = p$('#fx-main-panel');
            if ($panel.length && $panel.is(':visible')) fxApplyPanelPosition();
        };
        p$(pWindow).on('resize', onViewportResize);
        try { if (pWindow.visualViewport) pWindow.visualViewport.addEventListener('resize', onViewportResize); } catch (e) {}
        updateFloatingBallBadge();
    }

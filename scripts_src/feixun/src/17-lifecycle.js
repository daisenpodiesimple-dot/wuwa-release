    function destroyAll() {
        // 【核心修复】将遗留的设置、总结等所有 .fx-modal 及独立复位胶囊全部移除，杜绝 DOM 堆叠泄漏和事件重复绑定
        p$('#fx-main-panel, #fx-backdrop, #fx-panel-reset-pill, .fx-modal').remove();
        p$(pWindow.document).off('.fxPanelDrag');
        p$('#fx-style').remove();
        if ($floatingBall) {
            $floatingBall.off();
            if ($floatingBall.data('ui-draggable')) $floatingBall.draggable('destroy');
            $floatingBall.remove(); $floatingBall = null;
        }
        currentChatChar = null; 
        clearInterval(heartbeatInterval);
        // 【主动消息】重置监听绑定标记；旧 handler 由版本号机制自动作废（酒馆无 eventOff，版本校验兜底）
        pWindow._fxProactiveListenerBound = false;
        pWindow._fxProactiveGenEndedHandler = null;
    }
    
    pWindow.fxDestroyAll = destroyAll;

    // ========================================================================
    // 8. 启动挂载与卸载监听
    // ========================================================================
    initUI();
    console.log("[飞讯] 无缝后台版已挂载启动！");

    $(window).on('unload', () => {
        pWindow.fxGenerationQueue = []; // 释放队列引用
        pWindow.fxIsQueueRunning = false;
        destroyAll();
        console.log("[飞讯] 检测到沙箱卸载，宿主页面残留已清理。");
    });
    
    $(window).on('pagehide', () => { destroyAll(); });


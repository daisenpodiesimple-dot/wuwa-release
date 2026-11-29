            let themeMode = 'light';
            try { const vars = getVariables({type: 'global'}); if (vars?.fx_theme_mode) themeMode = vars.fx_theme_mode; } catch(e){}
            const fxApplyAppearanceConfig = (override) => {
                const $panel = p$('#fx-main-panel');
                if (!$panel.length) return;
                const cfg = getFxGlobalConfig();
                const opacityPct = Math.max(50, Math.min(100, Math.round(
                    override && typeof override.panel_opacity === 'number' ? override.panel_opacity : cfg.panel_opacity
                )));
                const fontSize = Math.max(11, Math.min(20, Math.round(
                    override && typeof override.ui_font_size === 'number' ? override.ui_font_size : cfg.ui_font_size
                )));
                const alpha = +(opacityPct / 100).toFixed(2);
                const subAlpha = +Math.min(1, alpha + 0.04).toFixed(2);
                const isDark = $panel.attr('data-theme') === 'dark';
                const el = $panel[0];
                if (isDark) {
                    el.style.setProperty('--fx-bg', alpha >= 1 ? '#1e2026' : `rgba(30, 32, 38, ${alpha})`);
                    el.style.setProperty('--fx-header-bg', alpha >= 1 ? '#16181d' : `rgba(22, 24, 29, ${subAlpha})`);
                    el.style.setProperty('--fx-input-bg', alpha >= 1 ? '#1a202c' : `rgba(26, 32, 44, ${subAlpha})`);
                    el.style.setProperty('--fx-list-item-bg', alpha >= 1 ? '#262c36' : `rgba(38, 44, 54, ${alpha})`);
                } else {
                    el.style.setProperty('--fx-bg', alpha >= 1 ? '#f5f6fa' : `rgba(245, 246, 250, ${alpha})`);
                    el.style.setProperty('--fx-header-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${subAlpha})`);
                    el.style.setProperty('--fx-input-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${subAlpha})`);
                    el.style.setProperty('--fx-list-item-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${alpha})`);
                }
                el.style.backdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
                el.style.webkitBackdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
                el.style.setProperty('--fx-font-size', `${fontSize}px`);
                el.style.setProperty('--fx-font-scale', (fontSize / 13).toFixed(4));
            };

            p$('#fx-theme-switch').prop('checked', themeMode === 'dark');
            p$('#fx-main-panel').attr('data-theme', themeMode);
            p$('.fx-set-scope').attr('data-theme', themeMode);   // 设置类弹窗跟随飞讯明暗主题
            fxApplyAppearanceConfig();

            p$('#fx-theme-switch').on('change', function() {
                const newTheme = p$(this).is(':checked') ? 'dark' : 'light';
                p$('#fx-main-panel').attr('data-theme', newTheme);
                p$('.fx-set-scope').attr('data-theme', newTheme);
                if ($floatingBall) $floatingBall.attr('data-theme', newTheme);
                fxApplyAppearanceConfig();
                try { insertOrAssignVariables({ fx_theme_mode: newTheme }, { type: 'global' }); } catch(e){}
            });


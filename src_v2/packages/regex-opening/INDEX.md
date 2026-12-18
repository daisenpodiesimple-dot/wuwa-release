# regex-opening — 开发速查索引（L2）

> 契约见 [SPEC.md](./SPEC.md)，单测见 Zone B。

## 1. 任务意图 → 首看文件

- **封面/自检/恢复/主题**：`ui/theme-agreement-begun.js`, `core/env-restore.js`, `index.js`｜`ui/styles/03-overlays-begun-mobile.css`, `ui/styles/00-themes-vars.css`
- **P0~P4 表单与提交**：`ui/pages-form.js`, `ui/profile-summary-tools.js`, `core/state.js`, `data/constants.js`, `core/submit-opening.js`, `core/host-api.js`｜`ui/styles/02-pages-forms.css`
- **16 篇预设与伴星**：`ui/presets-gallery.js`, `data/presets-catalog.js`, `core/companion-init.js`｜`ui/styles/04-presets-gallery.css`
- **AI 生成 / 配乐**：`core/ai-generator.js`, `ui/music-player.js`｜`ui/styles/01-start-theme-music.css`

## 2. 16 篇预设（`data/presets-catalog.js`）与新增

- 01 `presets/preset-01-xin.txt` 心/玄方:朝月会·未放出的月灯｜09 `presets/preset-09-cartethyia.txt` 卡提希娅/黎那汐塔:亚格罗塔宫·清晨栗子面包
- 02 `presets/preset-02-shorekeeper.txt` 守岸人/黑海岸:泰缇斯花房·休憩初日｜10 `presets/preset-10-zani.txt` 赞妮/黎那汐塔:玛格烈特餐馆·下班拼桌晚餐
- 03 `presets/preset-03-aimisi-roof.txt` 爱弥斯/拉海洛:星炬天台·春风重逢｜11 `presets/preset-11-lupa.txt` 露帕/七丘:列奥尼达酒店·热烈晨练邀约
- 04 `presets/preset-04-aimisi-lake.txt` 爱弥斯/拉海洛:渐湖小屋·垂柳守候｜12 `presets/preset-12-iuno.txt` 尤诺/七丘:卡庇托总督宫·七丘屋顶漫步
- 05 `presets/preset-05-aimisi-live.txt` 爱弥斯/拉海洛:星炬礼堂·飞行雪绒歌友会｜13 `presets/preset-13-linnai.txt` 琳奈/拉海洛:学院宿舍·翘课摩托兜风
- 06 `presets/preset-06-yangyang.txt` 秧秧/瑝珑:今州边庭·晴日攀花之约｜14 `presets/preset-14-moning.txt` 莫宁/拉海洛:深空文献中心·赫利俄斯日落
- 07 `presets/preset-07-changli.txt` 长离/瑝珑:乘霄近海·虹镇温泉佳肴｜15 `presets/preset-15-phrolova.txt` 弗洛洛/黎那汐塔:隐海试验场·失亡彼岸重逢
- 08 `presets/preset-08-carlotta.txt` 珂莱塔/黎那汐塔:拉古那午后·露天画廊｜16 `presets/preset-16-lili.txt` 莉莉/拉海洛:星炬校长室·奔赴新联邦前
- **新增 3 步**：① `presets/` 建规范文本（含 `<initvar>`）；② `data/presets-catalog.js` 追加；③ `npm run v2:deploy:beta` 传 R2 `presets-manifest.json`。

## 3. 29 项 `data-action` 路由

- **P0/壳**：`toggle-{music,theme-pop,dep-panel},pick-theme,confirm-agreement,show-tutorial,cta-enter,open-presets-gallery` → `index.js`/`ui/music-player.js`/`ui/theme-agreement-begun.js`/`ui/presets-gallery.js`
- **P1~P4**：`step-jump,nav-{prev,next},pick-{mode,init-credits},set-{my-gender,npc-gender,scheme,type},attr-{add,del},ai-gen-{run,stop},scene-gen-{run,stop},fill-default,toggle-mvu-minimal,start-journey` → `ui/pages-form.js`/`core/ai-generator.js`/`ui/profile-summary-tools.js`/`core/submit-opening.js`
- **画廊**：`close-presets-gallery,filter-preset-region,launch-preset-opening` → `ui/presets-gallery.js`

## 4. 黑洞与红线

- **`ui/template.html` (8.4k)**：按 Zone B 行号切片读，勿整读。
- **`presets/` (27.3k)**：勿全读，改单篇查 §2 开目标文件。
- **防折叠**：`data/constants.js` 敏感标签与三反引号用数组字符拼接。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (15)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/ai-generator.js` (405L) | AI 独立生成引擎：P2 角色档案 JSON 生成与 P3 开场场景四… | `runAiProfileGen:147, runAiSceneGen:283, stopAiProfileGen:265, stopAiSceneGen:397, wwGenerate:98, wwStopGenById:21` | — |
| `core/companion-init.js` (278L) | 开局支线记忆初始化工具：解析参考版本、计算已完成支线并注入 [init… | `formatCompanionMapYaml:93, getActiveCompanionList:42, getActiveStoryMap:19, injectCompanionFieldsIntoYaml:230, injectCompanionIntoPresetText:254, resolveLatestStoryVersion:63, resolvePresetTargetVersion:78, upsertYamlSectionFields:136` | shared:contracts/companion |
| `core/env-restore.js` (397L) | 10 项运行环境轮询自检、超时收尾、聊天变量主角档案恢复与 [open… | `detectEnvironment:53, forceDepTimeout:254, initializeUI:292, restoreFromChatVar:271` | shared:contracts/mvu-keys,contracts/registry · gk:WUWA_STATUS_BAR_READY |
| `core/host-api.js` (189L) | 酒馆宿主窗口桥接、toastr 安全封装、变量/世界书 API 探测、… | `ST_WIN:10, api_getCharWorldbookNames:67, api_getVariables:70, api_getWorldbook:68, api_insertOrAssignVariables:71, api_updateVariablesWith:72, api_updateWorldbookWith:69, ensureJQueryReady:153` (+9) | shared:bridge/host,contracts/mvu-keys |
| `core/state.js` (154L) | [开场白]鸣潮开场 响应式状态存储、模式派生选择器与内部事件总线 | `combatVisible:71, customCharMode:63, emitOpeningEvent:147, formSkipped:67, isAutoCompanionEnabled:137, isRoverMode:59, modeLabel:77, readStoredAutoCompanion:9` (+4) | shared:contracts/economy-constants |
| `core/submit-opening.js` (442L) | 开局提交落盘：写入聊天变量「主角档案」、0 楼 MVU 初始变量、[i… | `submitOpening:210` | shared:contracts/mvu-keys,contracts/companion |
| `data/constants.js` (144L) | [开场白]鸣潮开场 静态配置表、枚举、存储键、破限指令与防常量折叠标签… | `ATTR_OPTIONS:7, FACTION_OPTIONS:10, MUSIC_TARGET_VOL:53, MVU_MINIMAL_CONFIRM_TEXT:81, POWER_OPTIONS:13, TUTORIAL_TEXT:69, WEAPON_TYPE_OPTIONS:16, WW_AGREEMENT_LS_KEY:34` (+16) | — |
| `data/presets-catalog.js` (138L) | 云端精选角色固定开局默认内置索引（同时支持从 R2 presets-m… | `BUILTIN_OPENING_PRESETS:8, R2_OPENING_PRESETS_BASE:6` | — |
| `index.js` (257L) | [开场白]鸣潮开场 V2 模块化装配入口（统一事件委托、环境检测启动流… | `setupViewportAndSloganHooks:69, wwMarkReady:89, bootOpeningApp:95` | shared:utils/dom,utils/cdn-image,contracts/economy-constants |
| `ui/music-player.js` (293L) | 开场主题音乐播放器：每主题一曲、渐入渐出、连点换曲竞态保护、浏览器自动… | `initMusicPlayer:17` | shared:utils/dom |
| `ui/music-source.js` (42L) | 开场音乐逐源恢复；只在用户仍希望播放时重试。 | `createMusicSource:4` | shared:utils/github-assets |
| `ui/pages-form.js` (494L) | 页面步骤条导航、wwExpand 折叠动画、口号自适应、P1 身份/性… | `addAttrRow:288, bindStoryControls:446, buildCompanionSwitchNote:402, delAttrRow:301, factionVal:309, goToPage:106, handleNavNext:138, handleNavPrev:132` (+15) | shared:utils/dom,contracts/companion · act:set-my-gender:205,attr-del:267 |
| `ui/presets-gallery.js` (400L) | 预设开场白选择弹窗：列表筛选、追加新开场白页、调用 MVU 原生接口重… | `closePresetsGallery:272, fetchPresetsCatalog:152, handleFilterPresetRegion:280, handleLaunchPresetOpening:287, openPresetsGallery:258` | shared:contracts/mvu-keys,utils/dom · act:close-presets-gallery:191,filter-preset-region:235,launch-preset-opening:252 |
| `ui/profile-summary-tools.js` (307L) | 档案收集与表单回填、P4 确认页汇总渲染、使用教程、默认示例填充与 M… | `applyProfile:76, collectProfile:31, fillDefaultExample:215, refreshMvuBtn:245, renderSummary:128, showTutorial:211, toggleMvuMinimalMode:270` | shared:utils/dom,contracts/mvu-keys,contracts/economy-constants |
| `ui/theme-agreement-begun.js` (235L) | 9 套主题面板与雪绒 5 连击彩蛋、首次进入用户协议弹窗、已开场静默封… | `collapseToBegun:132, confirmAgreement:222, handlePickTheme:105, initAgreement:174, initThemes:59, isFloorAlreadyBegun:127, restoreFromBegun:149, toggleThemePop:83` (+2) | shared:utils/dom |

### HTML 模板 (1)
- **`ui/template.html` (401L)**：#id 共 103 个（`#ww-agreement*`×6, `#ww-auto*`×4, `#ai-gen*`×3, `#ww-theme*`×2, `#dep-mvu*`×2, `#dep-varstruct*`×2）；区块 `#ww-app:11-395`；`data-action`：`pick-theme:20`, `pick-theme:21`, `pick-theme:22`, `pick-theme:23`, `pick-theme:24`, `pick-theme:30` (+41)

### CSS 样式 (6)
- **`ui/styles/00-themes-vars.css` (259L, 13.7 KB)**：区块 `主题颜色变量注册：使切换主题时颜色可平滑插值（不支持 …:5, 统一动画体系：交互反馈用 fast，展开/页面切换用 …:34, 流光扫过带强度：黑夜主题用默认 5%，白天主题在各自覆…:68, 彩蛋主题·雪融见春：甜心雪绒的夜间镜像（3.1 告别时…:168, 主容器：四角径向渐变压角 + 扫描线:193`；@kf `wwSweepMove:238, wwPulse:257`；类 `.ww-app-*, .sweep*`
- **`ui/styles/01-start-theme-music.css` (286L, 18.2 KB)** **[DENSE: 18.2 KB]**：区块 `顶部步骤条:1, 页面切换:40, P0 开始页:45, 流式字号：按视口宽度缩放，8~30px 区间内「鸣潮往…:58, 开始页页脚：作者 / 版权 / 作品发布入口:77`；@kf `pageIn:43, wwShimmer:72, ctaBeat:103`；类 `.ww-music-*, .step-item-*, .ww-achv-*`
- **`ui/styles/02-pages-forms.css` (335L, 15.5 KB)**：区块 `P1 选择开局:1, 性别图片卡（漂泊者）:41, 文字性别按钮:61, 子模式卡（共鸣者/完全自定义）:80, 开关:98`；类 `.gender-card-*, .form-field-*, .form-input-*`
- **`ui/styles/03-overlays-begun-mobile.css` (174L, 8.3 KB)**：区块 `底部导航:1, 开始页（P0）：版权声明已在页脚处收尾，导航条紧随其后…:10, 用户协议（绝对定位于面板内）:33, 确认后的淡出：hide 类叠加在 show 之上（规则…:48, 入场动画（纯CSS自动播放，不依赖JS）:93`；@kf `wwAgreementIn:51, wwAgreementCardIn:52, wwAgreementOut:53`；类 `.ww-app-*, .ww-agreement-*, .page-start-*`
- **`ui/styles/04-presets-gallery.css` (206L, 4.1 KB)**：区块 `── 预设开场白列表视图（内联展开，无内部滚动条，统一…:1`；类 `.ww-preset-*, .ww-presets-*, .ww-app-*`
- **`ui/styles/main.css` (7L, 0.3 KB)**

### 关联单测
- `src_v2/tests/asset-opening-phone-proxy.test.mjs` (77L)
- `src_v2/tests/dev-local-mode.test.mjs` (305L)
- `src_v2/tests/opening-companion-init.test.mjs` (184L)
- `src_v2/tests/terminal-preset-settings-ui.test.mjs` (441L)
- `src_v2/tests/ui-p1-fixes.test.mjs` (3191L)（聚合测试段：`终端 chat-appearance.css …:152`, `楼层小手机 03-chat-appearanc…:225`, `chat-appearance.js 保留写入…:239`, `settings-modals-ui.js 清…:313`, `header-dock.js 地域风物识别与去…:1342`, `所有已修改文件满足 <=500 行、零内联事件…:1702` (+5)）
<!-- AUTO-GEN:END -->

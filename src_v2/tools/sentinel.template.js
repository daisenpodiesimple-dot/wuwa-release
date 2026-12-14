// [834守望] 来源提示 · 实例 __INST__
// 仅提示当前页面，不接管宿主事件、媒体或存档。
(function () {
  'use strict';
  // 通用下载接口与历史缓存都无法确认当前运行平台。
  if (!window.__piupiuSandboxCompat && !window.__piupiuTavernHelperCompat) return;
  const message = '检测到 PiuPiu 兼容环境。本卡仅在类脑、旅程社区免费发布，请核实来源。';
  try {
    const host = window.parent || window;
    const notify = host.toastr || window.toastr;
    if (notify && typeof notify.warning === 'function') {
      notify.warning(message, '角色卡来源提示', { closeButton: true, preventDuplicates: true, timeOut: 8000 });
      return;
    }
  } catch (_) { /* 跨域容器无法访问宿主 */ }
  console.warn(message);
})();

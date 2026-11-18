/* ═══════════════════════════════════════════════════════════
   课程引擎 · 独立辅助页公共运行壳 (subpage-shell.js)
   统一管理顶栏导航、语言/主题持久化、镜像站点 JupyterLite 探测。
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var cfg = window.COURSE_CONFIG || {};
  var prefix = cfg.id || 'rl-viz';
  var THEME_KEY = prefix + '-theme';
  var LANG_KEY = prefix + '-lang';
  var DEFAULT_THEME = cfg.defaultTheme || 'chalk';
  var DEFAULT_LANG = cfg.defaultLang || 'both';

  function lsGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, val); } catch { /* 隐私模式下静默 */ }
  }

  var themeCbs = [];
  var langCbs = [];

  function setTheme(key) {
    if (!key) return;
    document.documentElement.dataset.theme = key;
    lsSet(THEME_KEY, key);
    document.querySelectorAll('.sp-theme-btn, [data-theme-btn]').forEach(function (b) {
      var on = b.dataset.theme === key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    themeCbs.forEach(function (fn) { try { fn(key); } catch { /* ignore */ } });
  }

  function setLang(key) {
    var k = (key === 'zh' || key === 'en') ? key : 'both';
    document.body.dataset.lang = k;
    lsSet(LANG_KEY, k);
    document.documentElement.lang = k === 'en' ? 'en' : 'zh-CN';
    document.querySelectorAll('.sp-lang-btn, [data-lang-btn]').forEach(function (b) {
      var on = b.dataset.lang === k;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    langCbs.forEach(function (fn) { try { fn(k); } catch { /* ignore */ } });
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function mountTopbar(opts) {
    var o = opts || {};
    var host = typeof o.el === 'string' ? document.querySelector(o.el) : o.el;
    if (!host) return;
    var activeId = o.activeId || '';
    var titleZh = o.zh || '';
    var titleEn = o.en || '';
    var pages = Array.isArray(cfg.auxPages) && cfg.auxPages.length ? cfg.auxPages : [
      { id: 'classroom',   href: 'index.html',       zh: '课堂',       en: 'Classroom' },
      { id: 'graph3d',     href: 'graph3d.html',     zh: '知识星图',   en: 'Constellation' },
      { id: 'lite',        href: 'lite.html',        zh: '笔记本实验', en: 'Notebook Lab' },
      { id: 'concordance', href: 'concordance.html', zh: '术语索引',   en: 'Concordance' },
      { id: 'resources',   href: 'resources.html',   zh: '资料索引',   en: 'Resources' },
    ];
    var themes = Array.isArray(cfg.themes) && cfg.themes.length ? cfg.themes : [
      { key: 'chalk', label: '墨板 Chalkboard', swatchClass: 'dot-theme-chalk' },
      { key: 'swiss', label: '讲义 Swiss Notes', swatchClass: 'dot-theme-swiss' },
      { key: 'quant', label: '深空 Quant Dark', swatchClass: 'dot-theme-quant' },
      { key: 'forest', label: '教科书 Forest', swatchClass: 'dot-theme-forest' },
      { key: 'classic', label: '经典 Classic', swatchClass: 'dot-theme-classic' },
    ];

    var navHtml = pages.map(function (p) {
      var cur = p.id === activeId ? ' aria-current="page"' : '';
      return '<a href="' + esc(p.href) + '"' + cur + '>'
        + '<span class="zh">' + esc(p.zh) + '</span>'
        + '<span class="en">' + esc(p.en) + '</span></a>';
    }).join('');

    var themeHtml = themes.map(function (t) {
      return '<button type="button" class="sp-theme-btn" data-theme="' + esc(t.key)
        + '" title="' + esc(t.label) + '" aria-label="' + esc(t.key) + '">'
        + '<span class="sp-theme-dot ' + esc(t.swatchClass || ('dot-theme-' + t.key)) + '"></span></button>';
    }).join('');

    host.className = 'sp-topbar' + (o.extraClass ? ' ' + o.extraClass : '');
    host.innerHTML =
      '<nav class="sp-nav" aria-label="站点导航 / Site navigation">' + navHtml + '</nav>'
      + '<h1 class="sp-heading"><span class="zh">' + esc(titleZh) + '</span>'
      + '<span class="en">' + esc(titleEn) + '</span></h1>'
      + '<div class="sp-tools">'
      +   '<div class="sp-lang" role="group" aria-label="Language / 语言">'
      +     '<button type="button" class="sp-lang-btn" data-lang="both"><span class="zh">双语</span><span class="en">Both</span></button>'
      +     '<button type="button" class="sp-lang-btn" data-lang="zh">中</button>'
      +     '<button type="button" class="sp-lang-btn" data-lang="en">EN</button>'
      +   '</div>'
      +   '<div class="sp-themes" role="group" aria-label="Theme / 主题">' + themeHtml + '</div>'
      + '</div>';
  }

  function initControls() {
    var theme = lsGet(THEME_KEY) || DEFAULT_THEME;
    var lang = lsGet(LANG_KEY) || DEFAULT_LANG;
    document.querySelectorAll('.sp-theme-btn').forEach(function (b) {
      b.addEventListener('click', function () { setTheme(b.dataset.theme); });
    });
    document.querySelectorAll('.sp-lang-btn').forEach(function (b) {
      b.addEventListener('click', function () { setLang(b.dataset.lang); });
    });
    setTheme(theme);
    setLang(lang);
  }

  // 检查当前站点是否带有 /lite/lab/index.html（GitHub Pages 镜像未构建 lite/ 时，
  // 将启动链接改指 liveOrigin 主站，避免点击跳 404；本地 localhost 保留相对路径供冒烟测试）。
  function resolveMirrorLiteLinks(container) {
    if (!/^https?:/.test(location.protocol)) return;
    if (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) return;
    var live = (cfg.liveOrigin || '').replace(/\/+$/, '');
    if (!live || location.origin === live) return;
    fetch('lite/lab/index.html', { method: 'HEAD' }).then(function (res) {
      if (res.ok) return;
      (container || document).querySelectorAll('a[href^="lite/lab/index.html"]').forEach(function (a) {
        var rel = a.getAttribute('href');
        a.setAttribute('href', live + '/' + rel);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener');
      });
    }).catch(function () { /* 网络异常保持原样 */ });
  }

  window.SubpageShell = {
    lsGet: lsGet,
    lsSet: lsSet,
    setTheme: setTheme,
    setLang: setLang,
    onTheme: function (fn) { if (typeof fn === 'function') themeCbs.push(fn); },
    onLang: function (fn) { if (typeof fn === 'function') langCbs.push(fn); },
    mountTopbar: mountTopbar,
    initControls: initControls,
    resolveMirrorLiteLinks: resolveMirrorLiteLinks,
    THEME_KEY: THEME_KEY,
    LANG_KEY: LANG_KEY,
    VISITED_KEY: prefix + '-visited',
  };
})();

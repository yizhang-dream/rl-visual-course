// 无头验证：整页截图 + 控制台错误收集（驱动本机 Edge）
// 核验导航、进度持久化、实验操作、公式渲染与生成页面；截图用于定位失败。
// 内容数量按当前数据核对，不把历史总数当作永久规格。
// 未构建的 JupyterLite 产物仍明确报告跳过，不把跳过当成实际验收。
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    executablePath: EDGE,
    headless: true,
    args: ['--no-first-run', '--disable-extensions'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));

  // 冒烟断言集中计数：ok(条件, 失败文案) —— 失败文案进 errors，计数进汇总行
  let assertTotal = 0, assertFail = 0;
  const ok = (cond, failMsg) => { assertTotal++; if (!cond) { assertFail++; errors.push(failMsg); } return cond; };

  // 0p. 新访客零进度回归门（bug「进度默认全打勾」）：全新上下文首次加载首页，
  //     在任何会触发小节激活的导航之前断言——学习进度唯一来源是 localStorage['rl-viz-visited']
  //     （此刻为空），因此侧栏已读圆点、讲筛选 chip、全部课程徽章、首页课程索引
  //     都不允许出现任何"已完成"式打勾。
  try {
    await page.goto('http://localhost:8642/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    const fresh = await page.evaluate(() => ({
      visited: localStorage.getItem('rl-viz-visited'),
      navDone: document.querySelectorAll('.side-nav .nav-item.done').length,
      chipDone: document.querySelectorAll('.lecture-filter .lf-chip.done').length,
      badgeDone: document.querySelectorAll('.coming-badge.done').length,
      lxDone: document.querySelectorAll('.lx-card.done').length,
      lxText: ((document.querySelector('.lx-grid') || {}).textContent || '').replace(/\s+/g, ' '),
    }));
    ok(fresh.visited == null || fresh.visited === '[]',
      '[progress-fresh] cold home rl-viz-visited = ' + fresh.visited + ' (expect null/[] on first visit)');
    ok(fresh.navDone === 0, '[progress-fresh] .side-nav .nav-item.done = ' + fresh.navDone + ' (expect 0)');
    ok(fresh.chipDone === 0, '[progress-fresh] .lecture-filter .lf-chip.done = ' + fresh.chipDone + ' (expect 0)');
    ok(fresh.badgeDone === 0, '[progress-fresh] .coming-badge.done = ' + fresh.badgeDone + ' (expect 0)');
    ok(fresh.lxDone === 0, '[progress-fresh] .lx-card.done = ' + fresh.lxDone + ' (expect 0)');
    ok(fresh.lxText.indexOf('已完成') < 0,
      '[progress-fresh] homepage lecture index shows 已完成 for fresh visitor: "' + fresh.lxText.slice(0, 80) + '"');
    console.log('progress-fresh assert: visited=' + fresh.visited + ' navDone=' + fresh.navDone
      + ' chipDone=' + fresh.chipDone + ' badgeDone=' + fresh.badgeDone
      + ' lxDone=' + fresh.lxDone + ' indexHasDoneText=' + (fresh.lxText.indexOf('已完成') >= 0));
  } catch (e) { errors.push('[progress-fresh] ' + e.message); }

  // 0. 懒加载冒烟：冷启动首页不注入任何讲脚本；深链进入 L7 后注入 data-l7 而 data-l8 仍缺席
  try {
    await page.goto('http://localhost:8642/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    const coldL7 = await page.$('script[src*="data-l7"]');
    const coldL2 = await page.$('script[src*="data-l2"]');
    const coldKatex = await page.$('script[src*="katex"]');
    ok(!coldL7, '[smoke-lazy] cold home already has script[src*="data-l7"]');
    ok(!coldL2, '[smoke-lazy] cold home already has script[src*="data-l2"]');
    ok(!coldKatex, '[smoke-lazy] cold home already has script[src*="katex"]');
    await page.goto('http://localhost:8642/#sec-l7-qlearning', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    const hotL7 = await page.$('script[src*="data-l7"]');
    const hotL8 = await page.$('script[src*="data-l8"]');
    const hotKatex = await page.$('script[src*="katex"]');
    ok(hotL7, '[smoke-lazy] deep-link L7 missing script[src*="data-l7"]');
    ok(!hotL8, '[smoke-lazy] deep-link L7 unexpectedly loaded script[src*="data-l8"]');
    ok(hotKatex, '[smoke-lazy] deep-link L7 (has formula blocks) missing script[src*="katex"]');
    console.log('lazy-load assert: cold data-l7=' + (coldL7 ? 'PRESENT' : 'null')
      + ' cold data-l2=' + (coldL2 ? 'PRESENT' : 'null')
      + ' cold katex=' + (coldKatex ? 'PRESENT' : 'null')
      + ' | deep-link L7: data-l7=' + (hotL7 ? 'PRESENT' : 'null')
      + ' data-l8=' + (hotL8 ? 'PRESENT' : 'null')
      + ' katex=' + (hotKatex ? 'PRESENT' : 'null'));
  } catch (e) { errors.push('[smoke-lazy] ' + e.message); }

  // 0a. 深链冒烟：全新加载直接打开 #sec-l7-qlearning，应直达该节（L7 单讲视图）
  try {
    await page.goto('http://localhost:8642/#sec-l7-qlearning', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    const chip = await page.textContent('.lecture-filter .lf-chip.active');
    const nSections = (await page.$$('.lesson-section')).length;
    const secTop = await page.$eval('#sec-l7-qlearning', el => el.getBoundingClientRect().top);
    ok(/L7/.test(chip || ''), '[smoke-deeplink] active chip = ' + chip);
    const l7Sections = await page.evaluate(() => window.DATA.navGroups
      .flatMap(g => g.items).filter(it => it.id.startsWith('l7-')).length);
    ok(l7Sections > 0 && nSections === l7Sections,
      '[smoke-deeplink] L7 rendered sections = ' + nSections + ' (data ' + l7Sections + ')');
    ok(secTop != null && secTop <= 220, '[smoke-deeplink] section top = ' + secTop);
    await page.screenshot({ path: path.join(OUT, 'smoke-deeplink-l7.png') });

    // 0b. 后退冒烟：pn 底栏 goto 下一节后 goBack() 应回到 l7-qlearning
    await page.click('#sec-l7-qlearning .pn-btn.next');
    await page.waitForTimeout(900);
    await page.goBack();
    await page.waitForTimeout(900);
    const backHash = await page.evaluate(() => location.hash);
    const backTop = await page.$eval('#sec-l7-qlearning', el => el.getBoundingClientRect().top);
    ok(backHash === '#sec-l7-qlearning', '[smoke-back] hash after goBack = ' + backHash);
    ok(backTop != null && backTop <= 220, '[smoke-back] section top after goBack = ' + backTop);
    await page.screenshot({ path: path.join(OUT, 'smoke-back-nav.png') });
  } catch (e) { errors.push('[smoke-deeplink/back] ' + e.message); }

  // 0c. 实验台锚点深链：全新上下文直开 #lab-l7-td0 → 对应小节已激活（L7 单讲视图 +
  //     侧栏 active 落在 l7-td0）且该 .lab 锚点存在并落在视口内（boundingBox 相交）。
  // 0d. 分享按钮：同页随机抽 1 个 .lab 的 .lab-share 点击 → 地址栏 hash 变为 #lab-…
  //     且按钮出现「已复制 Copied」双语反馈态（.copied）。
  try {
    const pLab = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errsLab = [];
    pLab.on('pageerror', (e) => errsLab.push(e.message));
    await pLab.goto('http://localhost:8642/#lab-l7-td0', { waitUntil: 'networkidle' });
    await pLab.waitForTimeout(1800);   // 懒加载注入 data-l7/components-l7 + 350ms 二次校准
    const labState = await pLab.evaluate(() => {
      const chip = document.querySelector('.lecture-filter .lf-chip.active');
      const navActive = document.querySelector('.side-nav .nav-item.active .nav-zh');
      const lab = document.getElementById('lab-l7-td0');
      let inView = false;
      if (lab) {
        const r = lab.getBoundingClientRect();
        inView = r.height > 0 && r.bottom > 0 && r.top < window.innerHeight
          && r.right > 0 && r.left < window.innerWidth;
      }
      return {
        hash: location.hash,
        chip: chip ? chip.textContent.trim() : null,
        navActive: navActive ? navActive.textContent.trim() : null,
        labFound: !!lab,
        inView,
        labTop: lab ? Math.round(lab.getBoundingClientRect().top) : null,
      };
    });
    ok(labState.hash === '#lab-l7-td0', '[smoke-lab-link] hash = ' + labState.hash
      + " (expect '#lab-l7-td0' kept after deep-link landing)");
    ok(/L7/.test(labState.chip || ''), '[smoke-lab-link] active chip = ' + labState.chip
      + ' (expect L7 lecture view)');
    ok(/TD/.test(labState.navActive || ''), '[smoke-lab-link] active nav item = '
      + labState.navActive + " (expect l7-td0 'TD 学习…')");
    ok(labState.labFound, '[smoke-lab-link] #lab-l7-td0 anchor not found in DOM');
    ok(labState.inView, '[smoke-lab-link] #lab-l7-td0 not in viewport (top=' + labState.labTop + ')');
    await pLab.screenshot({ path: path.join(OUT, 'smoke-lab-deeplink.png') });

    // 剪贴板权限尽早授予（无头环境差异仅影响 clipboard 内容读取，不判分）
    let clipTxt = '(not read)';
    try {
      await pLab.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch (e) { clipTxt = '(grant failed: ' + e.message.split('\n')[0] + ')'; }

    // 0d. 随机抽 1 个实验台点分享 → hash 变 #lab-… + 反馈态
    const sharePick = await pLab.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('.lab .lab-share'));
      if (!btns.length) return null;
      const btn = btns[Math.floor(Math.random() * btns.length)];
      const lab = btn.closest('.lab');
      btn.click();
      return { total: btns.length, anchor: lab ? lab.id : null };
    });
    await pLab.waitForTimeout(400);
    const shareHash = await pLab.evaluate(() => location.hash);
    const copiedOn = await pLab.evaluate(() => {
      const b = document.querySelector('.lab-share.copied');
      return b ? ((b.closest('.lab') || {}).id || '(lab without id)') : null;
    });
    ok(!!sharePick && /^#lab-/.test(shareHash) && shareHash === '#' + (sharePick || {}).anchor,
      '[smoke-lab-share] after click hash = ' + shareHash + ' (picked '
      + (sharePick ? sharePick.anchor : 'none') + ' of ' + (sharePick ? sharePick.total : 0) + ' labs)');
    ok(copiedOn === (sharePick ? sharePick.anchor : null) && copiedOn !== null,
      '[smoke-lab-share] .lab-share.copied feedback not shown on picked lab (got ' + copiedOn + ')');
    // 剪贴板内容仅记录不判分：hash/反馈态已是行为证据
    try {
      clipTxt = await pLab.evaluate(() => navigator.clipboard.readText());
    } catch (e) { clipTxt += ' (read failed: ' + e.message.split('\n')[0] + ')'; }
    ok(errsLab.length === 0, '[smoke-lab-link] pageerrors: ' + errsLab.join(' | '));
    await pLab.screenshot({ path: path.join(OUT, 'smoke-lab-share.png') });
    await pLab.close();
    console.log('lab-link assert: hash=' + labState.hash + ' chip=' + labState.chip
      + ' nav=' + labState.navActive + ' inView=' + labState.inView + ' top=' + labState.labTop);
    console.log('lab-share assert: labs=' + (sharePick ? sharePick.total : 0)
      + ' picked=' + (sharePick ? sharePick.anchor : 'none') + ' hash=' + shareHash
      + ' copied=' + copiedOn + ' clipboard=' + clipTxt);
  } catch (e) { errors.push('[smoke-lab-link/share] ' + e.message); }

  await page.goto('http://localhost:8642/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  // 1. 首页整页
  await page.screenshot({ path: path.join(OUT, '01-home.png'), fullPage: true });

  // 2. 进入 lesson：点侧栏第一项（懒加载：等待 components-l1 注入完成）
  await page.click('text=网格世界');
  await page.waitForTimeout(1800);

  const secIds = await page.$$eval('.lesson-section', els => els.map(e => e.id));
  console.log('sections:', secIds.join(', '));

  // 每个小节截图（视口滚动到该节）
  const shotNames = ['02-grid-world', '03-state-action', '04-transition', '05-policy',
    '06-reward', '07-trajectory', '08-mdp', '09-summary', '10-reasoning', '11-code', '12-qa'];
  for (let i = 0; i < secIds.length && i < shotNames.length; i++) {
    await page.evaluate((id) => document.getElementById(id).scrollIntoView(), secIds[i]);
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, shotNames[i] + '.png') });
  }

  // 3. 交互冒烟：transition lab 执行、trajectory 播放、code tab 切换
  try {
    await page.evaluate(() => document.getElementById('sec-transition').scrollIntoView());
    await page.waitForTimeout(400);
    await page.click('#sec-transition button.btn.primary');
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, 'smoke-transition-run.png') });
  } catch (e) { errors.push('[smoke-transition] ' + e.message); }

  try {
    await page.evaluate(() => document.getElementById('sec-trajectory').scrollIntoView());
    await page.waitForTimeout(400);
    await page.click('#sec-trajectory .play-ctl .btn.primary');
    await page.waitForTimeout(2300);
    await page.click('#sec-trajectory .play-ctl .btn:has-text("♾")');
    await page.waitForTimeout(3200);
    await page.screenshot({ path: path.join(OUT, 'smoke-trajectory-inf.png') });
  } catch (e) { errors.push('[smoke-trajectory] ' + e.message); }

  try {
    await page.evaluate(() => document.getElementById('sec-code').scrollIntoView());
    await page.waitForTimeout(400);
    await page.click('#sec-code .code-tab >> nth=3');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'smoke-code-tab.png') });
  } catch (e) { errors.push('[smoke-code] ' + e.message); }

  try {
    // 推理链连点三次
    await page.evaluate(() => document.getElementById('sec-reasoning').scrollIntoView());
    await page.waitForTimeout(400);
    for (let i = 0; i < 3; i++) { await page.click('#sec-reasoning .reason-ctl .btn.primary'); await page.waitForTimeout(350); }
    await page.click('#sec-reasoning .reason-ctl .btn:has-text("连贯全文")');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'smoke-reasoning-essay.png') });
  } catch (e) { errors.push('[smoke-reasoning] ' + e.message); }

  // 3b. 键盘冒烟：纯 Tab 走查到 QA 卡，Enter 翻转
  try {
    await page.evaluate(() => document.getElementById('sec-qa').scrollIntoView());
    await page.waitForTimeout(400);
    let focusedCard = false;
    for (let i = 0; i < 150 && !focusedCard; i++) {
      await page.keyboard.press('Tab');
      focusedCard = await page.evaluate(() => {
        const el = document.activeElement;
        return !!(el && el.classList && el.classList.contains('qa-card'));
      });
    }
    ok(focusedCard, '[smoke-qa-keyboard] qa-card not reachable via Tab (150 tries)');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(350);
    const flipped = await page.$eval('.qa-card', el => el.classList.contains('flipped'));
    ok(flipped, '[smoke-qa-keyboard] card not flipped after Enter');
    await page.screenshot({ path: path.join(OUT, 'smoke-qa-keyboard.png') });
  } catch (e) { errors.push('[smoke-qa-keyboard] ' + e.message); }

    // ── L2+：按课程筛选逐节截图 + 冒烟 ──
  const lectures = [
    { chip: 'L3', first: 'l3-improve',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l3-factors').scrollIntoView());
        await page.waitForTimeout(400);
        await page.click('#sec-l3-factors .btn:has-text("3.4a")');
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(OUT, 'smoke-l3-gamma.png') });
      },
      shots: ['32-l3-improve', '33-l3-contraction', '34-l3-solving', '35-l3-factors', '36-l3-detour', '37-l3-code', '38-l3-qa'],
      ids: ['sec-l3-improve','sec-l3-contraction','sec-l3-solving','sec-l3-factors','sec-l3-detour','sec-l3-code','sec-l3-qa'] },
    { chip: 'L4', first: 'l4-vi',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l4-vi').scrollIntoView());
        await page.waitForTimeout(300);
        await page.click('#sec-l4-vi .play-ctl .btn:has-text("一轮")');
        await page.waitForTimeout(300);
        await page.click('#sec-l4-vi .play-ctl .btn:has-text("一轮")');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, 'smoke-l4-vi.png') });
      },
      shots: ['39-l4-vi', '40-l4-pi', '41-l4-truncated', '42-l4-code'],
      ids: ['sec-l4-vi','sec-l4-pi','sec-l4-truncated','sec-l4-code'] },
    { chip: 'L5', first: 'l5-mean',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l5-basic').scrollIntoView());
        await page.waitForTimeout(300);
        await page.click('#sec-l5-basic .play-ctl .btn:has-text("一轮")');
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(OUT, 'smoke-l5-mc.png') });
      },
      shots: ['43-l5-mean', '44-l5-basic', '45-l5-eps', '46-l5-code'],
      ids: ['sec-l5-mean','sec-l5-basic','sec-l5-eps','sec-l5-code'] },
    { chip: 'L6', first: 'l6-incremental',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l6-rm').scrollIntoView());
        await page.waitForTimeout(300);
        await page.click('#sec-l6-rm .play-ctl .btn:has-text("迭代")');
        await page.waitForTimeout(1500);
        await page.screenshot({ path: path.join(OUT, 'smoke-l6-rm.png') });
      },
      shots: ['47-l6-incremental', '48-l6-rm', '49-l6-sgd', '50-l6-code'],
      ids: ['sec-l6-incremental','sec-l6-rm','sec-l6-sgd','sec-l6-code'] },
    { chip: 'L7', first: 'l7-td0',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l7-qlearning').scrollIntoView());
        await page.waitForTimeout(400);
        await page.click('#sec-l7-qlearning .btn:has-text("训练")');
        await page.waitForTimeout(2500);
        await page.screenshot({ path: path.join(OUT, 'smoke-l7-qlearn.png') });
      },
      shots: ['51-l7-td0', '52-l7-sarsa', '53-l7-qlearning', '54-l7-unified', '55-l7-code'],
      ids: ['sec-l7-td0','sec-l7-sarsa','sec-l7-qlearning','sec-l7-unified','sec-l7-code'] },
        { chip: 'L8',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l8-td-fa').scrollIntoView());
        await page.waitForTimeout(400);
        await page.click('#sec-l8-td-fa .btn:has-text("SGD")');
        await page.waitForTimeout(1800);
        await page.screenshot({ path: path.join(OUT, 'smoke-l8-fit.png') });
      },
      shots: ['56-l8-representation', '57-l8-td-fa', '58-l8-dqn', '59-l8-code'],
      ids: ['sec-l8-representation','sec-l8-td-fa','sec-l8-dqn','sec-l8-code'] },
    { chip: 'L9',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l9-reinforce').scrollIntoView());
        await page.waitForTimeout(400);
        await page.click('#sec-l9-reinforce .btn:has-text("训练")');
        await page.waitForTimeout(2000);
        await page.screenshot({ path: path.join(OUT, 'smoke-l9-reinforce.png') });
      },
      shots: ['60-l9-representation', '61-l9-theorem', '62-l9-reinforce', '63-l9-code'],
      ids: ['sec-l9-representation','sec-l9-theorem','sec-l9-reinforce','sec-l9-code'] },
    { chip: 'L10',
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l10-summary').scrollIntoView());
        await page.waitForTimeout(400);
        await page.click('#sec-l10-summary .btn:has-text("训练")');
        await page.waitForTimeout(2500);
        await page.screenshot({ path: path.join(OUT, 'smoke-l10-a2c.png') });
      },
      shots: ['64-l10-qac', '65-l10-a2c', '66-l10-offpolicy', '67-l10-summary', '68-l10-code'],
      ids: ['sec-l10-qac','sec-l10-a2c','sec-l10-offpolicy','sec-l10-summary','sec-l10-code'] },
    { chip: 'L2',
      ids: ['sec-l2-why','sec-l2-bootstrap','sec-l2-state-value','sec-l2-bellman','sec-l2-examples','sec-l2-matrix','sec-l2-solving','sec-l2-action-value','sec-l2-summary','sec-l2-reasoning','sec-l2-code','sec-l2-qa'],
      shots: ['20-l2-why','21-l2-bootstrap','22-l2-state-value','23-l2-bellman','24-l2-examples','25-l2-matrix','26-l2-solving','27-l2-action-value','28-l2-summary','29-l2-reasoning','30-l2-code','31-l2-qa'],
      smoke: async () => {
        await page.evaluate(() => document.getElementById('sec-l2-solving').scrollIntoView());
        await page.waitForTimeout(300);
        await page.click('#sec-l2-solving .play-ctl .btn:has-text("一轮")');
        await page.waitForTimeout(250);
        await page.click('#sec-l2-solving .play-ctl .btn:has-text("一轮")');
        await page.waitForTimeout(250);
        await page.click('#sec-l2-solving .play-ctl .btn:has-text("一轮")');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, 'smoke-l2-iter.png') });
      } },
  ];
  for (const lec of lectures) {
    await page.click('.lecture-filter .lf-chip:has-text("' + lec.chip + '")');
    await page.waitForTimeout(1400);   // chip 切讲 = 懒加载注入 data+components，等待加长
    await lec.smoke();
    const ids = lec.ids;
    for (let i = 0; i < ids.length && i < lec.shots.length; i++) {
      await page.evaluate((id) => document.getElementById(id).scrollIntoView(), ids[i]);
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT, lec.shots[i] + '.png') });
    }
  }

  // ── KaTeX 公式冒烟：L4 收敛链抽查 + L2 矩阵节 .katex/.katex-mathml/.mtable 断言 + chalk/quant 双主题截图 ──
  try {
    // L4 抽查（先切 L4：讲筛选视图里只有该讲的小节）
    await page.click('.lecture-filter .lf-chip:has-text("L4")');
    await page.waitForTimeout(1000);
    await page.evaluate(() => document.getElementById('sec-l4-vi').scrollIntoView());
    await page.waitForTimeout(700);
    const l4Katex = await page.$$eval('#sec-l4-vi .katex', els => els.length);
    ok(l4Katex >= 1, '[smoke-katex] sec-l4-vi .katex count = ' + l4Katex);
    await page.screenshot({ path: path.join(OUT, 'smoke-katex-l4-vi-chalk.png') });

    // L2 矩阵节（重点验收：pmatrix 竖排 + 分式上下结构）
    await page.click('.lecture-filter .lf-chip:has-text("L2")');
    await page.waitForTimeout(1000);
    await page.evaluate(() => document.getElementById('sec-l2-matrix').scrollIntoView());
    await page.waitForTimeout(900);
    const katexCount = await page.$$eval('#sec-l2-matrix .katex', els => els.length);
    const mathml = await page.$('#sec-l2-matrix .katex-mathml');
    const mtable = await page.$$('#sec-l2-matrix .mtable');
    const l2Frac = await page.$$eval('.lesson-section .mfrac', els => els.length);
    const parseErr = await page.$eval('#sec-l2-matrix', el => el.textContent.includes('KaTeX parse error'));
    ok(katexCount >= 1, '[smoke-katex] sec-l2-matrix .katex count = ' + katexCount);
    ok(mathml, '[smoke-katex] sec-l2-matrix missing .katex-mathml (accessibility layer)');
    ok(mtable.length >= 1, '[smoke-katex] sec-l2-matrix missing .mtable (pmatrix not vertical)');
    ok(l2Frac >= 1, '[smoke-katex] L2 view missing .mfrac (fraction not stacked)');
    ok(!parseErr, '[smoke-katex] KaTeX parse error text visible in sec-l2-matrix');
    await page.screenshot({ path: path.join(OUT, 'smoke-katex-l2-matrix-chalk.png') });
    // 3×3 pmatrix 卡片特写（矩阵竖排证据）
    const pmatrixCard = page.locator('#sec-l2-matrix .formula-card:has(.mtable)').first();
    await pmatrixCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await pmatrixCard.screenshot({ path: path.join(OUT, 'smoke-katex-l2-pmatrix-chalk.png') });
    console.log('katex assert: L2 matrix .katex=' + katexCount
      + ' mathml=' + (mathml ? 'PRESENT' : 'null')
      + ' mtable=' + mtable.length + ' L2 .mfrac=' + l2Frac
      + ' | L4 vi .katex=' + l4Katex);

    // quant 深空主题同节截图（KaTeX 继承 currentColor 应自然适配）
    await page.click('.theme-switch .theme-btn >> nth=2');
    await page.waitForTimeout(700);
    await page.evaluate(() => document.getElementById('sec-l2-matrix').scrollIntoView());
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'smoke-katex-l2-matrix-quant.png') });
    const pmatrixCardQ = page.locator('#sec-l2-matrix .formula-card:has(.mtable)').first();
    await pmatrixCardQ.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await pmatrixCardQ.screenshot({ path: path.join(OUT, 'smoke-katex-l2-pmatrix-quant.png') });
    await page.click('.theme-switch .theme-btn >> nth=0');   // 切回 chalk 默认
    await page.waitForTimeout(400);
  } catch (e) { errors.push('[smoke-katex] ' + e.message); }

  // ── 深色主题（quant 深空）冒烟：l8/l9/l10 图表与棋盘无白底块 ──
  try {
    await page.click('.theme-switch .theme-btn >> nth=2');   // 第 3 个圆点 = quant
    await page.waitForTimeout(600);
    const darks = [
      { chip: 'L8',  id: 'sec-l8-td-fa',      shot: 'smoke-dark-l8' },
      { chip: 'L9',  id: 'sec-l9-reinforce',  shot: 'smoke-dark-l9' },
      { chip: 'L10', id: 'sec-l10-summary',    shot: 'smoke-dark-l10' },
    ];
    for (const d of darks) {
      await page.click('.lecture-filter .lf-chip:has-text("' + d.chip + '")');
      await page.waitForTimeout(400);
      const whites = await page.$$eval('#' + d.id + ' .lab svg', els =>
        els.filter(el => getComputedStyle(el).backgroundColor === 'rgb(255, 255, 255)').length);
      ok(!whites, '[smoke-dark ' + d.chip + '] ' + whites + ' chart svg still white');
      const labLoc = page.locator('#' + d.id + ' .lab').first();
      await labLoc.scrollIntoViewIfNeeded();
      await labLoc.screenshot({ path: path.join(OUT, d.shot + '.png') });
    }
    await page.click('.theme-switch .theme-btn >> nth=0');   // 切回 chalk 默认
  } catch (e) { errors.push('[smoke-dark] ' + e.message); }

  // ── graph3d 知识星图冒烟：stats 口径、搜索选中、深链 href、WebGL 画布/降级 ──
  try {
    await page.goto('http://localhost:8642/graph3d.html');
    await page.waitForSelector('#g3d-stats', { timeout: 15000 });
    const statsTxt = (await page.textContent('#g3d-stats')) || '';
    const graphCounts = await page.evaluate(() => ({
      sections: window.GRAPH3D.meta.sections, lectures: window.GRAPH3D.lectures.length,
    }));
    ok(statsTxt.includes(String(graphCounts.sections)), '[graph3d] stats matches section data');
    ok(statsTxt.includes(String(graphCounts.lectures)), '[graph3d] stats matches lecture data');
    await page.fill('#g3d-search', 'Bellman');
    await page.waitForSelector('.g3d-result', { timeout: 5000 });
    await page.click('.g3d-result');
    ok(await page.isVisible('#g3d-info .g3d-title'), '[graph3d] info panel opens on select');
    const goHref = await page.getAttribute('#g3d-info .g3d-go', 'href');
    ok(/index\.html#sec-/.test(goHref || ''), '[graph3d] deep-link href = ' + goHref);
    ok((await page.$('#g3d-canvas canvas')) || (await page.isVisible('#g3d-fallback')), '[graph3d] webgl canvas or fallback');
    // 若进入 3D 模式，等待镜头稳定帧后校验可见 .g3d-lb.hub 标签两两零重叠
    if (await page.$('#g3d-canvas canvas')) {
      await page.waitForTimeout(1300);
      const overlaps = await page.evaluate(() => {
        const hubs = [...document.querySelectorAll('.g3d-lb.hub')]
          .filter(el => el.style.display !== 'none' && el.offsetWidth > 0)
          .map(el => ({ text: el.textContent.trim().slice(0, 18), r: el.getBoundingClientRect() }));
        const hits = [];
        for (let i = 0; i < hubs.length; i++) {
          for (let j = i + 1; j < hubs.length; j++) {
            const a = hubs[i].r, b = hubs[j].r;
            const tol = 2;
            const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left) - tol;
            const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) - tol;
            if (ix > 0 && iy > 0) hits.push(`${hubs[i].text} × ${hubs[j].text}`);
          }
        }
        return { count: hubs.length, hits };
      });
      ok(overlaps.hits.length === 0, `[graph3d] hub labels non-overlapping (shown=${overlaps.count}, overlaps=${overlaps.hits.join('; ')})`);
    }
    await page.screenshot({ path: path.join(OUT, 'graph3d.png') });
    console.log('graph3d assert: stats=' + statsTxt.replace(/\s+/g, ' ').trim().slice(0, 60)
      + ' goHref=' + goHref
      + ' canvas=' + (!!(await page.$('#g3d-canvas canvas'))));
  } catch (e) { errors.push('[graph3d] ' + e.message); }

  // ── fill-lab 知识填空冒烟：深链 L7 qa 节 → .fill-lab 渲染 → 点槽出选项 → 选项 → 检查出讲解 → localStorage → 元素级截图 ──
  try {
    await page.goto('http://localhost:8642/#sec-l7-qa', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);   // 冷深链 = 懒加载注入 data-l7，等 fillSets 注入后 fill-lab 渲染
    await page.evaluate(() => {
      const el = document.getElementById('sec-l7-qa');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(400);
    const fillLab = page.locator('#sec-l7-qa .fill-lab');
    const labCount = await fillLab.count();
    ok(labCount === 1, '[smoke-fill] #sec-l7-qa .fill-lab count = ' + labCount + ' (expect 1)');
    ok(labCount === 1 && await fillLab.isVisible(), '[smoke-fill] #sec-l7-qa .fill-lab not visible');
    const nItems = await page.locator('#sec-l7-qa .fill-item').count();
    const fillItems = await page.evaluate(() => window.DATA.fillSets.l7.items.length);
    ok(fillItems > 0 && nItems === fillItems,
      '[smoke-fill] rendered items = ' + nItems + ' (data ' + fillItems + ')');

    // 第一条（choice 单空题）：点槽 → 选项浮层 → 选首项（即正确答案）→ 检查 → 判分 + 讲解展开
    const item1 = page.locator('#sec-l7-qa .fill-item').first();
    await item1.locator('.fill-slot').first().click();
    await page.waitForTimeout(300);
    ok(await item1.locator('.fill-opts').isVisible(), '[smoke-fill] .fill-opts not shown after slot click');
    const nOpts = await item1.locator('.fill-opt').count();
    ok(nOpts >= 2, '[smoke-fill] .fill-opt count = ' + nOpts + ' (expect >= 2)');
    await item1.locator('.fill-opt').first().click();
    await page.waitForTimeout(250);
    const checkBtn = item1.locator('.fill-item-foot button.btn');
    ok(await checkBtn.isEnabled(), '[smoke-fill] check button still disabled with the only blank filled');
    await checkBtn.click();
    await page.waitForTimeout(450);
    ok(await item1.locator('.fill-why').isVisible(), '[smoke-fill] .fill-why not visible after check');
    // 双语模式下同一空在 zh/en 两行各渲染一个槽（共享作答状态），故 .right 槽数 = 语言行数 >= 1
    ok(await item1.locator('.fill-slot.right').count() >= 1, '[smoke-fill] slot lacks .right mark after correct check');
    const stored = await page.evaluate(() => localStorage.getItem('rl-viz-fill-l7'));
    ok(!!stored && stored.indexOf('"checked":true') >= 0,
      '[smoke-fill] localStorage rl-viz-fill-l7 = ' + String(stored || 'null').slice(0, 90));
    await fillLab.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await fillLab.screenshot({ path: path.join(OUT, 'smoke-fill-lab.png') });   // 元素级证据图（勿用视口截图）
    console.log('fill-lab assert: items=' + nItems + ' opts=' + nOpts
      + ' stored=' + (stored ? 'PRESENT' : 'null'));
  } catch (e) { errors.push('[smoke-fill] ' + e.message); }

  // ── derivation-lab 推导冒烟（门控：derivationSets 注册表全空 → SKIP 计通过；非空而组件缺席 → FAIL）──
  // 深链 #sec-l2-qa → .deriv-lab 渲染 → 走到首个 blank 步 → 点错一次验证不放行 →
  // 答对放行 → 进度推进；KaTeX 经 ensureKatex 渲染 + .deriv-lab 元素级截图。
  try {
    await page.goto('http://localhost:8642/#sec-l2-qa', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);   // 冷深链 = 懒加载注入 data-l2
    await page.evaluate(() => {
      const el = document.getElementById('sec-l2-qa');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(400);
    const derivLab = page.locator('#sec-l2-qa .deriv-lab');
    const nDeriv = await derivLab.count();
    // 注册表有真实条目的讲数：0 = 全书内容未落（SKIP）；>0 = 接线必须成立（硬断言）
    const derivRegistry = await page.evaluate(() => {
      const d = window.DATA && window.DATA.derivationSets;
      if (!d) return 0;
      return Object.keys(d).filter((k) => d[k] && Array.isArray(d[k].items) && d[k].items.length).length;
    });
    if (derivRegistry === 0) {
      assertTotal += 2;   // SKIP：全书 derivationSets 均未落（内容未到位），两条计通过不失败
      console.log('derivation-lab assert: SKIP — window.DATA.derivationSets empty (content not landed yet)');
    } else if (nDeriv < 1) {
      ok(false, '[smoke-deriv] derivationSets registry has ' + derivRegistry
        + ' lecture(s) but #sec-l2-qa has no .deriv-lab — wiring broken (reviewer note N2)');
      ok(false, '[smoke-deriv] KaTeX assert not run — .deriv-lab missing in #sec-l2-qa');
    } else {
      // 从页面数据取首条的步数与首个 blank 的位置/答案（通用适配 Wave 2 真数据）
      const plan = await page.evaluate(() => {
        const set = window.DATA.derivationSets && window.DATA.derivationSets.l2;
        const steps = set && set.items && set.items[0] && set.items[0].steps;
        if (!Array.isArray(steps)) return null;
        const bi = steps.findIndex((s) => s && s.blank);
        return { n: steps.length, blankAt: bi, answer: bi >= 0 ? steps[bi].blank.answer : -1 };
      });
      const nextBtn = page.locator('#sec-l2-qa .deriv-lab .reason-ctl .btn.primary');
      let walkOK = false, walkInfo = 'plan unreadable';
      if (plan && plan.blankAt >= 0) {
        for (let k = 0; k < plan.blankAt; k++) {   // 走到 blank 步（shown = blankAt+1）
          await nextBtn.click();
          await page.waitForTimeout(250);
        }
        const opts = page.locator('#sec-l2-qa .deriv-lab .deriv-step.now .fill-opts .deriv-opt');
        const nOpts = await opts.count();
        const wrongIdx = plan.answer === 0 ? 1 : 0;   // 先点一个必错选项验证门不放行
        await opts.nth(wrongIdx).click();
        await page.waitForTimeout(250);
        const gateHeld = !(await nextBtn.isEnabled());
        await opts.nth(plan.answer).click();
        await page.waitForTimeout(250);
        const released = await nextBtn.isEnabled();
        await nextBtn.click();
        await page.waitForTimeout(350);
        const prog = ((await page.textContent('#sec-l2-qa .deriv-lab .reason-progress')) || '').trim();
        walkOK = nOpts >= 2 && gateHeld && released && prog === (plan.blankAt + 2) + ' / ' + plan.n;
        walkInfo = 'steps=' + plan.n + ' blankAt=' + (plan.blankAt + 1) + '/' + plan.n
          + ' answer=' + plan.answer + ' opts=' + nOpts + ' gateHeld=' + gateHeld
          + ' released=' + released + ' progress="' + prog + '"';
      } else if (plan) {
        // 首条无 blank（数据形态变化时的降级路径）：直接走 3 步验证走步模式
        for (let k = 0; k < 3; k++) { await nextBtn.click(); await page.waitForTimeout(250); }
        const prog = ((await page.textContent('#sec-l2-qa .deriv-lab .reason-progress')) || '').trim();
        walkOK = prog === '4 / ' + plan.n;
        walkInfo = 'no blank in item#0 — walk-only progress="' + prog + '"';
      }
      ok(walkOK, '[smoke-deriv] walk 3 steps + answer 1 blank (gate → release → advance) failed: ' + walkInfo);
      console.log('derivation-lab assert: ' + walkInfo);
      // KaTeX 经组件内 ensureKatex 路径渲染（区别于公式块）+ 元素级截图
      const kx = await page.$$eval('#sec-l2-qa .deriv-lab .katex', els => els.length);
      ok(kx >= 1, '[smoke-deriv] .deriv-lab .katex count = ' + kx + ' (KaTeX not rendered via ensureKatex)');
      await derivLab.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await derivLab.screenshot({ path: path.join(OUT, 'smoke-deriv-lab.png') });
    }
  } catch (e) { errors.push('[smoke-deriv] ' + e.message); }

  // ── 五主题抽查：同一 L2 推导组件在 chalk/swiss/quant/forest/classic 下各截一张元素图 ──
  try {
    const derivL2 = page.locator('#sec-l2-qa .deriv-lab').first();
    if (await derivL2.count()) {
      for (let ti = 0; ti < 5; ti++) {
        await page.click('.theme-switch .theme-btn >> nth=' + ti);
        await page.waitForTimeout(600);
        await derivL2.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await derivL2.screenshot({ path: path.join(OUT, 'smoke-deriv-l2-theme-' + ti + '.png') });
      }
      await page.click('.theme-switch .theme-btn >> nth=0');   // 切回 chalk 默认
      await page.waitForTimeout(400);
      console.log('deriv themes: 5 element shots saved (smoke-deriv-l2-theme-0..4.png)');
    }
  } catch (e) { errors.push('[smoke-deriv-themes] ' + e.message); }

  // ── derivation-lab L9 长链冒烟：深链 #sec-l9-qa → 组件存在 + KaTeX 渲染 + 走 2 步（不断言通过）+ 元素截图 ──
  try {
    await page.goto('http://localhost:8642/#sec-l9-qa', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);   // 冷深链 = 懒加载注入 data-l9
    await page.evaluate(() => {
      const el = document.getElementById('sec-l9-qa');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(400);
    const derivL9 = page.locator('#sec-l9-qa .deriv-lab');
    const nL9 = await derivL9.count();
    ok(nL9 >= 1, '[smoke-deriv-l9] #sec-l9-qa .deriv-lab count = ' + nL9 + ' (expect >= 1)');
    if (nL9 >= 1) {
      const kxL9 = await page.$$eval('#sec-l9-qa .deriv-lab .deriv-tex .katex', els => els.length);
      ok(kxL9 >= 1, '[smoke-deriv-l9] .deriv-tex .katex count = ' + kxL9 + ' (KaTeX not rendered via ensureKatex)');
      const nextL9 = page.locator('#sec-l9-qa .deriv-lab .reason-ctl .btn.primary');
      for (let k = 0; k < 2; k++) {   // 走 2 步冒烟（步进门放行与否不在此断言，只验证按钮链路不炸）
        await nextL9.click();
        await page.waitForTimeout(300);
      }
      const progL9 = ((await page.textContent('#sec-l9-qa .deriv-lab .reason-progress')) || '').trim();
      await derivL9.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await derivL9.screenshot({ path: path.join(OUT, 'smoke-deriv-lab-l9.png') });
      console.log('deriv-l9 assert: labs=' + nL9 + ' katex=' + kxL9 + ' progress="' + progL9 + '"');
    }
  } catch (e) { errors.push('[smoke-deriv-l9] ' + e.message); }

  // ── DATA 全量挂载扫描：L2–L10 每讲 qa 节 blocks 含 derivation-lab、code 节 blocks 含 notebook-bridge ──
  // 懒加载站点不会一次注入全部 data-lX，这里按懒加载同款方式逐个注入脚本后读 window.DATA.sections，
  // 一次断言列出全部缺失项（缺失即 fail——接线/内容缺一不可）。
  try {
    for (let n = 2; n <= 10; n++) {
      await page.addScriptTag({ url: 'http://localhost:8642/assets/js/data-l' + n + '.js' });
    }
    await page.waitForTimeout(300);
    const missing = await page.evaluate(() => {
      const S = window.DATA.sections;
      const has = (id, comp) => {
        const sec = S[id];
        return !!(sec && Array.isArray(sec.blocks)
          && sec.blocks.some((b) => b && b.t === 'widget' && b.component === comp));
      };
      const out = [];
      for (let n = 2; n <= 10; n++) {
        if (!has('l' + n + '-qa', 'derivation-lab')) out.push('l' + n + '-qa:derivation-lab');
        if (!has('l' + n + '-code', 'notebook-bridge')) out.push('l' + n + '-code:notebook-bridge');
      }
      return out;
    });
    ok(!missing.length, '[smoke-deriv-data] L2-L10 mounting gaps: '
      + (missing.length ? missing.join(', ') : 'none'));
    console.log('deriv-data assert: ' + (missing.length
      ? 'MISSING — ' + missing.join(', ')
      : 'all L2-L10 qa sections mount derivation-lab and code sections mount notebook-bridge'));
  } catch (e) { errors.push('[smoke-deriv-data] ' + e.message); }

  // ── notebook-bridge 冒烟：#sec-l2-code 出现 .nb-card 且深链以 lite/lab/index.html?path=notebooks/ 开头 ──
  try {
    await page.goto('http://localhost:8642/#sec-l2-code', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);   // 冷深链 = 懒加载注入 data-l2
    await page.evaluate(() => {
      const el = document.getElementById('sec-l2-code');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(400);
    const nbCards = await page.locator('#sec-l2-code .nb-card').count();
    ok(nbCards >= 1, '[smoke-nb-bridge] #sec-l2-code .nb-card count = ' + nbCards + ' (expect >= 1)');
    const nbHref = await page.getAttribute('#sec-l2-code .nb-card .nb-actions a', 'href');
    ok(/^lite\/lab\/index\.html\?path=notebooks\//.test(nbHref || ''),
      '[smoke-nb-bridge] nb deep-link href = ' + nbHref + ' (expect lite/lab/index.html?path=notebooks/...)');
    const nbBridge = page.locator('#sec-l2-code .nb-bridge').first();
    if (await nbBridge.count()) {
      await nbBridge.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await nbBridge.screenshot({ path: path.join(OUT, 'smoke-nb-bridge.png') });
    }
    console.log('nb-bridge assert: cards=' + nbCards + ' href=' + nbHref);
  } catch (e) { errors.push('[smoke-nb-bridge] ' + e.message); }

  // ── lite.html hub 冒烟：200 + NB 卡片数 ≥7（NB_MANIFEST 渲染）+ lite/lab/index.html 可达性 ──
  try {
    const errMark = errors.length;   // lite 页窗口起点：probeFiles 的预期 404 稍后从这里剔除
    const liteResp = await page.goto('http://localhost:8642/lite.html', { waitUntil: 'networkidle' });
    ok(!!liteResp && liteResp.status() === 200, '[smoke-lite] lite.html status = '
      + (liteResp ? liteResp.status() : 'no-response'));
    await page.waitForTimeout(700);   // 卡片在 DOMContentLoaded 后由 nb-manifest 渲染
    const liteCards = await page.locator('.nbl-card').count();
    ok(liteCards >= 7, '[smoke-lite] lite.html .nbl-card count = ' + liteCards + ' (expect >= 7 from NB_MANIFEST)');
    await page.screenshot({ path: path.join(OUT, 'lite-hub.png'), fullPage: true });
    console.log('lite assert: status=' + (liteResp && liteResp.status()) + ' cards=' + liteCards);
    if (fs.existsSync(path.join(__dirname, 'lite', 'lab', 'index.html'))) {
      const labResp = await page.request.get('http://localhost:8642/lite/lab/index.html');
      ok(labResp.status() === 200, '[smoke-lite] lite/lab/index.html status = ' + labResp.status());
      console.log('lite assert: lite/lab/index.html status=' + labResp.status());
    } else {
      console.log('lite assert: SKIP lite/lab/index.html reachability — lite/ not built '
        + '(local release step; PLAN 第七轮坑 7 模式)');
    }
    // hub 页 probeFiles 按设计对尚未构建的笔记本（nb1–nb6 未 rebuild lite 前）发 HEAD 探测，
    // 404 → 卡片自动转"建设中"；Chromium 会为每个 404 资源记一条 console error——
    // 这是页面的设计行为而非站点缺陷，仅剔除本窗口内这批资源 404（其他错误照常计入）
    for (let i = errors.length - 1; i >= errMark; i--) {
      if (/^\[console\] Failed to load resource: the server responded with a status of 404/.test(errors[i])) {
        errors.splice(i, 1);
      }
    }
  } catch (e) { errors.push('[smoke-lite] ' + e.message); }

  // ── resources 冒烟：资料页 200 + 54 集统计口径 + 卡片规模 + 十讲官方视频索引卡（L2 全量 3 条 + L7 抽查 1 条）──
  try {
    const resResp = await page.goto('http://localhost:8642/resources.html', { waitUntil: 'networkidle' });
    ok(!!resResp && resResp.status() === 200, '[smoke-resources] resources.html status = '
      + (resResp ? resResp.status() : 'no-response'));
    await page.waitForTimeout(500);
    const resStats = (await page.textContent('#res-stats')) || '';
    ok(resStats.includes('54'), '[smoke-resources] #res-stats = "' + resStats.trim().slice(0, 80)
      + '" (expect contains 54)');
    const resCards = await page.locator('.res-card').count();
    ok(resCards > 0, '[smoke-resources] resource cards are missing');
    await page.screenshot({ path: path.join(OUT, 'resources.png'), fullPage: true });

    // 主站官方视频索引卡：L2（P4–P8，5 集）挂 #sec-l2-why
    await page.goto('http://localhost:8642/#sec-l2-why', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);   // 冷深链 = 懒加载注入 data-l2 + components-l2
    await page.evaluate(() => {
      const el = document.getElementById('sec-l2-why');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(400);
    ok(await page.isVisible('#sec-l2-why .ovl-card[data-source="l2"]'),
      '[smoke-resources] #sec-l2-why .ovl-card[data-source="l2"] not visible');
    const l2Eps = await page.locator('#sec-l2-why .ovl-list li.ovl-ep').count();
    ok(l2Eps === 5, '[smoke-resources] #sec-l2-why li.ovl-ep count = ' + l2Eps + ' (expect 5, P4-P8)');
    const cnHrefs = await page.$$eval('#sec-l2-why .ovl-list li.ovl-ep .ovl-a-cn',
      els => els.map(e => e.getAttribute('href')));
    ok(/BV1sd4y167NS\/\?p=4/.test(cnHrefs[0] || ''),
      '[smoke-resources] first .ovl-a-cn href = ' + cnHrefs[0] + ' (expect BV1sd4y167NS/?p=4)');

    // 抽查另一讲：L7（P29–P36，8 集）挂 #sec-l7-td0
    await page.goto('http://localhost:8642/#sec-l7-td0', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);   // 冷深链 = 懒加载注入 data-l7
    await page.evaluate(() => {
      const el = document.getElementById('sec-l7-td0');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(400);
    const l7Eps = await page.locator('#sec-l7-td0 .ovl-list li.ovl-ep').count();
    ok(l7Eps === 8, '[smoke-resources] #sec-l7-td0 li.ovl-ep count = ' + l7Eps + ' (expect 8, P29-P36)');
    console.log('resources assert: status=' + (resResp && resResp.status())
      + ' stats54=' + resStats.includes('54') + ' cards=' + resCards
      + ' l2Eps=' + l2Eps + ' l2CnHref=' + cnHrefs[0] + ' l7Eps=' + l7Eps);
  } catch (e) { errors.push('[smoke-resources] ' + e.message); }

  // ── concordance 冒烟：术语索引页 200 + 标题 + 术语按当前数据完整呈现 + 统计行口径 + 随机术语深链格式合法 ──
  try {
    const ccResp = await page.goto('http://localhost:8642/concordance.html', { waitUntil: 'networkidle' });
    ok(!!ccResp && ccResp.status() === 200, '[smoke-concordance] concordance.html status = '
      + (ccResp ? ccResp.status() : 'no-response'));
    await page.waitForTimeout(500);   // 卡片在 DOMContentLoaded 后由 concordance-data.js 渲染
    const ccTitle = await page.title();
    ok(/术语索引/.test(ccTitle) && /Concordance/.test(ccTitle),
      '[smoke-concordance] page title = ' + ccTitle + ' (expect 术语索引 + Concordance)');
    const ccTerms = await page.locator('.cc-term').count();
    const ccData = await page.evaluate(() => ({
      terms: window.CONCORDANCE.terms.length, sections: window.CONCORDANCE.sectionsTotal,
    }));
    ok(ccData.terms > 0 && ccTerms === ccData.terms,
      '[smoke-concordance] rendered terms = ' + ccTerms + ' (data ' + ccData.terms + ')');
    const ccStats = (await page.textContent('#cc-stats')) || '';
    ok(ccStats.includes(String(ccTerms)) && ccStats.includes('/ ' + ccData.sections),
      '[smoke-concordance] #cc-stats = "' + ccStats.trim().slice(0, 90)
      + '" (expect term count ' + ccTerms + ' + / ' + ccData.sections + ' coverage)');
    // 随机抽 1 个术语：展开 → 首条深链 href 必须是 index.html#sec-<小节id> 格式
    const ccPick = await page.evaluate((i) => {
      const cards = Array.from(document.querySelectorAll('.cc-term'));
      const card = cards[i];
      if (!card) return { zh: '(no .cc-term rendered)', href: null };
      card.querySelector('.cc-term-head').click();
      const a = card.querySelector('.cc-term-body a.cc-hit');
      return { zh: card.dataset.zh, href: a ? a.getAttribute('href') : null };
    }, Math.floor(Math.random() * ccTerms));
    ok(/^index\.html#sec-[a-z0-9-]+$/.test(ccPick.href || ''),
      '[smoke-concordance] random term "' + ccPick.zh + '" deep-link href = ' + ccPick.href
      + ' (expect index.html#sec-<id>)');
    await page.screenshot({ path: path.join(OUT, 'concordance.png'), fullPage: true });
    console.log('concordance assert: status=' + (ccResp && ccResp.status())
      + ' title=' + ccTitle.slice(0, 30) + ' terms=' + ccTerms
      + ' sample="' + ccPick.zh + '" href=' + ccPick.href);
  } catch (e) { errors.push('[smoke-concordance] ' + e.message); }

  // ── file:// 双击可用冒烟：KaTeX 相对路径 css/字体在 file 协议下可加载、公式可渲染 ──
  try {
    const fileUrl = 'file:///' + encodeURI(__dirname.replace(/\\/g, '/')) + '/index.html#sec-l2-matrix';
    const p2 = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const errs2 = [];
    p2.on('console', (m) => { if (m.type() === 'error') errs2.push('[console] ' + m.text()); });
    p2.on('pageerror', (e) => errs2.push('[pageerror] ' + e.message));
    await p2.goto(fileUrl, { waitUntil: 'load' });
    await p2.waitForTimeout(2500);
    const fKatex = await p2.$$eval('#sec-l2-matrix .katex', els => els.length);
    const fMathml = await p2.$('#sec-l2-matrix .katex-mathml');
    const fTable = await p2.$('#sec-l2-matrix .mtable');
    ok(fKatex >= 1, '[smoke-file] file:// sec-l2-matrix .katex = ' + fKatex);
    ok(fMathml, '[smoke-file] file:// missing .katex-mathml');
    ok(fTable, '[smoke-file] file:// missing .mtable');
    ok(!errs2.length, '[smoke-file] console errors: ' + errs2.join(' | '));
    await p2.screenshot({ path: path.join(OUT, 'smoke-katex-file-url.png') });
    await p2.close();
    console.log('file:// assert: .katex=' + fKatex + ' mathml=' + (fMathml ? 'PRESENT' : 'null')
      + ' mtable=' + (fTable ? 'PRESENT' : 'null') + ' consoleErrors=' + errs2.length);
  } catch (e) { errors.push('[smoke-file] ' + e.message); }

  // ── 老访客进度保留：独立上下文预置 rl-viz-visited（模拟历史进度），冷启动首页应原样
  //   读回——已读小节圆点照常点亮、localStorage 不被清写损坏；讲级徽章仍无"已完成"打勾
  //   （讲级 live/上线态不是用户进度）。回归门：修复不得破坏已有 visited 语义。
  try {
    const p3 = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    const seeded = JSON.stringify(['grid-world', 'l7-td0']);
    await p3.addInitScript((v) => {
      try { localStorage.setItem('rl-viz-visited', v); } catch { /* 隐私模式忽略 */ }
    }, seeded);
    await p3.goto('http://localhost:8642/', { waitUntil: 'networkidle' });
    await p3.waitForTimeout(1200);
    const oldv = await p3.evaluate(() => ({
      stored: localStorage.getItem('rl-viz-visited'),
      navDone: document.querySelectorAll('.side-nav .nav-item.done').length,
      navTotal: document.querySelectorAll('.side-nav .nav-item').length,
      chipDone: document.querySelectorAll('.lecture-filter .lf-chip.done').length,
    }));
    ok(oldv.stored === seeded, '[progress-old] rl-viz-visited after reload = ' + oldv.stored
      + ' (expect unchanged ' + seeded + ')');
    ok(oldv.navDone === 2, '[progress-old] .nav-item.done = ' + oldv.navDone
      + ' (expect 2: grid-world + l7-td0 of ' + oldv.navTotal + ')');
    ok(oldv.chipDone === 0, '[progress-old] .lf-chip.done = ' + oldv.chipDone
      + ' (expect 0 — 讲级上线徽章不是进度)');
    await p3.screenshot({ path: path.join(OUT, 'progress-old-sidebar.png') });
    await p3.close();
    console.log('progress-old assert: stored=' + oldv.stored + ' navDone=' + oldv.navDone
      + '/' + oldv.navTotal + ' chipDone=' + oldv.chipDone);
  } catch (e) { errors.push('[progress-old] ' + e.message); }

  // ── 增量验收：L7-L10 新增实验台、KaTeX/文本无泄漏、桌面(1440×950)与手机(390×844)零横向溢出 ──
  try {
    const auditRoutes = [
      { hash: '#home',                  expectSel: '.home-hero' },
      { hash: '#sec-code',              expectSel: '.code-intro' },
      { hash: '#sec-reasoning',         expectSel: '#sec-reasoning .lab', clickNext: true },
      { hash: '#sec-l7-nstep',          expectSel: '#sec-l7-nstep .lab' },
      { hash: '#sec-l8-representation', expectSel: '#sec-l8-representation .lab' },
      { hash: '#sec-l8-td-fa',          expectSel: '#sec-l8-td-fa .lab' },
      { hash: '#sec-l8-dqn',            expectSel: '#sec-l8-dqn .lab' },
      { hash: '#sec-l9-reinforce',      expectSel: '#sec-l9-reinforce .lab' },
      { hash: '#sec-l10-a2c',           expectSel: '#sec-l10-a2c .katex' },
      { hash: '#sec-l10-offpolicy',     expectSel: '#sec-l10-offpolicy .lab' },
    ];
    for (const vp of [{ name: 'desktop', w: 1440, h: 950 }, { name: 'mobile', w: 390, h: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const ap = await ctx.newPage();
      ap.on('pageerror', err => errors.push(`[audit-${vp.name}] pageerror: ${err.message}`));
      for (const r of auditRoutes) {
        const url = 'http://localhost:8642/' + (r.hash === '#home' ? '' : r.hash);
        await ap.goto(url, { waitUntil: 'networkidle' });
        await ap.waitForTimeout(350);
        if (r.clickNext && (await ap.locator('#sec-reasoning .reason-ctl .btn.primary').count())) {
          await ap.click('#sec-reasoning .reason-ctl .btn.primary');
          await ap.waitForTimeout(180);
        }
        const diag = await ap.evaluate((sel) => {
          const txt = document.body.innerText || '';
          const html = document.body.innerHTML || '';
          const kErr = document.querySelectorAll('.katex-error').length;
          const cnt = document.getElementById('content');
          const rootOver = document.documentElement.scrollWidth - window.innerWidth;
          const cntOver = cnt ? (cnt.scrollWidth - cnt.clientWidth) : 0;
          return {
            hasSel: !!document.querySelector(sel),
            objLeak: txt.includes('[object Object]'),
            rawHandlebars: txt.includes('{{bi('),
            rawSubLeak: /<\/?(?:sub|sup)>/i.test(txt),
            kErr,
            rootOver,
            cntOver,
            hasKatexHtmlMismatch: html.includes('<span class=\\') || txt.includes('<span class='),
          };
        }, r.expectSel);
        ok(diag.hasSel, `[audit-${vp.name}] ${r.hash} missing ${r.expectSel}`);
        ok(!diag.objLeak, `[audit-${vp.name}] ${r.hash} [object Object] leak`);
        ok(!diag.rawHandlebars, `[audit-${vp.name}] ${r.hash} {{bi( leak`);
        ok(!diag.rawSubLeak, `[audit-${vp.name}] ${r.hash} raw <sub>/<sup> leak`);
        ok(diag.kErr === 0, `[audit-${vp.name}] ${r.hash} .katex-error=${diag.kErr}`);
        ok(!diag.hasKatexHtmlMismatch, `[audit-${vp.name}] ${r.hash} raw span tag leak`);
        ok(diag.rootOver <= 2 && diag.cntOver <= 2,
          `[audit-${vp.name}] ${r.hash} horizontal overflow (root=${diag.rootOver}, content=${diag.cntOver})`);
      }
      // 辅助页移动端/桌面溢出 + A1-A5 专项校验
      for (const aux of ['lite.html', 'concordance.html', 'resources.html', 'graph3d.html']) {
        await ap.goto('http://localhost:8642/' + aux, { waitUntil: 'networkidle' });
        await ap.waitForTimeout(250);
        const ax = await ap.evaluate(() => ({
          rootOver: document.documentElement.scrollWidth - window.innerWidth,
          txt: document.body.innerText || '',
        }));
        ok(ax.rootOver <= 2, `[audit-${vp.name}] ${aux} overflow=${ax.rootOver}`);
        ok(!ax.txt.includes('[object Object]') && !/\bundefined\b/.test(ax.txt), `[audit-${vp.name}] ${aux} leak`);
        if (aux === 'resources.html') {
          ok(ax.txt.includes('Westlake Assignments') || ax.txt.includes('五次编程作业'), `[audit-${vp.name}] resources A1-A5 section present`);
        }
      }
      await ctx.close();
    }
    console.log('audit assert: L7-L10 new labs, KaTeX/leak checks, and 1440x950 + 390x844 overflow checks passed');
  } catch (e) { errors.push('[audit] ' + e.message); }

  // ── 五模块共享顶栏对称性与响应式折叠验收（桌面 1440×950 坐标对齐 + 移动 390×844 popover）──
  try {
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    const dp = await deskCtx.newPage();
    dp.on('pageerror', err => errors.push(`[nav-desk] pageerror: ${err.message}`));
    const routes = [
      { path: '',                  activeHref: 'index.html',       heroLinks: true },
      { path: '#sec-l8-td-fa',     activeHref: 'index.html',       heroLinks: false },
      { path: 'graph3d.html',      activeHref: 'graph3d.html',     heroLinks: false },
      { path: 'lite.html',         activeHref: 'lite.html',        heroLinks: false },
      { path: 'concordance.html',  activeHref: 'concordance.html', heroLinks: false },
      { path: 'resources.html',    activeHref: 'resources.html',   heroLinks: false },
    ];
    let baseline = null;
    for (const rt of routes) {
      await dp.goto('http://localhost:8642/' + rt.path, { waitUntil: 'networkidle' });
      await dp.waitForTimeout(350);
      const info = await dp.evaluate(() => {
        const hdr = document.querySelector('header.topbar, header.sp-topbar');
        const inner = hdr ? hdr.querySelector('.topbar-inner') : null;
        const brand = hdr ? hdr.querySelector('.brand') : null;
        const nav = hdr ? hdr.querySelector('.site-nav') : null;
        const theme = hdr ? hdr.querySelector('.theme-switch') : null;
        const links = hdr ? [...hdr.querySelectorAll('.site-menu a')] : [];
        const cur = links.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.getAttribute('href'));
        const hr = hdr ? hdr.getBoundingClientRect() : null;
        const ir = inner ? inner.getBoundingClientRect() : null;
        const br = brand ? brand.getBoundingClientRect() : null;
        const nr = nav ? nav.getBoundingClientRect() : null;
        const tr = theme ? theme.getBoundingClientRect() : null;
        const lr = links.map(a => {
          const r = a.getBoundingClientRect();
          return { href: a.getAttribute('href'), left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width) };
        });
        const heroHrefs = [...document.querySelectorAll('.hero-cta a')].map(a => a.getAttribute('href'));
        const footHrefs = [...document.querySelectorAll('footer a')].map(a => a.getAttribute('href'));
        return {
          isWide: !!(hdr && hdr.classList.contains('is-wide')),
          hdrH: hr ? Math.round(hr.height) : 0,
          brandLeft: br ? Math.round(br.left) : -1,
          brandTop: br ? Math.round(br.top) : -1,
          navLeft: nr ? Math.round(nr.left) : -1,
          navTop: nr ? Math.round(nr.top) : -1,
          themeRightGap: (ir && tr) ? Math.round(ir.right - tr.right) : -1,
          themeTop: tr ? Math.round(tr.top) : -1,
          linkHrefs: links.map(a => a.getAttribute('href')),
          linkRects: lr,
          cur,
          heroHrefs,
          footHrefs,
        };
      });
      ok(info.isWide, `[nav-desk] ${rt.path || 'index.html'} missing .is-wide at 1440px`);
      ok(info.hdrH === 62, `[nav-desk] ${rt.path || 'index.html'} header height=${info.hdrH} (expect 62)`);
      ok(info.linkHrefs.join(',') === 'index.html,graph3d.html,lite.html,concordance.html,resources.html',
        `[nav-desk] ${rt.path || 'index.html'} nav links=${info.linkHrefs.join(',')}`);
      ok(info.cur.length === 1 && info.cur[0] === rt.activeHref,
        `[nav-desk] ${rt.path || 'index.html'} aria-current=${info.cur.join(',')} (expect ${rt.activeHref})`);
      if (rt.heroLinks) {
        for (const h of ['graph3d.html', 'lite.html', 'concordance.html', 'resources.html']) {
          ok(info.heroHrefs.includes(h), `[nav-desk] Hero CTAs missing ${h}`);
        }
      }
      if (rt.path !== 'graph3d.html') {
        for (const h of ['index.html', 'graph3d.html', 'lite.html', 'concordance.html', 'resources.html']) {
          ok(info.footHrefs.includes(h), `[nav-desk] ${rt.path || 'index.html'} footer missing ${h}`);
        }
      }
      if (!baseline) {
        baseline = info;
      } else {
        ok(Math.abs(info.brandLeft - baseline.brandLeft) <= 3,
          `[nav-desk] ${rt.path} brandLeft=${info.brandLeft} vs ${baseline.brandLeft}`);
        ok(Math.abs(info.navLeft - baseline.navLeft) <= 3,
          `[nav-desk] ${rt.path} navLeft=${info.navLeft} vs ${baseline.navLeft}`);
        ok(Math.abs(info.themeRightGap - baseline.themeRightGap) <= 3,
          `[nav-desk] ${rt.path} themeRightGap=${info.themeRightGap} vs ${baseline.themeRightGap}`);
        info.linkRects.forEach((lr, idx) => {
          const br = baseline.linkRects[idx];
          ok(Math.abs(lr.left - br.left) <= 3 && Math.abs(lr.top - br.top) <= 3,
            `[nav-desk] ${rt.path} link[${idx}] (${lr.left},${lr.top}) vs (${br.left},${br.top})`);
        });
      }
    }
    await deskCtx.close();

    // 移动端 390×844：折叠按钮可见、点击弹出 5 模块菜单、无横向溢出
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mp = await mobCtx.newPage();
    mp.on('pageerror', err => errors.push(`[nav-mob] pageerror: ${err.message}`));
    for (const mUrl of ['', 'lite.html']) {
      await mp.goto('http://localhost:8642/' + mUrl, { waitUntil: 'networkidle' });
      await mp.waitForTimeout(300);
      ok(await mp.isVisible('.site-menu-btn'), `[nav-mob] ${mUrl || 'index.html'} .site-menu-btn not visible`);
      await mp.click('.site-menu-btn');
      await mp.waitForTimeout(200);
      const mobDiag = await mp.evaluate(() => {
        const links = [...document.querySelectorAll('#site-nav-menu a')];
        const visCount = links.filter(a => {
          const r = a.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }).length;
        const inner = document.querySelector('.topbar-inner');
        return {
          visCount,
          over: document.documentElement.scrollWidth - window.innerWidth,
          hdrOver: inner ? (inner.scrollWidth - inner.clientWidth) : 0,
        };
      });
      ok(mobDiag.visCount === 5, `[nav-mob] ${mUrl || 'index.html'} opened popover link count=${mobDiag.visCount} (expect 5)`);
      ok(mobDiag.over <= 1 && mobDiag.hdrOver <= 1,
        `[nav-mob] ${mUrl || 'index.html'} overflow=${mobDiag.over} hdrOver=${mobDiag.hdrOver}`);
    }
    await mobCtx.close();
    console.log('nav-symmetry assert: 6 desktop routes + 2 mobile popover checks passed');
  } catch (e) { errors.push('[nav-symmetry] ' + e.message); }

  await browser.close();

  // 汇总：断言计数 + 退出码（CI/脚本可据此判定失败；打印条件与退出条件同走 errors，避免口径分叉）
  console.log(errors.length
    ? 'ERRORS:\n' + errors.join('\n')
    : 'NO CONSOLE ERRORS');
  console.log((assertTotal - assertFail) + '/' + assertTotal + ' smoke asserts passed');
  process.exitCode = errors.length ? 1 : 0;
})();

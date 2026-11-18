// 数据完整性校验：导航与组件引用、题目答案及 KaTeX 严格渲染。内容数量仅作读数。
// 加载方式与 check_templates.js 相同：stub window → eval 核心与各讲 data/components。
const fs = require('fs');
const path = require('path');
const katex = require('katex');


let fail = 0;
const failMsg = (msg) => { fail++; console.log('FAIL  ' + msg); };

// ── stub：data.js 在 stub 上逐步完善，data-lX.js 依赖 D.sections / D.otherLectures ──
globalThis.window = { DATA: { sections: {}, navGroups: [], otherLectures: [] } };
globalThis.navigator = { userAgent: 'node' };
eval(fs.readFileSync('assets/vendor/vue.global.prod.js', 'utf8'));
globalThis.Vue = (typeof Vue !== 'undefined') ? Vue : globalThis.Vue;
if (!globalThis.Vue) { console.log('FAIL  Vue failed to load'); process.exit(1); }

eval(fs.readFileSync(path.join('assets', 'js', 'course-config.js'), 'utf8'));
eval(fs.readFileSync(path.join('assets', 'js', 'data.js'), 'utf8'));
for (const f of fs.readdirSync(path.join('assets', 'js')).filter(f => /^data-l\d+\.js$/.test(f)).sort()) {
  eval(fs.readFileSync(path.join('assets', 'js', f), 'utf8'));
}
eval(fs.readFileSync(path.join('assets', 'js', 'components.js'), 'utf8'));
for (const f of fs.readdirSync(path.join('assets', 'js')).filter(f => /^components-l\d+\.js$/.test(f)).sort()) {
  eval(fs.readFileSync(path.join('assets', 'js', f), 'utf8'));
}

// ── 1. 小节数 ──
const D = window.DATA;
const sectionIds = Object.keys(D.sections);
const navIds = D.navGroups.flatMap(g => g.items).map(it => it.id);
if (!sectionIds.length) failMsg("course sections are empty");
const missing = navIds.filter(id => !D.sections[id]);
const orphans = sectionIds.filter(id => !navIds.includes(id));
if (missing.length) failMsg('sections referenced by nav but missing: ' + missing.join(', '));
if (orphans.length) failMsg('sections not referenced by nav: ' + orphans.join(', '));

// ── 2. 组件注册表 ──
const comps = window.COMPONENTS || {};
const compCount = Object.keys(comps).length;

// widget 引用合法性：每个 widget 块的 component 必须已注册
const badWidgets = [];
for (const id of sectionIds) {
  for (const b of D.sections[id].blocks || []) {
    if (b && b.t === 'widget' && !comps[b.component]) badWidgets.push(id + ':' + b.component);
  }
}
if (badWidgets.length) failMsg('widget blocks referencing unregistered components: ' + badWidgets.join(', '));

// ── 3. 公式块 katex 严格渲染（throwOnError，零失败） ──
// 带 tex 整式和 html 内嵌 data-tex 片段都实际渲染。
const decodeHtml = (s) => String(s)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, '&');
let formulas = 0, rendered = 0;
const texErrors = [];
const renderOne = (id, label, tex) => {
  try {
    katex.renderToString(tex, { displayMode: true, throwOnError: true, trust: true, strict: 'ignore' });
    rendered++;
  } catch (e) {
    texErrors.push(`  ${id} ${label} → ${e.message.slice(0, 160)}`);
  }
};
for (const id of sectionIds) {
  for (const [bi, b] of (D.sections[id].blocks || []).entries()) {
    if (!b || b.t !== 'formula') continue;
    formulas++;
    const label = `block#${bi} ${b.lbl || ''}`;
    if (b.tex) renderOne(id, label, b.tex);
    for (const m of (b.html ? b.html.matchAll(/data-tex="([^"]*)"/g) : [])) {
      renderOne(id, label + ' [inline]', decodeHtml(m[1]));
    }
  }
}
// texErrors 门禁统一放在第 5 段 derivation 渲染之后（见下）：公式块与推导的 KaTeX
// 失败都计入同一份 texErrors，任何一处失败都必须让进程 exit 1，不留在原地判导致假绿。

// ── 4. 知识填空题库 fillSets（只校验存在的讲；fillSets / 某讲缺失 → 跳过不报错） ──
// 契约：kind ∈ choice|number|code；stem.zh/en 的 [[n]] 从 1 连续且数量===blanks.length；
// code 型必有 code.zh/en；每空 choices 型 answer 下标在界内且至少两项 / number 型 answer 为数且
// tol>0；why.zh/en 非空。
const FILL_KINDS = ['choice', 'number', 'code'];
const fillBanks = (typeof D.fillSets === 'object' && D.fillSets) || {};
let fillChecked = 0;
for (const src of Object.keys(fillBanks).sort()) {
  const bank = fillBanks[src];
  const bad = (m) => failMsg(`fillSets[${src}] ${m}`);
  fillChecked++;
  if (!bank || typeof bank !== 'object') { bad('bank 不是对象'); continue; }
  if (!bank.title || !bank.title.zh || !bank.title.en) bad('title.zh / title.en 非空');
  const items = Array.isArray(bank.items) ? bank.items : [];
  if (!items.length) { bad('items 为空'); continue; }
  items.forEach((it, ii) => {
    const where = `item#${ii}`;
    if (!it || typeof it !== 'object') { bad(where + ' 不是对象'); return; }
    if (!FILL_KINDS.includes(it.kind)) { bad(`${where} kind='${it.kind}' 不在 choice/number/code 三值内`); return; }
    if (!it.tag || !it.tag.zh || !it.tag.en) bad(where + ' tag.zh / tag.en 非空');
    const blanks = Array.isArray(it.blanks) ? it.blanks : [];
    if (!blanks.length) { bad(where + ' blanks 为空'); return; }
    // stem 双语的 [[n]]：编号从 1 连续且数量 === blanks.length
    for (const lg of ['zh', 'en']) {
      const nums = (String((it.stem && it.stem[lg]) || '').match(/\[\[(\d+)\]\]/g) || [])
        .map((s) => parseInt(s.slice(2, -2), 10));
      const want = blanks.map((_, k) => k + 1);
      if (nums.join(',') !== want.join(',')) {
        bad(`${where} stem.${lg} 空号 [${nums.join(',')}] 应为从 1 连续的 ${blanks.length} 个 [${want.join(',')}]`);
      }
    }
    // code 型必有 code 字段；其引用的空号须在界内（渲染按空号取 blanks[n-1]）
    if (it.kind === 'code') {
      if (!it.code || !it.code.zh || !it.code.en) {
        bad(where + " kind='code' 缺 code.zh / code.en 字段");
      } else {
        for (const lg of ['zh', 'en']) {
          const nums = (String(it.code[lg]).match(/\[\[(\d+)\]\]/g) || [])
            .map((s) => parseInt(s.slice(2, -2), 10));
          const out = nums.filter((n) => n < 1 || n > blanks.length);
          if (out.length) bad(`${where} code.${lg} 引用了界外空号 ${out.join(',')}`);
        }
      }
    }
    // 逐空：choices 型 / number 型 + why 双语非空
    blanks.forEach((bl, ki) => {
      const wb = `${where} 空${ki + 1}`;
      if (!bl || typeof bl !== 'object') { bad(wb + ' 不是对象'); return; }
      const isChoices = bl.choices && (Array.isArray(bl.choices) || Array.isArray(bl.choices.zh));
      if (isChoices) {
        const lists = Array.isArray(bl.choices) ? [bl.choices]
          : [bl.choices.zh, bl.choices.en].filter(Array.isArray);
        lists.forEach((lst) => {
          if (lst.length < 2) bad(wb + ` choices 需至少两项（现在 ${lst.length}）`);
          if (typeof bl.answer !== 'number' || bl.answer % 1 !== 0 ||
              bl.answer < 0 || bl.answer >= lst.length) {
            bad(wb + ` answer=${bl.answer} 下标越界或非整数`);
          }
        });
      } else if (typeof bl.answer === 'number' && Number.isFinite(bl.answer)) {
        if (typeof bl.tol !== 'number' || !(bl.tol > 0)) bad(wb + ` number 型 tol 须 > 0（现在 ${bl.tol}）`);
      } else {
        bad(wb + ' 既非 choices 型也非 number 型（answer 不是数字）');
      }
      if (!bl.why || !bl.why.zh || !bl.why.en) bad(wb + ' why.zh / why.en 非空');
    });
  });
}

// ── 5. 定理推导题库 derivationSets（只校验存在的讲；derivationSets / 某讲缺失 → 跳过不报错） ──
// 契约：每 item 有 id（非空字符串）+ 双语 name/intro；steps 非空；每 step tex 非空且
// katex 严格渲染零失败（display）、why 双语非空；blank 可选，存在时 choices ≥ 2、
// answer 为界内整数下标、{tex} 型 choice 的 tex 也须 katex 渲染过、非 {tex} 型 choice 的
// zh/en 非空串；whyWrong 存在时长度 === choices 长度（whyWrongHTML 按 pick 下标取）。
const derivBanks = (typeof D.derivationSets === 'object' && D.derivationSets) || {};
let derivChecked = 0;
for (const src of Object.keys(derivBanks).sort()) {
  const bank = derivBanks[src];
  const bad = (m) => failMsg(`derivationSets[${src}] ${m}`);
  derivChecked++;
  if (!bank || typeof bank !== 'object') { bad('bank 不是对象'); continue; }
  const items = Array.isArray(bank.items) ? bank.items : [];
  if (!items.length) { bad('items 为空'); continue; }
  items.forEach((it, ii) => {
    const where = `item#${ii}`;
    if (!it || typeof it !== 'object') { bad(where + ' 不是对象'); return; }
    if (typeof it.id !== 'string' || !it.id) bad(where + ' id 非空字符串缺失');
    for (const f of ['name', 'intro']) {
      if (!it[f] || !it[f].zh || !it[f].en) bad(`${where} ${f}.zh / ${f}.en 非空`);
    }
    const steps = Array.isArray(it.steps) ? it.steps : [];
    if (!steps.length) { bad(`${where} steps 为空`); return; }
    steps.forEach((st, si) => {
      const ws = `${where} step#${si}`;
      if (!st || typeof st !== 'object') { bad(ws + ' 不是对象'); return; }
      if (typeof st.tex !== 'string' || !st.tex.trim()) bad(ws + ' tex 非空字符串缺失');
      else renderOne(`derivationSets[${src}]`, ws, st.tex);
      if (!st.why || !st.why.zh || !st.why.en) bad(ws + ' why.zh / why.en 非空');
      const bl = st.blank;
      if (bl == null) return;
      if (typeof bl !== 'object') { bad(ws + ' blank 不是对象'); return; }
      const choices = Array.isArray(bl.choices) ? bl.choices : null;
      if (!choices || choices.length < 2) { bad(ws + ' blank.choices 须为长度 ≥ 2 的数组'); return; }
      if (typeof bl.answer !== 'number' || bl.answer % 1 !== 0 ||
          bl.answer < 0 || bl.answer >= choices.length) {
        bad(ws + ` blank.answer=${bl.answer} 下标越界或非整数`);
      }
      choices.forEach((c, ci) => {
        if (c && typeof c === 'object' && c.tex != null) {
          renderOne(`derivationSets[${src}]`, ws + ` choice#${ci}`, String(c.tex));
        } else if (c && typeof c === 'object') {
          if (!String(c.zh || '').trim() || !String(c.en || '').trim()) {
            bad(`${ws} choice#${ci} 非 {tex} 型 choice 的 zh/en 不得为空串`);
          }
        }
      });
      if (Array.isArray(bl.whyWrong) && bl.whyWrong.length !== choices.length) {
        bad(`${ws} blank.whyWrong 长度 ${bl.whyWrong.length} 须等于 choices 长度 ${choices.length}`);
      }
    });
  });
}

// ── 6. 课程引擎契约、Widget 计数量化、内联 $...$ KaTeX 与中文引号门禁 ──
const cfg = window.COURSE_CONFIG;
if (!cfg || !cfg.id || !cfg.version || !Array.isArray(cfg.themes) || !cfg.themes.length || !Array.isArray(cfg.auxPages) || !cfg.auxPages.length) {
  failMsg('COURSE_CONFIG 缺失关键字段 (id/version/themes/auxPages)');
}

// 6a. codeFiles / codeFileSets intro 必须为 { zh, en } 非空串
for (const [label, arr] of [['codeFiles', D.codeFiles], ...Object.entries(D.codeFileSets || {}).map(([k, v]) => [`codeFileSets[${k}]`, v])]) {
  if (!Array.isArray(arr) || !arr.length) { failMsg(`${label} 为空`); continue; }
  arr.forEach((f, idx) => {
    if (!f || !f.intro || typeof f.intro !== 'object' || !String(f.intro.zh || '').trim() || !String(f.intro.en || '').trim()) {
      failMsg(`${label}[${idx}] intro 必须为非空 {zh,en} 对象`);
    }
  });
}

// 6b. reasoning / reasoningSets 非空 question 必须为 { zh, en }；reasoningClosings 含 l1..l10
for (const [label, arr] of [['reasoning', D.reasoning], ...Object.entries(D.reasoningSets || {}).map(([k, v]) => [`reasoningSets[${k}]`, v])]) {
  if (!Array.isArray(arr) || !arr.length) { failMsg(`${label} 为空`); continue; }
  arr.forEach((st, idx) => {
    if (st && st.question != null) {
      if (typeof st.question !== 'object' || !String(st.question.zh || '').trim() || !String(st.question.en || '').trim()) {
        failMsg(`${label}[${idx}] question 必须为 {zh,en} 对象（现在为 ${typeof st.question}）`);
      }
    }
  });
}
for (let no = 1; no <= 10; no++) {
  const cl = D.reasoningClosings && D.reasoningClosings['l' + no];
  if (!cl || !String(cl.zh || '').trim() || !String(cl.en || '').trim()) {
    failMsg(`D.reasoningClosings.l${no} 缺失非空 {zh,en}`);
  }
}

// 6c. LECTURES[no].widgets 精确等于各讲除 concept-chain/notebook-bridge/official-videos 外的 widget 块数
const EXCLUDED_W = new Set(['concept-chain', 'notebook-bridge', 'official-videos']);
const widgetByLec = new Map();
for (const g of D.navGroups || []) {
  let c = widgetByLec.get(g.lecture) || 0;
  for (const it of g.items || []) {
    const s = D.sections[it.id];
    if (!s) continue;
    for (const b of s.blocks || []) {
      if (b && b.t === 'widget' && !EXCLUDED_W.has(b.component)) c++;
    }
  }
  widgetByLec.set(g.lecture, c);
}
for (const l of D.otherLectures || []) {
  const actual = widgetByLec.get(l.no) || 0;
  if (l.widgets !== actual) {
    failMsg(`LECTURES L${l.no} widgets=${l.widgets} 与实际统计=${actual} 不一致`);
  }
}

// 6d. 冷首页 0-KaTeX 守卫：COURSE_CONFIG / otherLectures / navGroups / navClusters 不得包含 $
const checkNoDollar = (val, p) => {
  if (typeof val === 'string') {
    if (val.includes('$')) failMsg(`冷首页禁区出现 $: ${p} -> ${val.slice(0, 80)}`);
  } else if (Array.isArray(val)) val.forEach((x, i) => checkNoDollar(x, `${p}[${i}]`));
  else if (val && typeof val === 'object') Object.entries(val).forEach(([k, v]) => checkNoDollar(v, `${p}.${k}`));
};
checkNoDollar(cfg, 'COURSE_CONFIG');
checkNoDollar(D.otherLectures, 'D.otherLectures');
checkNoDollar(D.navGroups, 'D.navGroups');
checkNoDollar(D.navClusters, 'D.navClusters');

// 6e. 全库内联 $...$ KaTeX 严格校验 + 中文直双引号校验
let inlineChecked = 0;
const validateInlineStr = (str, where) => {
  if (typeof str !== 'string') return;
  let masked = str.replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, '').replace(/<[^>]+>/g, '');
  // 校验所有 $...$ 片段（跳过 $...$ 后再查直双引号）
  masked = masked.replace(/\$([^$\n]+)\$/g, (_, tex) => {
    try {
      katex.renderToString(tex, { displayMode: false, throwOnError: true, trust: true, strict: 'ignore' });
      inlineChecked++;
    } catch (e) {
      texErrors.push(`  [inline] ${where} (${tex.slice(0, 40)}) → ${e.message.slice(0, 120)}`);
    }
    return '';
  });
  return masked;
};

const walkCheckText = (val, p, isZh) => {
  if (typeof val === 'string') {
    const rest = validateInlineStr(val, p);
    if (isZh && !/\.code\b|\.file\b|\.tab\b/.test(p) && typeof rest === 'string') {
      const m = rest.match(/"[^"\n\r]*[\u4e00-\u9fff][^"\n\r]*"/);
      if (m) failMsg(`zh 正文出现未转化英文直双引号: ${p} -> ${m[0].slice(0, 60)}`);
    }
  } else if (Array.isArray(val)) {
    val.forEach((x, i) => walkCheckText(x, `${p}[${i}]`, isZh));
  } else if (val && typeof val === 'object') {
    Object.entries(val).forEach(([k, v]) => walkCheckText(v, `${p}.${k}`, k === 'zh' ? true : (k === 'en' ? false : isZh)));
  }
};
walkCheckText(D.sections, 'sections', false);
walkCheckText(D.qa, 'qa', false);
walkCheckText(D.qaSets, 'qaSets', false);
walkCheckText(D.reasoning, 'reasoning', false);
walkCheckText(D.reasoningSets, 'reasoningSets', false);
walkCheckText(D.fillSets, 'fillSets', false);
walkCheckText(D.derivationSets, 'derivationSets', false);
walkCheckText(D.codeFiles, 'codeFiles', false);
walkCheckText(D.codeFileSets, 'codeFileSets', false);

// katex 统一门禁：公式块、内联 $...$ 与推导 step/choice tex 的所有 renderOne 都已执行完，
// texErrors 非空即 FAIL → exit 1。
if (texErrors.length) failMsg(`katex strict render failures: ${texErrors.length}\n` + texErrors.join('\n'));

console.log(`sections: ${sectionIds.length} · components: ${compCount} · formula blocks: ${formulas} · katex snippets rendered: ${rendered} (inline: ${inlineChecked}), failures: ${texErrors.length} · fill sets: ${fillChecked} · derivation sets: ${derivChecked}`);
if (fail) {
  console.log(`\n${fail} FAILED`);
  process.exit(1);
}
console.log('\nALL DATA CHECKS PASSED');

// 一键更新全站静态资源版本戳 (?v=...) 与 COURSE_CONFIG.version / window.RLV_VERSION
// 用法：node scripts/bump_version.js [newVersion]  （缺省使用 YYYYMMDDa 格式）
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const argVer = process.argv[2];
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '') + 'a';
const nextVer = (argVer && argVer.trim()) || today;

if (!/^[a-z0-9_-]{4,24}$/i.test(nextVer)) {
  console.error('Invalid version stamp:', nextVer);
  process.exit(1);
}

const htmlFiles = ['index.html', 'lite.html', 'concordance.html', 'resources.html', 'graph3d.html'];
for (const name of htmlFiles) {
  const p = path.join(ROOT, name);
  let txt = fs.readFileSync(p, 'utf8');
  txt = txt.replace(/(window\.RLV_VERSION\s*=\s*')[a-z0-9_-]+(')/gi, `$1${nextVer}$2`);
  txt = txt.replace(/(\.(?:css|js)\?v=)[a-z0-9_-]+/gi, `$1${nextVer}`);
  fs.writeFileSync(p, txt, 'utf8');
}

const cfgPath = path.join(ROOT, 'assets', 'js', 'course-config.js');
if (fs.existsSync(cfgPath)) {
  let cfg = fs.readFileSync(cfgPath, 'utf8');
  cfg = cfg.replace(/(version:\s*')[a-z0-9_-]+(')/i, `$1${nextVer}$2`);
  fs.writeFileSync(cfgPath, cfg, 'utf8');
}

console.log('Bumped site version to:', nextVer);

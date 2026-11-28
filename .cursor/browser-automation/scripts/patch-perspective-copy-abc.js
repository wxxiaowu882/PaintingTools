/**
 * 按用户点名落地透视课文案：A1–A4 / B全 / C1·C3·C4·C6，并刷新 detail、重命名 1210–1212。
 * 用法：node .cursor/browser-automation/scripts/patch-perspective-copy-abc.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const dir = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');

function findUid(uid) {
  const f = fs.readdirSync(dir).find((x) => x.startsWith(uid + '_') && x.endsWith('.json'));
  if (!f) throw new Error('missing uid ' + uid);
  return path.join(dir, f);
}

function load(uid) {
  const p = findUid(uid);
  return { path: p, data: JSON.parse(fs.readFileSync(p, 'utf8')) };
}

function save(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data));
}

function patchText(s, replacers) {
  let t = String(s == null ? '' : s);
  const before = t;
  for (const [a, b] of replacers) {
    if (typeof a === 'string') {
      if (t.includes(a)) t = t.split(a).join(b);
    } else {
      t = t.replace(a, b);
    }
  }
  return { text: t, changed: t !== before };
}

function patchKpBoth(meta, replacers) {
  const r1 = patchText(meta.keyPoints, replacers);
  const r2 = patchText(meta.keyPointsRich, replacers);
  meta.keyPoints = r1.text;
  meta.keyPointsRich = r2.text;
  return r1.changed || r2.changed;
}

const log = [];

// —— 1202：C6 您→你；C1 ——
{
  const { path: p, data } = load('1202');
  const m = data.meta;
  patchKpBoth(m, [
    ['如果上个场景（含解析部分的内容）您已经都理解了', '如果上个场景（含解析部分的内容）你已经都理解了'],
    ['（视线方向始终是垂直于屏幕的）', '（主视线始终垂直于画面/屏幕）']
  ]);
  m.detail = '水平偏左\n\n平视固定；物体朝向相对主视线水平偏左 → 灭点落在主点左方。夹角越大，偏离越多。';
  save(p, data);
  log.push({ uid: '1202', file: path.basename(p), ok: true });
}

// —— 1203～1205：A1 + C1 ——
for (const uid of ['1203', '1204', '1205']) {
  const { path: p, data } = load(uid);
  const m = data.meta;
  patchKpBoth(m, [
    ['根据编号1201场景中总结出的「结论」', '根据编号1202场景中总结出的「结论」'],
    ['（视线方向始终是垂直于屏幕的）', '（主视线始终垂直于画面/屏幕）']
  ]);
  if (uid === '1203') {
    m.detail = '水平偏右\n\n平视固定；物体朝向相对主视线水平偏右 → 灭点落在主点右方。';
  } else if (uid === '1204') {
    m.detail = '竖直偏上\n\n平视固定；相关平行边相对主视线偏上 → 灭点落在主点上方。';
  } else {
    m.detail = '竖直偏下\n\n平视固定；相关平行边相对主视线偏下 → 灭点落在主点下方。';
  }
  save(p, data);
  log.push({ uid, file: path.basename(p), ok: true });
}

// —— 1206：A1 + A3 + B1 + C1 ——
{
  const { path: p, data } = load('1206');
  const m = data.meta;
  patchKpBoth(m, [
    ['根据编号1201场景中总结出的「结论」', '根据编号1202场景中总结出的「结论」'],
    ['（视线方向始终是垂直于屏幕的）', '（主视线始终垂直于画面/屏幕）'],
    ['白色色盒子', '白色盒子']
  ]);
  m.detail =
    '九宫两组 · 两个灭点\n\n同一九宫格里：灰色一组朝左下偏，白色一组朝右上偏；组内共灭点，两组灭点不同。';
  save(p, data);
  log.push({ uid: '1206', file: path.basename(p), ok: true });
}

// —— 1201 detail 轻刷（对齐解析，不改正文）——
{
  const { path: p, data } = load('1201');
  data.meta.detail =
    '同向（夹角零）\n\n九格彼此平行；进深边与主视线同向 → 共用灭点，且与主点重合。';
  save(p, data);
  log.push({ uid: '1201', file: path.basename(p), detailOnly: true });
}

// —— 1207 / 1208 detail 轻刷；1208 C3 ——
{
  const { path: p, data } = load('1207');
  data.meta.detail =
    '垂直·不收\n\n平行边与主视线垂直（贴画面走）→ 画面上无有限灭点；微转出夹角 → 回到「有夹角」。';
  save(p, data);
  log.push({ uid: '1207', detailOnly: true });
}
{
  const { path: p, data } = load('1208');
  const m = data.meta;
  patchKpBoth(m, [['湮灭到同一个灭点', '汇聚到同一个灭点']]);
  m.detail =
    '总览\n\n①同向 ②有夹角 ③垂直不收；实操三步：找线→定偏向→查灭点与主点关系。';
  save(p, data);
  log.push({ uid: '1208', ok: true });
}

// —— 1209：A2 detail + B2 + C3 + C6 + B7 ——
{
  const { path: p, data } = load('1209');
  const m = data.meta;
  patchKpBoth(m, [
    ['或者或设计', '或者设计'],
    ['湮灭到同一个灭点', '汇聚到同一个灭点'],
    ['另外，您是否注意到', '另外，你是否注意到'],
    ['说明他们的朝向完全相同。他们的外接盒平行', '说明它们的朝向完全相同。它们的外接盒平行']
  ]);
  m.detail =
    '<b>装盒子</b>\n\n房+箱同灭点；马另灭点；阿努比斯另灭点。外接盒与平行助线已加。';
  save(p, data);
  log.push({ uid: '1209', ok: true });
}

// —— 1210：重命名 + A4 detail + B6 + C3 + C4 口径（解析不写端面椭圆公式）——
{
  const { path: p, data } = load('1210');
  const m = data.meta;
  patchKpBoth(m, [
    ['湮灭到同一个灭点', '汇聚到同一个灭点'],
    ['圆面所在平面),', '圆面所在平面），'],
    [
      '所以它们的外接盒只需保证上下平面和圆筒/圆桌的上下平面平行贴合，而外接盒侧面的朝向是随意的，但是我们一般会让其外接盒侧面中的一面尽量朝向观测者。',
      '所以它们的外接盒只需保证上下平面和圆筒/圆桌的上下平面平行贴合；侧面朝向可以随意，我们常让其中一面朝向观测者。'
    ]
  ]);
  // C4：解析里若残留「端面方框 / 椭圆长短轴」类句则剥掉（当前应无，作保险）
  patchKpBoth(m, [
    [/端面方框[^\n。]*[。]?/g, ''],
    [/椭圆贴[^。\n]*[。]?/g, ''],
    [/短轴顺[^。\n]*[。]?/g, ''],
    [/长轴垂直短轴[^。\n]*[。]?/g, '']
  ]);
  data.name = '【透视】俯视多件 · 代入';
  m.detail =
    '<b>俯视多件</b>\n\n圆凳、酒杯、蔬果箱、木桶、木条箱、木箱。复习三步法；当前俯视；圆筒外接盒侧面朝向可随意（常让一面朝向观测者）。';
  const newPath = path.join(dir, '1210_【透视】俯视多件 · 代入.json');
  save(p, data);
  if (p !== newPath) {
    if (fs.existsSync(newPath)) fs.unlinkSync(newPath);
    fs.renameSync(p, newPath);
  }
  log.push({ uid: '1210', renamed: path.basename(newPath) });
}

// —— 1211：重命名 + B3/B4 + C3 + detail ——
{
  const { path: p, data } = load('1211');
  const m = data.meta;
  patchKpBoth(m, [
    ['湮灭到同一个灭点', '汇聚到同一个灭点'],
    ['因为点在所有灭点之下', '因为主点在所有灭点之下'],
    ['斜放的容器的没灭点却在它们之上很高的地方', '斜放的容器的灭点却在它们之上很高的地方']
  ]);
  data.name = '【透视】歪放与转镜 · 代入';
  m.detail =
    '<b>歪放与转镜</b>\n\n马、木箱、麻袋、木桶。俯视起步；动手转成平视/仰视；对照同水平灭点与歪放件。';
  const newPath = path.join(dir, '1211_【透视】歪放与转镜 · 代入.json');
  save(p, data);
  if (p !== newPath) {
    if (fs.existsSync(newPath)) fs.unlinkSync(newPath);
    fs.renameSync(p, newPath);
  }
  log.push({ uid: '1211', renamed: path.basename(newPath) });
}

// —— 1212：重命名 + B5 + C3 + detail ——
{
  const { path: p, data } = load('1212');
  const m = data.meta;
  patchKpBoth(m, [
    ['湮灭到同一个灭点', '汇聚到同一个灭点'],
    ['检擦画面', '检查画面']
  ]);
  data.name = '【透视】共点再检 · 代入';
  m.detail =
    '<b>共点再检</b>\n\n鸡窝、蔬果箱、猫、猪、木桶、木箱、麻袋。想：何时共灭点、大转镜是否换助线、现实灭点关系。';
  const newPath = path.join(dir, '1212_【透视】共点再检 · 代入.json');
  save(p, data);
  if (p !== newPath) {
    if (fs.existsSync(newPath)) fs.unlinkSync(newPath);
    fs.renameSync(p, newPath);
  }
  log.push({ uid: '1212', renamed: path.basename(newPath) });
}

const rb = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
  cwd: repoRoot,
  encoding: 'utf8'
});
if (rb.status !== 0) {
  console.error(rb.stdout || '', rb.stderr || '');
  process.exit(rb.status || 1);
}

console.log(JSON.stringify({ log, rebuild: JSON.parse(rb.stdout) }, null, 2));

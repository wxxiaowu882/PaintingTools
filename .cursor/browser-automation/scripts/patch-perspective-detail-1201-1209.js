/**
 * 1201～1209：按解析抽象改写 meta.detail（场景说明），不写模型细节。
 * 用法：node .cursor/browser-automation/scripts/patch-perspective-detail-1201-1209.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = path.resolve(__dirname, '..', '..', '..', 'docs', 'json', '沙盒_几何体静物');

/** @type {Record<string, string>} */
const DETAILS = {
  '1201':
    '<b>同向 · 灭点与主点</b>\n\n' +
    '视线即摄像机朝向；一眼定一幅透视。相互平行的线共用灭点；与主视线同向时，灭点与主点重合。',
  '1202':
    '<b>有夹角 · 偏左</b>\n\n' +
    '平行线与视线有夹角 → 灭点离开主点。夹角向哪偏，灭点就相对主点向哪偏；夹角越大，偏离越远。',
  '1203':
    '<b>有夹角 · 偏右</b>\n\n' +
    '沿用上条结论：夹角偏右，灭点落在主点右方。',
  '1204':
    '<b>有夹角 · 偏上</b>\n\n' +
    '沿用上条结论：夹角偏上，灭点落在主点上方。',
  '1205':
    '<b>有夹角 · 偏下</b>\n\n' +
    '沿用上条结论：夹角偏下，灭点落在主点下方。',
  '1206':
    '<b>夹角可斜 · 多组灭点</b>\n\n' +
    '夹角不限于左右上下，也可斜向。朝向不同的平行组，各自汇向不同灭点。',
  '1207':
    '<b>与视线垂直 · 无灭点</b>\n\n' +
    '平行线与视线垂直时，画面上无有限灭点；一转出夹角，又回到「有夹角」。',
  '1208':
    '<b>三大情况与三步</b>\n\n' +
    '①同向 ②有夹角 ③垂直不收。检查画面：找线 → 定偏向 → 看灭点与主点的关系。',
  '1209':
    '<b>装进盒子</b>\n\n' +
    '不规则形体可先装进包围盒，借平行边看透视；已有特征平行线时可直接用。再走三步法核对。'
};

const log = [];
for (const uid of Object.keys(DETAILS)) {
  const f = fs.readdirSync(dir).find((x) => x.startsWith(uid + '_') && x.endsWith('.json'));
  if (!f) throw new Error('missing ' + uid);
  const full = path.join(dir, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  data.meta = data.meta || {};
  data.meta.detail = DETAILS[uid];
  fs.writeFileSync(full, JSON.stringify(data));
  log.push({ uid, file: f, detail: DETAILS[uid].replace(/<[^>]+>/g, '').replace(/\n+/g, ' | ') });
}

const rb = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
  encoding: 'utf8'
});
if (rb.status !== 0) {
  console.error(rb.stdout || '', rb.stderr || '');
  process.exit(rb.status || 1);
}
console.log(JSON.stringify({ log, rebuild: JSON.parse(rb.stdout) }, null, 2));

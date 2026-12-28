/**
 * 把品夹详情超高图裁/拆到 高/宽 ≤2（淘宝详情硬限），原地写回。
 * - 略超（如 2881@1440）→ 裁到 floor(w*2)
 * - 明显超高 → 竖切多段，首段覆盖原名，后续用空闲后缀 b/c…
 * 不上架、不碰千牛。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { encodeHighQualityJpegWithinLimit } = require('./tb-bake-limits');

const DETAIL_DIR = path.join(
  path.resolve(__dirname, '../../..'),
  '自用工具文件_不部署/设计方案确认/淘宝各品切图/01静物写生室/详情'
);

function listZones() {
  return fs
    .readdirSync(DETAIL_DIR)
    .filter((f) => /^geo-z\d+[a-z]?\.jpg$/i.test(f))
    .sort();
}

function nextSuffix(stemBase, used) {
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    const name = stemBase + ch + '.jpg';
    if (!used.has(name.toLowerCase())) return name;
  }
  throw new Error('no-suffix-left:' + stemBase);
}

async function writeBand(absSrc, top, bandH, outAbs) {
  const band = await sharp(absSrc).extract({ left: 0, top, width: (await sharp(absSrc).metadata()).width, height: bandH }).toBuffer();
  const enc = await encodeHighQualityJpegWithinLimit(band, { surface: 'detail' });
  fs.writeFileSync(outAbs, enc.buf);
  return { w: enc.width, h: enc.height, kb: Math.round(enc.bytes / 1024) };
}

async function main() {
  const files = listZones();
  const used = new Set(files.map((f) => f.toLowerCase()));
  const report = { at: new Date().toISOString(), fixed: [], created: [], skipped: [] };

  for (const file of files) {
    const abs = path.join(DETAIL_DIR, file);
    const meta = await sharp(abs).metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (!w || !h) continue;
    const maxH = Math.floor(w * 2); // 高/宽 ≤ 2
    if (h <= maxH) {
      report.skipped.push({ file, w, h, ratio: +(h / w).toFixed(4) });
      continue;
    }

    const m = file.match(/^(geo-z\d+)([a-z]?)\.jpg$/i);
    const stemBase = m[1];
    // 只略超（常见 2881@1440）→ 单文件裁到 maxH，勿造 1px 尾段
    if (h - maxH <= 8) {
      console.log('[crop]', file, w + 'x' + h, '→', w + 'x' + maxH);
      const band = await sharp(abs).extract({ left: 0, top: 0, width: w, height: maxH }).toBuffer();
      const enc = await encodeHighQualityJpegWithinLimit(band, { surface: 'detail' });
      fs.writeFileSync(abs, enc.buf);
      report.fixed.push({
        name: file,
        w: enc.width,
        h: enc.height,
        kb: Math.round(enc.bytes / 1024),
        mode: 'crop'
      });
      continue;
    }

    const parts = Math.ceil(h / maxH);
    console.log('[split]', file, w + 'x' + h, 'maxH', maxH, 'parts', parts);

    // 先读入内存，避免覆盖首段后后续 extract 读到已改文件
    const srcBuf = fs.readFileSync(abs);
    const srcMeta = await sharp(srcBuf).metadata();
    const srcW = srcMeta.width;
    const srcH = srcMeta.height;

    const names = [];
    for (let i = 0; i < parts; i++) {
      const top = i * maxH;
      const bandH = Math.min(maxH, srcH - top);
      const band = await sharp(srcBuf).extract({ left: 0, top, width: srcW, height: bandH }).toBuffer();
      const enc = await encodeHighQualityJpegWithinLimit(band, { surface: 'detail' });
      let outName;
      if (i === 0) outName = file;
      else {
        outName = nextSuffix(stemBase, used);
        used.add(outName.toLowerCase());
      }
      fs.writeFileSync(path.join(DETAIL_DIR, outName), enc.buf);
      const row = { name: outName, w: enc.width, h: enc.height, kb: Math.round(enc.bytes / 1024) };
      names.push(row);
      if (i === 0) report.fixed.push({ ...row, mode: 'split-head' });
      else report.created.push({ ...row, mode: 'split-tail' });
    }
    console.log(
      '  →',
      names.map((n) => n.name + ' ' + n.w + 'x' + n.h).join(', ')
    );
  }

  // 再扫一遍：仅略超的（ceil=2 但其实裁一刀即可）已在 split 处理；
  // 若出现 2881 且 maxH=2880 → parts=2 会多出 1px 尾段文件，可接受。
  const out = path.join(
    path.resolve(__dirname, '..'),
    'runs/tb-qianniu-publish/by-product/geo/detail-oversized-fix.json'
  );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8');
  console.log('[report]', out);
  console.log(
    '[summary] fixed',
    report.fixed.length,
    'created',
    report.created.length,
    'ok',
    report.skipped.length
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * 淘宝烤图 · 尺寸/体积护栏（首页 + 详情共用）
 *
 * 站长口径（2026-12-27）：体积超限时 **先压高质量 JPG**，仍超再压区（拆段）。
 * 禁止为过线把质量拧到糊图档。
 */
'use strict';

const sharp = require('sharp');

/** 详情发品图：建议宽 ≥1440；高/宽 ≤2 → @1440 单区最高 2880；≤5MB */
const DETAIL = {
  surface: 'detail',
  exportW: 1440,
  maxBandH: 2880,
  maxBytes: 5 * 1024 * 1024
};

/** 手机店铺装修图文/热区：宽约 1440；高约 144–2400；≤2MB */
const HOME = {
  surface: 'home',
  exportW: 1440,
  maxBandH: 2400,
  maxBytes: 2 * 1024 * 1024
};

/**
 * 高质量 JPG 阶梯：从 95 轻降到 88（地板仍偏高，保字与细线）。
 * chroma 4:4:4：少抽色，叠字更稳。
 */
const JPEG_QUALITY_START = 95;
const JPEG_QUALITY_FLOOR = 88;
const JPEG_QUALITY_STEP = 2;

function limitsFor(surface) {
  return surface === 'home' ? HOME : DETAIL;
}

function formatBytes(n) {
  const b = Math.max(0, Number(n) || 0);
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + 'MB';
  if (b >= 1024) return Math.round(b / 1024) + 'KB';
  return b + 'B';
}

/**
 * 真截缓冲 → 高质量 JPG，尽量压进 maxBytes。
 * @param {Buffer} inputBuf png/jpeg 均可
 * @param {{ surface?: 'home'|'detail', maxBytes?: number, maxBandH?: number }} [opts]
 * @returns {Promise<{
 *   buf: Buffer,
 *   quality: number,
 *   bytes: number,
 *   width: number,
 *   height: number,
 *   overBytes: boolean,
 *   overHeight: boolean,
 *   needSplit: boolean,
 *   maxBytes: number,
 *   maxBandH: number
 * }>}
 */
async function encodeHighQualityJpegWithinLimit(inputBuf, opts) {
  const surface = opts && opts.surface === 'home' ? 'home' : 'detail';
  const lim = limitsFor(surface);
  const maxBytes =
    Number(opts && opts.maxBytes) > 0 ? Number(opts.maxBytes) : lim.maxBytes;
  const maxBandH =
    Number(opts && opts.maxBandH) > 0 ? Number(opts.maxBandH) : lim.maxBandH;

  let best = null;
  for (
    let q = JPEG_QUALITY_START;
    q >= JPEG_QUALITY_FLOOR;
    q -= JPEG_QUALITY_STEP
  ) {
    const buf = await sharp(inputBuf)
      .jpeg({
        quality: q,
        mozjpeg: true,
        chromaSubsampling: '4:4:4',
        trellisQuantisation: true,
        overshootDeringing: true,
        optimizeScans: true
      })
      .toBuffer();
    const meta = await sharp(buf).metadata();
    const width = Math.max(0, Number(meta.width) || 0);
    const height = Math.max(0, Number(meta.height) || 0);
    best = {
      buf,
      quality: q,
      bytes: buf.length,
      width,
      height
    };
    if (buf.length <= maxBytes) break;
  }

  if (!best) {
    throw new Error('jpeg-encode-empty');
  }

  const overBytes = best.bytes > maxBytes;
  /* 相对实际宽度再核一次高/宽≤2（防宽≠1440 时只盯 2880 漏网） */
  const ratioCap =
    best.width > 0 ? Math.floor(best.width * 2) : maxBandH;
  const hardMaxH = Math.min(maxBandH, ratioCap);
  const overHeight = best.height > hardMaxH;
  return {
    ...best,
    overBytes,
    overHeight,
    /* 体积：高质量阶梯用尽仍超 → 需拆区；高度超标也需拆区 */
    needSplit: overBytes || overHeight,
    maxBytes,
    maxBandH: hardMaxH
  };
}

function writeJpegFile(dir, id, buf) {
  const fs = require('fs');
  const path = require('path');
  const fileName = id + '.jpg';
  const abs = path.join(dir, fileName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(abs, buf);
  for (const legacy of [id + '.png', id + '.jpeg']) {
    const p = path.join(dir, legacy);
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (_e) {
      /* ignore */
    }
  }
  return { fileName, abs, bytes: buf.length };
}

module.exports = {
  DETAIL,
  HOME,
  JPEG_QUALITY_START,
  JPEG_QUALITY_FLOOR,
  JPEG_QUALITY_STEP,
  limitsFor,
  formatBytes,
  encodeHighQualityJpegWithinLimit,
  writeJpegFile
};

/**
 * 出馆喜剧场 1210～1212 v2：全部单件模型、创意摆位。
 * **不加** geometryAssist（外接盒/助线）——等用户手调后再 bake。
 *
 * 用法：node scripts/produce-exit-comedy-scenes-v2.js --rebuild
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const outDir = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const DEG = Math.PI / 180;

function plainFromRich(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function baseEnv() {
  return {
    hasWall: false,
    defaultMat: 'origin',
    posterizeLevel: 0,
    wallColor: '#6A7A90',
    groundColor: '#241C31',
    skyColor: '#528CBC',
    skyLightScale: 0.1,
    groundHorizonStart: 0.36,
    groundHorizonSoft: 0.83,
    atmosphere: { enabled: false, density: 0.01, type: 'basic', color: '#ffffff', p1: 0, p2: 0 },
    dof: { enabled: false, aperture: 2.9, focusDistance: 10 },
    lightIndicatorEnabled: false
  };
}

function softLight() {
  return {
    type: 'dir',
    azimuth: 118,
    elevation: 55,
    distance: 20,
    temp: 42,
    size: 1.5,
    intensity: 4.6
  };
}

function guides() {
  return {
    enabled: true,
    edgeGroup: 'z',
    extendMode: 'all',
    extendLength: 48,
    showHorizon: true,
    showGaze: true,
    showVp: true,
    showVpLabel: true,
    showEdges: false,
    boxOpacity: 1,
    lineRadius: 0.007,
    lineHaloRadius: 0.012,
    lineColor: '#ffd400',
    lineHaloColor: '#000000',
    outlineColor: '#000000',
    outlineRadius: 0.014,
    _note: '布置阶段：仅单件模型；无 wireBoxes/solidLines，手调后再烘焙'
  };
}

function insightHtml(sceneHook) {
  return (
    '<strong style="color: rgb(255, 217, 102);">出门之后 · 多练几场</strong><br><br>' +
    '馆里标本看完了。从这儿起，每场都是<strong style="color: rgb(255, 217, 102);">同一套感悟</strong>换一批戏：先找线（必要时装盒子），再看夹角偏向，再查共点和位置。<br><br>' +
    '<strong style="color: rgb(255, 217, 102);">请记住两句</strong><br>' +
    '1. 空间里一组真正平行的边，在画面上几乎都会往远处收，收到一个灭点。灭点相对主点偏哪边，只看这组边和视线的夹角往哪偏、偏多大。<br>' +
    '2. 要让画面合透视，就查两件事：该共点的，是不是收到<strong style="color: rgb(255, 217, 102);">同一个</strong>灭点；这个灭点相对主点的位置，和「夹角偏向」是不是对得上。<br><br>' +
    sceneHook +
    '<br><br>' +
    '<strong style="color: rgb(255, 217, 102);">本场状态</strong>：物件已拆成单件，可单独转朝向。外接盒与平行助线<strong style="color: rgb(255, 217, 102);">尚未添加</strong>——你先手调位置/朝向，调好后再通知加助线。<br><br>' +
    '<strong style="color: rgb(255, 217, 102);">复习三步</strong><br>' +
    '1. 找线——找出物体的虚拟平行边（必要时先装进盒子）。<br>' +
    '2. 定偏向——看平行边和视线的夹角偏向。<br>' +
    '3. 检查灭点——同组是否共点，位置是否合理。'
  );
}

function mk(url, pos, yawDeg, scale) {
  return {
    type: 'glb',
    url,
    pos: pos.slice(),
    rot: [0, yawDeg * DEG, 0],
    scale: [scale, scale, scale],
    color: '#3f3f3f',
    annotations: []
  };
}

function sceneShell(uid, name, detail, keyPointsRich, items, camera) {
  return {
    name,
    thumbnail: '',
    camera: camera || { pos: [1.2, 6, 17], target: [0, 6, 1.5], zoom: 0.7, fov: 56 },
    light: softLight(),
    env: baseEnv(),
    crop: { enabled: false },
    items,
    groundAnnotations: [],
    groundNormArrows: [],
    groundPolygon3ds: [],
    groundColorSampleAnnotations: [],
    meta: {
      detail,
      category: '透视',
      keyPoints: plainFromRich(keyPointsRich),
      keyPointsRich,
      perspectiveGuides: guides()
    },
    uid: String(uid)
  };
}

const M = {
  bar: '/docs/m/静物_其它_酒馆吧台板01_opt.png',
  stoolRound: '/docs/m/静物_其它_酒馆圆凳01_opt.png',
  stoolBright: '/docs/m/静物_其它_酒馆亮木凳01_opt.png',
  bottle1: '/docs/m/静物_其它_酒馆酒瓶01_opt.png',
  bottle2: '/docs/m/静物_其它_酒馆酒瓶02_opt.png',
  miniBarrel: '/docs/m/静物_其它_酒馆小木桶01_opt.png',
  mug: '/docs/m/静物_其它_中世纪低模酒杯01_opt.png',
  barrelMed: '/docs/m/静物_其它_中世纪低模木桶01_opt.png',
  crateMed: '/docs/m/静物_其它_中世纪木箱单件01_opt.png',
  sack: '/docs/m/静物_其它_中世纪麻袋单件01_opt.png',
  produce: '/docs/m/静物_其它_中世纪蔬果箱01_opt.png',
  stoolLow: '/docs/m/静物_其它_低模圆凳01_opt.png',
  horse: '/docs/m/动物_Wild West Horse_opt.png',
  westBarrel: '/docs/m/静物_其它_西部木桶01_opt.png',
  woodCrate: '/docs/m/静物_其它_木箱单件01_opt.png',
  woodBarrel: '/docs/m/静物_其它_木桶单件01_opt.png',
  plankCrate: '/docs/m/静物_其它_木条箱01_opt.png',
  pig: '/docs/m/动物_卡通泥斑猪01_opt.png',
  cat: '/docs/m/动物_卡通橘猫01_opt.png',
  coop: '/docs/m/静物_其它_低模鸡窝01_opt.png'
};

function buildScenes() {
  // 1210：打烊乱局（比例正常单件；勿用酒馆拆件 / 木桶单件01）。scale 由 fix-1210-replace-props 标定。
  const s1210 = sceneShell(
    1210,
    '【透视】综合解析例1',
    '<b>综合解析例1</b>\n\n圆凳、酒杯、蔬果箱、木桶、木条箱、木箱。复习三步法；当前俯视；圆筒外接盒侧面朝向可随意（常让一面朝向观测者）。',
    insightHtml(
      '<strong style="color: rgb(255, 217, 102);">综合解析例1</strong><br>' +
        '圆凳、酒杯、蔬果箱、木桶、木条箱、木箱散落。复习三步法；对照俯视与各件朝向。<br>' +
        '圆筒外接盒：侧面朝向可随意，常让一面朝向观测者。'
    ),
    [
      // scale 来自 fix-1210-replace-props（高度+占地双钳）
      mk(M.barrelMed, [-3.4, 0, 2.4], 12, 2.6329),
      mk(M.stoolLow, [-1.8, 0, 3.8], 48, 1.2643),
      mk(M.mug, [-0.9, 0, 4.3], 8, 0.4122),
      mk(M.produce, [0.4, 0, 3.2], -32, 0.4427),
      mk(M.crateMed, [2.0, 0, 3.6], 26, 1.8172),
      mk(M.sack, [3.4, 0, 2.2], -18, 1.6667),
      mk(M.plankCrate, [1.6, 0, 1.5], 55, 1.3631),
      mk(M.barrelMed, [3.8, 0, 3.8], -22, 2.3993)
    ],
    { pos: [1.0, 6, 18], target: [0, 6, 2], zoom: 0.68, fov: 56 }
  );

  // 1211：马歪头歇气；木桶当凳；箱子横着挡路；西部桶另朝
  const s1211 = sceneShell(
    1211,
    '【透视】综合解析例2',
    '<b>综合解析例2</b>\n\n马、木箱、麻袋、木桶。俯视起步；动手转成平视/仰视；对照同水平灭点与歪放件。',
    insightHtml(
      '<strong style="color: rgb(255, 217, 102);">综合解析例2</strong><br>' +
        '马、木箱、麻袋、木桶。俯视起步；动手转成平视/仰视。<br>' +
        '对照同水平灭点与歪放件；每件可单独转朝向。'
    ),
    [
      mk(M.horse, [-3.2, 0, 3.0], 22, 2.15),
      mk(M.westBarrel, [-0.2, 0, 2.4], -26, 3.5),
      mk(M.plankCrate, [1.4, 0, 3.8], 48, 3.8),
      mk(M.woodCrate, [3.0, 0, 2.6], -18, 4.0),
      mk(M.woodBarrel, [2.2, 0, 1.4], 10, 3.6),
      mk(M.sack, [-1.6, 0, 4.2], 30, 3.2)
    ],
    { pos: [1.2, 6, 17], target: [0.2, 6, 2.2], zoom: 0.7, fov: 56 }
  );

  // 1212：猪堵鸡窝坡道；猫蹲箱上开会；蔬果箱与麻袋歪着；木桶另偏
  const s1212 = sceneShell(
    1212,
    '【透视】综合解析例3',
    '<b>综合解析例3</b>\n\n鸡窝、蔬果箱、猫、猪、木桶、木箱、麻袋。想：何时共灭点、大转镜是否换助线、现实灭点关系。',
    insightHtml(
      '<strong style="color: rgb(255, 217, 102);">综合解析例3</strong><br>' +
        '鸡窝、蔬果箱、猫、猪、木桶、木箱、麻袋。<br>' +
        '想：何时共灭点、大转镜是否换助线、现实灭点关系。'
    ),
    [
      mk(M.coop, [-4.0, 0, 2.0], 0, 7.2),
      mk(M.pig, [-1.6, 0, 3.6], 105, 5.0),
      mk(M.cat, [1.0, 0, 2.8], -38, 3.8),
      mk(M.produce, [2.2, 0, 3.6], 28, 3.5),
      mk(M.crateMed, [3.6, 0, 2.2], -20, 4.0),
      mk(M.sack, [0.2, 0, 4.4], 18, 3.4),
      mk(M.barrelMed, [-2.6, 0, 1.3], -22, 4.4)
    ],
    { pos: [0.8, 6, 17.5], target: [0, 6, 2.2], zoom: 0.68, fov: 56 }
  );

  return [s1210, s1211, s1212];
}

function writeScene(scene) {
  // ensure no assist
  for (const it of scene.items) {
    delete it.geometryAssist;
    delete it.dashedLines;
  }
  const name = String(scene.uid) + '_' + scene.name + '.json';
  for (const f of fs.readdirSync(outDir)) {
    if (f.startsWith(String(scene.uid) + '_') && f.endsWith('.json') && f !== name) {
      fs.unlinkSync(path.join(outDir, f));
      console.log('removed old', f);
    }
  }
  const full = path.join(outDir, name);
  fs.writeFileSync(full, JSON.stringify(scene));
  console.log('wrote', name, 'items', scene.items.length, 'assist=none');
  return full;
}

function main() {
  const scenes = buildScenes();
  for (const s of scenes) writeScene(s);
  if (process.argv.includes('--rebuild')) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
      encoding: 'utf8'
    });
    process.stdout.write(r.stdout || '');
    if (r.status !== 0) {
      console.error(r.stderr || '');
      process.exit(r.status || 1);
    }
  }
  // verify no assist
  for (const s of scenes) {
    const f = fs.readdirSync(outDir).find((x) => x.startsWith(s.uid + '_') && x.endsWith('.json'));
    const data = JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8'));
    const bad = (data.items || []).filter((it) => it.geometryAssist);
    if (bad.length) throw new Error('assist leaked in ' + f);
  }
  console.log(JSON.stringify({ ok: true, uids: scenes.map((s) => s.uid), note: 'no wireBoxes/solidLines' }));
}

main();

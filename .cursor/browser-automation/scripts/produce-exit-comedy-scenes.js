/**
 * 透视出馆喜剧场 1210～1212：写入单课 JSON（风格统一、戏剧摆位、感悟解析）。
 * 外接盒/助线：随后跑 bake-exit-scenes-assist.js
 *
 * 用法：node scripts/produce-exit-comedy-scenes.js --rebuild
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
    _note: '代入场：装盒+平行助线；解析以复习与提问为主'
  };
}

function insightHtml(sceneHook) {
  return (
    '<strong style="color: rgb(255, 217, 102);">出门之后 · 多练几场</strong><br><br>' +
    '馆里标本看完了。从这儿起，每场都是<strong style="color: rgb(255, 217, 102);">同一套感悟</strong>换一批戏：先找线（必要时装盒子），再看夹角偏向，再查共点和位置。<br><br>' +
    '<strong style="color: rgb(255, 217, 102);">请记住两句</strong><br>' +
    '1. 空间里一组真正平行的边，在画面上几乎都会往远处收，收到一个灭点。灭点相对主点偏哪边，只看这组边和视线的夹角往哪偏、偏多大。（夹角≈0 → 灭点贴着主点；贴着画面走、与视线垂直 → 收不到有限灭点。）<br>' +
    '2. 要让画面合透视，就查两件事：该共点的，是不是收到<strong style="color: rgb(255, 217, 102);">同一个</strong>灭点；这个灭点相对主点的位置，和「夹角偏向」是不是对得上。<br><br>' +
    sceneHook +
    '<br><br>' +
    '<strong style="color: rgb(255, 217, 102);">复习三步</strong><br>' +
    '1. 找线——找出物体的虚拟平行边（必要时先装进盒子）。<br>' +
    '2. 定偏向——看平行边和视线的夹角偏向。<br>' +
    '3. 检查灭点——同组是否共点，位置是否合理。<br><br>' +
    '转了场景请点重置再对照本场解析。'
  );
}

function mkGlb(url, pos, yawDeg, scale) {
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
    camera: camera || { pos: [2, 7, 18], target: [0, 2.2, 1], zoom: 0.7, fov: 56 },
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
  bar: '/docs/m/静物_其它_中世纪酒馆吧台套装01_opt.png',
  crates: '/docs/m/静物_其它_中世纪木桶木箱麻袋组01_opt.png',
  barrelMed: '/docs/m/静物_其它_中世纪低模木桶01_opt.png',
  mug: '/docs/m/静物_其它_中世纪低模酒杯01_opt.png',
  horse: '/docs/m/动物_Wild West Horse_opt.png',
  westBarrel: '/docs/m/静物_其它_西部木桶01_opt.png',
  woodPair: '/docs/m/静物_其它_木桶与木箱组合01_opt.png',
  pig: '/docs/m/动物_卡通泥斑猪01_opt.png',
  cat: '/docs/m/动物_卡通橘猫01_opt.png',
  coop: '/docs/m/静物_其它_低模鸡窝01_opt.png'
};

/** 组色：与助线烘焙一致 */
const GROUP = {
  A: { id: 'A', color: '#ffd400', yaw: 0 },
  B: { id: 'B', color: '#4db8e8', yaw: 18 },
  C: { id: 'C', color: '#ff4d12', yaw: -14 }
};

function buildScenes() {
  // 1210 俯视多件（旧称「酒馆夜班」已废弃）
  const s1210 = sceneShell(
    1210,
    '【透视】综合解析例1',
    '<b>综合解析例1</b>\n\n圆凳、酒杯、蔬果箱、木桶、木条箱、木箱。复习三步法；当前俯视。',
    insightHtml(
      '<strong style="color: rgb(255, 217, 102);">综合解析例1</strong><br>' +
        '打烊了。吧台还端着，货箱和麻袋却拧着朝向，木桶另开一边——像刚清过场、人跑光了。<br>' +
        '金色：吧台+酒杯同向共灭点；青色：货箱麻袋组；橙红：独个木桶。<br>' +
        '过关：三组朝向都能说清「共哪个灭点、为何偏在主点哪一侧」。'
    ),
    [
      mkGlb(M.bar, [-3.2, 0, 2.4], GROUP.A.yaw, 9.5),
      mkGlb(M.mug, [-1.1, 0, 3.6], GROUP.A.yaw, 2.2),
      mkGlb(M.crates, [1.6, 0, 2.8], GROUP.B.yaw, 5.5),
      mkGlb(M.barrelMed, [3.4, 0, 1.4], GROUP.C.yaw, 4.8)
    ],
    { pos: [1.2, 6, 17], target: [0, 6, 1.5], zoom: 0.7, fov: 56 }
  );

  // 1211 歪放与转镜（旧称「驿站午休」已废弃）
  const s1211 = sceneShell(
    1211,
    '【透视】综合解析例2',
    '<b>综合解析例2</b>\n\n马、木箱、麻袋、木桶。俯视起步；动手转成平视/仰视。',
    insightHtml(
      '<strong style="color: rgb(255, 217, 102);">综合解析例2</strong><br>' +
        '马歪着歇气，木桶和板条箱堆成「临时沙发」——牛仔像是去喝水还没回来。<br>' +
        '金色：马；青色：西部木桶；橙红：木桶+木箱组合。<br>' +
        '过关：三组各自共点；别把马和家具硬说成同一朝向。'
    ),
    [
      mkGlb(M.horse, [-2.4, 0, 3.0], GROUP.A.yaw + 8, 2.2),
      mkGlb(M.westBarrel, [0.6, 0, 2.2], GROUP.B.yaw, 3.6),
      mkGlb(M.woodPair, [3.0, 0, 2.6], GROUP.C.yaw, 4.2)
    ],
    { pos: [1.5, 6, 16], target: [0.2, 6, 2], zoom: 0.72, fov: 56 }
  );

  // 1212 共点再检（旧称「鸡窝政变」已废弃）
  const s1212 = sceneShell(
    1212,
    '【透视】综合解析例3',
    '<b>综合解析例3</b>\n\n鸡窝、蔬果箱、猫、猪、木桶、木箱、麻袋。想：何时共灭点、大转镜是否换助线。',
    insightHtml(
      '<strong style="color: rgb(255, 217, 102);">综合解析例3</strong><br>' +
        '鸡窝门口，猪堵着道，橘猫拧着身子像在开会，旁边货箱也歪了——农场政变刚开场。<br>' +
        '金色：鸡窝；青色：泥斑猪；橙红：橘猫与货箱可再细分——本场猫与货箱同偏一组便于对照，猪另开。<br>' +
        '过关：四件都能装盒或找边；说清谁跟谁同向、谁另灭点。'
    ),
    [
      mkGlb(M.coop, [-3.6, 0, 2.0], GROUP.A.yaw, 7.5),
      mkGlb(M.pig, [-0.8, 0, 3.2], GROUP.B.yaw, 5.2),
      mkGlb(M.cat, [1.8, 0, 2.6], GROUP.C.yaw, 4.0),
      mkGlb(M.crates, [3.5, 0, 1.8], GROUP.C.yaw + 4, 4.8)
    ],
    { pos: [1.0, 6, 16.5], target: [0, 6, 2], zoom: 0.7, fov: 56 }
  );

  // attach group meta for bake
  function tag(scene, groups) {
    scene.items.forEach((it, i) => {
      it._bake = groups[i];
    });
    return scene;
  }

  tag(s1210, [
    { groupId: 'A', lineColor: GROUP.A.color },
    { groupId: 'A', lineColor: GROUP.A.color },
    { groupId: 'B', lineColor: GROUP.B.color },
    { groupId: 'C', lineColor: GROUP.C.color }
  ]);
  tag(s1211, [
    { groupId: 'A', lineColor: GROUP.A.color },
    { groupId: 'B', lineColor: GROUP.B.color },
    { groupId: 'C', lineColor: GROUP.C.color }
  ]);
  tag(s1212, [
    { groupId: 'A', lineColor: GROUP.A.color },
    { groupId: 'B', lineColor: GROUP.B.color },
    { groupId: 'C', lineColor: GROUP.C.color },
    { groupId: 'C', lineColor: GROUP.C.color }
  ]);

  return [s1210, s1211, s1212];
}

function writeScene(scene) {
  const bakeTags = (scene.items || []).map((it) => it._bake || null);
  const clean = JSON.parse(JSON.stringify(scene));
  clean.items.forEach((it) => {
    delete it._bake;
  });
  // stash bake plan beside file
  const name = String(scene.uid) + '_' + scene.name + '.json';
  const full = path.join(outDir, name);
  // remove old 1210 clutter filename if different
  for (const f of fs.readdirSync(outDir)) {
    if (f.startsWith(String(scene.uid) + '_') && f.endsWith('.json') && f !== name) {
      fs.unlinkSync(path.join(outDir, f));
      console.log('removed old', f);
    }
  }
  fs.writeFileSync(full, JSON.stringify(clean));
  const planDir = path.join(repoRoot, '.cursor', 'browser-automation', 'runs', 'perspective-exit');
  fs.mkdirSync(planDir, { recursive: true });
  fs.writeFileSync(
    path.join(planDir, String(scene.uid) + '_bake-plan.json'),
    JSON.stringify({ uid: scene.uid, items: bakeTags }, null, 2)
  );
  console.log('wrote', name, 'items', clean.items.length);
  return full;
}

function main() {
  const scenes = buildScenes();
  for (const s of scenes) writeScene(s);
  if (process.argv.includes('--rebuild')) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
      encoding: 'utf8'
    });
    console.log(r.stdout || '');
    if (r.status !== 0) {
      console.error(r.stderr || '');
      process.exit(r.status || 1);
    }
  }
  console.log(JSON.stringify({ ok: true, uids: scenes.map((s) => s.uid) }));
}

main();

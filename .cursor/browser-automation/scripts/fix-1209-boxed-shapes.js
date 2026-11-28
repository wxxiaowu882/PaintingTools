/**
 * 1209：装盒子 · 代入 — 仅布置模型（本步不加 wireBoxes / solidLines）
 *
 * 保留：房子、马、汽车、阿努比斯、纸箱
 * 灭点分组（pitch=0，灭点在视平线）：
 *  A 同向：房子 + 纸箱
 *  B 偏左：马 + 汽车
 *  C 偏右：阿努比斯
 * 比例：房子最大，阿努比斯偏小，箱最小
 *
 * 用法：
 *  node scripts/fix-1209-boxed-shapes.js
 *  node scripts/fix-1209-measure-bake-assist.js   （本步只贴地+缩放，不写助线）
 *  node scripts/rebuild-geometry-index.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const DEG = Math.PI / 180;
const EYE_Y = 6;

const M = {
  car: '/docs/m/静物_车_玩具车Ford-f100_opt.png',
  anubis: '/docs/m/静物_其它_Anubis Statue_20260324195120_opt.png',
  boxes: '/docs/m/静物_其它_Paperboxes_opt.png',
  house: '/docs/m/静物_其它_tavern_medieval_house_opt.png',
  horse: '/docs/m/动物_Wild West Horse_opt.png'
};

const GROUP_A = {
  id: 'A',
  case: '同向·房+箱',
  yawDeg: 0,
  color: '#3f3f3f',
  wireColor: '#ffe566',
  lineColor: '#ffd400',
  edgeAxis: 'z',
  converge: true
};
const GROUP_B = {
  id: 'B',
  case: '偏左·马+车',
  yawDeg: 18,
  color: '#2f6f9e',
  wireColor: '#4db8e8',
  lineColor: '#4db8e8',
  edgeAxis: 'z',
  converge: true
};
const GROUP_C = {
  id: 'C',
  case: '偏右·阿努比斯',
  yawDeg: -12,
  color: '#a83212',
  wireColor: '#ff5a1f',
  lineColor: '#ff4d12',
  edgeAxis: 'z',
  converge: true
};

/**
 * 疏排 + 实际比例倾向：
 *  左后大房子；中左马与车同朝；中右小纸箱与房同朝；右侧小雕像另朝
 * targetWorld = 最长边目标世界尺寸
 */
const LAYOUT = [
  { g: GROUP_A, url: M.house, scale: 1, xz: [-6.8, 2.2], targetWorld: 5.2, role: '房子' },
  { g: GROUP_A, url: M.boxes, scale: 1, xz: [1.2, 3.0], targetWorld: 1.15, role: '纸箱' },
  { g: GROUP_B, url: M.horse, scale: 1, xz: [-4.2, -2.0], targetWorld: 2.45, role: '马' },
  { g: GROUP_B, url: M.car, scale: 1, xz: [0.2, -3.4], targetWorld: 1.55, role: '玩具车' },
  { g: GROUP_C, url: M.anubis, scale: 1, xz: [5.4, 0.6], targetWorld: 1.45, role: '阿努比斯' }
];

function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1209_') && x.endsWith('.json'));
  if (!f) throw new Error('1209 not found');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  const keepName = data.name;

  if (!data.camera) data.camera = {};
  data.camera.pos = [0, EYE_Y, 26];
  data.camera.target = [0, EYE_Y * 0.85, 0];
  data.camera.zoom = 0.68;
  data.camera.fov = 56;

  if (!data.env) data.env = {};
  data.env.hasWall = false;
  data.env.groundColor = '#241C31';
  data.env.skyColor = '#528CBC';
  data.env.groundHorizonStart = 0.36;
  data.env.groundHorizonSoft = 0.83;
  data.env.skyLightScale = 0.1;
  data.env.defaultMat = 'origin';

  if (!data.light) data.light = {};
  data.light.type = 'dir';
  data.light.azimuth = 118;
  data.light.elevation = 55;
  data.light.distance = 20;
  data.light.temp = 42;
  data.light.size = 1.5;
  data.light.intensity = 4.6;

  const items = LAYOUT.map((slot) => {
    const g = slot.g;
    const yaw = g.yawDeg * DEG;
    return {
      type: 'glb',
      url: slot.url,
      pos: [
        Number(slot.xz[0].toFixed(4)),
        1.2,
        Number(slot.xz[1].toFixed(4))
      ],
      rot: [0, Number(yaw.toFixed(6)), 0],
      scale: [1, 1, 1],
      color: g.color,
      mat: 'origin',
      annotations: [],
      _layout: {
        groupId: g.id,
        case: g.case,
        yawDeg: g.yawDeg,
        edgeAxis: g.edgeAxis,
        converge: !!g.converge,
        wireColor: g.wireColor,
        lineColor: g.lineColor,
        targetWorld: slot.targetWorld,
        role: slot.role,
        // 本步明确：不写外接盒/助线，留给用户手调后再加
        skipAssist: true
      }
    };
  });

  data.items = items;
  data.uid = '1209';
  data.name = keepName || '【透视】装进盒子';
  if (!data.meta) data.meta = {};
  data.meta.detail =
    '<b>装进盒子</b>\n\n房+箱同灭点；马另灭点；阿努比斯另灭点。外接盒与平行助线已加。';
  const kpRich =
    '<strong style="color: rgb(255, 217, 102);">【透视】装进盒子</strong>。<br><br>' +
    '本课先摆好地上静物（房 / 马 / 车 / 阿努比斯 / 纸箱），盒子与地面平行，灭点落在视平线上。<br><br>' +
    '朝向分组：<br>' +
    '· <strong style="color: rgb(255, 217, 102);">房 + 纸箱</strong> → 同一灭点<br>' +
    '· <strong style="color: rgb(255, 217, 102);">马 + 汽车</strong> → 同一灭点<br>' +
    '· <strong style="color: rgb(255, 217, 102);">阿努比斯</strong> → 另一灭点<br><br>' +
    '请牢记：<strong style="color: rgb(255, 217, 102);">先装进盒子，再量平行</strong>。';
  data.meta.keyPointsRich = kpRich;
  data.meta.keyPoints = kpRich
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  data.meta.category = '透视';

  if (!data.meta.perspectiveGuides) data.meta.perspectiveGuides = {};
  const pg = data.meta.perspectiveGuides;
  pg.enabled = true;
  pg.showHorizon = true;
  pg.showGaze = true;
  pg.showVp = true;
  pg.showVpLabel = true;
  pg.edgeGroup = 'z';
  pg.extendMode = 'all';
  pg.extendLength = 48;
  pg.lineRadius = 0.007;
  pg.lineHaloRadius = 0.012;
  pg.lineColor = '#ffd400';
  pg.lineHaloColor = '#000000';
  pg.outlineColor = '#000000';
  pg.outlineRadius = 0.014;
  pg.showEdges = false;
  pg.boxOpacity = 1;
  pg._note =
    '1209 布置阶段：5 模型、无 wireBoxes/solidLines；A房+箱 / B马+车 / C阿努比斯；showVpLabel';

  fs.writeFileSync(full, JSON.stringify(data));
  console.log(
    JSON.stringify(
      {
        ok: true,
        step: 'layout-no-assist',
        file: f,
        items: items.length,
        groups: ['A房+箱', 'B马+车', 'C阿努比斯'],
        assist: false,
        next: 'node scripts/fix-1209-measure-bake-assist.js'
      },
      null,
      2
    )
  );
}

main();

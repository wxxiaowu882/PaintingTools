/**
 * 生产「几何透视·代入法」单课 JSON（写入 docs/json/沙盒_几何体静物/）并可选重建索引。
 *
 * 用法：
 *   node .cursor/browser-automation/scripts/produce-perspective-scene.js --uid=1201 --rebuild
 *   node .cursor/browser-automation/scripts/produce-perspective-scene.js --all --rebuild
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const outDir = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  if (!hit) return fallback;
  return hit.slice(name.length + 3);
}
function hasFlag(name) {
  return process.argv.includes('--' + name);
}

const DEG = Math.PI / 180;
const EYE_Y = 6;
const GAP = 4.4;
/** 截面再缩一档（0.85×0.85）→ 空隙更大；进深长度不变 */
const BOX_SCALE = [0.7225, 0.7225, 2.15];
/** 用户指定：R21 G76 B75 */
const BOX_COLOR = '#154C4B';
/** 水平/竖直偏角：手机竖屏水平 FOV 很窄，角太大灭点会出屏 */
const YAW_OFF = 5;
const PITCH_OFF = 8;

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
    wallColor: '#c5cad0',
    // 中灰地面/天穹：衬金色辅助线；天光强度必须为 0，否则把主光分面冲平
    groundColor: '#8a8680',
    skyColor: '#5e6876',
    // 平行光主分面；略留天光，暗青绿不致死黑
    skyLightScale: 0.1,
    atmosphere: { enabled: false, density: 0.01, type: 'basic', color: '#ffffff', p1: 0, p2: 0 },
    dof: { enabled: false, aperture: 2.9, focusDistance: 10 },
    lightIndicatorEnabled: false
  };
}

function softLight() {
  // 关键：Solid 的 spot 固定瞄 (0,1,0) 近地面，眼高九宫会变成剪影。
  // 平行光（dir）按法线统一打亮整组，顶/侧/正才能分开。
  return {
    type: 'dir',
    // 略抬高：顶面更亮、竖面次之，端视九宫也能看出三个调子
    azimuth: 118,
    elevation: 55,
    distance: 20,
    temp: 42,
    size: 1.5,
    intensity: 4.6
  };
}

function camFront(z = 22, zoom = 0.78, fov = 34) {
  // fov 略放宽：竖屏手机水平可视角仍窄，但灭点偏一点还能留在画面里
  return { pos: [0, EYE_Y, z], target: [0, EYE_Y, 0], zoom, fov };
}

/** 3×3：列左右、行上下；可选统一旋转（度） */
function nineGridItems(opts) {
  const {
    yawDeg = 0,
    pitchDeg = 0,
    rollDeg = 0,
    gap = GAP,
    eyeY = EYE_Y,
    z = 0,
    color = BOX_COLOR,
    perCell = null
  } = opts || {};
  const items = [];
  let i = 0;
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      let yaw = yawDeg;
      let pitch = pitchDeg;
      let roll = rollDeg;
      let cz = z;
      let ccol = color;
      if (typeof perCell === 'function') {
        const o = perCell({ row, col, index: i }) || {};
        if (o.yawDeg != null) yaw = o.yawDeg;
        if (o.pitchDeg != null) pitch = o.pitchDeg;
        if (o.rollDeg != null) roll = o.rollDeg;
        if (o.z != null) cz = o.z;
        if (o.color) ccol = o.color;
      }
      items.push({
        type: 'builtin',
        shape: 'cube',
        pos: [col * gap, eyeY + row * gap, cz],
        rot: [pitch * DEG, yaw * DEG, roll * DEG],
        scale: BOX_SCALE.slice(),
        color: ccol,
        annotations: []
      });
      i++;
    }
  }
  return items;
}

function leader(text, localPos, dxN, dyN, normal) {
  return {
    id: 'anno_persp_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6),
    annotationKind: 'leader',
    text,
    detailText: '',
    collapsed: false,
    color: '#c8c2b8',
    dx: dxN * 1728,
    dy: dyN * 1035,
    dxN,
    dyN,
    dxW: dxN * 4,
    dyW: dyN * 3,
    localPos,
    localNormal: normal || [0, 0, 1],
    baseDist: 18,
    baseScale: 1
  };
}

function guides(edgeGroup, extra) {
  return Object.assign(
    {
      enabled: true,
      showHorizon: true,
      showGaze: true,
      showVp: true,
      edgeGroup: edgeGroup || 'z',
      extendMode: 'all',
      extendLength: 56,
      lineRadius: 0.018,
      lineHaloRadius: 0.034,
      lineColor: '#ffe566',
      lineHaloColor: '#000000',
      outlineColor: '#000000',
      outlineRadius: 0.032,
      showEdges: true,
      boxOpacity: 1
    },
    extra || {}
  );
}

function sceneShell(uid, name, detail, keyPointsRich, items, camera, g) {
  // 视点/灭点只用叠层文字；场景内经典引出线一律清空（解析文案仍保留）
  const cleanedItems = (items || []).map((it) => {
    const next = Object.assign({}, it);
    next.annotations = [];
    return next;
  });
  return {
    name,
    thumbnail: '',
    camera: camera || camFront(),
    light: softLight(),
    env: baseEnv(),
    crop: { enabled: false },
    items: cleanedItems,
    groundAnnotations: [],
    groundNormArrows: [],
    groundPolygon3ds: [],
    groundColorSampleAnnotations: [],
    meta: {
      detail,
      category: '透视',
      keyPoints: plainFromRich(keyPointsRich),
      keyPointsRich,
      perspectiveGuides: g
    },
    uid: String(uid)
  };
}

function kp(title, bodyHtml) {
  return (
    '<strong style="color: rgb(255, 217, 102);">' +
    title +
    '</strong>。<br><br>' +
    bodyHtml
  );
}

const SPECS = {
  1201: () => {
    const items = nineGridItems({ yawDeg: 0, pitchDeg: 0 });
    items[4].annotations = [
      leader('进深边 ∥ 视线', [0, 0.2, 1.5], -0.12, -0.14),
      leader('九格共用灭点', [0.2, 0.6, 1.5], 0.14, -0.18)
    ];
    return sceneShell(
      1201,
      '【透视】九宫 · 同向（夹角零）',
      '<b>同向（夹角零）</b>\n\n进深边 ∥ 视线 → 灭点落在视线落点一带；九格共用。',
      kp(
        '【透视】九宫 · 同向（夹角零）',
        '眼前是 <strong style="color: rgb(255, 217, 102);">3×3 九个一样的长方体</strong>（朝屏幕的面略小、进深拉长），彼此平行；它们的<strong style="color: rgb(255, 217, 102);">进深边与视线同向</strong>（夹角≈0）。<br><br>' +
          '请对照画面上的辅助：<br>' +
          '1. <strong style="color: rgb(255, 217, 102);">视平线</strong>——过眼睛高度；上排在线之上，下排在线之下，中排贴近眼高。<br>' +
          '2. <strong style="color: rgb(255, 217, 102);">视线落点</strong>——正前方；本场进深边的灭点就落在这一带。<br>' +
          '3. <strong style="color: rgb(255, 217, 102);">金色延长线</strong>——各盒同一组进深边的延长，奔向<strong style="color: rgb(255, 217, 102);">同一个灭点</strong>。<br>' +
          '4. 左右竖边、上下横边若仍贴着画面走，会显得不怎么收——后面专场讲「垂直·不收」。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">边与视线同向 → 灭点落在视线落点一带；同向的盒子共用灭点</strong>。<br><br>' +
          '下一站：物体朝向相对视线<strong style="color: rgb(255, 217, 102);">水平偏左</strong>。'
      ),
      items,
      camFront(),
      guides('z')
    );
  },

  1202: () => {
    // 物体绕 Y 正转：进深边相对视线水平偏 → 灭点偏左（角小，手机仍见灭点）
    const yaw = YAW_OFF;
    const items = nineGridItems({ yawDeg: yaw, pitchDeg: 0 });
    items[4].annotations = [leader('夹角偏左 → 灭点偏左', [0, 0.3, 1.5], 0.12, -0.16)];
    return sceneShell(
      1202,
      '【透视】九宫 · 水平偏左',
      '<b>水平偏左</b>\n\n平视固定；物体朝向相对视线水平偏左 → 灭点朝左偏。',
      kp(
        '【透视】九宫 · 水平偏左',
        '视线仍大体<strong style="color: rgb(255, 217, 102);">平视</strong>（与地面平行），变的是<strong style="color: rgb(255, 217, 102);">物体朝向</strong>。<br><br>' +
          '九宫彼此仍平行，但进深边相对视线有了<strong style="color: rgb(255, 217, 102);">水平夹角（偏左）</strong>。<br>' +
          '请看金色延长线：它们不再奔向画面正中的视线落点，而是<strong style="color: rgb(255, 217, 102);">朝左偏</strong>——灭点跟着夹角偏向走。<br>' +
          '九格仍然<strong style="color: rgb(255, 217, 102);">共用同一个灭点</strong>。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">夹角偏左，灭点偏左</strong>。不要说成「仰视/俯视」。'
      ),
      items,
      camFront(),
      guides('z')
    );
  },

  1203: () => {
    const yaw = -YAW_OFF;
    const items = nineGridItems({ yawDeg: yaw, pitchDeg: 0 });
    items[4].annotations = [leader('夹角偏右 → 灭点偏右', [0, 0.3, 1.5], -0.12, -0.16)];
    return sceneShell(
      1203,
      '【透视】九宫 · 水平偏右',
      '<b>水平偏右</b>\n\n平视固定；物体朝向相对视线水平偏右 → 灭点朝右偏。',
      kp(
        '【透视】九宫 · 水平偏右',
        '与上一场对称：仍是平视，只改物体朝向。<br><br>' +
          '进深边相对视线<strong style="color: rgb(255, 217, 102);">水平偏右</strong> → 金色延长线的灭点<strong style="color: rgb(255, 217, 102);">朝右偏</strong>。<br>' +
          '九格仍共用灭点。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">夹角偏右，灭点偏右</strong>。与偏左是同一关系、相反偏向——所以分两场，标签才不糊。'
      ),
      items,
      camFront(),
      guides('z')
    );
  },

  1204: () => {
    // 物体绕 X 负转：进深边相对视线偏上（角小，灭点不冲出屏顶）
    const pitch = -PITCH_OFF;
    const items = nineGridItems({ yawDeg: 0, pitchDeg: pitch });
    items[4].annotations = [leader('夹角偏上 → 灭点偏上', [0, 0.2, 1.5], 0.1, -0.18)];
    return sceneShell(
      1204,
      '【透视】九宫 · 竖直偏上',
      '<b>竖直偏上</b>\n\n平视固定；物体朝向使相关平行边相对视线偏上 → 灭点朝上偏。',
      kp(
        '【透视】九宫 · 竖直偏上',
        '视线仍平视，物体<strong style="color: rgb(255, 217, 102);">翘转</strong>，使进深边相对视线产生<strong style="color: rgb(255, 217, 102);">竖直方向的夹角（偏上）</strong>。<br><br>' +
          '请看延长线：灭点<strong style="color: rgb(255, 217, 102);">朝上偏</strong>，不一定还贴在视平线上的「正中」。<br>' +
          '解析只说<strong style="color: rgb(255, 217, 102);">夹角偏上</strong>——<strong style="color: rgb(255, 217, 102);">不要</strong>把它叫成「仰视透视」。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">夹角偏上，灭点偏上</strong>。'
      ),
      items,
      camFront(),
      guides('z')
    );
  },

  1205: () => {
    const pitch = PITCH_OFF;
    const items = nineGridItems({ yawDeg: 0, pitchDeg: pitch });
    items[4].annotations = [leader('夹角偏下 → 灭点偏下', [0, 0.2, 1.5], -0.1, -0.18)];
    return sceneShell(
      1205,
      '【透视】九宫 · 竖直偏下',
      '<b>竖直偏下</b>\n\n平视固定；相关平行边相对视线偏下 → 灭点朝下偏。',
      kp(
        '【透视】九宫 · 竖直偏下',
        '与偏上场对称：平视 + 物体朝向变。<br><br>' +
          '进深边相对视线<strong style="color: rgb(255, 217, 102);">偏下</strong> → 灭点<strong style="color: rgb(255, 217, 102);">朝下偏</strong>。<br>' +
          '只用「偏下」，不用「俯视透视」「偏地」。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">夹角偏下，灭点偏下</strong>。'
      ),
      items,
      camFront(),
      guides('z')
    );
  },

  1206: () => {
    const items = nineGridItems({ yawDeg: YAW_OFF, pitchDeg: -PITCH_OFF });
    items[4].annotations = [leader('斜向混合：灭点跟着偏', [0, 0.25, 1.5], 0.12, -0.17)];
    // 另加一簇轻微斜放示范（侧旁）
    items.push({
      type: 'builtin',
      shape: 'cube',
      pos: [10.5, EYE_Y, 2],
      rot: [6 * DEG, 8 * DEG, 4 * DEG],
      scale: BOX_SCALE.slice(),
      color: BOX_COLOR,
      annotations: [leader('斜放：灭点可离视平线', [0, 0.4, 1.5], 0.1, -0.12)]
    });
    return sceneShell(
      1206,
      '【透视】夹角可斜 · 灭点跟着偏',
      '<b>斜向混合偏</b>\n\n不限正交；灭点跟着任意夹角偏向走；斜放仍属「有夹角」。',
      kp(
        '【透视】夹角可斜 · 灭点跟着偏',
        '前面四场是标本：偏左 / 偏右 / 偏上 / 偏下。<br>' +
          '现实里大多数是<strong style="color: rgb(255, 217, 102);">斜向混合</strong>（例如又偏左又偏上）。<br><br>' +
          '本场九宫同时带水平与竖直夹角：灭点<strong style="color: rgb(255, 217, 102);">跟着这个斜向偏向走</strong>，不必先拆成「正交四种」。<br>' +
          '旁边另有一只<strong style="color: rgb(255, 217, 102);">斜放</strong>的盒子：边不再水平时，灭点也可以<strong style="color: rgb(255, 217, 102);">离开视平线</strong>——仍属「有夹角」，不是第三大类。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">不管朝哪个方向偏，灭点就朝那个方向偏</strong>。'
      ),
      items,
      camFront(26, 0.62, 30),
      guides('z', { extendMode: 'corners', extendLength: 56 })
    );
  },

  1207: () => {
    // 展示「贴画面不收」：延长局部 X（左右边）——相对平视相机，这些边平行于画面 → 延长线互不汇聚
    const items = nineGridItems({ yawDeg: 0, pitchDeg: 0 });
    items[4].annotations = [
      leader('贴画面走 → 不收', [1.5, 0.2, 0], 0.14, -0.12, [1, 0, 0]),
      leader('微转出夹角才汇聚', [-0.2, 0.5, 1.5], -0.14, -0.16)
    ];
    // 右侧对照：微转后同组边开始收
    const compare = nineGridItems({
      yawDeg: YAW_OFF,
      pitchDeg: 0,
      z: 0,
      gap: GAP,
      eyeY: EYE_Y,
      color: BOX_COLOR
    });
    // 把对照九宫挪到右侧，避免重叠：改写 pos
    compare.forEach((it) => {
      it.pos[0] += 14;
      it.color = BOX_COLOR;
    });
    // 只留对照九宫中间一行三只，避免太挤
    const compareRow = compare.filter((_, idx) => Math.floor(idx / 3) === 1);
    compareRow[1].annotations = [leader('一有夹角 → 开始收', [0, 0.2, 1.5], 0.1, -0.14)];
    const all = items.concat(compareRow);
    return sceneShell(
      1207,
      '【透视】与目光垂直 · 不收',
      '<b>垂直·不收</b>\n\n平行边贴着画面走 → 无有限灭点；微转出夹角 → 回到「有夹角」。',
      kp(
        '【透视】与目光垂直 · 不收',
        '第三大类：这组平行边<strong style="color: rgb(255, 217, 102);">贴着画面走</strong>（相对目光「横着走」）→ <strong style="color: rgb(255, 217, 102);">没有有限灭点</strong>，延长线<strong style="color: rgb(255, 217, 102);">互不汇聚</strong>。<br><br>' +
          '左边九宫：金色线沿<strong style="color: rgb(255, 217, 102);">左右方向</strong>延长——看起来仍平行，不是画错了。<br>' +
          '右边对照：同一组关系一旦<strong style="color: rgb(255, 217, 102);">转出夹角</strong>，线就开始收向灭点（回到第二大类）。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">贴着画面走的边，不收</strong>。'
      ),
      all,
      camFront(28, 0.55, 32),
      guides('x', { extendMode: 'all', extendLength: 56, lineColor: '#8fd3ff' })
    );
  },

  1208: () => {
    // 总览：三簇各 3 只，对应三大情况
    const mk = (ox, yaw, pitch, color) => {
      const arr = [];
      for (let i = -1; i <= 1; i++) {
        arr.push({
          type: 'builtin',
          shape: 'cube',
          pos: [ox + i * 3.6, EYE_Y, 0],
          rot: [pitch * DEG, yaw * DEG, 0],
          scale: BOX_SCALE.slice(),
          color,
          annotations: []
        });
      }
      return arr;
    };
    const a = mk(-10, 0, 0, BOX_COLOR);
    a[1].annotations = [leader('① 同向', [0, 0.3, 1.5], 0, -0.2)];
    const b = mk(0, YAW_OFF, -PITCH_OFF, BOX_COLOR);
    b[1].annotations = [leader('② 有夹角', [0, 0.3, 1.5], 0.08, -0.2)];
    const c = mk(10, 0, 0, BOX_COLOR);
    c[1].annotations = [leader('③ 垂直·不收', [1.5, 0.2, 0], 0.12, -0.16, [1, 0, 0])];
    const items = a.concat(b, c);
    return sceneShell(
      1208,
      '【透视】三大情况与三步',
      '<b>总览</b>\n\n①同向 ②有夹角 ③垂直不收；实操：找线→定偏向→归同点。',
      kp(
        '【透视】三大情况与三步',
        '把前面看过的收成三条：<br><br>' +
          '<strong style="color: rgb(255, 217, 102);">① 同向</strong>——视线 ∥ 该组平行边 → 灭点落在视线落点一带。<br>' +
          '<strong style="color: rgb(255, 217, 102);">② 有夹角</strong>——有夹角 → 灭点朝偏向那一侧偏（含斜向混合）。<br>' +
          '<strong style="color: rgb(255, 217, 102);">③ 垂直·不收</strong>——边贴画面走 → 无有限灭点。<br><br>' +
          '实操三步：<br>' +
          '1. <strong style="color: rgb(255, 217, 102);">找线</strong>——找出虚拟平行边（必要时先装进盒子）。<br>' +
          '2. <strong style="color: rgb(255, 217, 102);">定偏向</strong>——看夹角：同向 / 偏左·右·上·下或斜向 / 不收。<br>' +
          '3. <strong style="color: rgb(255, 217, 102);">归同点</strong>——物体间若同向，延长线必须湮灭到同一个点。<br><br>' +
          '书上的一点 / 两点 / 三点，只是对照外号，不是另一套物理。'
      ),
      items,
      camFront(30, 0.5, 34),
      guides('z', { extendMode: 'one', extendLength: 16, showEdges: true })
    );
  },

  1209: () => {
    const items = nineGridItems({
      perCell: ({ index }) => {
        // 6 同向，3 改朝向
        if (index === 2 || index === 4 || index === 6) {
          return { yawDeg: index === 4 ? -YAW_OFF : YAW_OFF + 2, pitchDeg: index === 6 ? -PITCH_OFF : 0, color: BOX_COLOR };
        }
        return { yawDeg: 0, pitchDeg: 0, color: BOX_COLOR };
      }
    });
    items[0].annotations = [leader('这几只同向 → 应共点', [0, 0.3, 1.5], -0.1, -0.16)];
    items[4].annotations = [leader('这只不同向 → 不共点', [0, 0.3, 1.5], 0.12, -0.16)];
    return sceneShell(
      1209,
      '【透视】有的同向有的不同向',
      '<b>桥·部分同向</b>\n\n练步骤3：谁该共用灭点，谁不该。',
      kp(
        '【透视】有的同向有的不同向',
        '九宫里<strong style="color: rgb(255, 217, 102);">多数仍同向</strong>，少数改了朝向。<br><br>' +
          '请自己指：哪些盒子的进深边彼此平行，延长线该<strong style="color: rgb(255, 217, 102);">归到同一灭点</strong>？哪些已经不同向，<strong style="color: rgb(255, 217, 102);">不该硬共点</strong>？<br><br>' +
          '过关：能说清「谁和谁共点、谁不共点」——这就是实操第三步。'
      ),
      items,
      camFront(),
      guides('z', { extendMode: 'all', extendLength: 18 })
    );
  },

  1210: () => {
    const seeds = [
      [0, 0],
      [YAW_OFF, 0],
      [-YAW_OFF, 0],
      [0, -PITCH_OFF],
      [0, PITCH_OFF],
      [12, -10],
      [-12, 10],
      [YAW_OFF + 2, 8],
      [-10, -PITCH_OFF]
    ];
    const items = nineGridItems({
      perCell: ({ index }) => {
        const s = seeds[index] || [10, -10];
        return { yawDeg: s[0], pitchDeg: s[1], color: BOX_COLOR };
      }
    });
    items[4].annotations = [leader('逐个代入：同向/偏向/不收', [0, 0.35, 1.5], 0.1, -0.18)];
    return sceneShell(
      1210,
      '【透视】朝向随机 · 代入',
      '<b>桥·随机代入</b>\n\n对每只盒子走三步，归到馆里短名（可混合）。',
      kp(
        '【透视】朝向随机 · 代入',
        '朝向打乱了。请对<strong style="color: rgb(255, 217, 102);">每一只</strong>盒子：<br>' +
          '1. 找出它的进深平行边；<br>' +
          '2. 判断相对视线：同向，还是偏左/右/上/下，或斜向混合；<br>' +
          '3. 再看它和邻居是否同向、该不该共点。<br><br>' +
          '允许「混合」标签。过关：每只都能归到馆里见过的情况。'
      ),
      items,
      camFront(24, 0.68, 30),
      guides('z', { extendMode: 'corners', extendLength: 16 })
    );
  },

  1211: () => {
    // 外接盒用虚线框（dashedLines），避免实体盒挡住圆柱/圆锥
    function boxDashed(hx, hy, hz, color) {
      const corners = [
        [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
        [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]
      ];
      const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7]
      ];
      return edges.map((e, i) => ({
        id: 'boxdash_' + i + '_' + Math.floor(Math.random() * 1e5),
        color: color || '#7eb6ff',
        kind: 'bezier',
        strokeWidth: 1.6,
        opacity: 0.85,
        projected: true,
        points: [
          { pos: corners[e[0]], norm: [0, 1, 0] },
          { pos: corners[e[1]], norm: [0, 1, 0] }
        ]
      }));
    }
    const items = [
      {
        type: 'builtin',
        shape: 'cylinder',
        pos: [-5.2, 2, 0],
        rot: [0, 18 * DEG, 0],
        scale: [1, 1, 1],
        color: '#e8e4dc',
        annotations: [leader('圆柱：先找轴线 / 外接盒', [0, 1.4, 1.5], 0.12, -0.16)],
        dashedLines: boxDashed(1.65, 2.05, 1.65, '#8fd3ff')
      },
      {
        type: 'builtin',
        shape: 'cone',
        pos: [5.2, 2, 0],
        rot: [0, -14 * DEG, 0],
        scale: [1, 1, 1],
        color: '#e4ded4',
        annotations: [leader('圆锥：同样先装盒子', [0, 1.2, 1.5], -0.12, -0.16)],
        dashedLines: boxDashed(2.15, 2.05, 2.15, '#8fd3ff')
      },
      {
        type: 'builtin',
        shape: 'intersect_cube',
        pos: [0, 2, -0.6],
        rot: [0, YAW_OFF * DEG, 0],
        scale: [0.95, 0.95, 0.95],
        color: '#ddd6ca',
        annotations: [leader('复杂形：外接盒上量夹角', [0, 1.8, 1.4], 0.08, -0.18)],
        dashedLines: boxDashed(2.4, 2.15, 2.4, '#e8c96a')
      }
    ];
    return sceneShell(
      1211,
      '【透视】装盒子 · 代入',
      '<b>出馆·装盒子</b>\n\n先给外接长方体打夹角标签，再看物体。',
      kp(
        '【透视】装盒子 · 代入',
        '圆柱、圆锥、穿插体没有「整组方边」那么直观。<br>' +
          '做法：先想象（或对照）一只<strong style="color: rgb(255, 217, 102);">外接长方体盒子</strong>（画面里的线框），在盒子上走三步：找线 → 定偏向 → 归同点。<br><br>' +
          '请先给<strong style="color: rgb(255, 217, 102);">盒子</strong>归类，再看真实形体。<br><br>' +
          '请牢记：<strong style="color: rgb(255, 217, 102);">先装进盒子，再量平行</strong>。'
      ),
      items,
      { pos: [0, 5.2, 17], target: [0, 2.2, 0], zoom: 0.72, fov: 30 },
      guides('z', { extendMode: 'all', extendLength: 10, showHorizon: true, showGaze: true, showEdges: false })
    );
  },

  1212: () => {
    // 杂物台：多用内置几何拼「静物感」；无直边用球
    const items = [
      {
        type: 'builtin',
        shape: 'cylinder',
        pos: [-3.2, 2, 1.2],
        rot: [0, 15 * DEG, 0],
        scale: [0.85, 0.85, 0.85],
        color: '#d9cfc3',
        annotations: [leader('罐：轴 + 外接盒', [0, 1.2, 1.2], -0.1, -0.14)]
      },
      {
        type: 'builtin',
        shape: 'cube',
        pos: [-3.2, 2, 1.2],
        rot: [0, 15 * DEG, 0],
        scale: [0.95, 1.15, 0.95],
        color: BOX_COLOR,
        annotations: []
      },
      {
        type: 'builtin',
        shape: 'sphere',
        pos: [0.2, 2, 0.5],
        rot: [0, 0, 0],
        scale: [0.7, 0.7, 0.7],
        color: '#c4a574',
        annotations: [leader('球：无直边组', [0, 1.2, 1.5], 0.1, -0.14)]
      },
      {
        type: 'builtin',
        shape: 'cube',
        pos: [3.4, 1.5, -0.4],
        rot: [0, -YAW_OFF * DEG, 0],
        scale: [1.2, 0.55, 0.8],
        color: BOX_COLOR,
        annotations: [leader('矮盒：直接量三组边', [0, 0.6, 1.2], 0.12, -0.12)]
      },
      {
        type: 'builtin',
        shape: 'prism',
        pos: [1.2, 2, -2.8],
        rot: [0, (YAW_OFF + 2) * DEG, 0],
        scale: [0.9, 0.9, 0.9],
        color: '#d2cbbf',
        annotations: [leader('棱柱：多组平行，逐组判', [0, 1.2, 1.2], -0.08, -0.16)]
      },
      {
        type: 'builtin',
        shape: 'cone',
        pos: [-1.5, 2, -2.2],
        rot: [0, -10 * DEG, 0],
        scale: [0.75, 0.75, 0.75],
        color: '#d8d0c4',
        annotations: []
      }
    ];
    return sceneShell(
      1212,
      '【透视】杂物台 · 代入',
      '<b>出馆·杂物台</b>\n\n对每件走三步；球等无直边组单独标明。',
      kp(
        '【透视】杂物台 · 代入',
        '把馆里学的用到「像静物」的一堆东西上。<br><br>' +
          '罐 / 棱柱 / 矮盒：找平行边或外接盒，再定夹角偏向，再问该不该共点。<br>' +
          '球：<strong style="color: rgb(255, 217, 102);">没有直边平行组</strong>，几何透视的灭点尺子用不上——改用别的深度线索，或只处理旁边有边的物体。<br><br>' +
          '过关：每件都能代入（或明确标「无直边组」）。'
      ),
      items,
      { pos: [2, 7, 16], target: [0, 1.8, -0.5], zoom: 0.68, fov: 32 },
      guides('z', { extendMode: 'all', extendLength: 12, showEdges: true })
    );
  }
};

function writeScene(uid) {
  const factory = SPECS[String(uid)];
  if (!factory) {
    throw new Error('No SPEC for uid=' + uid + '. Implemented: ' + Object.keys(SPECS).join(','));
  }
  const scene = factory();
  const safeName = String(scene.name).replace(/[\\/:*?"<>|]/g, ' ').trim();
  const fileName = String(uid) + '_' + safeName + '.json';
  const outPath = path.join(outDir, fileName);

  for (const f of fs.readdirSync(outDir)) {
    if (!f.endsWith('.json') || f === '沙盒_几何体静物.json') continue;
    if (!f.startsWith(String(uid) + '_')) continue;
    const full = path.join(outDir, f);
    if (full === outPath) continue;
    try {
      const j = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (String(j.uid) === String(uid)) fs.unlinkSync(full);
    } catch (_e) {}
  }

  fs.writeFileSync(outPath, JSON.stringify(scene, null, 2), 'utf8');
  return { outPath, scene };
}

function rebuild() {
  const script = path.join(__dirname, 'rebuild-geometry-index.js');
  const r = spawnSync(process.execPath, [script], { cwd: repoRoot, encoding: 'utf8' });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) throw new Error('rebuild failed');
}

function main() {
  if (hasFlag('all')) {
    const uids = Object.keys(SPECS).sort((a, b) => Number(a) - Number(b));
    const outs = [];
    for (const uid of uids) {
      const { outPath, scene } = writeScene(uid);
      outs.push({ uid, name: scene.name, outPath });
      console.log('[ok]', uid, scene.name);
    }
    if (hasFlag('rebuild')) rebuild();
    console.log(JSON.stringify({ ok: true, count: outs.length, outs }, null, 2));
    return;
  }
  const uid = arg('uid', '');
  if (!uid) {
    console.error('Need --uid=1201 or --all');
    process.exit(1);
  }
  const { outPath, scene } = writeScene(uid);
  console.log(JSON.stringify({ ok: true, uid, name: scene.name, outPath }, null, 2));
  if (hasFlag('rebuild')) rebuild();
}

main();

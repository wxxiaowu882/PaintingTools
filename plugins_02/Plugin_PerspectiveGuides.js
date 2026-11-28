/**
 * Plugin_PerspectiveGuides — 几何透视课：
 * - 动态视平线 / 主点 / 灭点（屏幕叠层）
 * - 定向平行边：场景内 3D 细圆柱（贴棱、depthTest 可被盒子挡住）向灭点延长
 * - 盒子用系统 MeshPhysical 受光，插件不改面色
 *
 * meta.perspectiveGuides = {
 *   enabled, showHorizon, showGaze, showVp, showVpLabel (默认 true；false 只留灭点圆点、不要「灭点」字),
 *   edgeGroup: 'z'|'x'|'y',
 *   extendMode: 'all'|'corners'|'one',
 *   extendLength, lineRadius, lineHaloRadius, lineColor, lineHaloColor,
 *   showEdges
 * }
 * 灭点叠层：按盒子/助线宿主朝向聚类，可同时标多个灭点（同符号）；单朝向课仍只显示一个。
 * showEdges=false 且无内置立方体时（如 1209 GLB+wireBoxes），改从 GeometryAssist 宿主取朝向。
 * 若宿主已有 geometryAssist.solidLines（平行助线）：灭点方向优先跟助线 a→b，与画面上延长棱一致。
 */
import * as THREE from 'three';

const HALF = 1.5; // builtin cube BoxGeometry(3,3,3) 局部半边
const GROUP_NAME = 'PerspectiveGuideEdgeSticks';

function readGuides(sceneData) {
    const m = sceneData && sceneData.meta;
    const g = m && m.perspectiveGuides;
    if (!g || g.enabled === false) return null;
    return g;
}

/** 立方体全部 12 条棱（用于描边分面） */
function allBoxEdgesLocal() {
    const h = HALF;
    const c = [
        [-h, -h, -h], [h, -h, -h], [h, h, -h], [-h, h, -h],
        [-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]
    ];
    const e = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7]
    ];
    return e.map((p) => ({ a: c[p[0]], b: c[p[1]] }));
}

function edgePairsLocal(axis) {
    const a = String(axis || 'z').toLowerCase();
    const h = HALF;
    if (a === 'x') {
        return [
            { a: [-h, -h, -h], b: [h, -h, -h] },
            { a: [-h, -h, h], b: [h, -h, h] },
            { a: [-h, h, -h], b: [h, h, -h] },
            { a: [-h, h, h], b: [h, h, h] }
        ];
    }
    if (a === 'y') {
        return [
            { a: [-h, -h, -h], b: [-h, h, -h] },
            { a: [h, -h, -h], b: [h, h, -h] },
            { a: [-h, -h, h], b: [-h, h, h] },
            { a: [h, -h, h], b: [h, h, h] }
        ];
    }
    return [
        { a: [-h, -h, -h], b: [-h, -h, h] },
        { a: [h, -h, -h], b: [h, -h, h] },
        { a: [-h, h, -h], b: [-h, h, h] },
        { a: [h, h, -h], b: [h, h, h] }
    ];
}

function parseColor(hex, fallback) {
    try {
        return new THREE.Color(hex || fallback);
    } catch (_e) {
        return new THREE.Color(fallback);
    }
}

window.PerspectiveGuidesManager = {
    pluginId: 'Plugin_PerspectiveGuides',
    _overlay: null,
    _svg: null,
    _horizonEl: null,
    _gazeEl: null,
    _vpEl: null,
    _labelH: null,
    _labelG: null,
    _labelVp: null,
    _vpMarkers: null, // [{dot,label}, ...] 多灭点池；首项即 _vpEl/_labelVp
    _lastUid: null,
    _pendingRebuild: false,
    _opacityAppliedUid: null,
    _stickGroup: null,
    _stickGeo: null,
    _stickMat: null,
    _haloGeo: null,
    _haloMat: null,
    _vpDir: null,
    _tmpA: new THREE.Vector3(),
    _tmpB: new THREE.Vector3(),
    _tmpD: new THREE.Vector3(),
    _tmpP: new THREE.Vector3(),
    _tmpMid: new THREE.Vector3(),
    _tmpV4: new THREE.Vector4(),
    _yAxis: new THREE.Vector3(0, 1, 0),

    getSceneGroup: function () {
        try {
            if (window.__solidHost && typeof window.__solidHost.getSceneGroup === 'function') {
                return window.__solidHost.getSceneGroup();
            }
        } catch (_e) {}
        return null;
    },

    getScene: function () {
        try {
            if (window.__solidHost && typeof window.__solidHost.getScene === 'function') {
                return window.__solidHost.getScene();
            }
        } catch (_e) {}
        return window.scene || null;
    },

    getCamera: function () {
        try {
            if (window.__solidHost && typeof window.__solidHost.getCamera === 'function') {
                return window.__solidHost.getCamera();
            }
        } catch (_e) {}
        return window.camera || null;
    },

    getControls: function () {
        try {
            if (window.__solidHost && typeof window.__solidHost.getControls === 'function') {
                return window.__solidHost.getControls();
            }
        } catch (_e) {}
        return window.controls || null;
    },

    ensureOverlay: function () {
        // 叠层必须低于生产端左右栏（z≈500）与底栏（z≈100），避免视平线盖住面板
        const OVERLAY_Z = '80';
        const HORIZON_CSS = 'position:absolute;left:0;right:0;height:0;border-top:2px dashed rgba(160,220,255,0.92);box-shadow:none;transform:translateY(-50%);';
        if (this._overlay && this._svg) {
            this._overlay.style.zIndex = OVERLAY_Z;
            if (this._horizonEl) {
                this._horizonEl.style.borderTop = '2px dashed rgba(160,220,255,0.92)';
                this._horizonEl.style.boxShadow = 'none';
            }
            return;
        }
        if (this._overlay && !this._svg) {
            try { this._overlay.remove(); } catch (_e) {}
            this._overlay = null;
        }
        const root = document.createElement('div');
        root.id = 'perspective-guides-overlay';
        root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:' + OVERLAY_Z + ';display:none;';

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '100%');
        svg.setAttribute('height', '100%');
        svg.style.cssText = 'position:absolute;inset:0;overflow:visible;';
        root.appendChild(svg);

        const horizon = document.createElement('div');
        horizon.style.cssText = HORIZON_CSS;
        const gaze = document.createElement('div');
        gaze.style.cssText = 'position:absolute;width:22px;height:22px;margin:-11px 0 0 -11px;border:3px solid rgba(255,170,110,1);border-radius:50%;background:rgba(255,140,80,0.35);box-shadow:0 0 12px rgba(255,140,80,0.9);';
        const VP_DOT_CSS = 'position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border:3px solid rgba(255,230,120,1);border-radius:50%;background:rgba(255,220,80,0.45);box-shadow:0 0 14px rgba(255,220,80,0.95);display:none;';
        const VP_LABEL_CSS = 'position:absolute;padding:3px 8px;border-radius:6px;background:rgba(60,50,10,0.78);transform:translate(14px,10px);font:13px/1.2 "Microsoft YaHei","PingFang SC",sans-serif;color:#fff3b0;text-shadow:0 1px 2px rgba(0,0,0,0.8);white-space:nowrap;display:none;';

        const labelH = document.createElement('div');
        labelH.textContent = '视平线';
        labelH.style.cssText = 'position:absolute;left:12px;padding:3px 8px;border-radius:6px;background:rgba(20,40,70,0.72);transform:translateY(-130%);font:13px/1.2 "Microsoft YaHei","PingFang SC",sans-serif;color:#d7ecff;text-shadow:0 1px 2px rgba(0,0,0,0.8);';
        const labelG = document.createElement('div');
        labelG.textContent = '主点';
        labelG.style.cssText = 'position:absolute;padding:3px 8px;border-radius:6px;background:rgba(70,35,15,0.75);transform:translate(14px,-22px);font:13px/1.2 "Microsoft YaHei","PingFang SC",sans-serif;color:#ffe0c8;text-shadow:0 1px 2px rgba(0,0,0,0.8);white-space:nowrap;';
        const vp = document.createElement('div');
        vp.style.cssText = VP_DOT_CSS;
        const labelVp = document.createElement('div');
        labelVp.textContent = '灭点';
        labelVp.style.cssText = VP_LABEL_CSS;

        root.appendChild(horizon);
        root.appendChild(labelH);
        root.appendChild(gaze);
        root.appendChild(labelG);
        root.appendChild(vp);
        root.appendChild(labelVp);
        document.body.appendChild(root);

        this._overlay = root;
        this._svg = svg;
        this._horizonEl = horizon;
        this._gazeEl = gaze;
        this._vpEl = vp;
        this._labelH = labelH;
        this._labelG = labelG;
        this._labelVp = labelVp;
        this._vpDotCss = VP_DOT_CSS;
        this._vpLabelCss = VP_LABEL_CSS;
        this._vpMarkers = [{ dot: vp, label: labelVp }];
    },

    /** 保证至少 n 个灭点圆点+标签（符号与首个灭点一致） */
    ensureVpMarkerCount: function (n) {
        this.ensureOverlay();
        if (!this._vpMarkers) this._vpMarkers = [{ dot: this._vpEl, label: this._labelVp }];
        const need = Math.max(0, n | 0);
        while (this._vpMarkers.length < need) {
            const dot = document.createElement('div');
            dot.style.cssText = this._vpDotCss || this._vpEl.style.cssText;
            const label = document.createElement('div');
            label.textContent = '灭点';
            label.style.cssText = this._vpLabelCss || this._labelVp.style.cssText;
            this._overlay.appendChild(dot);
            this._overlay.appendChild(label);
            this._vpMarkers.push({ dot, label });
        }
        return this._vpMarkers;
    },

    collectCubeMeshes: function () {
        const root = this.getSceneGroup();
        if (!root || !root.traverse) return [];
        const cubes = [];
        root.traverse((o) => {
            if (!o || !o.isMesh) return;
            const ud = o.userData || {};
            if (ud.type === 'builtin' && ud.shape === 'cube') {
                cubes.push(o);
                return;
            }
            const pud = o.parent && o.parent.userData;
            if (pud && pud.type === 'builtin' && pud.shape === 'cube') cubes.push(o);
        });
        return cubes;
    },

    /**
     * 挂了 geometryAssist（外接盒/助线）的宿主：用于 showEdges=false 的 GLB 课算灭点。
     * 用宿主 Object3D 的 matrixWorld 取进深轴朝向（与立方体 mesh 同口径）。
     */
    collectAssistOrientHosts: function () {
        const root = this.getSceneGroup();
        if (!root || !root.children) return [];
        const out = [];
        for (let i = 0; i < root.children.length; i++) {
            const h = root.children[i];
            if (!h || !h.userData) continue;
            const t = h.userData.type;
            if (t !== 'glb' && t !== 'builtin') continue;
            // 内置立方体已由 collectCubeMeshes 覆盖
            if (t === 'builtin' && h.userData.shape === 'cube') continue;
            let hasAssist = false;
            for (let j = 0; j < h.children.length; j++) {
                const ch = h.children[j];
                if (!ch) continue;
                if (ch.name === 'GeometryAssistRoot' || (ch.userData && ch.userData.geometryAssistRoot)) {
                    hasAssist = true;
                    break;
                }
            }
            if (hasAssist) out.push(h);
        }
        return out;
    },

    /** 场景内全部 glb/builtin 宿主（用于尚无立方体、也无助线时仍能按朝向标灭点） */
    collectSceneOrientHosts: function () {
        const root = this.getSceneGroup();
        if (!root || !root.children) return [];
        const out = [];
        for (let i = 0; i < root.children.length; i++) {
            const h = root.children[i];
            if (!h || !h.userData) continue;
            const t = h.userData.type;
            if (t !== 'glb' && t !== 'builtin') continue;
            if (t === 'builtin' && h.userData.shape === 'cube') continue;
            out.push(h);
        }
        return out;
    },

    /** 灭点/贴棱取样：立方体 → 带助线宿主 → 普通 GLB/形体宿主 */
    collectOrientObjects: function () {
        const cubes = this.collectCubeMeshes();
        if (cubes.length) return cubes;
        const assist = this.collectAssistOrientHosts();
        if (assist.length) return assist;
        return this.collectSceneOrientHosts();
    },

    pickMeshes: function (guides) {
        const cubes = this.collectOrientObjects();
        if (!cubes.length) return [];
        const mode = guides.extendMode || 'all';
        if (mode === 'all') return cubes;
        if (mode === 'one') return [cubes[Math.floor(cubes.length / 2)] || cubes[0]];
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        cubes.forEach((m) => {
            minX = Math.min(minX, m.position.x);
            maxX = Math.max(maxX, m.position.x);
            minY = Math.min(minY, m.position.y);
            maxY = Math.max(maxY, m.position.y);
        });
        const pick = [];
        const near = (a, b) => Math.abs(a - b) < 0.45;
        cubes.forEach((m) => {
            const c =
                (near(m.position.x, minX) && near(m.position.y, minY)) ||
                (near(m.position.x, minX) && near(m.position.y, maxY)) ||
                (near(m.position.x, maxX) && near(m.position.y, minY)) ||
                (near(m.position.x, maxX) && near(m.position.y, maxY));
            if (c) pick.push(m);
        });
        return pick.length ? pick : cubes.slice(0, Math.min(4, cubes.length));
    },

    /**
     * 若此前被假面色/MeshBasic 改过，恢复系统自带 MeshPhysical，让主光自然分面。
     * 正常加载的盒子本就是这套材质——插件不再另做面色处理。
     */
    restoreSystemBoxMaterial: function (mesh) {
        if (!mesh || !mesh.isMesh) return;
        const ud = mesh.userData || {};
        const pud = (mesh.parent && mesh.parent.userData) || {};
        const m = mesh.material;
        const hacked = !!(m && m.userData && (m.userData.__perspFaceLit || m.userData.__perspGuideBox || m.userData.__perspBasicMat));
        const flagged = !!(
            ud.__perspFaceColors || ud.__perspFaceColorsV2 || ud.__perspFaceColorsV3 ||
            ud.__perspFaceColorsV4 || ud.__perspFaceColorsV5 || ud.__perspFaceColorsV6 ||
            ud.__perspFaceColorsV7 || ud.__perspBasicMat
        );
        if (!hacked && !flagged) return;

        const colHex = (m && m.userData && m.userData.__perspBaseHex) ||
            ud.customColor || pud.customColor || '#154C4B';
        try {
            if (mesh.geometry && mesh.geometry.deleteAttribute) {
                mesh.geometry.deleteAttribute('color');
            }
        } catch (_eAttr) {}

        const mat = new THREE.MeshPhysicalMaterial({
            color: colHex,
            roughness: 0.95,
            metalness: 0,
            flatShading: true
        });
        try {
            if (m && m.dispose) m.dispose();
        } catch (_eDisp) {}
        mesh.material = mat;

        delete ud.__perspFaceColors;
        delete ud.__perspFaceColorsV2;
        delete ud.__perspFaceColorsV3;
        delete ud.__perspFaceColorsV4;
        delete ud.__perspFaceColorsV5;
        delete ud.__perspFaceColorsV6;
        delete ud.__perspFaceColorsV7;
        delete ud.__perspBasicMat;
    },

    /** 确保透视课盒子用系统受光材质（不改未动过的盒子） */
    ensureSystemBoxMaterials: function (uid) {
        const cubes = this.collectCubeMeshes();
        if (!cubes.length) return; // 盒子未进场时不打标，避免漏恢复
        const tag = String(uid || '') + ':sys';
        if (this._opacityAppliedUid === tag) return;
        cubes.forEach((mesh) => this.restoreSystemBoxMaterial(mesh));
        this._opacityAppliedUid = tag;
    },

    /** @deprecated 兼容旧调用：改为恢复系统材质，不再做假面色 */
    applyBoxLook: function (_guides, uid) {
        return this.ensureSystemBoxMaterials(uid);
    },

    /** @deprecated */
    applyBoxOpacity: function (guides, uid) {
        return this.applyBoxLook(guides, uid);
    },

    vanishingPointScreen: function (camera, dirWorld) {
        const V = this._tmpD.copy(dirWorld).normalize();
        this._tmpV4.set(V.x, V.y, V.z, 0);
        this._tmpV4.applyMatrix4(camera.matrixWorldInverse);
        this._tmpV4.applyMatrix4(camera.projectionMatrix);
        if (Math.abs(this._tmpV4.w) < 1e-8) return null;
        const ndcX = this._tmpV4.x / this._tmpV4.w;
        const ndcY = this._tmpV4.y / this._tmpV4.w;
        const w = window.innerWidth || 1;
        const h = window.innerHeight || 1;
        return {
            x: (ndcX * 0.5 + 0.5) * w,
            y: (-ndcY * 0.5 + 0.5) * h,
            finite: true
        };
    },

    projectToScreen: function (world, camera, out) {
        const v = out || new THREE.Vector3();
        v.copy(world).project(camera);
        const w = window.innerWidth || 1;
        const h = window.innerHeight || 1;
        return {
            x: (v.x * 0.5 + 0.5) * w,
            y: (-v.y * 0.5 + 0.5) * h,
            z: v.z,
            ok: v.z > -1 && v.z < 1
        };
    },

    clearSvgLines: function () {
        if (!this._svg) return;
        while (this._svg.firstChild) this._svg.removeChild(this._svg.firstChild);
    },

    clearEdgeSticks: function () {
        const scene = this.getScene();
        const sg = this.getSceneGroup();
        if (this._stickGroup) {
            if (this._stickGroup.parent) this._stickGroup.parent.remove(this._stickGroup);
            this._stickGroup = null;
        }
        // 可能挂在 scene 或 sceneGroup，两处都清
        [scene, sg].forEach((root) => {
            if (!root) return;
            const old = root.getObjectByName(GROUP_NAME);
            if (old && old.parent) old.parent.remove(old);
        });
        if (this._stickGeo) {
            try { this._stickGeo.dispose(); } catch (_e) {}
            this._stickGeo = null;
        }
        this._haloGeo = null;
        if (this._stickMat) {
            try { this._stickMat.dispose(); } catch (_e2) {}
            this._stickMat = null;
        }
        this._haloMat = null;
        this._vpDir = null;
        this.clearSvgLines();
    },

    /** 一根圆柱段：从 p0 到 p1（世界坐标）——贴棱的实体辅助线 */
    makeStick: function (p0, p1, geo, mat, renderOrder) {
        const dir = new THREE.Vector3().subVectors(p1, p0);
        const len = dir.length();
        if (len < 1e-4) return null;
        dir.multiplyScalar(1 / len);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.scale.set(1, len, 1);
        this._tmpMid.copy(p0).addScaledVector(dir, len * 0.5);
        mesh.position.copy(this._tmpMid);
        mesh.quaternion.setFromUnitVectors(this._yAxis, dir);
        mesh.userData = { perspectiveGuideStick: true };
        mesh.renderOrder = renderOrder != null ? renderOrder : 0;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        return mesh;
    },

    /**
     * 从 GeometryAssist 平行助线（solidLines / lineParams）取世界方向。
     * 每宿主只取一条（同组平行）；无助线则返回 null。
     */
    solidLineDirWorldFromHost: function (host, fwd) {
        if (!host) return null;
        let found = null;
        host.traverse((o) => {
            if (found || !o || !o.userData || !o.userData.lineParams) return;
            // 优先正式助线组；否则任意带 a/b 的 lineParams
            if (o.userData.geometryAssistLine || o.userData.solidLineId) {
                found = o.userData.lineParams;
                return;
            }
            const p = o.userData.lineParams;
            if (Array.isArray(p.a) && Array.isArray(p.b)) found = p;
        });
        if (!found || !Array.isArray(found.a) || !Array.isArray(found.b)) return null;
        host.updateWorldMatrix(true, false);
        const a = new THREE.Vector3(
            Number(found.a[0]) || 0,
            Number(found.a[1]) || 0,
            Number(found.a[2]) || 0
        );
        const b = new THREE.Vector3(
            Number(found.b[0]) || 0,
            Number(found.b[1]) || 0,
            Number(found.b[2]) || 0
        );
        a.applyMatrix4(host.matrixWorld);
        b.applyMatrix4(host.matrixWorld);
        const d = b.sub(a);
        if (d.lengthSq() < 1e-12) return null;
        d.normalize();
        if (fwd && d.dot(fwd) < 0) d.negate();
        return d;
    },

    /**
     * 各盒/宿主平行轴世界方向，聚类去重（朝画面深处）。
     * 优先：geometryAssist 平行助线方向（与画面延长棱一致）；
     * 否则：按 edgeGroup 取宿主/立方体局部轴（旧课兼容）。
     */
    collectUniqueVpDirs: function (guides, camera) {
        if (!guides || !camera) return [];
        const meshes = this.pickMeshes(guides);
        if (!meshes.length) return [];
        const axisTpl = (guides.edgeGroup === 'x')
            ? new THREE.Vector3(1, 0, 0)
            : (guides.edgeGroup === 'y')
                ? new THREE.Vector3(0, 1, 0)
                : new THREE.Vector3(0, 0, 1);
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        const dirs = [];
        const DOT_SAME = 0.998;
        const pushDir = (d) => {
            if (!d || d.lengthSq() < 1e-12) return;
            d.normalize();
            if (d.dot(fwd) < 0) d.negate();
            for (let i = 0; i < dirs.length; i++) {
                if (Math.abs(dirs[i].dot(d)) >= DOT_SAME) return;
            }
            dirs.push(d.clone());
        };
        meshes.forEach((mesh) => {
            mesh.updateWorldMatrix(true, false);
            // GLB 助线宿主：灭点跟 solidLines；内置立方体仍走 edgeGroup
            const ud = mesh.userData || {};
            const isAssistHost = ud.type === 'glb' || (ud.type === 'builtin' && ud.shape !== 'cube');
            if (isAssistHost) {
                const fromSl = this.solidLineDirWorldFromHost(mesh, fwd);
                if (fromSl) {
                    pushDir(fromSl);
                    return;
                }
            }
            const d = axisTpl.clone().transformDirection(mesh.matrixWorld).normalize();
            pushDir(d);
        });
        this._vpDir = dirs[0] ? dirs[0].clone() : null;
        return dirs;
    },

    /** 兼容旧调用：取第一个朝向的灭点方向 */
    resolveVpDirWorld: function (guides, camera) {
        const dirs = this.collectUniqueVpDirs(guides, camera);
        return dirs[0] || null;
    },

    /** 全部有限灭点的屏幕坐标 */
    collectVpScreens: function (guides, camera) {
        const dirs = this.collectUniqueVpDirs(guides, camera);
        const out = [];
        dirs.forEach((d) => {
            const vp = this.vanishingPointScreen(camera, d);
            if (vp && Number.isFinite(vp.x) && Number.isFinite(vp.y)) out.push(vp);
        });
        return out;
    },

    /**
     * 重建 3D 实体延长线：严格沿盒子定向棱 → 朝灭点方向延长。
     * showEdges=false 时不画棱，仍返回灭点屏幕坐标数组。
     * depthTest=true：可被实体挡住，不是屏幕强制测灭。
     * @returns {Array<{x,y,finite}>}
     */
    rebuildEdgeSticks: function (guides, camera) {
        this.clearEdgeSticks();
        if (!guides || !camera) return [];

        const vpDirs = this.collectUniqueVpDirs(guides, camera);
        if (!vpDirs.length) return [];
        if (guides.showEdges === false) {
            return this.collectVpScreens(guides, camera);
        }

        const scene = this.getScene();
        if (!scene) return this.collectVpScreens(guides, camera);

        const meshes = this.pickMeshes(guides);
        if (!meshes.length) return this.collectVpScreens(guides, camera);

        const radius = typeof guides.lineRadius === 'number' ? guides.lineRadius : 0.016;
        const extend = typeof guides.extendLength === 'number' ? guides.extendLength : 56;
        const col = parseColor(guides.lineColor, '#ffe566');

        this._stickGeo = new THREE.CylinderGeometry(radius, radius, 1, 8, 1);
        // Basic + 深度：不受预览光照/SH 抹掉自发光；depthTest 仍可被盒子挡住（不是 SVG 叠层）
        this._stickMat = new THREE.MeshBasicMaterial({
            color: col,
            depthTest: true,
            depthWrite: true,
            transparent: false,
            toneMapped: false,
            // 略拉近，贴棱时不被盒体面完全吞掉
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1
        });

        const group = new THREE.Group();
        group.name = GROUP_NAME;
        group.userData = { perspectiveGuides: true };

        const pairs = edgePairsLocal(guides.edgeGroup || 'z');

        meshes.forEach((mesh) => {
            mesh.updateWorldMatrix(true, false);
            // 每盒用自己的进深方向延长（两组朝向时不再共用 mesh0 的方向）
            const axisTpl = (guides.edgeGroup === 'x')
                ? new THREE.Vector3(1, 0, 0)
                : (guides.edgeGroup === 'y')
                    ? new THREE.Vector3(0, 1, 0)
                    : new THREE.Vector3(0, 0, 1);
            const meshVpDir = axisTpl.transformDirection(mesh.matrixWorld).normalize();
            const fwd = new THREE.Vector3();
            camera.getWorldDirection(fwd);
            if (meshVpDir.dot(fwd) < 0) meshVpDir.negate();

            const boxCenter = new THREE.Vector3();
            mesh.getWorldPosition(boxCenter);
            pairs.forEach((e) => {
                this._tmpA.set(e.a[0], e.a[1], e.a[2]);
                this._tmpB.set(e.b[0], e.b[1], e.b[2]);
                mesh.localToWorld(this._tmpA);
                mesh.localToWorld(this._tmpB);

                const da = camera.position.distanceToSquared(this._tmpA);
                const db = camera.position.distanceToSquared(this._tmpB);
                let near = (da <= db ? this._tmpA : this._tmpB).clone();
                let farBox = (da <= db ? this._tmpB : this._tmpA).clone();
                const edgeDir = farBox.clone().sub(near);
                const edgeLen = edgeDir.length();
                if (edgeLen < 1e-5) return;
                edgeDir.multiplyScalar(1 / edgeLen);
                if (edgeDir.dot(meshVpDir) < 0) {
                    const swap = near;
                    near = farBox;
                    farBox = swap;
                    edgeDir.negate();
                }

                // 贴棱共线：整段近端→远端→延长；略偏出盒外，避免埋进体面只剩远端尾巴
                const mid = near.clone().addScaledVector(edgeDir, edgeLen * 0.5);
                const outward = mid.clone().sub(boxCenter);
                outward.addScaledVector(edgeDir, -outward.dot(edgeDir));
                if (outward.lengthSq() > 1e-10) {
                    outward.normalize().multiplyScalar(radius * 1.35 + 0.006);
                } else {
                    outward.set(0, 0, 0);
                }
                const p0 = near.clone().add(outward);
                const p1 = near.clone().add(outward).addScaledVector(edgeDir, edgeLen + extend);
                const core = this.makeStick(p0, p1, this._stickGeo, this._stickMat, 0);
                if (core) group.add(core);
            });
        });

        // 挂 scene（勿进 sceneGroup）：避免预览光照改材质；同一次 render 仍与盒子共深度缓冲
        scene.add(group);
        this._stickGroup = group;

        return this.collectVpScreens(guides, camera);
    },

    /** @param {Array|{x,y}|null} vpsOrOne — 灭点屏幕坐标数组，或兼容旧单点 */
    updateOverlay: function (guides, camera, controls, vpsOrOne) {
        this.ensureOverlay();
        this.clearSvgLines(); // 不再用 SVG 画延长线
        if (!guides || !camera) {
            this._overlay.style.display = 'none';
            return;
        }
        this._overlay.style.display = 'block';

        const showH = guides.showHorizon !== false;
        const showG = guides.showGaze !== false;
        this._horizonEl.style.display = showH ? 'block' : 'none';
        this._labelH.style.display = showH ? 'block' : 'none';
        this._gazeEl.style.display = showG ? 'block' : 'none';
        this._labelG.style.display = showG ? 'block' : 'none';

        // 先算主点（主视线落点）：视平线必须过主点，不能跟着灭点走
        let gazePos = null;
        const target = (controls && controls.target)
            ? controls.target.clone()
            : camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(20));
        gazePos = this.projectToScreen(target, camera, new THREE.Vector3());
        if (showG) {
            this._gazeEl.style.left = gazePos.x + 'px';
            this._gazeEl.style.top = gazePos.y + 'px';
            this._labelG.style.left = gazePos.x + 'px';
            this._labelG.style.top = gazePos.y + 'px';
        }

        if (showH) {
            // 教学口径：视平线 = 过主点的水平线（屏幕 Y 取主点）
            let y = gazePos.y;
            if (!Number.isFinite(y)) {
                const eyeY = camera.position.y;
                const fwd = new THREE.Vector3();
                camera.getWorldDirection(fwd);
                const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
                if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
                right.normalize();
                const mid = new THREE.Vector3(camera.position.x, eyeY, camera.position.z).addScaledVector(fwd, 40);
                mid.y = eyeY;
                const L = mid.clone().addScaledVector(right, -120);
                const R = mid.clone().addScaledVector(right, 120);
                const sL = this.projectToScreen(L, camera, new THREE.Vector3());
                const sR = this.projectToScreen(R, camera, new THREE.Vector3());
                y = (sL.y + sR.y) * 0.5;
            }
            // 避开生产端左右栏：只在中间画布区画虚线，不压到面板上
            let insetL = 0;
            let insetR = 0;
            try {
                const lp = document.getElementById('editor-panel-left');
                const rp = document.getElementById('editor-panel-right');
                if (lp) {
                    const r = lp.getBoundingClientRect();
                    if (r.width > 40 && r.bottom > 0 && r.top < window.innerHeight) {
                        insetL = Math.max(0, Math.ceil(r.right));
                    }
                }
                if (rp) {
                    const r = rp.getBoundingClientRect();
                    if (r.width > 40 && r.bottom > 0 && r.top < window.innerHeight) {
                        insetR = Math.max(0, Math.ceil(window.innerWidth - r.left));
                    }
                }
            } catch (_eIns) {}
            this._horizonEl.style.left = insetL + 'px';
            this._horizonEl.style.right = insetR + 'px';
            this._horizonEl.style.top = y + 'px';
            this._labelH.style.top = y + 'px';
            this._labelH.style.left = (insetL + 12) + 'px';
        }

        const showVp = guides.showVp !== false;
        const showVpLabel = guides.showVpLabel !== false;
        let vps = [];
        if (Array.isArray(vpsOrOne)) {
            vps = vpsOrOne.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
        } else if (vpsOrOne && Number.isFinite(vpsOrOne.x) && Number.isFinite(vpsOrOne.y)) {
            vps = [vpsOrOne];
        }

        const markers = this.ensureVpMarkerCount(Math.max(1, vps.length));
        // 先全部隐藏，再按需点亮
        markers.forEach((m) => {
            m.dot.style.display = 'none';
            m.label.style.display = 'none';
        });

        if (showVp && vps.length) {
            vps.forEach((vp, i) => {
                const m = markers[i];
                if (!m) return;
                m.dot.style.display = 'block';
                m.dot.style.left = vp.x + 'px';
                m.dot.style.top = vp.y + 'px';
                if (showVpLabel) {
                    let text = '灭点';
                    if (gazePos) {
                        const d = Math.hypot(vp.x - gazePos.x, vp.y - gazePos.y);
                        if (d < 10) text = '灭点（≈主点）';
                    }
                    m.label.textContent = text;
                    m.label.style.display = 'block';
                    m.label.style.left = vp.x + 'px';
                    m.label.style.top = vp.y + 'px';
                    // 多灭点时错开标签，减少叠字
                    const dy = vps.length > 1 && i % 2 === 1 ? -28 : 10;
                    m.label.style.transform = 'translate(14px,' + dy + 'px)';
                }
            });
        } else if (showVp && !vps.length && showVpLabel) {
            const m0 = markers[0];
            m0.dot.style.display = 'none';
            m0.label.style.display = 'block';
            m0.label.textContent = '无有限灭点（不收）';
            m0.label.style.left = '50%';
            m0.label.style.top = '18%';
            m0.label.style.transform = 'translateX(-50%)';
        }
    },

    syncFromScene: function () {
        const data = window.currentSceneData;
        const guides = readGuides(data);
        const uid = data && data.uid != null ? String(data.uid) : '';
        if (!guides) {
            this.clearEdgeSticks();
            if (this._overlay) this._overlay.style.display = 'none';
            this._lastUid = uid;
            this._pendingRebuild = false;
            this._opacityAppliedUid = null;
            return null;
        }
        if (this._lastUid !== uid) {
            this._opacityAppliedUid = null;
            this._pendingRebuild = true;
            this._lastUid = uid;
        }
        this.applyBoxLook(guides, uid);
        return guides;
    },

    onLoadItem: function () {
        this._pendingRebuild = true;
        this._opacityAppliedUid = null;
    },

    onClearScene: function () {
        this.clearEdgeSticks();
        this._lastUid = null;
        this._pendingRebuild = false;
        this._opacityAppliedUid = null;
        if (this._overlay) this._overlay.style.display = 'none';
    },

    onUpdate: function (ctx) {
        try {
            const guides = this.syncFromScene();
            // 非透视课：确保辅助线/叠层不残留，绝不改其它场景材质
            if (!guides) {
                if (this._stickGroup) this.clearEdgeSticks();
                if (this._overlay && this._overlay.style.display !== 'none') {
                    this._overlay.style.display = 'none';
                }
                return;
            }
            const camera = (ctx && ctx.camera) || this.getCamera();
            const controls = this.getControls();

            // 等盒子进场景后再建线 / 算灭点；切课强制重建
            // showEdges=false 时平行边由 geometryAssist 承担，仍要每帧刷新灭点叠层
            let vps = [];
            // 立方体课 或 GLB+外接盒课：都能算灭点（1209 无内置立方体）
            const orientReady = this.collectOrientObjects().length > 0;
            const drawEdges = guides.showEdges !== false;
            if (orientReady && camera) {
                if (this._pendingRebuild || (drawEdges && !this._stickGroup) || (!drawEdges && this._stickGroup)) {
                    vps = this.rebuildEdgeSticks(guides, camera) || [];
                    this._pendingRebuild = false;
                } else {
                    vps = this.collectVpScreens(guides, camera);
                }
            }

            this.updateOverlay(guides, camera, controls, vps);
        } catch (e) {
            if (window.hwLog) window.hwLog('[PerspectiveGuides] ' + (e && e.message));
        }
    }
};

if (window.PluginManager) {
    window.PluginManager.register('Plugin_PerspectiveGuides', window.PerspectiveGuidesManager, {});
}

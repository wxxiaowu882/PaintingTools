/**
 * Plugin_GeometryAssist — 几何实体助线
 *
 * P1 矩形外接盒（局部轴 AABB）
 * P2 同模型表面两点实体辅助线（Alt+Shift 点两点）
 *
 * item.geometryAssist = {
 *   wireBoxes: [{ id, center, size, rotation, lineRadius, color, visible }],
 *   solidLines: [{ id, a, b, lineRadius, color, visible }]  // a/b 为宿主局部坐标
 * }
 *
 * lineRadius / color：世界单位；挂宿主下时按世界缩放补偿。浏览器记住上次参数。
 */
import * as THREE from 'three';

const ROOT_NAME = 'GeometryAssistRoot';
const PREFS_KEY = 'SolidCreate_GeometryAssistPrefs_v1';
const DEFAULT_COLOR = '#c9a227';
const DEFAULT_RADIUS = 0.01;
const RADIUS_MIN = 0.001;
const RADIUS_MAX = 0.05;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _tmpScale = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

function parseColor(hex, fallback) {
    try {
        return new THREE.Color(hex || fallback);
    } catch (_e) {
        return new THREE.Color(fallback);
    }
}

/** 主体始终用原色；选中只靠外圈亮色描边，不改本体粗细/位置 */
function selectionDisplayColor(hex) {
    return parseColor(hex, DEFAULT_COLOR);
}

function isAssistNode(o) {
    if (!o || !o.userData) return false;
    const u = o.userData;
    return !!(u.geometryAssistWire || u.geometryAssistRoot || u.geometryAssistProxy
        || u.geometryAssistStick || u.geometryAssistLine || u.perspectiveGuideStick || u.perspectiveGuides);
}

function toast(msg, isError) {
    try {
        if (typeof window.showToast === 'function') window.showToast(msg, !!isError);
        else if (window.hwLog) window.hwLog((isError ? '❌ ' : '✅ ') + msg);
    } catch (_e) {}
}

function markDirty() {
    try {
        if (typeof window.markDraftDirty === 'function') window.markDraftDirty();
        else if (window._draftDirty != null) window._draftDirty = true;
    } catch (_e) {}
    try { if (window.needsUpdate !== undefined) window.needsUpdate = true; } catch (_e2) {}
}

function localAABBOfObject(root) {
    const box = new THREE.Box3();
    const inv = new THREE.Matrix4();
    const tmp = new THREE.Vector3();
    root.updateWorldMatrix(true, true);
    inv.copy(root.matrixWorld).invert();
    root.traverse((c) => {
        if (!c.isMesh || !c.geometry) return;
        if (isAssistNode(c)) return;
        const g = c.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox;
        if (!bb || bb.isEmpty()) return;
        const m = new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld);
        const min = bb.min;
        const max = bb.max;
        const pts = [
            [min.x, min.y, min.z], [max.x, min.y, min.z], [min.x, max.y, min.z], [max.x, max.y, min.z],
            [min.x, min.y, max.z], [max.x, min.y, max.z], [min.x, max.y, max.z], [max.x, max.y, max.z]
        ];
        for (let i = 0; i < pts.length; i++) {
            tmp.set(pts[i][0], pts[i][1], pts[i][2]).applyMatrix4(m);
            box.expandByPoint(tmp);
        }
    });
    if (box.isEmpty()) {
        box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    }
    return box;
}

function edgePairsLocalHalf(hx, hy, hz) {
    const c = [
        [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
        [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]
    ];
    const e = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7]
    ];
    return e.map((p) => ({ a: c[p[0]], b: c[p[1]] }));
}

function resolveEditorHost(obj) {
    let p = obj;
    while (p) {
        if (p.userData && (p.userData.type === 'glb' || p.userData.type === 'builtin' || p.userData.shape)
            && !p.userData.geometryAssistRoot && !p.userData.geometryAssistWire && !p.userData.geometryAssistLine) {
            return p;
        }
        if (window.editorGroup && p.parent === window.editorGroup) return p;
        p = p.parent;
    }
    return null;
}

window.GeometryAssistManager = {
    pluginId: 'Plugin_GeometryAssist',
    selectedId: null,
    selectedKind: null, // 'wire' | 'line'
    selectedEndpoint: null, // 'a' | 'b' | null（辅助线端点编辑）
    _wireCounter: 0,
    _lineCounter: 0,
    _tmpA: new THREE.Vector3(),
    _tmpB: new THREE.Vector3(),
    _tmpMid: new THREE.Vector3(),
    _hooked: false,
    _endHooked: false,
    _linePending: null,
    _lineClickArm: null,
    _endDrag: null,
    _raycaster: null,
    _ndc: new THREE.Vector2(),
    _prefsLoaded: false,

    loadPrefs: function () {
        const out = { lineRadius: DEFAULT_RADIUS, color: DEFAULT_COLOR };
        try {
            const raw = localStorage.getItem(PREFS_KEY);
            if (!raw) return out;
            const j = JSON.parse(raw);
            if (j && typeof j.lineRadius === 'number' && isFinite(j.lineRadius)) {
                out.lineRadius = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, j.lineRadius));
            }
            if (j && typeof j.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(j.color)) {
                out.color = j.color;
            }
        } catch (_e) {}
        return out;
    },

    savePrefs: function (partial) {
        try {
            const cur = this.loadPrefs();
            if (partial && typeof partial.lineRadius === 'number' && isFinite(partial.lineRadius)) {
                cur.lineRadius = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, partial.lineRadius));
            }
            if (partial && typeof partial.color === 'string' && partial.color) {
                cur.color = String(partial.color);
            }
            localStorage.setItem(PREFS_KEY, JSON.stringify(cur));
        } catch (_e) {}
    },

    applyPrefsToPanel: function () {
        const prefs = this.loadPrefs();
        try {
            const r = document.getElementById('geo-assist-wire-radius');
            const rv = document.getElementById('geo-assist-wire-radius-val');
            const c = document.getElementById('geo-assist-wire-color');
            if (!r && !c) return false;
            if (r) r.value = String(prefs.lineRadius);
            if (rv) rv.textContent = Number(prefs.lineRadius).toFixed(3);
            if (c) c.value = prefs.color;
            this._prefsLoaded = true;
            return true;
        } catch (_e) {
            return false;
        }
    },

    _getHostSelection: function () {
        try {
            if (window.transformControl && window.transformControl.object) {
                const o = window.transformControl.object;
                const host = resolveEditorHost(o);
                if (host) return host;
                if (o.userData && (o.userData.type === 'glb' || o.userData.type === 'builtin' || o.userData.shape)) return o;
            }
        } catch (_e) {}
        try {
            if (window.selectedObj && window.selectedObj.userData
                && (window.selectedObj.userData.type === 'glb' || window.selectedObj.userData.type === 'builtin' || window.selectedObj.userData.shape)) {
                return window.selectedObj;
            }
        } catch (_e2) {}
        return null;
    },

    ensureRoot: function (host) {
        if (!host) return null;
        let root = host.getObjectByName(ROOT_NAME);
        if (!root) {
            root = new THREE.Group();
            root.name = ROOT_NAME;
            root.userData.geometryAssistRoot = true;
            root.castShadow = false;
            root.receiveShadow = false;
            host.add(root);
        }
        return root;
    },

    /** 助线/外接盒一律不参与投影（含端点 Group 子节点） */
    _disableAssistShadows: function (root) {
        if (!root || !root.traverse) return;
        root.traverse((o) => {
            try {
                o.castShadow = false;
                o.receiveShadow = false;
            } catch (_e) {}
        });
    },

    _disposeGroupChildren: function (group) {
        const kids = group.children.slice();
        for (let i = 0; i < kids.length; i++) {
            const c = kids[i];
            group.remove(c);
            c.traverse((ch) => {
                if (ch.geometry) {
                    try { ch.geometry.dispose(); } catch (_e) {}
                }
                if (ch.material) {
                    if (Array.isArray(ch.material)) ch.material.forEach((m) => { try { m.dispose(); } catch (_e2) {} });
                    else try { ch.material.dispose(); } catch (_e3) {}
                }
            });
        }
    },

    _hostWorldScaleAvg: function (host) {
        if (!host) return 1;
        try {
            host.updateWorldMatrix(true, false);
            host.matrixWorld.decompose(_tmpPos, _tmpQuat, _tmpScale);
            const a = (Math.abs(_tmpScale.x) + Math.abs(_tmpScale.y) + Math.abs(_tmpScale.z)) / 3;
            return Math.max(1e-6, a);
        } catch (_e) {
            return 1;
        }
    },

    _hostOfAssistGroup: function (group) {
        return resolveEditorHost(group);
    },

    _localRadiusFromWorld: function (worldR, host) {
        const w = (typeof worldR === 'number' && isFinite(worldR)) ? worldR : DEFAULT_RADIUS;
        const clamped = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, w));
        return Math.max(1e-5, clamped / this._hostWorldScaleAvg(host));
    },

    /** 把已有圆柱/棍 mesh 摆到 a→b（用独立临时向量，不污染调用方的 a/b） */
    _orientStickMesh: function (mesh, a, b) {
        if (!mesh || !a || !b) return false;
        if (!this._stickDir) this._stickDir = new THREE.Vector3();
        const dir = this._stickDir.copy(b).sub(a);
        const len = dir.length();
        if (len < 1e-5) return false;
        dir.multiplyScalar(1 / len);
        mesh.scale.set(1, len, 1);
        this._tmpMid.copy(a).addScaledVector(dir, len * 0.5);
        mesh.position.copy(this._tmpMid);
        mesh.quaternion.setFromUnitVectors(Y_AXIS, dir);
        return true;
    },

    _makeStick: function (a, b, geo, mat, extraUd) {
        const mesh = new THREE.Mesh(geo, mat);
        if (!this._orientStickMesh(mesh, a, b)) return null;
        mesh.userData = Object.assign({ geometryAssistStick: true }, extraUd || {});
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
        return mesh;
    },

    /**
     * 拖动中静默刷新：只改位置/朝向，不 dispose 重建（避免每帧卡顿与端点闪烁）
     */
    _applyLineParamsToMeshes: function (group) {
        if (!group || !group.userData || !group.userData.lineParams) return;
        const p = group.userData.lineParams;
        const host = this._hostOfAssistGroup(group);
        const worldR = (typeof p.lineRadius === 'number' && isFinite(p.lineRadius)) ? p.lineRadius : DEFAULT_RADIUS;
        const radius = this._localRadiusFromWorld(worldR, host);
        if (!this._endA) this._endA = new THREE.Vector3();
        if (!this._endB) this._endB = new THREE.Vector3();
        if (!this._stickA) this._stickA = new THREE.Vector3();
        if (!this._stickB) this._stickB = new THREE.Vector3();
        if (!this._insetDir) this._insetDir = new THREE.Vector3();
        this._endA.set(Number(p.a[0]) || 0, Number(p.a[1]) || 0, Number(p.a[2]) || 0);
        this._endB.set(Number(p.b[0]) || 0, Number(p.b[1]) || 0, Number(p.b[2]) || 0);
        // 拖动时相机不动：复用开拖时缓存的偏置，免每帧矩阵换算
        const drag = this._endDrag;
        if (drag && drag.biasLocal) {
            this._endA.add(drag.biasLocal);
            this._endB.add(drag.biasLocal);
        } else {
            this._biasSegmentTowardCameraLocal(host, this._endA, this._endB, (p.lineRadius || DEFAULT_RADIUS) * 0.35);
        }
        this._stickA.copy(this._endA);
        this._stickB.copy(this._endB);
        const selected = this.selectedKind === 'line' && this.selectedId === p.id;
        if (selected) {
            const dir = this._insetDir.copy(this._stickB).sub(this._stickA);
            const len = dir.length();
            if (len > 1e-5) {
                dir.multiplyScalar(1 / len);
                const inset = Math.min(radius * 0.35, len * 0.12);
                this._stickA.addScaledVector(dir, inset);
                this._stickB.addScaledVector(dir, -inset);
            }
        }
        const col = selectionDisplayColor(p.color);
        for (let i = 0; i < group.children.length; i++) {
            const ch = group.children[i];
            const u = ch.userData || {};
            if (u.geometryAssistEndpoint || u.endpoint === 'a' || u.endpoint === 'b') {
                const which = u.endpoint;
                ch.position.copy(which === 'b' ? this._endB : this._endA);
                continue;
            }
            if (u.geometryAssistStick || u.geometryAssistHalo) {
                this._orientStickMesh(ch, this._stickA, this._stickB);
                if (u.geometryAssistStick && ch.material && ch.material.color) {
                    try { ch.material.color.copy(col); } catch (_eCol) {}
                }
            }
        }
    },

    rebuildWireGroup: function (group) {
        if (!group || !group.userData || !group.userData.wireBoxParams) return;
        const p = group.userData.wireBoxParams;
        this._disposeGroupChildren(group);
        const sx = Math.max(0.01, Math.abs(Number(p.size[0]) || 0.01));
        const sy = Math.max(0.01, Math.abs(Number(p.size[1]) || 0.01));
        const sz = Math.max(0.01, Math.abs(Number(p.size[2]) || 0.01));
        p.size = [sx, sy, sz];
        group.position.set(Number(p.center[0]) || 0, Number(p.center[1]) || 0, Number(p.center[2]) || 0);
        group.rotation.set(Number(p.rotation[0]) || 0, Number(p.rotation[1]) || 0, Number(p.rotation[2]) || 0);
        group.scale.set(1, 1, 1);
        group.visible = p.visible !== false;

        const host = this._hostOfAssistGroup(group);
        const selected = this.selectedKind === 'wire' && this.selectedId === p.id;
        const worldR = (typeof p.lineRadius === 'number' && isFinite(p.lineRadius)) ? p.lineRadius : DEFAULT_RADIUS;
        p.lineRadius = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, worldR));
        const radius = this._localRadiusFromWorld(p.lineRadius, host);
        const col = selectionDisplayColor(p.color);
        const geo = new THREE.CylinderGeometry(radius, radius, 1, 8, 1);
        const mat = new THREE.MeshBasicMaterial({
            color: col, depthTest: true, depthWrite: true, transparent: false, toneMapped: false,
            polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
        });
        group.userData._stickGeo = geo;
        group.userData._stickMat = mat;
        group.userData._selectedVisual = !!selected;
        group.userData._selectedEndpoint = null;

        // 选中：仅加一圈略粗的亮色描边，本体粗细/位置不变
        let haloGeo = null;
        let haloMat = null;
        if (selected) {
            haloGeo = new THREE.CylinderGeometry(radius * 1.22, radius * 1.22, 1, 8, 1);
            haloMat = new THREE.MeshBasicMaterial({
                color: 0x5dffe8,
                transparent: true,
                opacity: 0.85,
                depthTest: true,
                depthWrite: false,
                toneMapped: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2
            });
        }

        const pairs = edgePairsLocalHalf(sx * 0.5, sy * 0.5, sz * 0.5);
        const nudge = radius * 0.9;
        for (let i = 0; i < pairs.length; i++) {
            const ea = pairs[i].a;
            const eb = pairs[i].b;
            this._tmpA.set(ea[0], ea[1], ea[2]);
            this._tmpB.set(eb[0], eb[1], eb[2]);
            this._tmpMid.copy(this._tmpA).add(this._tmpB).multiplyScalar(0.5);
            const olen = this._tmpMid.length();
            if (olen > 1e-6) {
                this._tmpMid.multiplyScalar(nudge / olen);
                this._tmpA.add(this._tmpMid);
                this._tmpB.add(this._tmpMid);
            }
            // 必须 clone：_makeStick/_orientStickMesh 会改写 this._tmpB；
            // 选中时若先画 halo 再用被污染的 _tmpA/_tmpB 画本体 → 棱会歪进盒子内部
            const edgeA = this._tmpA.clone();
            const edgeB = this._tmpB.clone();
            const stick = this._makeStick(edgeA, edgeB, geo, mat, {
                geometryAssistWire: true, wireBoxId: p.id
            });
            if (stick) group.add(stick);
            if (selected && haloGeo && haloMat) {
                const halo = this._makeStick(edgeA, edgeB, haloGeo, haloMat, {
                    geometryAssistWire: true, wireBoxId: p.id, geometryAssistHalo: true
                });
                if (halo) group.add(halo);
            }
        }

        const proxy = new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshBasicMaterial({
                color: 0xffffff, transparent: true, opacity: 0.05,
                depthWrite: false, depthTest: true, toneMapped: false
            })
        );
        proxy.scale.set(sx, sy, sz);
        proxy.userData = { geometryAssistProxy: true, geometryAssistWire: true, wireBoxId: p.id };
        proxy.castShadow = false;
        proxy.receiveShadow = false;
        group.add(proxy);
        this._disableAssistShadows(group);
    },

    rebuildSolidLineGroup: function (group) {
        if (!group || !group.userData || !group.userData.lineParams) return;
        const p = group.userData.lineParams;
        this._disposeGroupChildren(group);
        group.position.set(0, 0, 0);
        group.rotation.set(0, 0, 0);
        group.scale.set(1, 1, 1);
        group.visible = p.visible !== false;

        const host = this._hostOfAssistGroup(group);
        const selected = this.selectedKind === 'line' && this.selectedId === p.id;
        const worldR = (typeof p.lineRadius === 'number' && isFinite(p.lineRadius)) ? p.lineRadius : DEFAULT_RADIUS;
        p.lineRadius = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, worldR));
        const radius = this._localRadiusFromWorld(p.lineRadius, host);
        // 与 1201 透视贴棱同口径：亮黄本体 + 黑色描边（默认 #ffe566 / halo≈1.89×）
        const col = selectionDisplayColor(p.color || '#ffe566');
        const seg = 12;
        const coreR = radius;
        const geo = new THREE.CylinderGeometry(coreR, coreR, 1, seg, 1);
        const mat = new THREE.MeshBasicMaterial({
            color: col, depthTest: true, depthWrite: true, transparent: false, toneMapped: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
        });
        group.userData._stickGeo = geo;
        group.userData._stickMat = mat;
        group.userData._selectedVisual = !!selected;
        group.userData._selectedEndpoint = selected ? (this.selectedEndpoint || null) : null;

        // 端点真坐标先固定下来（_makeStick 会改写临时向量，不能事后再用）
        const endA = new THREE.Vector3(Number(p.a[0]) || 0, Number(p.a[1]) || 0, Number(p.a[2]) || 0);
        const endB = new THREE.Vector3(Number(p.b[0]) || 0, Number(p.b[1]) || 0, Number(p.b[2]) || 0);
        // 透视长助线已贴棱外偏；朝相机只轻微抬，避免黄线被冲灰/发白
        this._biasSegmentTowardCameraLocal(host, endA, endB, p.lineRadius * 0.35);
        const stickA = endA.clone();
        const stickB = endB.clone();
        // 选中时柱体两端轻微内收，避免与端点球穿插
        if (selected) {
            const dir = stickB.clone().sub(stickA);
            const len = dir.length();
            if (len > 1e-5) {
                dir.multiplyScalar(1 / len);
                const inset = Math.min(coreR * 0.35, len * 0.12);
                stickA.addScaledVector(dir, inset);
                stickB.addScaledVector(dir, -inset);
            }
        }

        // 黑色描边：对齐 1201 meta.lineHaloRadius(0.034) / lineRadius(0.018) ≈ 1.89
        const haloWorld = (typeof p.lineHaloRadius === 'number' && isFinite(p.lineHaloRadius))
            ? p.lineHaloRadius
            : (p.lineRadius * (0.034 / 0.018));
        const rimR = this._localRadiusFromWorld(Math.max(haloWorld, p.lineRadius * 1.7), host);
        const rimGeo = new THREE.CylinderGeometry(rimR, rimR, 1, seg, 1);
        const rimMat = new THREE.MeshBasicMaterial({
            color: 0x000000, transparent: false, depthTest: true, depthWrite: true, toneMapped: false,
            polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
        });
        const rim = this._makeStick(stickA.clone(), stickB.clone(), rimGeo, rimMat, {
            geometryAssistLine: true, solidLineId: p.id, geometryAssistHalo: true, geometryAssistRim: true
        });
        if (rim) {
            rim.renderOrder = 0;
            group.add(rim);
        }

        const stick = this._makeStick(stickA.clone(), stickB.clone(), geo, mat, {
            geometryAssistLine: true, solidLineId: p.id
        });
        if (stick) {
            stick.renderOrder = 1;
            group.add(stick);
        }

        if (selected) {
            const haloGeo = new THREE.CylinderGeometry(coreR * 1.28, coreR * 1.28, 1, seg, 1);
            const haloMat = new THREE.MeshBasicMaterial({
                color: 0x5dffe8, transparent: true, opacity: 0.85,
                depthTest: true, depthWrite: false, toneMapped: false,
                polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
            });
            const halo = this._makeStick(stickA, stickB, haloGeo, haloMat, {
                geometryAssistLine: true, solidLineId: p.id, geometryAssistHalo: true
            });
            if (halo) {
                halo.renderOrder = 2;
                group.add(halo);
            }
        }

        // 选中：可拖端点（位置必须用 endA/endB）；可见球 + 更大透明拾取球
        if (selected) {
            const epFocus = this.selectedEndpoint;
            const erBase = Math.max(radius * 2.6, this._localRadiusFromWorld(0.014, host));
            const makeEp = (which, pos, hex) => {
                const focus = epFocus === which;
                const er = erBase * (focus ? 1.2 : 1);
                const wrap = new THREE.Group();
                wrap.position.copy(pos);
                wrap.userData = {
                    geometryAssistLine: true,
                    solidLineId: p.id,
                    endpoint: which,
                    geometryAssistEndpoint: true
                };
                const eGeo = new THREE.SphereGeometry(er, 12, 10);
                const eMat = new THREE.MeshBasicMaterial({
                    color: hex,
                    toneMapped: false,
                    depthTest: false,
                    depthWrite: false,
                    transparent: true,
                    opacity: focus ? 1 : 0.92
                });
                const ball = new THREE.Mesh(eGeo, eMat);
                ball.renderOrder = 1002;
                ball.frustumCulled = false;
                ball.userData = wrap.userData;
                ball.castShadow = false;
                ball.receiveShadow = false;
                wrap.add(ball);
                // 透明大拾取球：视觉不大、点选更宽（Raycaster 要求 visible=true）
                const pickR = er * 1.55;
                const pGeo = new THREE.SphereGeometry(pickR, 8, 6);
                const pMat = new THREE.MeshBasicMaterial({
                    transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false
                });
                const pick = new THREE.Mesh(pGeo, pMat);
                pick.frustumCulled = false;
                pick.userData = wrap.userData;
                wrap.add(pick);
                return wrap;
            };
            group.add(makeEp('a', endA, 0x5dffa8));
            group.add(makeEp('b', endB, 0xff9a4a));
        }
        this._disableAssistShadows(group);
    },

    _spawnWireBox: function (host, params) {
        const root = this.ensureRoot(host);
        if (!root) return null;
        const doomed = root.children.slice().filter((c) => c.userData && c.userData.wireBoxParams);
        for (let i = 0; i < doomed.length; i++) {
            this._disposeGroupChildren(doomed[i]);
            root.remove(doomed[i]);
        }
        const group = new THREE.Group();
        group.name = 'WireBox_' + params.id;
        group.userData.geometryAssistWire = true;
        group.userData.wireBoxId = params.id;
        group.userData.wireBoxParams = JSON.parse(JSON.stringify(params));
        this.rebuildWireGroup(group);
        root.add(group);
        return group;
    },

    _spawnSolidLine: function (host, params) {
        const root = this.ensureRoot(host);
        if (!root) return null;
        const group = new THREE.Group();
        group.name = 'AssistLine_' + params.id;
        group.userData.geometryAssistLine = true;
        group.userData.solidLineId = params.id;
        group.userData.lineParams = JSON.parse(JSON.stringify(params));
        this.rebuildSolidLineGroup(group);
        root.add(group);
        return group;
    },

    getActiveWireGroup: function () {
        if (this.selectedKind !== 'wire' || !this.selectedId) return null;
        try {
            const host = this._getHostSelection();
            if (!host) return null;
            const root = host.getObjectByName(ROOT_NAME);
            if (!root) return null;
            for (let i = 0; i < root.children.length; i++) {
                const g = root.children[i];
                if (g && g.userData && g.userData.wireBoxId === this.selectedId) return g;
            }
        } catch (_e) {}
        return null;
    },

    getSelectedLineGroup: function () {
        if (this.selectedKind !== 'line' || !this.selectedId) return null;
        const id = this.selectedId;
        const tryHost = (host) => {
            if (!host || !host.getObjectByName) return null;
            const root = host.getObjectByName(ROOT_NAME);
            if (!root) return null;
            for (let i = 0; i < root.children.length; i++) {
                const g = root.children[i];
                if (g && g.userData && g.userData.solidLineId === id) return g;
            }
            return null;
        };
        let found = tryHost(this._getHostSelection());
        if (found) return found;
        try {
            const eg = window.editorGroup;
            if (eg) {
                for (let i = 0; i < eg.children.length; i++) {
                    found = tryHost(eg.children[i]);
                    if (found) return found;
                }
            }
        } catch (_e) {}
        return null;
    },

    /** 刷新某宿主下全部助线的选中外观（外观未变则跳过重建，避免选中时全量 dispose） */
    refreshSelectionVisuals: function (host) {
        const h = host || this._getHostSelection();
        if (!h) return;
        const root = h.getObjectByName(ROOT_NAME);
        if (!root) return;
        let any = false;
        for (let i = 0; i < root.children.length; i++) {
            const g = root.children[i];
            if (!g || !g.userData) continue;
            if (g.userData.wireBoxParams) {
                const want = this.selectedKind === 'wire' && this.selectedId === g.userData.wireBoxId;
                if (!!g.userData._selectedVisual === want) continue;
                this.rebuildWireGroup(g);
                any = true;
            } else if (g.userData.lineParams) {
                const want = this.selectedKind === 'line' && this.selectedId === g.userData.solidLineId;
                const wantEp = want ? (this.selectedEndpoint || null) : null;
                if (!!g.userData._selectedVisual === want
                    && (g.userData._selectedEndpoint || null) === wantEp) continue;
                this.rebuildSolidLineGroup(g);
                any = true;
            }
        }
        if (any) {
            try { if (window.needsUpdate !== undefined) window.needsUpdate = true; } catch (_e) {}
            try { if (window.lightMoved !== undefined) window.lightMoved = true; } catch (_e2) {}
        }
    },

    refreshAllHostsVisuals: function () {
        try {
            const eg = window.editorGroup;
            if (!eg) {
                this.refreshSelectionVisuals(null);
                return;
            }
            for (let i = 0; i < eg.children.length; i++) {
                const host = eg.children[i];
                if (host && host.getObjectByName && host.getObjectByName(ROOT_NAME)) {
                    this.refreshSelectionVisuals(host);
                }
            }
        } catch (_e) {
            this.refreshSelectionVisuals(null);
        }
    },

    /** PluginManager.clearAllSelections / setExclusiveSelection 会调这个 */
    highlightSelected: function () {
        if (this.selectedId == null) {
            this.selectedKind = null;
            this.selectedEndpoint = null;
            this._endDrag = null;
        }
        this.refreshAllHostsVisuals();
        this.syncPanel();
    },

    _setSelection: function (kind, id, host, endpoint) {
        // 换选中项后中点±基准作废（下次聚焦再冻结）
        if (this.selectedId !== id || this.selectedKind !== kind) this._centerEditBase = null;
        // 先写宿主，避免 syncPanel 读到旧 selectedObj 导致参数不同步
        if (id != null && host) window.selectedObj = host;
        this.selectedKind = kind;
        this.selectedId = id;
        this.selectedEndpoint = (kind === 'line' && (endpoint === 'a' || endpoint === 'b')) ? endpoint : null;
        try {
            if (window.PluginManager && typeof window.PluginManager.setExclusiveSelection === 'function') {
                window.PluginManager.setExclusiveSelection(this, id);
            }
        } catch (_eEx) {}
        this.selectedKind = kind;
        this.selectedId = id;
        this.selectedEndpoint = (kind === 'line' && (endpoint === 'a' || endpoint === 'b')) ? endpoint : null;
        this.refreshAllHostsVisuals();
        this.syncPanel();
    },

    /**
     * 在射线结果里优先找助线/外接盒命中（否则常被模型体面挡住，点了像没选中）
     * 端点优先于线身，否则点端点常被柱体抢走，选不中 A/B
     */
    preferAssistHit: function (intersects) {
        if (!intersects || !intersects.length) return null;
        const scan = (wantEndpoint) => {
            for (let i = 0; i < intersects.length; i++) {
                let o = intersects[i].object;
                while (o) {
                    const u = o.userData || {};
                    const isEp = !!(u.geometryAssistEndpoint || u.endpoint === 'a' || u.endpoint === 'b');
                    if (wantEndpoint) {
                        if (isEp) return intersects[i];
                    } else if (u.wireBoxParams || u.lineParams || u.geometryAssistStick
                        || u.geometryAssistWire || u.geometryAssistLine || u.geometryAssistProxy
                        || u.geometryAssistHalo || isEp) {
                        return intersects[i];
                    }
                    if (window.editorGroup && o.parent === window.editorGroup) break;
                    o = o.parent;
                }
            }
            return null;
        };
        return scan(true) || scan(false);
    },

    _lineLengthLocal: function (p) {
        if (!p || !p.a || !p.b) return 0;
        const ax = Number(p.a[0]) || 0, ay = Number(p.a[1]) || 0, az = Number(p.a[2]) || 0;
        const bx = Number(p.b[0]) || 0, by = Number(p.b[1]) || 0, bz = Number(p.b[2]) || 0;
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    },

    setLineAbsoluteLength: function (newLen, fixEnd, opts) {
        if (window.__SOLID_CONSUMER__) return false;
        const live = !!(opts && opts.live);
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) {
            if (!live) toast('请先点选一条辅助线', true);
            return false;
        }
        const target = Number(newLen);
        if (!isFinite(target) || target <= 1e-4) {
            if (!live) toast('目标长度须为正数', true);
            return false;
        }
        const p = g.userData.lineParams;
        const cur = this._lineLengthLocal(p);
        if (Math.abs(cur - target) < 1e-5) return true;
        const ax = Number(p.a[0]) || 0, ay = Number(p.a[1]) || 0, az = Number(p.a[2]) || 0;
        const bx = Number(p.b[0]) || 0, by = Number(p.b[1]) || 0, bz = Number(p.b[2]) || 0;
        let dx = bx - ax, dy = by - ay, dz = bz - az;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-8) {
            if (!live) toast('线长过短，无法调节', true);
            return false;
        }
        dx /= len; dy /= len; dz /= len;
        const fix = (fixEnd === 'b' || fixEnd === 'B') ? 'b' : 'a';
        if (fix === 'a') {
            p.b = [ax + dx * target, ay + dy * target, az + dz * target];
        } else {
            p.a = [bx - dx * target, by - dy * target, bz - dz * target];
        }
        if (live) {
            this._applyLineParamsToMeshes(g);
            this._touchLiveLengthVisual(p);
            this._scheduleLiveLengthCommit(g);
        } else {
            this.rebuildSolidLineGroup(g);
            markDirty();
            this.syncPanel();
            toast('已设长度 → ' + target.toFixed(3));
        }
        return true;
    },

    /** 相对基准线段做中点对称伸缩（live 时基准在聚焦中点±时冻结） */
    extendLineFromCenter: function (delta, opts) {
        if (window.__SOLID_CONSUMER__) return false;
        const live = !!(opts && opts.live);
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) {
            if (!live) toast('请先点选一条辅助线', true);
            return false;
        }
        const d = Number(delta);
        if (!isFinite(d)) {
            if (!live) toast('请输入有效数值', true);
            return false;
        }
        const p = g.userData.lineParams;
        let ax, ay, az, bx, by, bz;
        if (live && this._centerEditBase && this._centerEditBase.id === this.selectedId) {
            const b0 = this._centerEditBase;
            ax = Number(b0.a[0]) || 0; ay = Number(b0.a[1]) || 0; az = Number(b0.a[2]) || 0;
            bx = Number(b0.b[0]) || 0; by = Number(b0.b[1]) || 0; bz = Number(b0.b[2]) || 0;
        } else {
            ax = Number(p.a[0]) || 0; ay = Number(p.a[1]) || 0; az = Number(p.a[2]) || 0;
            bx = Number(p.b[0]) || 0; by = Number(p.b[1]) || 0; bz = Number(p.b[2]) || 0;
        }
        let dx = bx - ax, dy = by - ay, dz = bz - az;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-8) return false;
        dx /= len; dy /= len; dz /= len;
        const half = d * 0.5;
        const nextA = [ax - dx * half, ay - dy * half, az - dz * half];
        const nextB = [bx + dx * half, by + dy * half, bz + dz * half];
        const nextLen = Math.sqrt(
            (nextB[0] - nextA[0]) * (nextB[0] - nextA[0])
            + (nextB[1] - nextA[1]) * (nextB[1] - nextA[1])
            + (nextB[2] - nextA[2]) * (nextB[2] - nextA[2])
        );
        if (nextLen < 1e-4) {
            if (!live) toast('调节后过短，已取消', true);
            return false;
        }
        if (Math.abs(this._lineLengthLocal(p) - nextLen) < 1e-5
            && Math.abs((Number(p.a[0]) || 0) - nextA[0]) < 1e-6) {
            return true;
        }
        p.a = nextA;
        p.b = nextB;
        if (live) {
            this._applyLineParamsToMeshes(g);
            this._touchLiveLengthVisual(p);
            this._scheduleLiveLengthCommit(g);
        } else {
            if (d === 0) {
                toast('增量为 0，无变化', true);
                return false;
            }
            this.rebuildSolidLineGroup(g);
            markDirty();
            this.syncPanel();
            toast('已自中点对称伸缩');
        }
        return true;
    },

    swapLineEnds: function () {
        if (window.__SOLID_CONSUMER__) return;
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) {
            toast('请先点选一条辅助线', true);
            return;
        }
        const p = g.userData.lineParams;
        const t = p.a;
        p.a = p.b;
        p.b = t;
        this.rebuildSolidLineGroup(g);
        markDirty();
        this.syncPanel();
        toast('已对调起点A / 终点B');
    },

    scaleLineLength: function (factor) {
        if (window.__SOLID_CONSUMER__) return;
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) {
            toast('请先点选一条辅助线', true);
            return;
        }
        const f = Number(factor);
        if (!isFinite(f) || f <= 0) return;
        const len = this._lineLengthLocal(g.userData.lineParams);
        this.setLineAbsoluteLength(len * f, 'a');
    },

    uiApplyAbsLength: function () {
        const el = document.getElementById('geo-assist-line-abslength');
        const fixEl = document.getElementById('geo-assist-line-fixend');
        if (!el) return;
        this.setLineAbsoluteLength(el.value, fixEl ? fixEl.value : 'a');
    },

    uiApplyCenterDelta: function () {
        const el = document.getElementById('geo-assist-line-center-delta');
        if (!el) return;
        this.extendLineFromCenter(el.value);
    },

    _touchLiveLengthVisual: function (p) {
        try {
            const lenLab = document.getElementById('geo-assist-line-curlen');
            if (lenLab && p) lenLab.textContent = this._lineLengthLocal(p).toFixed(3);
            if (window.needsUpdate !== undefined) window.needsUpdate = true;
        } catch (_e) {}
    },

    /** 实时改长：视觉跟手；整组重建+脏标记防抖，避免步进狂点时 dispose 风暴 */
    _scheduleLiveLengthCommit: function (group) {
        this._liveLenPendingGroup = group || this._liveLenPendingGroup;
        if (this._liveLenCommitTimer) {
            try { clearTimeout(this._liveLenCommitTimer); } catch (_e) {}
        }
        const self = this;
        this._liveLenCommitTimer = setTimeout(function () {
            self._liveLenCommitTimer = null;
            self._flushLiveLengthCommit(false);
        }, 140);
    },

    _flushLiveLengthCommit: function (forceRebuild) {
        if (this._liveLenCommitTimer) {
            try { clearTimeout(this._liveLenCommitTimer); } catch (_e) {}
            this._liveLenCommitTimer = null;
        }
        const g = this._liveLenPendingGroup || this.getSelectedLineGroup();
        this._liveLenPendingGroup = null;
        if (!g || !g.userData || !g.userData.lineParams) {
            markDirty();
            return;
        }
        if (forceRebuild || g.userData._selectedVisual) {
            this.rebuildSolidLineGroup(g);
        }
        markDirty();
        try {
            const absEl = document.getElementById('geo-assist-line-abslength');
            if (absEl && document.activeElement !== absEl) {
                absEl.value = this._lineLengthLocal(g.userData.lineParams).toFixed(3);
            }
        } catch (_eAbs) {}
    },

    _captureCenterEditBase: function () {
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams || !this.selectedId) {
            this._centerEditBase = null;
            return;
        }
        const p = g.userData.lineParams;
        this._centerEditBase = {
            id: this.selectedId,
            a: p.a.slice(),
            b: p.b.slice(),
            len: this._lineLengthLocal(p)
        };
    },

    /** rAF 合并同帧多次 input（数字框按住步进） */
    _scheduleLiveLengthFromUi: function (kind) {
        this._liveLenUiKind = kind;
        if (this._liveLenRaf) return;
        const self = this;
        this._liveLenRaf = (typeof requestAnimationFrame === 'function')
            ? requestAnimationFrame(function () {
                self._liveLenRaf = 0;
                self._flushLiveLengthFromUi();
            })
            : (setTimeout(function () {
                self._liveLenRaf = 0;
                self._flushLiveLengthFromUi();
            }, 16), 1);
    },

    _flushLiveLengthFromUi: function () {
        const kind = this._liveLenUiKind;
        if (kind === 'abs') {
            const el = document.getElementById('geo-assist-line-abslength');
            const fixEl = document.getElementById('geo-assist-line-fixend');
            if (!el) return;
            const raw = String(el.value || '').trim();
            if (raw === '' || raw === '-' || raw === '.' || raw === '-.') return;
            const n = Number(raw);
            if (!isFinite(n) || n <= 1e-4) return;
            this.setLineAbsoluteLength(n, fixEl ? fixEl.value : 'a', { live: true });
        } else if (kind === 'center') {
            const el = document.getElementById('geo-assist-line-center-delta');
            if (!el) return;
            const raw = String(el.value || '').trim();
            if (raw === '' || raw === '-' || raw === '.' || raw === '-.') return;
            const n = Number(raw);
            if (!isFinite(n)) return;
            if (!this._centerEditBase || this._centerEditBase.id !== this.selectedId) {
                this._captureCenterEditBase();
            }
            this.extendLineFromCenter(n, { live: true });
        }
    },

    _ensureLengthLiveHook: function () {
        if (this._lenLiveHooked || window.__SOLID_CONSUMER__) return;
        this._lenLiveHooked = true;
        const self = this;
        const bind = function () {
            const absEl = document.getElementById('geo-assist-line-abslength');
            const fixEl = document.getElementById('geo-assist-line-fixend');
            const cenEl = document.getElementById('geo-assist-line-center-delta');
            if (absEl && !absEl._gaLiveBound) {
                absEl._gaLiveBound = true;
                absEl.addEventListener('input', function () { self._scheduleLiveLengthFromUi('abs'); });
                absEl.addEventListener('change', function () {
                    self._liveLenUiKind = 'abs';
                    self._flushLiveLengthFromUi();
                    self._flushLiveLengthCommit(true);
                });
                absEl.addEventListener('blur', function () {
                    self._liveLenUiKind = 'abs';
                    self._flushLiveLengthFromUi();
                    self._flushLiveLengthCommit(true);
                });
            }
            if (fixEl && !fixEl._gaLiveBound) {
                fixEl._gaLiveBound = true;
                fixEl.addEventListener('change', function () {
                    self._liveLenUiKind = 'abs';
                    self._flushLiveLengthFromUi();
                    self._flushLiveLengthCommit(true);
                });
            }
            if (cenEl && !cenEl._gaLiveBound) {
                cenEl._gaLiveBound = true;
                cenEl.addEventListener('focus', function () {
                    self._captureCenterEditBase();
                    try { if (String(cenEl.value).trim() === '') cenEl.value = '0'; } catch (_e) {}
                });
                cenEl.addEventListener('input', function () { self._scheduleLiveLengthFromUi('center'); });
                cenEl.addEventListener('change', function () {
                    self._liveLenUiKind = 'center';
                    self._flushLiveLengthFromUi();
                    self._flushLiveLengthCommit(true);
                });
                cenEl.addEventListener('blur', function () {
                    self._liveLenUiKind = 'center';
                    self._flushLiveLengthFromUi();
                    self._flushLiveLengthCommit(true);
                });
            }
        };
        bind();
        try { setTimeout(bind, 0); } catch (_eT) {}
    },

    _attachEditTransform: function (group) {
        if (!group || !window.transformControl) return;
        try {
            const mode = window.currentEditorMode;
            if (mode === 'geometry-assist' || mode === 'translate' || mode === 'rotate' || mode === 'scale') {
                window.transformControl.setMode((mode === 'rotate' || mode === 'scale') ? mode : 'translate');
                window.transformControl.attach(group);
            }
        } catch (_e) {}
    },

    applyOrCreateOnHost: function (host, hit) {
        if (window.__SOLID_CONSUMER__ || !host) return false;
        this._ensureTransformHook();
        window.selectedObj = host;
        if (hit && this.handlePick(hit, host)) return true;
        const root = host.getObjectByName(ROOT_NAME);
        let existing = null;
        if (root) {
            for (let i = 0; i < root.children.length; i++) {
                if (root.children[i].userData && root.children[i].userData.wireBoxParams) {
                    existing = root.children[i];
                    break;
                }
            }
        }
        if (existing) {
            this._setSelection('wire', existing.userData.wireBoxId || null, host);
            this._attachEditTransform(existing);
            toast('已选中外接盒，可用位移/旋转/缩放调节');
            return true;
        }
        this.createWireBoxForHost(host);
        return true;
    },

    createWireBoxForHost: function (host) {
        if (window.__SOLID_CONSUMER__ || !host) return null;
        this._ensureTransformHook();
        const box = localAABBOfObject(host);
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        const id = 'wb_' + (++this._wireCounter) + '_' + Date.now().toString(36);
        const params = {
            id: id,
            center: [center.x, center.y, center.z],
            size: [Math.max(0.01, size.x), Math.max(0.01, size.y), Math.max(0.01, size.z)],
            rotation: [0, 0, 0],
            lineRadius: this._readPanelRadius(),
            color: this._readPanelColor(),
            visible: true
        };
        this.savePrefs({ lineRadius: params.lineRadius, color: params.color });
        const group = this._spawnWireBox(host, params);
        window.selectedObj = host;
        this._setSelection('wire', id, host);
        this._attachEditTransform(group);
        markDirty();
        toast('已生成局部轴外接盒（可位移/旋转/缩放后自动重建棱）');
        return group;
    },

    createWireBoxForSelection: function () {
        if (window.__SOLID_CONSUMER__) return;
        const host = this._getHostSelection();
        if (!host) {
            toast('请先选中一个模型或内置几何体', true);
            return;
        }
        this.createWireBoxForHost(host);
    },

    resetWireBoxFromAABB: function () {
        if (window.__SOLID_CONSUMER__) return;
        const host = this._getHostSelection();
        if (!host) {
            toast('请先选中模型', true);
            return;
        }
        const root = host.getObjectByName(ROOT_NAME);
        let group = null;
        if (root) {
            for (let i = 0; i < root.children.length; i++) {
                if (root.children[i].userData && root.children[i].userData.wireBoxParams) {
                    group = root.children[i];
                    break;
                }
            }
        }
        if (!group) {
            this.createWireBoxForSelection();
            return;
        }
        const box = localAABBOfObject(host);
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        const p = group.userData.wireBoxParams;
        p.center = [center.x, center.y, center.z];
        p.size = [Math.max(0.01, size.x), Math.max(0.01, size.y), Math.max(0.01, size.z)];
        p.rotation = [0, 0, 0];
        this.rebuildWireGroup(group);
        this._setSelection('wire', p.id, host);
        try { if (window.transformControl) window.transformControl.attach(group); } catch (_e) {}
        markDirty();
        toast('已按局部 AABB 重置外接盒');
    },

    deleteWireBoxForSelection: function () {
        if (window.__SOLID_CONSUMER__) return;
        const host = this._getHostSelection();
        if (!host) {
            toast('请先选中模型', true);
            return;
        }
        const root = host.getObjectByName(ROOT_NAME);
        if (!root) {
            toast('当前物体没有外接盒', true);
            return;
        }
        const doomed = root.children.slice().filter((c) => c.userData && c.userData.wireBoxParams);
        if (!doomed.length) {
            toast('当前物体没有外接盒', true);
            return;
        }
        for (let i = 0; i < doomed.length; i++) {
            this._disposeGroupChildren(doomed[i]);
            root.remove(doomed[i]);
        }
        if (!root.children.length) host.remove(root);
        if (this.selectedKind === 'wire') {
            this.selectedId = null;
            this.selectedKind = null;
        }
        this.refreshSelectionVisuals(host);
        try { if (window.transformControl) window.transformControl.attach(host); } catch (_e) {}
        this.syncPanel();
        markDirty();
        toast('已删除外接盒');
    },

    deleteSelectedAssist: function () {
        if (window.__SOLID_CONSUMER__) return false;
        if (this.selectedKind === 'line' && this.selectedId) {
            return this.deleteSolidLineById(this.selectedId);
        }
        if (this.selectedKind === 'wire' && this.selectedId) {
            this.deleteWireBoxForSelection();
            return true;
        }
        return false;
    },

    deleteSolidLineById: function (id) {
        const host = this._getHostSelection();
        if (!host) return false;
        const root = host.getObjectByName(ROOT_NAME);
        if (!root) return false;
        let found = null;
        for (let i = 0; i < root.children.length; i++) {
            const g = root.children[i];
            if (g.userData && g.userData.solidLineId === id) {
                found = g;
                break;
            }
        }
        if (!found) return false;
        this._disposeGroupChildren(found);
        root.remove(found);
        if (!root.children.length) host.remove(root);
        if (this.selectedId === id) {
            this.selectedId = null;
            this.selectedKind = null;
            this.selectedEndpoint = null;
        }
        this.refreshSelectionVisuals(host);
        this.syncPanel();
        markDirty();
        toast('已删除辅助线');
        return true;
    },

    editWireBoxForSelection: function () {
        if (window.__SOLID_CONSUMER__) return;
        const host = this._getHostSelection();
        if (!host) {
            toast('请先选中模型', true);
            return;
        }
        const root = host.getObjectByName(ROOT_NAME);
        let group = null;
        if (root) {
            for (let i = 0; i < root.children.length; i++) {
                if (root.children[i].userData && root.children[i].userData.wireBoxParams) {
                    group = root.children[i];
                    break;
                }
            }
        }
        if (!group) {
            toast('请先生成外接盒', true);
            return;
        }
        this._setSelection('wire', group.userData.wireBoxId || null, host);
        this._attachEditTransform(group);
    },

    applyPanelStyle: function () {
        if (window.__SOLID_CONSUMER__) return;
        const radius = this._readPanelRadius();
        const color = this._readPanelColor();
        this.savePrefs({ lineRadius: radius, color: color });

        const host = this._getHostSelection();
        if (!host) return;
        const root = host.getObjectByName(ROOT_NAME);
        if (!root) return;

        if (this.selectedKind === 'line' && this.selectedId) {
            for (let i = 0; i < root.children.length; i++) {
                const g = root.children[i];
                if (g.userData && g.userData.solidLineId === this.selectedId && g.userData.lineParams) {
                    g.userData.lineParams.lineRadius = radius;
                    g.userData.lineParams.color = color;
                    this.rebuildSolidLineGroup(g);
                    markDirty();
                    return;
                }
            }
            // 已标明在改辅助线，找不到就别误改外接盒
            return;
        }
        if (this.selectedKind === 'wire' && this.selectedId) {
            for (let j = 0; j < root.children.length; j++) {
                const wg = root.children[j];
                if (wg.userData && wg.userData.wireBoxId === this.selectedId && wg.userData.wireBoxParams) {
                    wg.userData.wireBoxParams.lineRadius = radius;
                    wg.userData.wireBoxParams.color = color;
                    this.rebuildWireGroup(wg);
                    markDirty();
                    return;
                }
            }
            return;
        }
        // 无选中时：改当前宿主上的外接盒（若有）
        for (let j = 0; j < root.children.length; j++) {
            const wg = root.children[j];
            if (wg.userData && wg.userData.wireBoxParams) {
                wg.userData.wireBoxParams.lineRadius = radius;
                wg.userData.wireBoxParams.color = color;
                this.rebuildWireGroup(wg);
                markDirty();
                break;
            }
        }
    },

    _readPanelRadius: function () {
        try {
            const el = document.getElementById('geo-assist-wire-radius');
            if (el) {
                const n = parseFloat(el.value);
                if (isFinite(n)) return Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, n));
            }
        } catch (_e) {}
        return this.loadPrefs().lineRadius;
    },

    _readPanelColor: function () {
        try {
            const el = document.getElementById('geo-assist-wire-color');
            if (el && el.value) return String(el.value);
        } catch (_e) {}
        return this.loadPrefs().color;
    },

    _isAssistMode: function () {
        const m = window.currentEditorMode;
        return m === 'geometry-assist' || m === 'geometry-assist-line';
    },

    syncPanel: function () {
        try {
            if (!this._prefsLoaded) this.applyPrefsToPanel();
            const wrap = document.getElementById('geo-assist-panel');
            if (!wrap) return;
            const mode = window.currentEditorMode;
            const selectedGeo = !!(this.selectedId && (this.selectedKind === 'wire' || this.selectedKind === 'line'));
            // 有效语境：有选中的外接盒/辅助线优先，否则看工具模式
            let effective = mode;
            if (this.selectedKind === 'line' && this.selectedId) effective = 'geometry-assist-line';
            else if (this.selectedKind === 'wire' && this.selectedId) effective = 'geometry-assist';
            const modeOn = this._isAssistMode() || selectedGeo;
            // 壳层显隐由 solidCreateSyncAnnoContextControls 统一管；此处兜底（消费端无该函数时）
            if (typeof window.solidCreateSyncAnnoContextControls !== 'function') {
                wrap.style.display = modeOn ? 'block' : 'none';
            }
            if (!modeOn) {
                try {
                    if (typeof window.solidCreateSyncAnnoContextControls === 'function') {
                        window.solidCreateSyncAnnoContextControls();
                    }
                } catch (_eCtxOff) {}
                return;
            }

            const title = document.getElementById('geo-assist-title');
            const wireActs = document.getElementById('geo-assist-wire-actions');
            const lineActs = document.getElementById('geo-assist-line-actions');
            if (title) title.textContent = (effective === 'geometry-assist-line') ? '实体辅助线' : '外接盒';
            if (wireActs) wireActs.style.display = (effective === 'geometry-assist') ? 'flex' : 'none';
            if (lineActs) lineActs.style.display = (effective === 'geometry-assist-line') ? 'flex' : 'none';

            const host = this._getHostSelection();
            const hint = document.getElementById('geo-assist-hint');
            if (hint) {
                if (effective === 'geometry-assist-line') {
                    if (this._linePending) {
                        hint.textContent = '已定起点，再点终点';
                        hint.style.color = '#9fe';
                        hint.style.fontWeight = '500';
                    } else if (this.selectedKind === 'line' && this.selectedId) {
                        const ep = this.selectedEndpoint;
                        hint.textContent = ep === 'a' ? '正拖起点A（会改长度/角度）'
                            : (ep === 'b' ? '正拖终点B（会改长度/角度）'
                                : '拖线身整体挪 · 拖端点改形状');
                        hint.style.color = '#5dffe8';
                        hint.style.fontWeight = '600';
                    } else {
                        hint.textContent = 'Alt+Shift 点两点；再单击线条选中';
                        hint.style.color = '#bbb';
                        hint.style.fontWeight = '500';
                    }
                } else {
                    const root = host && host.getObjectByName(ROOT_NAME);
                    let has = false;
                    if (root) {
                        for (let i = 0; i < root.children.length; i++) {
                            if (root.children[i].userData && root.children[i].userData.wireBoxParams) {
                                has = true;
                                break;
                            }
                        }
                    }
                    if (!host) {
                        hint.textContent = '点击模型生成';
                        hint.style.color = '#bbb';
                        hint.style.fontWeight = '500';
                    } else if (this.selectedKind === 'wire' && this.selectedId) {
                        hint.textContent = '已选中 · 亮色描边';
                        hint.style.color = '#5dffe8';
                        hint.style.fontWeight = '600';
                    } else {
                        hint.textContent = has ? '已有外接盒 · 可点选' : '点击模型或点「生成」';
                        hint.style.color = '#bbb';
                        hint.style.fontWeight = '500';
                    }
                }
            }

            // 有选中项则显示其样式；否则保持 prefs / 面板当前值
            let styleSrc = null;
            if (this.selectedKind === 'line' && this.selectedId) {
                const lg = this.getSelectedLineGroup();
                if (lg && lg.userData) styleSrc = lg.userData.lineParams;
            } else if (this.selectedKind === 'wire' && this.selectedId) {
                const root2 = host && host.getObjectByName(ROOT_NAME);
                if (root2) {
                    for (let k = 0; k < root2.children.length; k++) {
                        const g = root2.children[k];
                        if (g.userData && g.userData.wireBoxId === this.selectedId) {
                            styleSrc = g.userData.wireBoxParams;
                            break;
                        }
                    }
                }
            }
            if (styleSrc) {
                const r = document.getElementById('geo-assist-wire-radius');
                const rv = document.getElementById('geo-assist-wire-radius-val');
                const c = document.getElementById('geo-assist-wire-color');
                const rad = (styleSrc.lineRadius != null && isFinite(styleSrc.lineRadius))
                    ? styleSrc.lineRadius : DEFAULT_RADIUS;
                if (r && document.activeElement !== r) r.value = String(rad);
                if (rv) rv.textContent = Number(rad).toFixed(3);
                if (c && document.activeElement !== c) c.value = styleSrc.color || DEFAULT_COLOR;
            }

            // 辅助线长度面板
            const lenLab = document.getElementById('geo-assist-line-curlen');
            const absEl = document.getElementById('geo-assist-line-abslength');
            const lineTools = document.getElementById('geo-assist-line-tools');
            const hasLineSel = effective === 'geometry-assist-line' && this.selectedKind === 'line' && styleSrc;
            if (lineTools) lineTools.style.opacity = hasLineSel ? '1' : '0.45';
            if (lenLab) {
                if (hasLineSel) lenLab.textContent = this._lineLengthLocal(styleSrc).toFixed(3);
                else lenLab.textContent = '—';
            }
            if (absEl && hasLineSel && document.activeElement !== absEl) {
                absEl.value = this._lineLengthLocal(styleSrc).toFixed(3);
            }
            const cenEl = document.getElementById('geo-assist-line-center-delta');
            // 换选中线且未在改中点±时，归零，避免沿用上一条线的增量
            if (cenEl && hasLineSel && document.activeElement !== cenEl
                && (!this._centerEditBase || this._centerEditBase.id !== this.selectedId)) {
                cenEl.value = '0';
            }
            const epHint = document.getElementById('geo-assist-line-ep-hint');
            if (epHint) {
                if (hasLineSel && (this.selectedEndpoint === 'a' || this.selectedEndpoint === 'b')) {
                    const lab = this.selectedEndpoint === 'a' ? 'A（青绿）' : 'B（暖橙）';
                    epHint.textContent = '正在改端点 ' + lab + ' · Tab 换端 · Esc 退出端点编辑';
                    epHint.style.display = 'block';
                } else if (hasLineSel) {
                    epHint.textContent = '整体移动模式 · 点端点或 Tab 进入改形状 · Esc 取消选中';
                    epHint.style.display = 'block';
                } else {
                    epHint.style.display = 'none';
                }
            }
            try {
                if (typeof window.solidCreateSyncAnnoContextControls === 'function') {
                    window.solidCreateSyncAnnoContextControls();
                }
            } catch (_eCtxOn) {}
        } catch (_e) {}
    },

    handlePick: function (hit, hostObj) {
        if (window.__SOLID_CONSUMER__ || !hit || !hit.object || !hostObj) return false;
        let o = hit.object;
        let wireGroup = null;
        let lineGroup = null;
        let endpoint = null;
        while (o) {
            if (o.userData && (o.userData.endpoint === 'a' || o.userData.endpoint === 'b')) {
                endpoint = o.userData.endpoint;
            }
            if (o.userData && o.userData.geometryAssistWire && o.userData.wireBoxParams) {
                wireGroup = o;
                break;
            }
            if (o.userData && o.userData.geometryAssistLine && o.userData.lineParams) {
                lineGroup = o;
                break;
            }
            if (o.userData && (o.userData.geometryAssistStick || o.userData.geometryAssistEndpoint) && o.userData.solidLineId) {
                let p = o.parent;
                while (p) {
                    if (p.userData && p.userData.lineParams) {
                        lineGroup = p;
                        break;
                    }
                    if (p === hostObj) break;
                    p = p.parent;
                }
                break;
            }
            if (o === hostObj || (window.editorGroup && o.parent === window.editorGroup)) break;
            o = o.parent;
        }
        // 辅助线：本模式可点选；其它模式若点到端点/线体也允许选中以便拖端点
        if (lineGroup && (window.currentEditorMode === 'geometry-assist-line' || endpoint
            || (this.selectedKind === 'line'))) {
            this._setSelection('line', lineGroup.userData.solidLineId || null, hostObj, endpoint);
            return true;
        }
        if (!wireGroup) {
            this.syncPanel();
            return false;
        }
        this._setSelection('wire', wireGroup.userData.wireBoxId || null, hostObj);
        if (['translate', 'rotate', 'scale'].indexOf(window.currentEditorMode) >= 0
            || window.currentEditorMode === 'geometry-assist') {
            try {
                const mode = window.currentEditorMode === 'geometry-assist' ? 'translate' : window.currentEditorMode;
                window.transformControl.setMode(mode);
                window.transformControl.attach(wireGroup);
            } catch (_e) {}
        }
        return true;
    },

    _worldToHostLocal: function (host, worldPos) {
        const v = worldPos.clone();
        host.updateWorldMatrix(true, false);
        host.worldToLocal(v);
        return v;
    },

    _worldToHostLocalInto: function (host, worldPos, out) {
        out.copy(worldPos);
        host.updateWorldMatrix(true, false);
        host.worldToLocal(out);
        return out;
    },

    /** 辅助线贴面抬起量（世界单位）：抵消线粗一半穿模 + 曲面弦略沉 */
    _lineLiftWorld: function (radiusWorld) {
        const r = (typeof radiusWorld === 'number' && isFinite(radiusWorld)) ? radiusWorld : this._readPanelRadius();
        return Math.max(r * 1.4, r + 0.0025);
    },

    _worldNormalFromHit: function (hit) {
        if (!hit || !hit.face || !hit.object) return null;
        try {
            if (!this._nMat3) this._nMat3 = new THREE.Matrix3();
            if (!this._hitN) this._hitN = new THREE.Vector3();
            this._hitN.copy(hit.face.normal);
            this._nMat3.getNormalMatrix(hit.object.matrixWorld);
            this._hitN.applyMatrix3(this._nMat3).normalize();
            if (!this._hitN.lengthSq()) return null;
            const cam = this._getCamera();
            if (cam && hit.point) {
                if (!this._toCam) this._toCam = new THREE.Vector3();
                this._toCam.copy(cam.position).sub(hit.point);
                if (this._toCam.lengthSq() > 1e-10 && this._hitN.dot(this._toCam) < 0) this._hitN.negate();
            }
            return this._hitN; // 调用方须立刻用完，勿长期持有
        } catch (_e) {
            return null;
        }
    },

    /** 世界点沿朝向相机的方向抬起（无命中法线时用） */
    _liftWorldTowardCamera: function (worldPos, liftWorld) {
        const w = worldPos.clone();
        const cam = this._getCamera();
        if (!cam || !(liftWorld > 0)) return w;
        if (!this._toCam) this._toCam = new THREE.Vector3();
        this._toCam.copy(cam.position).sub(w);
        if (this._toCam.lengthSq() < 1e-12) return w;
        this._toCam.normalize();
        w.addScaledVector(this._toCam, liftWorld);
        return w;
    },

    /** 表面命中 → 宿主局部（沿法线/相机抬起，避免圆柱半边埋进模型） */
    _localFromSurfaceHit: function (host, hit, liftWorld) {
        if (!host || !hit || !hit.point) return null;
        const lift = (typeof liftWorld === 'number' && isFinite(liftWorld)) ? liftWorld : this._lineLiftWorld();
        if (!this._liftWorld) this._liftWorld = new THREE.Vector3();
        this._liftWorld.copy(hit.point);
        const n = this._worldNormalFromHit(hit);
        if (n) {
            this._liftWorld.addScaledVector(n, lift);
        } else {
            const cam = this._getCamera();
            if (cam && lift > 0) {
                if (!this._toCam) this._toCam = new THREE.Vector3();
                this._toCam.copy(cam.position).sub(this._liftWorld);
                if (this._toCam.lengthSq() > 1e-12) {
                    this._toCam.normalize();
                    this._liftWorld.addScaledVector(this._toCam, lift);
                }
            }
        }
        return this._worldToHostLocal(host, this._liftWorld);
    },

    /**
     * 计算「朝相机偏置」的局部位移到 out（不改 stick）
     */
    _computeCameraBiasLocalInto: function (host, stickA, stickB, amountWorld, out) {
        out.set(0, 0, 0);
        if (!host || !stickA || !stickB || !(amountWorld > 0) || !out) return out;
        const cam = this._getCamera();
        if (!cam) return out;
        try {
            host.updateWorldMatrix(true, false);
            if (!this._biasMidW) this._biasMidW = new THREE.Vector3();
            if (!this._biasDirW) this._biasDirW = new THREE.Vector3();
            if (!this._biasLifted) this._biasLifted = new THREE.Vector3();
            if (!this._biasMidL0) this._biasMidL0 = new THREE.Vector3();
            if (!this._biasMidL1) this._biasMidL1 = new THREE.Vector3();
            this._biasMidW.copy(stickA).add(stickB).multiplyScalar(0.5);
            host.localToWorld(this._biasMidW);
            this._biasDirW.copy(cam.position).sub(this._biasMidW);
            if (this._biasDirW.lengthSq() < 1e-12) return out;
            this._biasDirW.normalize().multiplyScalar(amountWorld);
            this._biasLifted.copy(this._biasMidW).add(this._biasDirW);
            this._worldToHostLocalInto(host, this._biasMidW, this._biasMidL0);
            this._worldToHostLocalInto(host, this._biasLifted, this._biasMidL1);
            out.copy(this._biasMidL1).sub(this._biasMidL0);
        } catch (_eBias) {}
        return out;
    },

    /**
     * 显示层再朝相机抬一点：曲面上两点弦仍会穿体，整段同向偏出不改长度角度
     */
    _biasSegmentTowardCameraLocal: function (host, stickA, stickB, amountWorld) {
        if (!this._biasDelta) this._biasDelta = new THREE.Vector3();
        this._computeCameraBiasLocalInto(host, stickA, stickB, amountWorld, this._biasDelta);
        if (this._biasDelta.lengthSq() < 1e-18) return;
        stickA.add(this._biasDelta);
        stickB.add(this._biasDelta);
    },

    /** 开拖时缓存显示偏置（拖中相机锁定，不必每帧重算） */
    _cacheDragDisplayBias: function (drag) {
        if (!drag) return;
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) return;
        const p = g.userData.lineParams;
        const host = this._hostOfAssistGroup(g);
        if (!host) return;
        if (!this._endA) this._endA = new THREE.Vector3();
        if (!this._endB) this._endB = new THREE.Vector3();
        if (!drag.biasLocal) drag.biasLocal = new THREE.Vector3();
        this._endA.set(Number(p.a[0]) || 0, Number(p.a[1]) || 0, Number(p.a[2]) || 0);
        this._endB.set(Number(p.b[0]) || 0, Number(p.b[1]) || 0, Number(p.b[2]) || 0);
        this._computeCameraBiasLocalInto(host, this._endA, this._endB, (p.lineRadius || DEFAULT_RADIUS) * 1.15, drag.biasLocal);
    },

    commitSolidLine: function (host, worldA, worldB) {
        if (!host || !worldA || !worldB) return null;
        const lift = this._lineLiftWorld(this._readPanelRadius());
        const a = this._worldToHostLocal(host, this._liftWorldTowardCamera(worldA, lift));
        const b = this._worldToHostLocal(host, this._liftWorldTowardCamera(worldB, lift));
        if (a.distanceTo(b) < 1e-4) {
            toast('两点过近，已取消', true);
            return null;
        }
        const id = 'sl_' + (++this._lineCounter) + '_' + Date.now().toString(36);
        const params = {
            id: id,
            a: [a.x, a.y, a.z],
            b: [b.x, b.y, b.z],
            lineRadius: this._readPanelRadius(),
            color: this._readPanelColor(),
            visible: true
        };
        this.savePrefs({ lineRadius: params.lineRadius, color: params.color });
        this._spawnSolidLine(host, params);
        window.selectedObj = host;
        this._setSelection('line', id, host);
        markDirty();
        toast('已添加实体辅助线');
        return this.getSelectedLineGroup();
    },

    clearLinePending: function () {
        this._linePending = null;
        this._lineClickArm = null;
    },

    cancelInteractivePlacing: function () {
        this.clearLinePending();
        try { this.syncPanel(); } catch (_e) {}
    },

    _placeLineClick: function (host, worldPos) {
        if (!host || !worldPos) return;
        if (!this._linePending) {
            this._linePending = { host: host, worldPos: worldPos.clone() };
            toast('已定起点，保持 Alt+Shift 再点终点');
            this.syncPanel();
            return;
        }
        const a = this._linePending;
        if (host !== a.host) {
            this.clearLinePending();
            toast('两点须在同一模型上，已取消', true);
            this.syncPanel();
            return;
        }
        if (a.worldPos.distanceTo(worldPos) < 0.015) {
            this.clearLinePending();
            toast('两点过近，已取消', true);
            this.syncPanel();
            return;
        }
        this.commitSolidLine(host, a.worldPos, worldPos.clone());
        this.clearLinePending();
    },

    _getCamera: function () {
        try {
            if (this._cachedCamera) return this._cachedCamera;
            if (window.__solidHost && typeof window.__solidHost.getCamera === 'function') {
                return window.__solidHost.getCamera();
            }
        } catch (_e) {}
        return window.camera || null;
    },

    _getRenderer: function () {
        try {
            if (this._cachedRenderer) return this._cachedRenderer;
            if (window.__solidHost && typeof window.__solidHost.getRenderer === 'function') {
                return window.__solidHost.getRenderer();
            }
        } catch (_e) {}
        return window.renderer || null;
    },

    _getSceneRoot: function () {
        try {
            if (window.editorGroup) return window.editorGroup;
            if (window.__solidHost && typeof window.__solidHost.getSceneGroup === 'function') {
                return window.__solidHost.getSceneGroup();
            }
            if (window.__solidHost && typeof window.__solidHost.getScene === 'function') {
                return window.__solidHost.getScene();
            }
        } catch (_e) {}
        return window.scene || null;
    },

    onUpdate: function (context) {
        if (context && context.camera) this._cachedCamera = context.camera;
        if (context && context.renderer) this._cachedRenderer = context.renderer;
        else {
            try {
                if (window.__solidHost && typeof window.__solidHost.getRenderer === 'function') {
                    this._cachedRenderer = window.__solidHost.getRenderer();
                }
            } catch (_e) {}
        }
    },

    _ensureEndpointDragHook: function () {
        if (this._endHooked || window.__SOLID_CONSUMER__) return;
        this._endHooked = true;
        const self = this;
        window.addEventListener('pointerdown', function (e) {
            try {
                if (self._tryBeginEndpointDrag(e)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                }
            } catch (_e) {}
        }, true);
    },

    _raycastClient: function (clientX, clientY) {
        const cam = this._getCamera();
        const renderer = this._getRenderer();
        if (!cam || !renderer || !renderer.domElement) return [];
        if (!this._raycaster) this._raycaster = new THREE.Raycaster();
        const rect = renderer.domElement.getBoundingClientRect();
        const rw = Math.max(1, rect.width);
        const rh = Math.max(1, rect.height);
        this._ndc.x = ((clientX - rect.left) / rw) * 2 - 1;
        this._ndc.y = -((clientY - rect.top) / rh) * 2 + 1;
        this._raycaster.setFromCamera(this._ndc, cam);
        const root = this._getSceneRoot();
        if (!root) return [];
        return this._raycaster.intersectObjects([root], true);
    },

    _isAssistMesh: function (obj) {
        if (!obj || !obj.userData) return false;
        const u = obj.userData;
        return !!(u.geometryAssistStick || u.geometryAssistHalo || u.geometryAssistProxy
            || u.geometryAssistWire || u.geometryAssistLine || u.geometryAssistEndpoint
            || u.geometryAssistRoot || u.endpoint || u.perspectiveGuideStick);
    },

    _raycastHostSurface: function (clientX, clientY, host) {
        if (!host) return null;
        const cam = this._getCamera();
        const renderer = this._getRenderer();
        if (!cam || !renderer || !renderer.domElement) return null;
        if (!this._raycaster) this._raycaster = new THREE.Raycaster();
        const rect = renderer.domElement.getBoundingClientRect();
        const rw = Math.max(1, rect.width);
        const rh = Math.max(1, rect.height);
        this._ndc.x = ((clientX - rect.left) / rw) * 2 - 1;
        this._ndc.y = -((clientY - rect.top) / rh) * 2 + 1;
        try { cam.updateMatrixWorld(true); } catch (_eCam) {}
        this._raycaster.setFromCamera(this._ndc, cam);
        let hits = [];
        try {
            hits = this._raycaster.intersectObject(host, true);
        } catch (_e) {
            hits = this._raycastClient(clientX, clientY);
        }
        for (let i = 0; i < hits.length; i++) {
            const h = hits[i];
            if (!h.object || !h.object.isMesh || !h.object.visible) continue;
            if (this._isAssistMesh(h.object)) continue;
            let cur = h.object;
            let under = false;
            while (cur) {
                if (cur === host) { under = true; break; }
                cur = cur.parent;
            }
            if (under) return h;
        }
        return null;
    },

    _findEndpointFromHits: function (hits) {
        if (!hits || !hits.length) return null;
        for (let i = 0; i < hits.length; i++) {
            let o = hits[i].object;
            while (o) {
                const u = o.userData || {};
                if ((u.endpoint === 'a' || u.endpoint === 'b') && u.solidLineId) {
                    let g = o.parent;
                    while (g && !(g.userData && g.userData.lineParams)) g = g.parent;
                    return {
                        endpoint: u.endpoint,
                        lineId: u.solidLineId,
                        group: g,
                        host: resolveEditorHost(o)
                    };
                }
                if (window.editorGroup && o.parent === window.editorGroup) break;
                o = o.parent;
            }
        }
        return null;
    },

    /** 命中辅助线柱体（非端点）→ 用于整体平移 */
    _findLineBodyFromHits: function (hits) {
        if (!hits || !hits.length) return null;
        for (let i = 0; i < hits.length; i++) {
            let o = hits[i].object;
            while (o) {
                const u = o.userData || {};
                if (u.geometryAssistEndpoint || u.endpoint) break;
                if ((u.geometryAssistStick || u.geometryAssistHalo) && u.solidLineId && !u.geometryAssistEndpoint) {
                    let g = o.parent;
                    while (g && !(g.userData && g.userData.lineParams)) g = g.parent;
                    if (g) {
                        return {
                            lineId: u.solidLineId,
                            group: g,
                            host: resolveEditorHost(o),
                            hit: hits[i]
                        };
                    }
                }
                if (u.lineParams && u.geometryAssistLine) {
                    return {
                        lineId: u.solidLineId || (u.lineParams && u.lineParams.id),
                        group: o,
                        host: resolveEditorHost(o),
                        hit: hits[i]
                    };
                }
                if (window.editorGroup && o.parent === window.editorGroup) break;
                o = o.parent;
            }
        }
        return null;
    },

    _localPointOfParams: function (p, which) {
        const arr = (which === 'b') ? p.b : p.a;
        return new THREE.Vector3(Number(arr[0]) || 0, Number(arr[1]) || 0, Number(arr[2]) || 0);
    },

    /** 单步位移上限，防止射线打到远处面把端点甩飞成「游离点」 */
    _maxEndpointStepLocal: function (p) {
        const len = this._lineLengthLocal(p);
        return Math.max(0.12, Math.min(0.85, len * 0.65 + 0.08));
    },

    _setEndpointLocal: function (which, localPos, opts) {
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams || !localPos) return false;
        const p = g.userData.lineParams;
        const old = this._localPointOfParams(p, which);
        if (!(opts && opts.allowJump)) {
            const maxStep = this._maxEndpointStepLocal(p);
            if (old.distanceTo(localPos) > maxStep) return false;
        }
        const oldArr = (which === 'b') ? p.b.slice() : p.a.slice();
        const arr = [localPos.x, localPos.y, localPos.z];
        if (which === 'b') p.b = arr;
        else p.a = arr;
        if (this._lineLengthLocal(p) < 1e-4) {
            if (which === 'b') p.b = oldArr;
            else p.a = oldArr;
            return false;
        }
        if (opts && opts.silent) {
            this._applyLineParamsToMeshes(g);
            try { if (window.needsUpdate !== undefined) window.needsUpdate = true; } catch (_e) {}
        } else {
            this.rebuildSolidLineGroup(g);
            markDirty();
            this.syncPanel();
        }
        return true;
    },

    /** 两端同加局部位移 → 长度/角度不变（整体挪线） */
    _translateLineLocal: function (deltaLocal, opts) {
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams || !deltaLocal) return false;
        if (deltaLocal.lengthSq() < 1e-14) return false;
        const p = g.userData.lineParams;
        const maxStep = this._maxEndpointStepLocal(p) * 1.25;
        if (!(opts && opts.allowJump) && deltaLocal.length() > maxStep) return false;
        p.a = [Number(p.a[0]) + deltaLocal.x, Number(p.a[1]) + deltaLocal.y, Number(p.a[2]) + deltaLocal.z];
        p.b = [Number(p.b[0]) + deltaLocal.x, Number(p.b[1]) + deltaLocal.y, Number(p.b[2]) + deltaLocal.z];
        if (opts && opts.silent) {
            this._applyLineParamsToMeshes(g);
            try { if (window.needsUpdate !== undefined) window.needsUpdate = true; } catch (_e) {}
        } else {
            this.rebuildSolidLineGroup(g);
            markDirty();
            this.syncPanel();
        }
        return true;
    },

    _projectLocalToClient: function (host, localPos, out) {
        const cam = this._getCamera();
        const renderer = this._getRenderer();
        if (!host || !cam || !renderer || !renderer.domElement || !localPos) return false;
        try { cam.updateMatrixWorld(true); } catch (_eCam) {}
        const world = localPos.clone();
        host.updateWorldMatrix(true, false);
        host.localToWorld(world);
        if (!this._mvp) this._mvp = new THREE.Matrix4();
        if (!this._clip) this._clip = new THREE.Vector4();
        this._mvp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        this._clip.set(world.x, world.y, world.z, 1).applyMatrix4(this._mvp);
        if (Math.abs(this._clip.w) < 1e-8) return false;
        const ndcX = this._clip.x / this._clip.w;
        const ndcY = this._clip.y / this._clip.w;
        if (!isFinite(ndcX) || !isFinite(ndcY)) return false;
        const rect = renderer.domElement.getBoundingClientRect();
        out.x = (ndcX * 0.5 + 0.5) * rect.width + rect.left;
        out.y = (-ndcY * 0.5 + 0.5) * rect.height + rect.top;
        return true;
    },

    _beginAssistPointerDrag: function (canvas, e, dragState) {
        this._endDrag = dragState;
        try { this._cacheDragDisplayBias(dragState); } catch (_eBias) {}
        try {
            const ctrls = (window.__solidHost && window.__solidHost.getControls && window.__solidHost.getControls()) || window.controls;
            if (ctrls) ctrls.enabled = false;
            if (window.transformControl) window.transformControl.detach();
            canvas.setPointerCapture(e.pointerId);
        } catch (_eCap) {}
    },

    _tryBeginEndpointDrag: function (e) {
        if (window.__SOLID_CONSUMER__ || !e || e.button !== 0) return false;
        if (e.altKey) return false;
        const t = e.target;
        const renderer = this._getRenderer();
        const canvas = renderer && renderer.domElement;
        if (!canvas) return false;
        if (t !== canvas && !(t && t.id === 'canvas-container')) return false;
        const allow = window.currentEditorMode === 'geometry-assist-line'
            || (this.selectedKind === 'line' && this.selectedId);
        if (!allow) return false;
        const hits = this._raycastClient(e.clientX, e.clientY);
        const ep = this._findEndpointFromHits(hits);
        if (ep && ep.host && ep.group) {
            this._setSelection('line', ep.lineId, ep.host, ep.endpoint);
            const p = ep.group.userData.lineParams;
            const lastLocal = this._localPointOfParams(p, ep.endpoint);
            this._beginAssistPointerDrag(canvas, e, {
                mode: 'endpoint',
                pointerId: e.pointerId,
                endpoint: ep.endpoint,
                host: ep.host,
                lastLocal: lastLocal.clone(),
                originLocal: lastLocal.clone(),
                liftWorld: this._lineLiftWorld(p && p.lineRadius),
                x: e.clientX,
                y: e.clientY,
                moved: false
            });
            return true;
        }
        // 拖线身：两端一起挪，长度/角度不变
        const body = this._findLineBodyFromHits(hits);
        if (body && body.host && body.group) {
            this._setSelection('line', body.lineId, body.host, null);
            // 锚点必须打在模型表面，不能用线柱自身的 hit（否则第一帧会整段跳动）
            const surf = this._raycastHostSurface(e.clientX, e.clientY, body.host);
            let hitLocal = null;
            if (surf && surf.point) {
                hitLocal = this._worldToHostLocal(body.host, surf.point);
            } else {
                const pBody = body.group.userData.lineParams;
                const ax = this._localPointOfParams(pBody, 'a');
                const bx = this._localPointOfParams(pBody, 'b');
                hitLocal = ax.add(bx).multiplyScalar(0.5);
            }
            this._beginAssistPointerDrag(canvas, e, {
                mode: 'body',
                pointerId: e.pointerId,
                host: body.host,
                // 线身用「原始贴面点」跟踪位移，避免每帧法线抬起方向不同导致越拖越漂/越沉
                lastLocal: hitLocal.clone(),
                originLocal: hitLocal.clone(),
                trackRawSurface: true,
                x: e.clientX,
                y: e.clientY,
                moved: false
            });
            return true;
        }
        return false;
    },

    _finishEndpointDrag: function (e) {
        const drag = this._endDrag;
        if (!drag) return false;
        if (e && drag.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== drag.pointerId) {
            return true;
        }
        this._endDrag = null;
        try {
            const ctrls = (window.__solidHost && window.__solidHost.getControls && window.__solidHost.getControls()) || window.controls;
            if (ctrls && !window.isCameraLocked) ctrls.enabled = true;
            if (typeof window.applyCameraLockState === 'function') window.applyCameraLockState();
            const renderer = this._getRenderer();
            if (renderer && renderer.domElement && e) {
                renderer.domElement.releasePointerCapture(drag.pointerId);
            }
        } catch (_eRel) {}
        // 拖结束整组重建一次：补齐静默刷新时未重建的描边/端点拾取球
        try {
            const g = this.getSelectedLineGroup();
            if (g && g.userData && g.userData.lineParams) this.rebuildSolidLineGroup(g);
        } catch (_eReb) {}
        markDirty();
        this.syncPanel();
        return true;
    },

    /** 屏上像素微调当前端点（会改长度/角度）；带单步跳跃限制 */
    nudgeSelectedEndpoint: function (dxPx, dyPx) {
        if (window.__SOLID_CONSUMER__) return false;
        if (this.selectedKind !== 'line' || !this.selectedId) return false;
        const which = this.selectedEndpoint;
        if (which !== 'a' && which !== 'b') return false;
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) return false;
        const host = this._hostOfAssistGroup(g);
        if (!host) return false;
        const local = this._localPointOfParams(g.userData.lineParams, which);
        if (!this._scrTmp) this._scrTmp = { x: 0, y: 0 };
        if (!this._projectLocalToClient(host, local, this._scrTmp)) return false;
        const hit = this._raycastHostSurface(this._scrTmp.x + dxPx, this._scrTmp.y + dyPx, host);
        if (!hit) return false;
        const lift = this._lineLiftWorld(g.userData.lineParams.lineRadius);
        const lp = this._localFromSurfaceHit(host, hit, lift);
        if (!lp) return false;
        return this._setEndpointLocal(which, lp, { silent: false });
    },

    /** 屏上像素整体挪线（两端同移，长度/角度不变） */
    nudgeSelectedLineBody: function (dxPx, dyPx) {
        if (window.__SOLID_CONSUMER__) return false;
        if (this.selectedKind !== 'line' || !this.selectedId) return false;
        const g = this.getSelectedLineGroup();
        if (!g || !g.userData.lineParams) return false;
        const host = this._hostOfAssistGroup(g);
        const cam = this._getCamera();
        if (!host || !cam) return false;
        const p = g.userData.lineParams;
        const anchors = [
            this._localPointOfParams(p, 'a').add(this._localPointOfParams(p, 'b')).multiplyScalar(0.5),
            this._localPointOfParams(p, 'a'),
            this._localPointOfParams(p, 'b')
        ];
        if (!this._scrTmp) this._scrTmp = { x: 0, y: 0 };
        if (!this._scrTmp2) this._scrTmp2 = { x: 0, y: 0 };
        for (let i = 0; i < anchors.length; i++) {
            const anchor = anchors[i];
            if (!this._projectLocalToClient(host, anchor, this._scrTmp)) continue;
            const hit0 = this._raycastHostSurface(this._scrTmp.x, this._scrTmp.y, host);
            const hit1 = this._raycastHostSurface(this._scrTmp.x + dxPx, this._scrTmp.y + dyPx, host);
            if (!hit0 || !hit1) continue;
            // 用两帧原始贴面点算位移，避免抬起法线不一致把线拖歪/拖沉
            const oldL = this._worldToHostLocal(host, hit0.point);
            const neu = this._worldToHostLocal(host, hit1.point);
            const delta = neu.sub(oldL);
            if (this._translateLineLocal(delta, { silent: false })) return true;
        }
        // 贴面射线失败时：沿相机右/上方向在宿主局部挪一小步（仍保持长度角度）
        try { cam.updateMatrixWorld(true); } catch (_eCam) {}
        if (!this._nudgeRight) this._nudgeRight = new THREE.Vector3();
        if (!this._nudgeUp) this._nudgeUp = new THREE.Vector3();
        this._nudgeRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
        this._nudgeUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
        const worldDelta = this._nudgeRight.multiplyScalar(dxPx * 0.0025)
            .add(this._nudgeUp.multiplyScalar(-dyPx * 0.0025));
        host.updateWorldMatrix(true, false);
        if (!this._nudgeInv) this._nudgeInv = new THREE.Matrix4();
        this._nudgeInv.copy(host.matrixWorld).invert();
        worldDelta.transformDirection(this._nudgeInv);
        return this._translateLineLocal(worldDelta, { silent: false });
    },

    onSceneHit: function (context) {
        if (window.__SOLID_CONSUMER__) return;
        if (window.currentEditorMode !== 'geometry-assist-line') return;
        const e = context && context.event;
        if (!e || e.button !== 0) return;
        const shiftDown = e.shiftKey || (typeof e.getModifierState === 'function' && e.getModifierState('Shift'));
        if (!shiftDown) return;
        if (!context.targetObj || !context.hitPoint) return;
        const host = resolveEditorHost(context.targetObj) || context.targetObj;
        if (!host || !(host.userData && (host.userData.type === 'glb' || host.userData.type === 'builtin' || host.userData.shape))) {
            return;
        }
        this._lineClickArm = {
            host: host,
            hitPoint: context.hitPoint.clone(),
            x: e.clientX,
            y: e.clientY,
            pointerId: e.pointerId
        };
    },

    /** 拖离模型表面时：用相机平面推一小步，避免悬空卡死 */
    _dragLocalFromScreenFallback: function (drag, clientX, clientY) {
        const cam = this._getCamera();
        const host = drag && drag.host;
        if (!cam || !host || !drag.lastLocal) return null;
        if (!this._scrTmp) this._scrTmp = { x: 0, y: 0 };
        if (!this._projectLocalToClient(host, drag.lastLocal, this._scrTmp)) return null;
        const dxPx = clientX - this._scrTmp.x;
        const dyPx = clientY - this._scrTmp.y;
        if (Math.hypot(dxPx, dyPx) < 0.5) return null;
        try { cam.updateMatrixWorld(true); } catch (_eCam) {}
        if (!this._nudgeRight) this._nudgeRight = new THREE.Vector3();
        if (!this._nudgeUp) this._nudgeUp = new THREE.Vector3();
        this._nudgeRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
        this._nudgeUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
        const worldDelta = this._nudgeRight.multiplyScalar(dxPx * 0.0025)
            .add(this._nudgeUp.multiplyScalar(-dyPx * 0.0025));
        host.updateWorldMatrix(true, false);
        if (!this._nudgeInv) this._nudgeInv = new THREE.Matrix4();
        this._nudgeInv.copy(host.matrixWorld).invert();
        worldDelta.transformDirection(this._nudgeInv);
        return drag.lastLocal.clone().add(worldDelta);
    },

    onGlobalPointerMove: function (ctx) {
        if (window.__SOLID_CONSUMER__) return;
        const e = ctx && ctx.event;
        const drag = this._endDrag;
        if (!drag || !e) return;
        if (drag.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
        if (Math.hypot((e.clientX || 0) - drag.x, (e.clientY || 0) - drag.y) > 2) drag.moved = true;
        const hit = this._raycastHostSurface(e.clientX, e.clientY, drag.host);
        let lp = null;
        if (drag.mode === 'body' || drag.trackRawSurface) {
            // 线身：跟踪原始贴面点（不做每帧法线抬起，防累积漂移）
            lp = hit && hit.point
                ? this._worldToHostLocal(drag.host, hit.point)
                : this._dragLocalFromScreenFallback(drag, e.clientX, e.clientY);
        } else {
            const lift = (typeof drag.liftWorld === 'number') ? drag.liftWorld : this._lineLiftWorld();
            lp = hit ? this._localFromSurfaceHit(drag.host, hit, lift) : this._dragLocalFromScreenFallback(drag, e.clientX, e.clientY);
        }
        if (!lp) return;
        // 指针拖：相对上一帧允许连续跟手；相对拖起点仍有硬上限，防甩飞
        const gSel = this.getSelectedLineGroup();
        const pSel = (gSel && gSel.userData && gSel.userData.lineParams) || { a: [0, 0, 0], b: [0.2, 0, 0] };
        const maxFromOrigin = Math.max(1.8, this._maxEndpointStepLocal(pSel) * 8);
        if (drag.originLocal && lp.distanceTo(drag.originLocal) > maxFromOrigin) return;
        if (drag.mode === 'body') {
            if (!drag.lastLocal) {
                drag.lastLocal = lp.clone();
                return;
            }
            const delta = lp.clone().sub(drag.lastLocal);
            if (this._translateLineLocal(delta, { silent: true, allowJump: true })) {
                drag.lastLocal = lp.clone();
            }
        } else {
            if (this._setEndpointLocal(drag.endpoint, lp, { silent: true, allowJump: true })) {
                drag.lastLocal = lp.clone();
            }
        }
        try {
            const g = this.getSelectedLineGroup();
            const lenLab = document.getElementById('geo-assist-line-curlen');
            if (g && g.userData.lineParams && lenLab) {
                lenLab.textContent = this._lineLengthLocal(g.userData.lineParams).toFixed(3);
            }
        } catch (_eLen) {}
    },

    onGlobalPointerUp: function (e) {
        if (window.__SOLID_CONSUMER__) return;
        if (this._endDrag) {
            this._finishEndpointDrag(e);
            return true;
        }
        if (window.currentEditorMode !== 'geometry-assist-line') return;
        const arm = this._lineClickArm;
        if (!arm) return;
        this._lineClickArm = null;
        if (e && arm.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== arm.pointerId) return;
        const altDown = e && (e.altKey || (typeof e.getModifierState === 'function' && e.getModifierState('Alt')));
        const shiftDown = e && (e.shiftKey || (typeof e.getModifierState === 'function' && e.getModifierState('Shift')));
        if (!altDown || !shiftDown) return;
        if (Math.hypot((e.clientX || 0) - arm.x, (e.clientY || 0) - arm.y) > 10) return;
        this._placeLineClick(arm.host, arm.hitPoint);
        return true;
    },

    /** 退出端点焦点；再按 Esc 取消整条线选中 */
    clearEndpointFocusOrSelection: function () {
        if (this.selectedKind !== 'line' || !this.selectedId) return false;
        if (this.selectedEndpoint === 'a' || this.selectedEndpoint === 'b') {
            const host = window.selectedObj || null;
            this._setSelection('line', this.selectedId, host, null);
            return true;
        }
        this.selectedId = null;
        this.selectedKind = null;
        this.selectedEndpoint = null;
        this.refreshAllHostsVisuals();
        this.syncPanel();
        return true;
    },

    /** Tab 在 A/B 端点间切换焦点（无焦点时先聚焦 A） */
    cycleEndpointFocus: function () {
        if (this.selectedKind !== 'line' || !this.selectedId) return false;
        const host = window.selectedObj || null;
        let next = 'a';
        if (this.selectedEndpoint === 'a') next = 'b';
        else if (this.selectedEndpoint === 'b') next = 'a';
        this._setSelection('line', this.selectedId, host, next);
        return true;
    },

    onKeyDown: function (e) {
        if (window.__SOLID_CONSUMER__ || !e) return;
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
        if (this.selectedKind !== 'line' || !this.selectedId) return;
        if (e.key === 'Escape') {
            if (this.clearEndpointFocusOrSelection()) {
                try { e.preventDefault(); } catch (_eEsc) {}
                return true;
            }
            return;
        }
        if (e.key === 'Tab') {
            if (this.cycleEndpointFocus()) {
                try { e.preventDefault(); } catch (_eTab) {}
                return true;
            }
            return;
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const step = e.shiftKey ? 12 : 3;
        let dx = 0, dy = 0;
        if (e.key === 'ArrowLeft') dx = -step;
        if (e.key === 'ArrowRight') dx = step;
        if (e.key === 'ArrowUp') dy = -step;
        if (e.key === 'ArrowDown') dy = step;
        // 已点选端点 → 只挪该端（会改长度/角度）；否则整体挪线（长度/角度不变）
        const ok = (this.selectedEndpoint === 'a' || this.selectedEndpoint === 'b')
            ? this.nudgeSelectedEndpoint(dx, dy)
            : this.nudgeSelectedLineBody(dx, dy);
        if (ok) {
            try { e.preventDefault(); } catch (_e) {}
            return true;
        }
    },

    _bakeTransform: function (group) {
        if (!group || !group.userData || !group.userData.wireBoxParams) return;
        const p = group.userData.wireBoxParams;
        const sx = Math.max(0.01, Math.abs(group.scale.x) * (Number(p.size[0]) || 0.01));
        const sy = Math.max(0.01, Math.abs(group.scale.y) * (Number(p.size[1]) || 0.01));
        const sz = Math.max(0.01, Math.abs(group.scale.z) * (Number(p.size[2]) || 0.01));
        p.size = [sx, sy, sz];
        p.center = [group.position.x, group.position.y, group.position.z];
        p.rotation = [group.rotation.x, group.rotation.y, group.rotation.z];
        group.scale.set(1, 1, 1);
        this.rebuildWireGroup(group);
        markDirty();
        this.syncPanel();
    },

    _ensureTransformHook: function () {
        if (this._hooked || window.__SOLID_CONSUMER__) return;
        const tc = window.transformControl;
        if (!tc || typeof tc.addEventListener !== 'function') return;
        this._hooked = true;
        const self = this;
        tc.addEventListener('dragging-changed', function (ev) {
            if (ev.value) return;
            const obj = tc.object;
            if (!obj || !obj.userData || !obj.userData.geometryAssistWire || !obj.userData.wireBoxParams) return;
            self._bakeTransform(obj);
        });
    },

    extractSaveData: function (obj) {
        if (!obj) return null;
        const root = obj.getObjectByName(ROOT_NAME);
        if (!root || !root.children.length) return null;
        const wireBoxes = [];
        const solidLines = [];
        for (let i = 0; i < root.children.length; i++) {
            const g = root.children[i];
            if (g.userData && g.userData.wireBoxParams) {
                wireBoxes.push(JSON.parse(JSON.stringify(g.userData.wireBoxParams)));
            }
            if (g.userData && g.userData.lineParams) {
                solidLines.push(JSON.parse(JSON.stringify(g.userData.lineParams)));
            }
        }
        if (!wireBoxes.length && !solidLines.length) return null;
        const out = {};
        if (wireBoxes.length) out.wireBoxes = wireBoxes;
        if (solidLines.length) out.solidLines = solidLines;
        return out;
    },

    restore: function (obj, data) {
        if (!obj || !data) return;
        if (Array.isArray(data.wireBoxes) && data.wireBoxes.length) {
            for (let i = 0; i < data.wireBoxes.length; i++) {
                const raw = data.wireBoxes[i];
                if (!raw) continue;
                const id = raw.id || ('wb_load_' + i);
                const params = {
                    id: id,
                    center: Array.isArray(raw.center) ? raw.center.slice(0, 3) : [0, 0, 0],
                    size: Array.isArray(raw.size) ? raw.size.slice(0, 3) : [1, 1, 1],
                    rotation: Array.isArray(raw.rotation) ? raw.rotation.slice(0, 3) : [0, 0, 0],
                    lineRadius: (typeof raw.lineRadius === 'number') ? raw.lineRadius : DEFAULT_RADIUS,
                    color: raw.color || DEFAULT_COLOR,
                    visible: raw.visible !== false
                };
                this._spawnWireBox(obj, params);
                this._wireCounter = Math.max(this._wireCounter, i + 1);
            }
        }
        if (Array.isArray(data.solidLines) && data.solidLines.length) {
            for (let j = 0; j < data.solidLines.length; j++) {
                const rawL = data.solidLines[j];
                if (!rawL || !Array.isArray(rawL.a) || !Array.isArray(rawL.b)) continue;
                const idL = rawL.id || ('sl_load_' + j);
                const paramsL = {
                    id: idL,
                    a: rawL.a.slice(0, 3),
                    b: rawL.b.slice(0, 3),
                    lineRadius: (typeof rawL.lineRadius === 'number') ? rawL.lineRadius : DEFAULT_RADIUS,
                    lineHaloRadius: (typeof rawL.lineHaloRadius === 'number') ? rawL.lineHaloRadius : undefined,
                    color: rawL.color || '#ffe566',
                    visible: rawL.visible !== false
                };
                this._spawnSolidLine(obj, paramsL);
                this._lineCounter = Math.max(this._lineCounter, j + 1);
            }
        }
    },

    onSaveItemData: function (context) {
        if (!context || !context.obj || !context.itemData) return;
        const data = this.extractSaveData(context.obj);
        if (data) context.itemData.geometryAssist = data;
    },

    onLoadItem: function (ctx) {
        if (!ctx || !ctx.obj || !ctx.itemData || !ctx.itemData.geometryAssist) return;
        this.restore(ctx.obj, ctx.itemData.geometryAssist);
    },

    onClearScene: function () {
        this.selectedId = null;
        this.selectedKind = null;
        this.selectedEndpoint = null;
        this._endDrag = null;
        this.clearLinePending();
        try { this.syncPanel(); } catch (_e) {}
    }
};

try { window.GeometryAssistManager.applyPrefsToPanel(); } catch (_ePref) {}
try { window.GeometryAssistManager._ensureEndpointDragHook(); } catch (_eHook) {}
try { window.GeometryAssistManager._ensureLengthLiveHook(); } catch (_eLenHook) {}

if (window.PluginManager) {
    window.PluginManager.register('GeometryAssist', window.GeometryAssistManager);
}

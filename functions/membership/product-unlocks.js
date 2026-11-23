/**
 * 单品永久权益（写生库 / 视觉领悟课件包等）与资源门禁盖过。
 * productId 约定：
 * - sandbox:{sandboxId} → 盖过该沙盒下 scene:* 的档位要求（≠ 整站 Pro）
 * - pack:vision-* → 盖过 sandboxes[] 内各库 scene:*；可选 unlockSolidUi 放行 Solid 控件门禁
 */

export const SKETCH_PRODUCTS = {
  'sandbox:geometrysketch': {
    kind: 'sketch',
    title: '静物写生室',
    sandbox: 'geometrysketch'
  },
  'sandbox:portrait': {
    kind: 'sketch',
    title: '肖像写生室',
    sandbox: 'portrait'
  },
  /* 从 Pro 拆出的课件单品：长期单买；Pro 合辑期内仍含 */
  'pack:vision-base': {
    kind: 'sketch',
    title: '视觉领悟·基础',
    sandboxes: ['geometry'],
    unlockSolidUi: true
  },
  'pack:vision-port': {
    kind: 'sketch',
    title: '视觉领悟·人像',
    sandboxes: ['anatomy', 'facial', 'headform'],
    unlockSolidUi: true
  }
};

export function normalizeRedeemKind(raw) {
  const k = String(raw || '')
    .trim()
    .toLowerCase();
  if (k === 'sketch' || k === 'course' || k === 'pro') return k;
  return 'pro';
}

export function normalizeProductUnlocks(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const productId = String(
      (item && typeof item === 'object' ? item.productId : item) || ''
    )
      .trim()
      .toLowerCase();
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);
    const known = SKETCH_PRODUCTS[productId];
    /* 已知单品优先用现行展示名（改「写生台→写生室」后旧账号存档 title 不挡新称呼；门禁仍只认 productId） */
    out.push({
      productId,
      title: String((known && known.title) || (item && item.title) || productId)
        .trim()
        .slice(0, 80),
      grantedAt: Number((item && item.grantedAt) || 0) || Date.now(),
      source: String((item && item.source) || 'redeem').trim().slice(0, 40)
    });
  }
  return out;
}

export function accountHasProductUnlock(acctOrList, productId) {
  const id = String(productId || '')
    .trim()
    .toLowerCase();
  if (!id) return false;
  const list = Array.isArray(acctOrList)
    ? normalizeProductUnlocks(acctOrList)
    : normalizeProductUnlocks(acctOrList && acctOrList.productUnlocks);
  return list.some((p) => p.productId === id);
}

export function productIdForSandbox(sandbox) {
  const sb = String(sandbox || '')
    .trim()
    .toLowerCase();
  if (!sb) return null;
  return 'sandbox:' + sb;
}

/** 某 productId 是否盖过该沙盒（含 pack 多库） */
export function productCoversSandbox(productId, sandbox) {
  const pid = String(productId || '')
    .trim()
    .toLowerCase();
  const sb = String(sandbox || '')
    .trim()
    .toLowerCase();
  if (!pid || !sb) return false;
  const known = SKETCH_PRODUCTS[pid];
  if (!known) return pid === 'sandbox:' + sb;
  if (known.sandbox && String(known.sandbox).toLowerCase() === sb) return true;
  const list = known.sandboxes;
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i++) {
      if (String(list[i] || '').toLowerCase() === sb) return true;
    }
  }
  return false;
}

/** 单品是否盖过该资源（scene:{sandbox}:…；视觉领悟包另可盖 ui:solid:tab|mod） */
export function unlockCoversResource(unlocks, resourceId) {
  const rid = String(resourceId || '');
  const list = normalizeProductUnlocks(unlocks);
  if (!list.length) return false;

  const sceneM = /^scene:([a-z0-9_-]+):/i.exec(rid);
  if (sceneM) {
    const sb = String(sceneM[1] || '').toLowerCase();
    return list.some((p) => productCoversSandbox(p.productId, sb));
  }

  /* 课件单品依赖可调光等控件；有 unlockSolidUi 的包放行 Solid UI 门禁（场景仍按库隔离） */
  if (/^ui:solid:(tab|mod):/i.test(rid)) {
    return list.some((p) => {
      const known = SKETCH_PRODUCTS[p.productId];
      return !!(known && known.unlockSolidUi);
    });
  }

  return false;
}

export function sketchProductLabel(productId) {
  const id = String(productId || '')
    .trim()
    .toLowerCase();
  const known = SKETCH_PRODUCTS[id];
  return (known && known.title) || id;
}

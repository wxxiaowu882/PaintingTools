/**
 * 测站冒烟：视觉领悟·基础 / 人像 两枚单品码发码 + 兑换 + 场景盖过
 *
 *   set MEMBERSHIP_ADMIN_PASSWORD=***
 *   set FT_BASE=https://test.wuxiaoart.com
 *   node docs/membership/smoke-vision-packs.mjs
 */
const base = (process.env.FT_BASE || 'https://test.wuxiaoart.com').replace(/\/$/, '');
const adminPass = process.env.MEMBERSHIP_ADMIN_PASSWORD || '';
const password = process.env.FT_PASSWORD || 'FtTestaa1';

function cookies(res) {
  const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return (raw && raw.length ? raw : [res.headers.get('set-cookie')].filter(Boolean))
    .map((c) => String(c).split(';')[0])
    .filter(Boolean)
    .join('; ');
}

async function req(url, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  if (opts.cookie) headers.Cookie = opts.cookie;
  const res = await fetch(base + url, {
    method: opts.method || 'GET',
    headers,
    body: opts.body != null ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_e) {
    data = { raw: String(text || '').slice(0, 240) };
  }
  return { res, data, cookie: cookies(res), text };
}

function fail(msg, extra) {
  console.error('FAIL', msg, extra != null ? extra : '');
  process.exit(1);
}

function ok(msg, extra) {
  console.log('ok', msg, extra != null ? extra : '');
}

async function main() {
  if (!adminPass) fail('need MEMBERSHIP_ADMIN_PASSWORD');
  console.log('[smoke-vision] base', base);

  const login = await req('/api/membership/admin/login', {
    method: 'POST',
    body: { password: adminPass }
  });
  if (!(login.res.ok && login.cookie)) {
    fail('admin login', login.res.status + ' ' + JSON.stringify(login.data).slice(0, 160));
  }
  const ops = login.cookie;
  ok('admin login');

  async function mint(productId, note) {
    const { res, data } = await req('/api/membership/admin/codes', {
      method: 'POST',
      cookie: ops,
      body: { kind: 'sketch', productId, count: 1, note }
    });
    const code = data && data.codes && data.codes[0] && (data.codes[0].code || data.codes[0]);
    if (!(res.ok && code)) {
      fail('mint ' + productId, res.status + ' ' + JSON.stringify(data).slice(0, 240));
    }
    return String(code);
  }

  const codeBase = await mint('pack:vision-base', 'smoke-vision-base');
  const codePort = await mint('pack:vision-port', 'smoke-vision-port');
  ok('minted', 'base=' + codeBase.slice(0, 4) + '… port=' + codePort.slice(0, 4) + '…');

  const phone = '1998' + String(Date.now()).slice(-7);
  const deviceId = 'dev_smoke_vision_' + phone.slice(-6);
  let userCookie = '';
  const reg = await req('/api/membership/account/register', {
    method: 'POST',
    body: { phone, password, displayName: 'SmokeVision', deviceId }
  });
  if (reg.res.ok && reg.data && reg.data.ok && reg.cookie) {
    userCookie = reg.cookie;
    ok('register', phone);
  } else {
    const lg = await req('/api/membership/account/login', {
      method: 'POST',
      body: { phone, password, deviceId }
    });
    if (!(lg.res.ok && lg.cookie)) {
      fail('register/login', JSON.stringify(reg.data || lg.data).slice(0, 200));
    }
    userCookie = lg.cookie;
    ok('login fallback', phone);
  }

  async function redeem(code, label) {
    const { res, data } = await req('/api/membership/redeem', {
      method: 'POST',
      cookie: userCookie,
      body: { code }
    });
    if (!(res.ok && data && data.ok)) {
      fail('redeem ' + label, res.status + ' ' + JSON.stringify(data).slice(0, 240));
    }
    ok('redeem ' + label, data.message || data.kind || 'ok');
    return data;
  }

  await redeem(codeBase, 'vision-base');
  await redeem(codePort, 'vision-port');

  const me = await req('/api/membership/me', { cookie: userCookie });
  const unlocks = (me.data && me.data.productUnlocks) || [];
  const ids = unlocks.map((u) => (u && u.productId) || u).map(String);
  if (!ids.includes('pack:vision-base') || !ids.includes('pack:vision-port')) {
    fail('productUnlocks missing', JSON.stringify(ids));
  }
  ok('account unlocks', ids.join(','));

  async function catalogUnlocked(sandbox, sampleUid) {
    const { res, data } = await req(
      '/api/membership/catalog?sandbox=' + encodeURIComponent(sandbox),
      { cookie: userCookie }
    );
    if (!res.ok) fail('catalog ' + sandbox, res.status + ' ' + JSON.stringify(data).slice(0, 160));
    const scenes = (data && data.scenes) || (data && data.items) || (Array.isArray(data) ? data : []);
    const hit = scenes.find((s) => String((s && s.uid) || '') === String(sampleUid));
    if (!hit) {
      const unlocked = scenes.filter((s) => s && !s.__membershipLocked);
      if (!unlocked.length) {
        fail('catalog ' + sandbox + ' no unlocked scenes', 'n=' + scenes.length);
      }
      ok('catalog ' + sandbox, 'unlocked≈' + unlocked.length + '/' + scenes.length);
      return;
    }
    if (hit.__membershipLocked) fail('sample still locked', sandbox + ' uid=' + sampleUid);
    ok('catalog sample unlocked', sandbox + ' uid=' + sampleUid);
  }

  await catalogUnlocked('geometry', '924');
  await catalogUnlocked('headform', '001');
  await catalogUnlocked('anatomy', '01');

  console.log('\nSMOKE_VISION_PACKS: PASS');
  console.log('phone', phone);
  console.log('(codes redeemed; not reprinted)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

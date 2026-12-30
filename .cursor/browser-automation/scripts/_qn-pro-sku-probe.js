'use strict';
const qn = require('./_qn-cdp');

(async () => {
  const { page } = await qn.attach({ preferPublish: true });
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('li,a,span,div')].find(
      (el) => (el.textContent || '').trim() === '销售信息'
    );
    if (item) item.click();
  });
  await page.waitForTimeout(600);

  async function addCustom(name) {
    const has = await page.evaluate((n) => {
      return [...document.querySelectorAll('label,span')].some((el) => (el.textContent || '').trim() === n);
    }, name);
    if (has) {
      console.log('already', name);
      return 'already';
    }
    let inp = page.locator('input[placeholder="请输入自定义值"]').first();
    if (!(await inp.count()) || !(await inp.isVisible().catch(() => false))) {
      await page.locator('button.confirm-btn, button').filter({ hasText: /^\+\s*添加$/ }).first().click({ force: true });
      await page.waitForTimeout(400);
      inp = page.locator('input[placeholder="请输入自定义值"]').first();
    }
    await inp.click({ force: true });
    await page.keyboard.press('Control+A');
    await page.keyboard.type(name, { delay: 40 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    const ok = await page.evaluate((n) => {
      return [...document.querySelectorAll('label,span')].some((el) => (el.textContent || '').trim() === n);
    }, name);
    console.log('add', name, ok);
    return ok ? 'ok' : 'fail';
  }

  for (const n of ['三个月', '一年', '三年']) {
    console.log(await addCustom(n));
  }
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    for (const n of ['三个月', '一年', '三年']) {
      const el = [...document.querySelectorAll('label')].find((l) => {
        const t = (l.textContent || '').trim();
        const lab = l.querySelector('.next-checkbox-label');
        return t === n || (lab && (lab.textContent || '').trim() === n);
      });
      if (!el) continue;
      const inp = el.querySelector('input[type="checkbox"]');
      if (inp && !inp.checked) el.click();
    }
  });
  await page.waitForTimeout(1000);

  const state = await page.evaluate(() => {
    const names = ['三个月', '一年', '三年', '标准版'];
    const out = {};
    for (const n of names) {
      const el = [...document.querySelectorAll('label')].find((l) => {
        const t = (l.textContent || '').trim();
        const lab = l.querySelector('.next-checkbox-label');
        return t === n || (lab && (lab.textContent || '').trim() === n);
      });
      if (!el) {
        out[n] = 'missing';
        continue;
      }
      const inp = el.querySelector('input[type="checkbox"]');
      out[n] = inp ? (inp.checked ? 'checked' : 'unchecked') : 'no-input';
    }
    const rows = [...document.querySelectorAll('table tr')]
      .map((tr) => (tr.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 20);
    return { out, rows };
  });
  console.log(JSON.stringify(state, null, 2));
  await qn.shot(page, 'pro-custom-specs', 'pro');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

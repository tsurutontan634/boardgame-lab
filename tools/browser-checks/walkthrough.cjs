// 終了フラグ・次のラウンドの先見せ・1人プレイ・小さめのシートを、画面で確かめる
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8787/';
const dir = path.join(__dirname, 'out', process.env.OUT || 'local');
fs.mkdirSync(dir, { recursive: true });
const out = (name) => path.join(dir, name + '.png');

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (viewport, opts = {}) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, ...opts });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    return page;
  };
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const text = async (page, sel) => ((await page.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
  const names = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((e) => e.textContent.trim()));

  // ---------- 1. ゲームのページ：1人から ----------
  const pc = await open({ width: 1280, height: 900 });
  await pc.goto(BASE);
  await pc.waitForSelector('h1');
  const homeCard = pc.locator('li, article, .game-card').filter({ hasText: 'ふたつの山' }).first();
  console.log('home card:', (await homeCard.innerText()).replace(/\s+/g, ' ').slice(0, 200));
  await pc.goto(BASE + '#/game/sample-two-piles');
  await pc.waitForSelector('h1');
  const rules = await text(pc, 'main');
  console.log('rules has 1人以上:', rules.includes('1人以上'), '| has 終了フラグ3:', rules.includes('終了フラグ3'), '| preview text:', rules.includes('場のうしろに見せておく'));
  await pc.screenshot({ path: out('1-game-page'), fullPage: true });

  // ---------- 2. 一人回し：1人で ----------
  // 人数を選ぶところを探す
  const soloPanel = pc.locator('section, .panel').filter({ hasText: '一人回し' }).first();
  console.log('solo panel:', (await soloPanel.innerText()).replace(/\s+/g, ' ').slice(0, 200));
  const sel = soloPanel.locator('select');
  if (await sel.count()) {
    console.log('player options:', await sel.locator('option').allTextContents());
    await sel.selectOption({ index: 0 });
  } else {
    // ステッパーなら、最少まで下げる
    const minus = soloPanel.getByRole('button', { name: /減らす/ });
    for (let i = 0; i < 6 && (await minus.count()) && !(await minus.isDisabled()); i++) await minus.click();
  }
  await soloPanel.getByRole('button', { name: /はじめる|始める|一人回し/ }).first().click();
  await pc.waitForSelector('.field');
  await pc.waitForTimeout(700);
  console.log('solo url:', pc.url().replace(BASE, ''));
  console.log('seats:', await pc.locator('.seats [role="tab"]').count());
  const up1 = await names(pc, '.upcoming-cards .gcard-name');
  const field1 = await names(pc, '.field .gcard-name');
  console.log('round1 field:', field1, '| upcoming:', up1, '| title:', await text(pc, '.upcoming-title'));
  console.log('piles:', (await pc.locator('.pile').allTextContents()).map((t) => t.replace(/\s+/g, ' ')));
  await pc.screenshot({ path: out('2-solo-round1'), fullPage: true });
  console.log('overflow solo pc:', await overflow(pc));

  const pick = async (page) => {
    await page.locator('.field .field-slot').first().click();
    const go = page.getByRole('button', { name: /公開|進める|決定|次のラウンド/ }).first();
    await go.click();
    await page.waitForTimeout(500);
  };
  console.log('action buttons:', await pc.locator('.play-actions button').allTextContents());
  await pick(pc);
  const field2 = await names(pc, '.field .gcard-name');
  console.log('round2 field equals round1 upcoming:', JSON.stringify(field2) === JSON.stringify(up1), field2);
  // 最後まで
  let guard = 0;
  let lastUpcoming = '';
  while ((await pc.locator('.field .field-slot').count()) > 0 && guard++ < 20) {
    if (await pc.locator('.upcoming-row').count()) lastUpcoming = await text(pc, '.upcoming-row');
    await pick(pc);
  }
  console.log('rounds played (clicks):', guard + 1);
  console.log('last upcoming text:', lastUpcoming.slice(0, 120));
  console.log('result reason:', await text(pc, '.result-reason'));
  console.log('result:', (await text(pc, '.result, .result-board, .table')).slice(0, 200));
  await pc.screenshot({ path: out('3-solo-end'), fullPage: true });

  // スマホ・暗い画面
  const sp = await open({ width: 390, height: 844 }, { colorScheme: 'dark' });
  await sp.goto(pc.url().replace(/\/\d+$/, '/777'));
  await sp.waitForSelector('.field');
  await sp.waitForTimeout(700);
  console.log('sp overflow:', await overflow(sp), '| upcoming cards:', await sp.locator('.upcoming-cards > li').count());
  await sp.screenshot({ path: out('4-solo-sp-dark'), fullPage: true });

  // ---------- 3. エディタ：終了フラグ ----------
  await pc.goto(BASE + '#/game/sample-two-piles');
  await pc.waitForSelector('h1');
  await pc.getByRole('button', { name: '複製して改造する' }).click();
  await pc.waitForSelector('h1');
  await pc.waitForTimeout(300);
  console.log('after copy url:', pc.url().replace(BASE, ''));
  if (!pc.url().includes('/edit/')) await pc.getByRole('link', { name: '編集する' }).click();
  await pc.waitForSelector('#ed-end');
  console.log('editor url:', pc.url().replace(BASE, ''));
  const flags = () => names(pc, '#ed-end .end-flag');
  console.log('flags:', await flags());
  await pc.locator('#ed-end').getByRole('button', { name: '＋ 目標を足す' }).click();
  console.log('after add:', await flags());
  console.log('issues after add:', (await text(pc, '.ed-issues, .issues, #ed-check').catch(() => '')).slice(0, 200));
  await pc.locator('#ed-end').getByRole('button', { name: '目標3を外す' }).click();
  await pc.locator('#ed-end').getByRole('button', { name: '目標2を外す' }).click();
  console.log('after remove 2:', await flags());
  // 山がなくなっても続ける → フラグが減る
  await pc.locator('#ed-end').getByLabel(/そのまま続ける/).check();
  console.log('after continue:', await flags());
  await pc.locator('#ed-end').getByLabel(/その時点でゲームを終了する/).check();
  console.log('after end:', await flags());
  await pc.locator('#ed-end').scrollIntoViewIfNeeded();
  await pc.locator('#ed-end').screenshot({ path: out('5-editor-end') });
  // 先に見せる、を外す
  const pre = pc.locator('#ed-flow').getByLabel('次のラウンドに出るカードも、先に見せておく');
  console.log('preview checked:', await pre.isChecked());
  await pre.uncheck();
  console.log('phase text after uncheck:', (await text(pc, '#ed-flow .ph-reveal .phase-text')).slice(0, 80));
  await pre.check();
  await pc.locator('#ed-flow').screenshot({ path: out('6-editor-flow') });
  console.log('overflow editor:', await overflow(pc));

  // ---------- 4. テスト：どの終わり方で終わったか ----------
  await pc.goto(BASE + '#/test/sample-two-piles');
  await pc.waitForSelector('h1');
  await pc.getByRole('button', { name: /テストを始める|回す|はじめる/ }).first().click();
  await pc.waitForSelector('text=どの終わり方で終わったか', { timeout: 120000 }).catch(() => {});
  const finding = pc.locator('li, article, .finding').filter({ hasText: '終わり方' }).first();
  console.log('finding:', (await finding.innerText().catch(() => 'なし')).replace(/\s+/g, ' ').slice(0, 260));
  await pc.screenshot({ path: out('7-test'), fullPage: true });

  // ---------- 5. 紙の進行役の画面 ----------
  await pc.goto(BASE + '#/paper/sample-two-piles/7/2');
  await pc.waitForSelector('.paper-host');
  console.log('paper reveal:', (await text(pc, '.paper-stage')).slice(0, 200));
  console.log('paper upcoming:', await names(pc, '.paper-stage .upcoming-cards .gcard-name'));
  console.log('paper notes:', (await pc.locator('.paper-note').allTextContents()).map((t) => t.replace(/\s+/g, ' ').slice(0, 130)));
  await pc.screenshot({ path: out('8-paper-reveal'), fullPage: true });
  console.log('overflow paper:', await overflow(pc));
  await pc.goto(BASE + '#/paper/sample-two-piles/7/36');
  await pc.waitForTimeout(300);
  console.log('paper step36:', (await text(pc, '.paper-stage')).slice(0, 220));
  await pc.locator('.paper-actions .is-primary').click();
  await pc.waitForTimeout(200);
  console.log('paper end:', (await text(pc, '.paper-stage')).slice(0, 160));

  // ---------- 6. シート ----------
  for (const game of ['sample-two-piles', 'sample-village']) {
    await pc.goto(BASE + '#/sheet/' + game);
    await pc.waitForSelector('.sheet');
    await pc.waitForTimeout(300);
    const info = await pc.evaluate(() => {
      const halves = [...document.querySelectorAll('.sheet-half')];
      return {
        halves: halves.map((h) => ({ scroll: h.scrollHeight, client: h.clientHeight, w: Math.round(h.getBoundingClientRect().width) })),
        warning: document.querySelector('.sheet-warning')?.textContent ?? null,
        rulesPage: !!document.querySelector('.sheet.is-rules-page'),
        pair: (() => { const r = document.querySelector('.sheet.is-pair')?.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : null; })(),
      };
    });
    console.log(game, 'small:', JSON.stringify(info));
    await pc.locator('.sheet.is-pair').screenshot({ path: out(`9-sheet-small-${game}`) });
    const pdf1 = await pc.pdf({ preferCSSPageSize: true, printBackground: true });
    const pages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log(game, 'small + rules pdf pages:', pages(pdf1));
    await pc.getByLabel('ルールを別の1枚に付ける').uncheck();
    console.log(game, 'small no rules pdf pages:', pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true })));
    fs.writeFileSync(path.join(dir, `sheet-small-${game}.pdf`), await pc.pdf({ preferCSSPageSize: true, printBackground: true }));
    await pc.getByLabel('大きめ（A4に1人ぶん）').check();
    await pc.waitForTimeout(100);
    console.log(game, 'large no rules pdf pages:', pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true })), '| warning:', await pc.locator('.sheet-warning').count());
    await pc.getByLabel('ルールも載せる').check();
    console.log(game, 'large + rules pdf pages:', pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true })));
    await pc.locator('.sheet').first().screenshot({ path: out(`10-sheet-large-${game}`) });
  }
  console.log('overflow sheet page pc:', await overflow(pc));

  console.log('errors:', JSON.stringify(errors));
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });

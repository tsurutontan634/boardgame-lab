// シートの枚数と、見せる用の画面写真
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
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
  const pc = await ctx.newPage();
  pc.on('pageerror', (e) => errors.push(String(e)));
  pc.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const pages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  for (const game of ['sample-two-piles', 'sample-village']) {
    await pc.goto(BASE + '#/sheet/' + game);
    await pc.waitForSelector('.sheet');
    await pc.waitForTimeout(300);
    const a = pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true }));
    await pc.getByLabel('ルールを別の1枚に付ける').uncheck();
    const b = pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true }));
    if (game === 'sample-two-piles') await pc.locator('.sheet.is-pair').screenshot({ path: out('send-sheet-small') });
    await pc.getByLabel('大きめ（A4に1人ぶん）').check();
    await pc.waitForTimeout(100);
    const c = pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true }));
    await pc.getByLabel('ルールも載せる').check();
    const d = pages(await pc.pdf({ preferCSSPageSize: true, printBackground: true }));
    const h = await pc.evaluate(() => Math.round(document.querySelector('.sheet').getBoundingClientRect().height));
    console.log(game, 'pdf pages  small+rules', a, ' small', b, ' large', c, ' large+rules', d, ' large sheet px height', h, '(A4=1123)');
  }
  // 一人回し：1人、2ラウンド目（効果の山から出たカードも見える）
  await pc.goto(BASE + '#/play/sample-two-piles/1/936564');
  await pc.waitForSelector('.field');
  await pc.waitForTimeout(1500);
  await pc.locator('.field .field-slot').first().click();
  await pc.getByRole('button', { name: /公開する/ }).click();
  await pc.waitForTimeout(1800);
  await pc.locator('.table').screenshot({ path: out('send-solo-upcoming') });
  // エディタの終わり方
  await pc.goto(BASE + '#/game/sample-two-piles');
  await pc.waitForSelector('h1');
  await pc.getByRole('button', { name: '複製して改造する' }).click();
  await pc.waitForSelector('#ed-end');
  await pc.waitForTimeout(300);
  await pc.locator('#ed-end').screenshot({ path: out('send-editor-end') });
  console.log('errors:', JSON.stringify(errors));
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });

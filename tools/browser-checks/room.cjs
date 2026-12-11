// 部屋（オンライン）で「次のラウンドに出るカード」が出るか、全員が選ぶと自動で次のラウンドへ進むか。
// 進行役（PC）と参加者（スマホ、暗い配色）の2人で確かめる
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8787/';
const OUT = require('path').join(__dirname, 'out', process.env.OUT || 'local');
const fs = require('fs');
fs.mkdirSync(OUT, { recursive: true });
const flat = (s) => s.replace(/\s+/g, ' ').trim();
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pc = await ctx.newPage();
  pc.on('pageerror', (e) => errors.push(String(e)));
  pc.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await pc.goto(BASE + '#/game/sample-two-piles');
  await pc.waitForSelector('text=部屋を作る準備へ');
  await pc.click('text=部屋を作る準備へ');
  await pc.fill('#host-name', 'ホスト');
  await pc.click('button:has-text("部屋を作る")');
  await pc.waitForSelector('.share-code');
  const code = (await pc.textContent('.share-code')).trim();
  console.log('room code length', code.length);
  // スマホの参加者も1人
  const pctx = await browser.newContext({ viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
  const hana = await pctx.newPage();
  hana.on('pageerror', (e) => errors.push('hana ' + String(e)));
  await hana.goto(BASE + '#/room/' + code);
  await hana.fill('#join-name', 'はな');
  await hana.click('button:has-text("参加する")');
  await pc.waitForFunction(() => document.querySelectorAll('.people .person').length === 2);
  await pc.click('button:has-text("ゲームを始める")');
  await pc.waitForSelector('.field .field-slot');
  await hana.waitForSelector('.field .field-slot');
  await pc.waitForSelector('.upcoming-row');
  const names = async (p, sel) => (await p.locator(sel + ' .gcard-name').allTextContents()).map(flat);
  const up1 = await names(pc, '.upcoming-row');
  const f1 = await names(pc, '.field');
  console.log('round1 field', f1, '| upcoming', up1, '| hana upcoming', await names(hana, '.upcoming-row'));
  console.log('upcoming title:', flat(await pc.locator('.upcoming-row').innerText()).slice(0, 60));
  await pc.screenshot({ path: OUT + '/room-host-upcoming.png', fullPage: true, animations: 'disabled' });
  await hana.screenshot({ path: OUT + '/room-phone-upcoming.png', fullPage: true, animations: 'disabled' });
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log('overflow host', await overflow(pc), 'phone', await overflow(hana));
  // 2人とも1枚目を選ぶ → 全員が選び終えたら、自動で次のラウンドへ進むはず
  await pc.locator('.field button').first().click();
  await pc.waitForTimeout(300);
  console.log('after host pick, buttons:', (await pc.locator('button').allTextContents()).map(flat).filter(Boolean).slice(0, 12));
  await hana.locator('.field button').first().click();
  await pc.waitForTimeout(2500);
  const f2 = await names(pc, '.field');
  const up2 = await names(pc, '.upcoming-row');
  console.log('round text:', flat(await pc.locator('body').innerText()).match(/ラウンド ?\d+/g)?.slice(0, 3));
  console.log('round2 field', f2, '| equals round1 upcoming:', JSON.stringify(f2) === JSON.stringify(up1), '| upcoming', up2);
  await pc.screenshot({ path: OUT + '/room-host-round2.png', fullPage: true, animations: 'disabled' });
  await browser.close();
  console.log('errors', JSON.stringify(errors));
})().catch((e) => { console.error('FAILED', e); process.exit(1); });

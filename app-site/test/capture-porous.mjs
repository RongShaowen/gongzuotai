import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const shots = '/workspace/basic-product/screens';
fs.mkdirSync(shots, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,1000'],
  defaultViewport: { width: 1440, height: 1000 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('http://127.0.0.1:8765/?fresh=' + Date.now(), { waitUntil: 'networkidle0' });
await page.waitForSelector('.brand');
const title = await page.title();
const emptyText = await page.evaluate(() => document.body.innerText);
for (const needle of ['多孔材料工作台', 'Porous materials workbench', '多孔材料论文的工作流演示', 'porous-materials papers', 'Needs manual check', 'Load internal samples']) {
  if (!emptyText.includes(needle)) throw new Error('missing empty-state text: ' + needle);
}
for (const bad of ['吸附论文工作台', 'Adsorption paper workbench', '不含催化', 'worldwide', '全世界最牛']) {
  if (emptyText.includes(bad) || title.includes(bad)) throw new Error('old label still present: ' + bad);
}
console.log('title:', title);
await page.screenshot({ path: path.join(shots, 'porous-01-empty.png'), fullPage: true });

await page.click('[data-load-demo]');
await page.waitForFunction(
  () => document.body.innerText.includes('242.29') && document.body.innerText.includes('654.79') && document.body.innerText.includes('Needs manual check'),
  { timeout: 180000 },
);
const rows = await page.evaluate(() => [...document.querySelectorAll('td.field')].map((td) => td.textContent.trim()));
console.log('rows:', JSON.stringify(rows));
if (!rows.includes('Performance / 性能')) throw new Error('Performance row missing');
if (rows.some((r) => /Adsorption performance/.test(r))) throw new Error('old row label');
await page.setViewport({ width: 1440, height: 1500 });
await new Promise((r) => setTimeout(r, 1500));
await page.evaluate(() => {
  const wrap = document.querySelector('.table-wrap');
  const perf = [...document.querySelectorAll('td.field')].find((t) => t.textContent.startsWith('Performance'));
  const headH = document.querySelector('.table-wrap thead').getBoundingClientRect().height;
  if (wrap && perf) wrap.scrollTop += perf.getBoundingClientRect().top - wrap.getBoundingClientRect().top - headH - 12;
  const left = document.querySelector('.left');
  if (left) left.scrollTop = left.scrollHeight;
});
const vis = await page.evaluate(() => {
  const td = [...document.querySelectorAll('td.field')].find((t) => t.textContent.startsWith('Performance'));
  const wrap = document.querySelector('.table-wrap').getBoundingClientRect();
  const r = td.getBoundingClientRect();
  return { headBottom: document.querySelector('.table-wrap thead').getBoundingClientRect().bottom, rowTop: r.top, rowBottom: r.bottom, wrapTop: wrap.top, wrapBottom: wrap.bottom, p1: document.querySelector('.left').innerText.includes('P1') };
});
console.log('visibility:', JSON.stringify(vis));
if (!(vis.rowTop >= vis.headBottom && vis.rowTop >= vis.wrapTop && vis.rowBottom <= vis.wrapBottom)) throw new Error('Performance row not visible');
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: path.join(shots, 'porous-02-comparison.png'), fullPage: false });
const perf = await page.evaluate(() => {
  const td = [...document.querySelectorAll('td.field')].find((t) => t.textContent.startsWith('Performance'));
  return [...td.parentElement.querySelectorAll('td')].map((c) => c.innerText.replace(/\s+/g, ' ').slice(0, 160));
});
console.log('perf row:', JSON.stringify(perf, null, 1));
const heads = await page.evaluate(() => [...document.querySelectorAll('thead th')].map((t) => t.innerText.replace(/\n/g, ' | ')));
console.log('heads:', JSON.stringify(heads, null, 1));
if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
console.log('POROUS_SCREENSHOTS_OK');
await browser.close();

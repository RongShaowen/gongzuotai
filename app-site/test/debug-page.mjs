import puppeteer from '/tmp/techreview/run/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
page.on('console', (m) => console.log('CONSOLE', m.type(), m.text()));
page.on('response', (r) => {
  const url = r.url();
  if (!url.includes('127.0.0.1:8765')) return;
  if (url.endsWith('.js') || url.endsWith('.mjs') || url.endsWith('/')) {
    console.log('RESP', r.status(), r.headers()['content-type'] || '', url);
  }
});
await page.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise((r) => setTimeout(r, 2000));
const app = await page.evaluate(() => {
  const el = document.querySelector('#app');
  return el ? el.innerHTML.slice(0, 400) : 'NOAPP';
});
console.log('APP', app);
await browser.close();

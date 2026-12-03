/* Navigationsleiste und Hilfedialog auf dem gebauten Portal, keine Fremdanfragen.
   Ausführen: node site/portal-tools-browser-test.js (Playwright und Chromium). */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { build } = require('../scripts/build-site.js');

(async () => {
  const built = fs.mkdtempSync(path.join(os.tmpdir(), 'p4m3-tools-'));
  let browser, server;
  try {
    build(built, { commit: 'test-portal-tools' });
    server = http.createServer((req, res) => {
      const file = path.resolve(built, '.' + new URL(req.url, 'http://site').pathname.replace(/\/$/, '/index.html'));
      if (!file.startsWith(built + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.md': 'text/plain', '.svg': 'image/svg+xml' };
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    const video = 'qY9dSadh6_M';
    const data = JSON.parse(fs.readFileSync(path.join(built, 'daten', video, 'strukturiert', 'aussagen.json')));
    const claimHash = '#/video/' + video + '/aussage/' + data.claims[0].id;
    browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
    for (const width of [320, 390, 1280]) {
      const mobile = width < 500;
      const ctx = await browser.newContext({ viewport: { width, height: mobile ? 425 : 780 }, isMobile: mobile, hasTouch: mobile });
      const requests = [], errors = [];
      const page = await ctx.newPage();
      let releaseApi;
      const apiAllowed = new Promise(resolve => { releaseApi = resolve; });
      await ctx.route(u => !u.href.startsWith(base), async r => {
        if (r.request().url() !== 'https://www.youtube.com/iframe_api') return r.abort();
        await apiAllowed;
        await r.fulfill({ contentType: 'text/javascript', body: `
          window.ytAttempts = [];
          window.YT = { Player: function(host, opts) {
            this.events = opts.events;
            this.destroyed = false;
            const frame = document.createElement('iframe');
            host.appendChild(frame);
            this.getIframe = () => frame;
            this.destroy = () => { this.destroyed = true; host.remove(); };
            window.ytAttempts.push(this);
          } };
          window.onYouTubeIframeAPIReady();
        ` });
      });
      page.on('request', req => requests.push(req.url()));
      page.on('pageerror', err => errors.push(err.message));
      const open = async hash => {
        await page.goto(base + hash);
        await page.waitForFunction(h => document.documentElement.dataset.route === h, hash);
      };
      const visible = async sel => { await page.locator(sel).waitFor({ state: 'visible' }); };
      await open('#/');
      const dock = page.locator('.portal-tools');
      await visible('.portal-tools');
      assert.equal(await page.locator('.portal-overview').getAttribute('href'), 'https://4m3projects.github.io/infos/projekte/faktenchecks/');
      assert.equal(await page.locator('.topbar .portal-overview').count(), 0);
      assert.deepEqual(await page.locator('.portal-tools-inner > *').evaluateAll(elements => elements.map(el => el.id || '4M3')),
        ['4M3', 'portal-settings-open', 'thumb-setting', 'portal-fullscreen-toggle', 'portal-share-open']);
      assert.equal((await page.locator('#thumb-setting [data-thumb-state]').textContent()).trim(), 'YouTube aus');
      const controlBoxes = await page.locator('.portal-tools-inner > *').evaluateAll(elements => elements.map(el => {
        const {left,right,top,bottom}=el.getBoundingClientRect();return {left,right,top,bottom};
      }));
      assert.ok(controlBoxes.every((r,i) => r.left >= 0 && r.right <= width && (!i || r.left >= controlBoxes[i-1].right) &&
        r.top === controlBoxes[0].top && r.bottom === controlBoxes[0].bottom), 'ausgeschriebenes YouTube bleibt einzeilig ohne Überlappung');
      const labelBox = await page.locator('#thumb-setting [data-thumb-state]').boundingBox();
      assert.ok(labelBox.x >= controlBoxes[2].left && labelBox.x + labelBox.width <= controlBoxes[2].right, 'Label passt in den Schalter');
      const box = await dock.boundingBox();
      assert.equal(Math.round(box.y + box.height), mobile ? 425 : 780);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'kein horizontaler Überlauf');
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      const footer = await page.locator('.footer').boundingBox();
      assert.ok(footer.y + footer.height <= box.y + 1, 'Footer ist nicht vom Dock verdeckt');
      assert.ok(!requests.some(url => url.includes('help-topics.json')), 'Hilfe vor dem Öffnen nicht geladen');
      assert.ok(requests.every(url => url.startsWith(base)), 'keine Drittverbindung ohne Zustimmung');

      await page.locator('#portal-help-open').click();
      await visible('#portal-help-content h3');
      assert.match(await page.locator('#portal-help-content h3').textContent(), /Navigation/);
      assert.ok(requests.some(url => url.includes('help-topics.json')));
      await page.locator('#portal-help-topic').selectOption('ampel');
      await page.waitForFunction(() => document.querySelector('#portal-help-content h3')?.textContent.includes('Faktenampel'));
      const close = page.locator('#portal-help .portal-dialog-close');
      const closeBefore = await close.boundingBox();
      assert.ok(closeBefore.width >= 44 && closeBefore.height >= 44);
      await page.locator('#portal-help .portal-dialog-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.deepEqual(await close.boundingBox(), closeBefore, '× scrollt nicht mit');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#portal-help').isVisible(), false);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'portal-help-open');

      await open('#/hilfe#ampel');
      assert.equal(await page.locator('#portal-help-page h2').count(), 5);
      assert.match(await page.locator('#hilfe-ampel').textContent(), /100 % der erfassten Aussagen/);
      assert.equal(await page.evaluate(() => document.activeElement.parentElement.id), 'hilfe-ampel');
      await open(claimHash);
      await page.locator('#portal-help-open').click();
      await visible('#portal-help-content h3');
      assert.match(await page.locator('#portal-help-content h3').textContent(), /Aussagen und Quellen/);
      await page.locator('#portal-help .portal-dialog-close').click();
      await page.locator('#portal-share-open').click();
      assert.equal(await page.locator('#portal-share-link').inputValue(), base + claimHash);
      await page.locator('#portal-share .portal-dialog-close').click();
      await page.locator('#portal-settings-open').click();
      await page.locator('input[name=portal-theme][value=dark]').check();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      assert.equal(await page.evaluate(() => localStorage.getItem('4m3.theme.v1')), 'dark');
      await page.locator('#portal-settings .portal-dialog-close').click();

      await open('#/video/' + video + '/video');
      await visible('#vc-consent');
      await page.locator('#portal-help-open').click();
      await visible('#portal-help-content h3');
      assert.match(await page.locator('#portal-help-content h3').textContent(), /YouTube-Freigabe/);
      await page.keyboard.press('Escape');
      await page.locator('#vc-expand').click();
      const videoBox = await page.locator('#vc-close').boundingBox();
      assert.ok(videoBox.width >= 44 && videoBox.height >= 44);
      await page.locator('.vc-shell').evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.deepEqual(await page.locator('#vc-close').boundingBox(), videoBox);
      assert.equal(await dock.getAttribute('inert'), '');
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'vc-expand');
      assert.equal(await dock.getAttribute('inert'), null);
      await page.locator('#thumb-setting').click();
      assert.equal((await page.locator('#thumb-setting [data-thumb-state]').textContent()).trim(), 'YouTube an');
      assert.equal(await page.locator('#thumb-setting').getAttribute('aria-pressed'), 'true');
      await visible('#vc-consent');
      assert.equal(await page.locator('iframe').count(), 0);
      assert.equal(requests.some(url => /youtube(?:-nocookie)?\.com/.test(url)), false);
      const ytSwitch = page.locator('#thumb-setting');
      await ytSwitch.click();
      await visible('#vc-consent');
      await page.locator('#vc-q').fill('Fusaro');
      await page.locator('#vc-load').click();
      await visible('.vc-loading');
      assert.equal(await ytSwitch.getAttribute('aria-pressed'), 'true', 'separate Freigabe zeigt YouTube an');
      assert.equal(await page.evaluate(() => localStorage.getItem('p4m3.ytVorschaubilder')), 'nein');
      await ytSwitch.click();
      await visible('#vc-consent');
      assert.equal(await ytSwitch.getAttribute('aria-pressed'), 'false');
      assert.equal(await page.locator('#vc-q').inputValue(), 'Fusaro');
      releaseApi();
      await page.waitForFunction(() => Array.isArray(window.ytAttempts));
      assert.equal(await page.locator('#vc iframe').count(), 0, 'verspätete API lädt keinen Player nach YouTube aus');
      assert.equal(await page.evaluate(() => window.ytAttempts.length), 0);
      await page.locator('#vc-load').click();
      await visible('#vc iframe');
      assert.equal(await ytSwitch.getAttribute('aria-pressed'), 'true');
      await ytSwitch.click();
      await visible('#vc-consent');
      assert.equal(await ytSwitch.getAttribute('aria-pressed'), 'false');
      assert.equal(await page.evaluate(() => window.ytAttempts[0].destroyed), true);
      assert.equal(await page.evaluate(() => localStorage.getItem('p4m3.ytVorschaubilder')), 'nein');
      await page.locator('#vc-load').click();
      await visible('#vc iframe');
      await page.evaluate(() => window.ytAttempts[1].events.onError({ data: 150 }));
      await visible('#vc-retry');
      assert.equal(await ytSwitch.getAttribute('aria-pressed'), 'false', 'Fehler setzt Playerstatus zurück');
      await page.locator('#vc-retry').click();
      await visible('#vc iframe');
      await open('#/');
      assert.equal(await ytSwitch.getAttribute('aria-pressed'), 'false', 'Navigation schließt die Einbettung');
      assert.equal(await page.evaluate(() => window.ytAttempts[2].destroyed), true);
      await page.locator('#portal-fullscreen-toggle').click();
      await visible('#portal-fullscreen-exit');
      await page.locator('#portal-fullscreen-exit').click();
      await visible('.portal-tools');
      assert.deepEqual(errors, []);
      console.log(width + 'px: Leiste, Hilfe, Einstellungen, Spieler-Dialog, Einwilligung und Teilen bestanden');
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(built, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });

/* Reproduziert einen geladenen YouTube-API-Stub, dessen Player nicht antwortet.
 * Baut dieselben Artefakte wie Pages. Es werden keine Drittanfragen ausgeführt. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { build } = require('../scripts/build-site.js');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p4m3-player-test-'));
  let browser;
  try {
    build(dir, { commit: 'test' });
    const { videos } = JSON.parse(fs.readFileSync(path.join(dir, 'daten/index.json'), 'utf8'));
    const { id } = videos.find(v => v.structured && /^[A-Za-z0-9_-]{11}$/.test(v.id));
    const base = 'http://player.example.test/';
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const page = await browser.newPage();
    const errors = [], outside = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.href === 'https://www.youtube.com/iframe_api') {
        outside.push(url.href);
        return route.fulfill({ contentType: 'text/javascript', body: `
          window.attempts = [];
          window.YT = { Player: function(host, opts) {
            this.events = opts.events;
            this.startAt = opts.playerVars.start;
            this.destroyed = false;
            this.playVideo = () => {};
            this.seekTo = t => { this.seek = t; };
            this.destroy = () => { this.destroyed = true; host.remove(); };
            const iframe = document.createElement('iframe');
            host.appendChild(iframe);
            this.getIframe = () => iframe;
            window.attempts.push(this);
          } };
          window.onYouTubeIframeAPIReady();
        ` });
      }
      if (url.origin !== new URL(base).origin) {
        outside.push(url.href);
        return route.abort();
      }
      const full = path.join(dir, url.pathname === '/' ? 'index.html' : url.pathname);
      return fs.existsSync(full) ? route.fulfill({ path: full }) : route.fulfill({ status: 404, body: 'Not found' });
    });
    await page.clock.install();
    await page.goto(base + '#/video/' + id + '/video');
    await page.locator('#vc-load').waitFor();
    assert.deepEqual(outside, [], 'keine YouTube-Anfrage ohne Zustimmung');
    await page.locator('.vc-seek').first().click();
    const seekLink = new URL(await page.locator('#vc-consent a').getAttribute('href'));
    await page.locator('#vc-load').click();
    await page.waitForFunction(() => window.attempts?.length === 1);
    assert.equal(await page.locator('.vc-error').count(), 0, 'kein Fehler direkt nach der Konstruktion');
    await page.clock.fastForward(16000);
    assert.equal(await page.locator('.vc-error').count(), 1, 'Timeout nach geladener API ohne Player-Rückruf');
    const requestedTime = await page.evaluate(() => attempts[0].startAt);
    seekLink.searchParams.set('t', requestedTime + 's');
    assert.equal(await page.locator('.vc-error a').getAttribute('href'), seekLink.href);
    assert.equal(await page.evaluate(() => attempts[0].destroyed), true);

    await page.locator('#vc-retry').click();
    await page.waitForFunction(() => window.attempts?.length === 2);
    await page.evaluate(() => { attempts[0].events.onReady(); attempts[0].events.onError({ data: 150 }); });
    assert.equal(await page.locator('.vc-error').count(), 0, 'verspätete Rückrufe des alten Players ignorieren');
    await page.evaluate(() => attempts[1].events.onReady());
    assert.equal(await page.evaluate(() => attempts[1].seek), requestedTime);
    await page.clock.fastForward(16000);
    assert.equal(await page.locator('.vc-error').count(), 0, 'ein bereiter Player löst keinen Timeout aus');
    assert.equal(await page.locator('#vc-hold').isEnabled(), true);

    await page.goto(base + '#/');
    await page.locator('.card').first().waitFor();
    await page.goto(base + '#/video/' + id + '/video');
    await page.locator('#vc-load').click();
    await page.waitForFunction(() => window.attempts?.length === 3);
    await page.goto(base + '#/');
    await page.locator('.card').first().waitFor();
    await page.clock.fastForward(16000);
    await page.evaluate(() => { attempts[2].events.onReady(); attempts[2].events.onError({ data: 150 }); });
    assert.equal(await page.evaluate(() => attempts[2].destroyed), true);
    assert.equal(await page.locator('.vc-error').count(), 0, 'nach Seitenwechsel keine veraltete Fehleranzeige');
    assert.deepEqual(errors, []);
    assert.deepEqual(outside, ['https://www.youtube.com/iframe_api']);
    console.log('Player-Timeout, externer Zeitlink, Wiederholen und Seitenwechsel bestanden.');
  } finally {
    if (browser) await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

/*
 * Browsertest für Originalinterviews, Reaktionsvideos und Prüfkonflikte.
 * Ausführen (Playwright und Chromium müssen vorhanden sein): node site/relations-browser-test.js
 * Baut die Seite wie der Workflow in ein temporäres Verzeichnis: einmal nur mit echten Daten,
 * einmal zusätzlich mit den FIKTIVEN Fixtures aus site/relations-fixtures.js. Die Fixtures
 * landen nur im temporären Testaufbau, nie im Repository-Datenbestand oder auf der Webseite.
 * Alle Anfragen an fremde Hosts werden abgefangen. Wird nicht veröffentlicht.
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const F = require('./relations-fixtures.js');

const ROOT = path.join(__dirname, '..');
const PENDING_VIDEO_ID = fs.readdirSync(path.join(ROOT, 'faktenchecks')).find(id => {
  const file = path.join(ROOT, 'faktenchecks', id, 'strukturiert', 'aussagen.json');
  return /^[A-Za-z0-9_-]{11}$/.test(id) && fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).claims.some(c => !c.verdict && ['Offen', 'In Bearbeitung'].includes(c.status));
}) || 'qQAcmDzd9O8';

function buildSite(withFixtures) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'p4m3-rel-'));
  const B = require('../scripts/build-site.js');
  B.build(out, { commit: 'test000', generated: '2026-11-18T00:00:00Z' });
  if (withFixtures) {
    const ip = path.join(out, 'daten', 'index.json');
    const index = JSON.parse(fs.readFileSync(ip, 'utf8'));
    for (const [id, v] of Object.entries(F.VIDEOS)) {
      const d = path.join(out, 'daten', id, 'strukturiert');
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(out, 'daten', id, 'README.md'), `# ${v.meta.title}\n\n- Kanal: ${v.meta.channel}\n\n${F.NOTE}\n`);
      fs.writeFileSync(path.join(d, 'aussagen.json'), JSON.stringify(v.data));
      index.videos.push({ id, title: v.meta.title, structured: true, files: ['README.md'], video: v.meta });
    }
    fs.writeFileSync(ip, JSON.stringify(index));
    fs.writeFileSync(path.join(out, 'daten', 'beziehungen.json'), JSON.stringify(F.RELATIONS));
    B.refresh(out);
  }
  return out;
}

function serve(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.json': 'application/json', '.md': 'text/plain; charset=utf-8' };
  const server = http.createServer((req, res) => {
    const p = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(dir) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

const results = [];
async function step(name, fn) {
  try { await fn(); results.push(true); console.log('ok   ' + name); }
  catch (e) { results.push(false); console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ')); }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
  const real = await serve(buildSite(false));
  const fix = await serve(buildSite(true));
  const urlOf = s => `http://127.0.0.1:${s.address().port}/`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1:'), r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  /* Fehlende Dateien protokollieren; nur die bewusst weggelassene Statistik der Fixtures ist erlaubt. */
  page.on('response', r => { if (r.status() >= 400 && !/\/FIKTIV\w+\/strukturiert\/statistik\.json$/.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
  const open = async (base, hash) => {
    await page.goto('about:blank');
    await page.goto(base + hash);
    await page.waitForFunction(() => !/Daten werden geladen/.test(document.getElementById('inhalt').innerText), null, { timeout: 15000 });
    return page.innerText('#inhalt');
  };

  await step('Echte Daten: beide Interviews als Originale auf der Startseite, nichts uneingeordnet', async () => {
    const t = await open(urlOf(real), '#/');
    assert.match(t, /Geprüfte Originalinterviews/);
    assert.match(t, /Naomi Seibt/);
    assert.match(t, /Horst Lüning/);
    assert.doesNotMatch(t, /Noch nicht eingeordnet/);
    const base = path.join(ROOT, 'faktenchecks');
    const count = fs.readdirSync(base).filter(id => {
      const p = path.join(base, id, 'video.json');
      return fs.existsSync(p) && JSON.parse(fs.readFileSync(p, 'utf8')).role === 'original';
    }).length;
    assert.match(t, new RegExp(count + ' Originalinterviews'));
  });

  await step('Prüfstand: jedes Video mit aktuellen offenen Aufgaben und getrennter Darstellung', async () => {
    await open(urlOf(real), '#/');
    const ids = fs.readdirSync(path.join(ROOT, 'faktenchecks')).filter(id => /^[A-Za-z0-9_-]{11}$/.test(id) && fs.existsSync(path.join(ROOT, 'faktenchecks', id, 'README.md')));
    assert.equal(await page.locator('#pruefstand tbody tr').count(), ids.length);
    for (const id of ids) {
      const file = path.join(ROOT, 'faktenchecks', id, 'strukturiert', 'aussagen.json');
      const d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
      const pending = (d?.claims || []).filter(c => (!c.verdict && ['Offen', 'In Bearbeitung'].includes(c.status)) || c.attribution?.creatorStance === 'Ungeklärt');
      const row = page.locator('#pruefstand tbody tr').filter({ has: page.locator(`a[href="#/video/${id}"]`) });
      const text = await row.innerText();
      assert.ok(text.includes(!d ? 'Keine strukturierten Aussagen' : pending.length ? `${pending.length} offene Prüfaufgaben` : 'Keine offenen erfassten Aussagen'), id);
      assert.match(text, /Teilweise geprüft|Noch nicht geprüft/);
    }
    assert.match(await page.innerText('#pruefstand'), /keine vollständige Prüfung/);
  });

  await step('Prüfaufgaben: Direktlink, genaue Aussageverweise und Metadaten ohne README-Duplikate', async () => {
    const id = PENDING_VIDEO_ID;
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'faktenchecks', id, 'strukturiert', 'aussagen.json'), 'utf8'));
    const pending = d.claims.filter(c => !c.verdict && ['Offen', 'In Bearbeitung'].includes(c.status));
    await open(urlOf(real), `#/video/${id}/pruefaufgaben`);
    assert.equal(await page.locator('#pruefaufgaben ol > li').count(), pending.length);
    assert.equal(await page.locator(`#pruefaufgaben a[href$="${id}-A0006"]`).count(), 0, 'abgeschlossene Recherche nicht als offene Aufgabe');
    if (pending.length) {
      await page.click('#pruefaufgaben summary');
      await page.click(`#pruefaufgaben a[href$="${pending[0].id}"]`);
      await page.waitForSelector('#' + pending[0].id);
      assert.equal(new URL(page.url()).hash, `#/video/${id}/aussage/${pending[0].id}`);
    } else {
      assert.match(await page.innerText('#pruefaufgaben'), /Keine offenen erfassten Aussagen/);
    }
    await open(urlOf(real), '#/video/qQAcmDzd9O8/pruefaufgaben');
    assert.match(await page.innerText('#pruefaufgaben'), /Keine offenen erfassten Aussagen/);
    await open(urlOf(real), '#/video/QxMuH1bjMwo/pruefaufgaben');
    assert.match(await page.innerText('#pruefaufgaben'), /Keine offenen erfassten Aussagen/);
    assert.match(await page.innerText('.video-head .facts'), /Kanal:.*ungeskriptet/s);
    assert.match(await page.innerText('.video-head .facts'), /03:20:53/);
  });

  await step('Prüfstand mobil: alle Videos und Aufgaben ohne Seitenüberlauf', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(urlOf(real), '#/');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await open(urlOf(real), `#/video/${PENDING_VIDEO_ID}/pruefaufgaben`);
    if (await page.locator('#pruefaufgaben summary').count()) await page.click('#pruefaufgaben summary');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await step('Echte Daten: Detailseite zeigt Rolle und Reaktionsabschnitt, Direktlinks funktionieren', async () => {
    assert.match(await open(urlOf(real), '#/video/mlxFA9T88I0'), /Originalinterview/);
    const tabs = await page.$$eval('.tabs a', a => a.map(x => [x.innerText, x.getAttribute('href')]));
    assert.deepEqual(tabs.find(x => /^Reaktionen/.test(x[0])), ['Reaktionen 1', '#/video/mlxFA9T88I0/reaktionen'], 'Reiter Reaktionen in der Reiterleiste');
    const t = await open(urlOf(real), '#/video/mlxFA9T88I0/reaktionen');
    assert.match(t, /Reaktionen und weitere Faktenchecks/);
    assert.match(t, /Alfred räumt auf/);
    assert.match(await open(urlOf(real), '#/video/mdo14671BPE/reaktionen'), /Hank Loose/);
    await open(urlOf(real), '#/video/mdo14671BPE/aussage/mdo14671BPE-A0001');
    assert.ok(await page.$('#mdo14671BPE-A0001'));
    assert.match(await open(urlOf(real), '#/video/mlxFA9T88I0/bericht/README.md'), /Horst Lüning/);
    assert.match(await open(urlOf(real), '#/video/mlxFA9T88I0/video'), /Video laden/);
    assert.match(await open(urlOf(real), '#/methodik'), /So prüfen wir/);
    assert.match(await open(urlOf(real), '#/jens'), /Jens der Christ/);
  });

  const B = urlOf(fix);
  await step('Reiterwechsel: Reiterleiste bleibt an ihrer Stelle statt nach oben zu springen', async () => {
    await open(urlOf(real), '#/video/mlxFA9T88I0');
    const tabsTop = () => page.$eval('#inhalt .tabs', el => Math.round(el.getBoundingClientRect().top));
    await page.$eval('#inhalt .tabs', el => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 200));
    const before = await tabsTop();
    assert.ok(Math.abs(before - 200) <= 2, 'Ausgangslage: Leiste bei 200 px, ist ' + before);
    for (const label of ['Reaktionen', 'Berichte', 'Video mit Faktencheck', 'Aussagen']) {
      await page.click(`#inhalt .tabs a:has-text("${label}")`);
      await page.waitForFunction(l => (document.querySelector('#inhalt .tabs a[aria-current="page"]')?.innerText || '').startsWith(l), label);
      await page.waitForTimeout(100);
      const now = await tabsTop();
      assert.ok(Math.abs(now - before) <= 2, `${label}: Leiste bei ${now} px statt ${before} px`);
      assert.ok(await page.evaluate(() => window.scrollY) > 0, label + ': nicht nach oben gesprungen');
    }
  });

  await step('Reaktionen: Klick auf den Hinweis im Kopf scrollt zum Abschnitt und hebt ihn hervor', async () => {
    const tabsAtTop = async () => {
      const [t, bar] = await page.evaluate(() => [document.querySelector('#inhalt .tabs').getBoundingClientRect().top, document.querySelector('.topbar').getBoundingClientRect().height]);
      return Math.abs(t - bar - 8) <= 3;
    };
    const waitTop = () => page.waitForFunction(() => {
      const t = document.querySelector('#inhalt .tabs')?.getBoundingClientRect().top;
      const bar = document.querySelector('.topbar').getBoundingClientRect().height;
      return t != null && Math.abs(t - bar - 8) <= 3;
    }, null, { timeout: 5000 });
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 800 });
      await open(B, '#/video/' + F.O1);
      assert.equal(await page.evaluate(() => window.scrollY), 0);
      const cta = await page.$eval('.role-line a.rel-cta', a => [a.getAttribute('href'), a.innerText]);
      assert.equal(cta[0], '#/video/' + F.O1 + '/reaktionen');
      assert.match(cta[1], /2 zugeordnete Reaktionen ansehen/);
      assert.match(await page.innerText('#inhalt .tabs'), /Reaktionen\s*2/);
      assert.ok(await page.$('#inhalt .tabs .tab-count.has'), 'Zähler im Reiter hervorgehoben');
      await page.click('.role-line a.rel-cta');
      await page.waitForFunction(() => document.querySelector('#reaktionen.flash'));
      await waitTop();
      assert.ok(await page.evaluate(() => window.scrollY) > 0, w + 'px: zum Abschnitt gescrollt');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'h-reaktionen', 'Fokus auf der Abschnittsüberschrift');
      /* Erneuter Klick ohne Hashwechsel: wieder hinscrollen. */
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('.role-line a.rel-cta');
      await waitTop();
      assert.ok(await tabsAtTop());
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(B, '#/video/' + F.O1 + '/reaktionen');
    await waitTop();
    assert.ok(await page.evaluate(() => window.scrollY) > 0, 'Direktaufruf zeigt den Abschnitt');
    await open(B, '#/');
    assert.ok(await page.$('a.card .rel-hint'), 'Startseitenkarte hebt vorhandene Reaktionen hervor');
  });


  await step('Berichtswechsel: springt zum Anfang des gewählten Berichts statt nach oben', async () => {
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 800 });
      await open(urlOf(real), '#/video/mlxFA9T88I0/bericht/README.md');
      const links = await page.$$eval('#inhalt .report-nav a', a => a.map(x => x.getAttribute('href')));
      assert.ok(links.length >= 2, 'mehrere Berichte vorhanden');
      const target = links.find(h => !h.endsWith('/README.md'));
      await page.$eval('#inhalt .report-nav', el => el.scrollIntoView());
      await page.click(`#inhalt .report-nav a[href="${target}"]`);
      await page.waitForFunction(h => location.hash === h && document.querySelector('#inhalt .report-nav a[aria-current="page"]')?.getAttribute('href') === h, target);
      await page.waitForTimeout(100);
      const top = await page.$eval('#inhalt .report-layout .prose', el => Math.round(el.getBoundingClientRect().top));
      const bar = await page.$eval('.topbar', el => Math.round(el.getBoundingClientRect().height));
      assert.ok(Math.abs(top - bar - 16) <= 3, `${w}px: Berichtsanfang bei ${top} px, erwartet ${bar + 16} px`);
      assert.ok(await page.evaluate(() => window.scrollY) > 0, w + 'px: nicht nach oben gesprungen');
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(urlOf(real), '#/video/mlxFA9T88I0/bericht/README.md');
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'Direktaufruf beginnt oben');
  });

  await step('Brotkrumen: nur Videotitel, bei Reaktionen mit Original dazwischen', async () => {
    await open(urlOf(real), '#/video/mlxFA9T88I0');
    let c = await page.innerText('.crumbs');
    assert.equal(c, 'Faktenchecks / Schau dieses Video, bevor Deutschland kippt (Horst Lüning)');
    await open(urlOf(real), '#/video/sLMyP0H7tSY/reaktionen');
    c = await page.innerText('.crumbs');
    const links = await page.$$eval('.crumbs a', a => a.map(x => x.getAttribute('href')));
    assert.deepEqual(links, ['#/', '#/video/mlxFA9T88I0'], 'Übersicht und Original verlinkt');
    assert.equal(c, 'Faktenchecks / Schau dieses Video, bevor Deutschland kippt (Horst Lüning) / Verbietet der digitale Euro, was wir kaufen? Horst Lüning bei Ungeskriptet');
    await open(urlOf(real), '#/video/zUnxDR5ttRU');
    assert.doesNotMatch(await page.innerText('.crumbs'), /Faktencheck(?!s \/)|Gegenprüfung|zUnxDR5ttRU/, 'keine wiederkehrenden Zusätze');
  });

  await step('Echte Reaktion: Hank unter Naomi mit Rücklink und begrenzter Gegenprüfung', async () => {
    const t = await open(urlOf(real), '#/video/mdo14671BPE/reaktionen');
    assert.match(t, /Hank Loose/);
    assert.match(t, /Teilbestand geprüft/);
    assert.ok(await page.$('a[href="#/video/zUnxDR5ttRU"]'));
    const reaction = (await open(urlOf(real), '#/video/zUnxDR5ttRU')) + (await open(urlOf(real), '#/video/zUnxDR5ttRU/reaktionen'));
    assert.match(reaction, /Bezüge auf Originalinterviews/);
    assert.match(reaction, /Teilbestand – keine Bilanz des ganzen Videos/);
    assert.ok(await page.$('.role-line a[href="#/video/mdo14671BPE"]'));
    assert.match(reaction, /Sprecher und Ursprung sind ungeklärt/);
    assert.match(reaction, /nicht nur als alleinigen Grund/);
    assert.match(await open(urlOf(real), '#/video/zUnxDR5ttRU/bericht/03_faktencheck.md'), /7341daa/);
    const home = await open(urlOf(real), '#/');
    const cards = await page.$$eval('.cards a.card', a => a.map(x => x.getAttribute('href')));
    assert.ok(!cards.some(h => h.includes('zUnxDR5ttRU')), 'Reaktion ist keine Originalkarte');
    const expected = fs.readdirSync(path.join(ROOT, 'faktenchecks')).filter(id => {
      const p = path.join(ROOT, 'faktenchecks', id, 'video.json');
      return fs.existsSync(p) && JSON.parse(fs.readFileSync(p, 'utf8')).role === 'original';
    }).length;
    assert.match(home, new RegExp(expected + ' Originalinterviews'));
  });

  await step('Echte Reaktion mobil: Vergleich und Berichte bleiben ohne Überlauf erreichbar', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(urlOf(real), '#/video/zUnxDR5ttRU');
    const overflow = async () => page.evaluate(() => [...document.querySelectorAll('#inhalt *')]
      .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 8).map(el => ({ tag: el.tagName, class: el.className, text: el.textContent.slice(0, 180) })));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(await overflow()));
    await open(urlOf(real), '#/video/zUnxDR5ttRU/bericht/README.md');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(await overflow()));
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await step('Fixtures: Startseite listet nur Originale, Reaktionen nicht als Hauptvideos', async () => {
    const t = await open(B, '#/');
    assert.match(t, new RegExp(F.VIDEOS[F.O1].meta.title));
    assert.match(t, new RegExp(F.VIDEOS[F.O2].meta.title));
    const mainCards = await page.locator('.cards').allInnerTexts();
    assert.doesNotMatch(mainCards.join(' '), new RegExp(F.VIDEOS[F.RA].meta.title));
    assert.doesNotMatch(mainCards.join(' '), new RegExp(F.VIDEOS[F.RB].meta.title));
    assert.match(t, /2 zugeordnete Reaktionen/);
    const cards = await page.$$eval('.cards a.card', a => a.map(x => x.getAttribute('href')));
    assert.ok(!cards.some(h => h.includes(F.RA) || h.includes(F.RB)), 'keine Karte für Reaktionen');
  });

  await step('Fixtures: Original zeigt beide Reaktionen mit Kanal, Typ, Status und Konflikthinweis', async () => {
    const t = await open(B, '#/video/' + F.O1 + '/reaktionen');
    assert.match(t, /Reaktionen und weitere Faktenchecks/);
    assert.match(t, /Fiktiver Kanal A · Kritische Reaktion/);
    assert.match(t, /Fiktiver Kanal B · Zustimmende Reaktion/);
    assert.match(t, /Zuordnung plausibel/);
    assert.match(t, /1 offener Prüfkonflikt/);
    assert.equal((await page.$$('.cmp.cmp-conflict')).length, 1);
    assert.match(t, /Prüfkonflikt offen/);
    assert.match(t, /Abweichung begründet geklärt/);
    assert.match(t, /Unterschiedlicher Bezugszeitpunkt oder Geltungsbereich/);
    const review = await page.$eval('#L0001', e => e.innerText);
    assert.match(review, /Review-Aufgabe/);
    assert.match(review, /Widerlegt/);
    assert.match(review, /Belegt/);
    await open(B, '#/video/' + F.O1);
    const badge = await page.$eval(`#${F.O1}-A0001 .claim-top`, e => e.innerText);
    assert.match(badge, /Prüfkonflikt mit verknüpfter Aussage/);
  });

  await step('Fixtures: Reaktion verlinkt auf beide Originale und stellt Aussagen gegenüber', async () => {
    const t = await open(B, '#/video/' + F.RA + '/reaktionen');
    assert.ok(await page.$('.tabs a[aria-current="page"][href="#/video/' + F.RA + '/reaktionen"]'), 'Reiter „Bezug zum Original“ aktiv');
    assert.match(t, /Kritische Reaktion von Fiktiver Kanal A/);
    assert.match(t, /Bezüge auf Originalinterviews/);
    const back = await page.$$eval('.role-line a[href^="#/video/"]', a => a.map(x => x.getAttribute('href')));
    assert.deepEqual(back.sort(), ['#/video/' + F.O1, '#/video/' + F.O2].sort());
    assert.match(t, /Gegenbehauptung zur Originalaussage/);
    assert.match(t, /Bewertungen passen zusammen/);
    assert.match(t, /Stelle in der Reaktion 00:01:35/);
  });

  await step('Fixtures: Querverweis einer Reaktionsaussage führt zur Originalaussage', async () => {
    await open(B, `#/video/${F.RA}/aussage/${F.RA}-A0001`);
    const href = await page.$eval(`#${F.RA}-A0001 details`, (d, o1) => { d.open = true; return [...d.querySelectorAll('a')].map(a => a.getAttribute('href')).find(h => h.includes(o1 + '/aussage/')); }, F.O1);
    assert.equal(href, `#/video/${F.O1}/aussage/${F.O1}-A0001`);
    await open(B, href);
    assert.ok(await page.$(`#${F.O1}-A0001`));
  });

  await step('Mobil (390 px): Gegenüberstellung ohne horizontales Scrollen', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(B, '#/video/' + F.O1 + '/reaktionen');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, 'horizontal verschoben um ' + over + ' px');
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await step('YouTube-Vorschaubilder: ohne Zustimmung keine Anfrage, nach Zustimmung angezeigt, abschaltbar', async () => {
    const thumbs = [];
    page.on('request', r => { if (r.url().startsWith('https://i.ytimg.com/')) thumbs.push(r.url()); });
    await page.evaluate(() => localStorage.clear());
    await open(urlOf(real), '#/');
    assert.equal(await page.$$eval('img.card-thumb', x => x.length), 0);
    assert.ok(await page.$('.thumb-ask'), 'Abfrage sichtbar');
    assert.deepEqual(thumbs, [], 'ohne Zustimmung nichts von YouTube');
    await page.click('[data-thumbs="ja"]');
    await page.waitForSelector('img.card-thumb');
    const srcs = await page.$$eval('img.card-thumb', x => x.map(i => i.getAttribute('src')));
    const originals = fs.readdirSync(path.join(ROOT, 'faktenchecks')).filter(id => {
      const p = path.join(ROOT, 'faktenchecks', id, 'video.json');
      return fs.existsSync(p) && JSON.parse(fs.readFileSync(p, 'utf8')).role === 'original';
    });
    assert.deepEqual(srcs.sort(), originals.map(id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`).sort());
    assert.equal(await page.$('.thumb-ask'), null, 'Abfrage nach Wahl verschwunden');
    assert.match(await page.innerText('#thumb-setting'), /an/);
    await open(urlOf(real), '#/video/mlxFA9T88I0/reaktionen');
    assert.equal(await page.$eval('img.rel-thumb', i => i.getAttribute('src')), 'https://i.ytimg.com/vi/sLMyP0H7tSY/mqdefault.jpg');
    await page.click('#thumb-setting');
    await page.waitForFunction(() => !document.querySelector('img.rel-thumb'));
    assert.match(await page.innerText('#thumb-setting'), /aus/);
    await open(urlOf(real), '#/');
    assert.equal(await page.$('.thumb-ask'), null, 'Ablehnung wird gemerkt');
    assert.equal(await page.$$eval('img.card-thumb', x => x.length), 0);
    await page.evaluate(() => localStorage.clear());
  });

  await step('Keine Skriptfehler in der Konsole', async () => {
    assert.deepEqual(errors, []);
  });

  await browser.close(); real.close(); fix.close();
  const ok = results.filter(Boolean).length;
  console.log(`\n${ok} von ${results.length} Browserprüfungen bestanden.`);
  process.exit(ok === results.length ? 0 : 1);
})();

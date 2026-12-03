/*
 * Politik4M3 Faktencheck Ungeskriptet – statische Webseite.
 * Eigener Code ohne Fremdbibliotheken. Liest ausschließlich die vom Workflow
 * bereitgestellten Projektdateien unter daten/ (Schema-2-JSON und eigene Markdown-Berichte).
 * Keine externen Anfragen und keine Speicherung von Nutzerdaten. Einzige Ausnahme: In der
 * Video-Ansicht wird der YouTube-Player erst nach ausdrücklichem Klick auf „Video laden“
 * nachgeladen (youtube-nocookie.com). Lokal gemerkt werden nur Anzeigevorlieben (Layout, Mitscrollen).
 */
'use strict';

const DATA = 'daten/';
const VERDICTS = [
  { name: 'Belegt', key: 'belegt', text: 'Die geprüfte Tatsachenbehauptung wird durch geeignete, gelesene Quellen gestützt.' },
  { name: 'Teilweise belegt', key: 'teilweise', text: 'Ein wesentlicher Teil stimmt, ein anderer Teil ist ungenau, zu weit gefasst oder nicht gestützt.' },
  { name: 'Irreführend / Kontext fehlt', key: 'irrefuehrend', text: 'Einzelangaben können stimmen, der entstehende Eindruck ist ohne fehlenden Kontext aber schief.' },
  { name: 'Widerlegt', key: 'widerlegt', text: 'Geeignete Quellen sprechen klar gegen die Behauptung.' },
  { name: 'Nicht ausreichend belegbar', key: 'unbelegbar', text: 'Geprüft: Die Aussage ist grundsätzlich prüfbar, die Recherche ist erfolgt, aber die gelesenen Quellen reichen weder für eine Bestätigung noch für eine Widerlegung. Das ist kein Urteil „falsch“.' },
  { name: 'Meinung / Prognose', key: 'meinung', text: 'Wertung oder Vorhersage; nicht als wahr oder falsch bewertbar. Überprüfbare Voraussetzungen werden gesondert betrachtet.' }
];
/* Prüfstatus ohne Bewertung. Verbindliche Abgrenzung: docs/AGENTEN_PRUEFSTATUS.md.
   „Nicht überprüfbar“ ist abschließend (es gibt grundsätzlich keine öffentliche Prüfgrundlage),
   „Noch nicht geprüft“ (Datenstatus Offen) ist ein Arbeitsauftrag und wird nachgearbeitet. */
const STATUS = [
  { name: 'Nicht überprüfbar', key: 'nichtpruefbar', text: 'Abschließend eingeordnet: Für diese Aussage gibt es grundsätzlich keine öffentliche Prüfgrundlage (zum Beispiel private Erlebnisse, interne Vorgänge oder eine zu unbestimmte Behauptung). Der Grund steht in der Begründung. Keine Bewertung; nicht überprüfbar heißt nicht falsch.' },
  { name: 'In Bearbeitung', key: 'bearbeitung', text: 'Die Prüfung läuft; noch keine Endbewertung.' },
  { name: 'Noch nicht geprüft', key: 'offen', text: 'Erfasst und grundsätzlich prüfbar, aber noch nicht recherchiert. Steht auf unserer Prüfliste und wird nachgearbeitet; bis dahin keine Bewertung.' }
];
const VKEY = Object.fromEntries(VERDICTS.map(v => [v.name, v.key]));

const state = { index: null, videos: new Map(), md: new Map(), tip: null, cleanup: null, youtubeEmbedActive: false, relations: { relations: [] }, rel: null, claimBodies: new Map() };

/* ---------- Hilfsfunktionen ---------- */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeUrl(u) {
  return /^https:\/\//i.test(String(u || '')) ? String(u) : null;
}
function extLink(url, label) {
  const u = safeUrl(url);
  return u ? `<a href="${esc(u)}" rel="noopener noreferrer" target="_blank">${label}</a>` : label;
}
function hms(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}
function deDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (iso || '');
}
function videoTimeUrl(url, sec) {
  const u = safeUrl(url);
  if (!u) return null;
  return u + (u.includes('?') ? '&' : '?') + 't=' + Math.max(0, Math.floor(sec)) + 's';
}
function num(n) { return Number(n).toLocaleString('de-DE'); }
function pct(n) { return n == null ? '–' : Number(n).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %'; }

async function getJson(path) {
  const r = await fetch(DATA + path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
  return r.json();
}
async function getText(path) {
  if (state.md.has(path)) return state.md.get(path);
  const r = await fetch(DATA + path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
  const t = await r.text();
  state.md.set(path, t);
  return t;
}

function repoUrl() { return 'https://github.com/' + (state.index?.repository || '4m3projects/politik4m3FaktencheckUngeskriptet'); }
function blobUrl(repoPath) {
  const ref = state.index?.commit || 'main';
  return repoUrl() + '/blob/' + ref + '/' + repoPath.split('/').map(encodeURIComponent).join('/');
}

/* Abschließend ohne Bewertung eingeordnet: eigener Datenstatus „Nicht überprüfbar“. */
function isUnverifiable(c) {
  return !!c && !c.verdict && c.status === 'Nicht überprüfbar';
}
/* Noch nicht geprüft: Datenstatus „Offen“ – ein Arbeitsauftrag, kein Ergebnis. */
function isUnchecked(c) {
  return !!c && !c.verdict && c.status === 'Offen';
}
function verdictBadge(verdict, status, reason) {
  if (verdict) {
    return `<span class="badge"><i class="fill-${VKEY[verdict] || 'offen'}" aria-hidden="true"></i>${esc(verdict)}</span>`;
  }
  if (isUnverifiable({ verdict, status, reason })) {
    return `<span class="badge"><i class="fill-nichtpruefbar" aria-hidden="true"></i>Nicht überprüfbar</span>`;
  }
  if (status === 'In Bearbeitung') return `<span class="badge plain"><i class="fill-bearbeitung" aria-hidden="true"></i>In Bearbeitung · noch ohne Bewertung</span>`;
  return `<span class="badge plain badge-todo" data-tip="Grundsätzlich prüfbar, aber noch nicht recherchiert – wird nachgearbeitet."><i class="fill-offen" aria-hidden="true"></i>Noch nicht geprüft</span>`;
}
/* Abgeschlossene Recherche: coverageNote beginnt mit „Recherche (weitgehend) abgeschlossen“.
   Noch nicht geprüfte Aussagen werden zusätzlich ausdrücklich gezählt und angezeigt. */
function researchDone(scope) {
  return /^Recherche (weitgehend )?abgeschlossen\b/.test(scope?.coverageNote || '');
}
function bucketOf(c) {
  if (c.verdict) return VKEY[c.verdict] || 'offen';
  if (isUnverifiable(c)) return 'nichtpruefbar';
  return c.status === 'In Bearbeitung' ? 'bearbeitung' : 'offen';
}

/* Verteilung aller strukturierten Aussagen: Endbewertungen plus offene/laufende Prüfungen. */
function distribution(claims, filterId = null) {
  const buckets = [...VERDICTS, ...STATUS].map(b => ({ ...b, n: 0 }));
  for (const c of claims) {
    const b = buckets.find(x => x.key === bucketOf(c));
    if (b) b.n++;
  }
  const total = claims.length || 1;
  const bar = buckets.filter(b => b.n > 0).map(b => {
    const tip = esc(`${b.name}: ${b.n} von ${claims.length} (${pct(b.n / total * 100)})`);
    const segment = `class="fill-${b.key}${filterId ? ' dist-filter' : ''}" style="flex:${b.n}" data-tip="${tip}"`;
    return filterId
      ? `<button type="button" ${segment} aria-label="${tip} – Aussagen filtern" data-verdict-filter="${esc(b.key)}" aria-controls="${esc(filterId)}" aria-pressed="false"></button>`
      : `<span ${segment}></span>`;
  }).join('');
  const legend = buckets.filter(b => b.n > 0).map(b => {
    const entry = `<i class="fill-${b.key}" aria-hidden="true"></i>${esc(b.name)} <b>${b.n}</b>`;
    return filterId
      ? `<li><button type="button" class="legend-filter" data-verdict-filter="${esc(b.key)}" aria-controls="${esc(filterId)}" aria-pressed="false">${entry}</button></li>`
      : `<li>${entry}</li>`;
  }).join('');
  const label = buckets.filter(b => b.n > 0).map(b => `${b.name}: ${b.n}`).join(', ');
  return `<div class="dist${filterId ? ' dist-interactive' : ''}" role="${filterId ? 'group' : 'img'}" aria-label="Verteilung der ${claims.length} strukturierten Aussagen – ${esc(label)}">${bar}</div><ul class="legend">${legend}</ul>`;
}

/* Dieselbe Bewertungs-Auswahl wie das Dropdown, ohne weitere Filter zu verändern. */
function bindVerdictLegend(root, select, cards, empty, onJump) {
  const buttons = [...root.querySelectorAll('[data-verdict-filter]')];
  const sync = () => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.verdictFilter === select.value));
  };
  select.addEventListener('input', sync);
  sync();
  for (const b of buttons) b.addEventListener('click', () => {
    if (document.querySelector('.tip-panel:not([hidden])')) hideTip();
    select.value = b.dataset.verdictFilter;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    const target = cards.find(card => !card.hidden) || empty;
    if (onJump) onJump();
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
    const barBottom = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
    const overlap = barBottom + 8 - target.getBoundingClientRect().top;
    if (overlap > 0) window.scrollBy({ top: -overlap, behavior: 'instant' });
  });
}

/* ---------- Hinweistafeln (Tooltips) ----------
   Keine Blase, die dem Mauszeiger folgt, sondern eine schwebende Tafel an fester Stelle direkt unter
   dem Element, die nach unten ausklappt. Sie überdeckt den Inhalt darunter, verschiebt aber nichts.
   - Elemente mit data-tip: Tafel mit fester Breite; beim Verteilungsbalken immer unter dem ganzen
     Balken, damit sie beim Wandern über die Segmente nicht springt.
   - Faktenampel (data-ampel-*): Tafel mindestens so breit wie die Ampel, ohne zu wiederholen, was
     schon in der Ampel steht.
   Maus: Überfahren öffnet, Verlassen schließt. Touch/Stift: Tippen auf ein Element, das kein Link und
   kein Knopf ist, öffnet oder schließt die Tafel; Tippen woanders schließt sie. Ereignisse laufen über
   das Dokument, deshalb funktionieren auch nachträglich eingefügte Elemente ohne eigenes Binden. */
const TIP_SEL = '[data-tip], .ampel[data-ampel-key]';
const TIP_WIDTH = 340;
const AMPEL_TIP_NOTE = 'Nur geprüfte Aussagen, kein Urteil über das ganze Video oder Personen; Darstellungshinweise zählen nicht.';
function tipPanel() {
  if (!state.tip) {
    state.tip = document.createElement('div');
    state.tip.setAttribute('aria-hidden', 'true'); state.tip.hidden = true;
    document.body.appendChild(state.tip);
  }
  return state.tip;
}
function showTip(el) {
  const tip = tipPanel();
  const vw = document.documentElement.clientWidth;
  let anchor = el, w;
  if (el.dataset.ampelKey) {
    const d = el.dataset;
    tip.className = 'tip-panel ampel-tip-' + d.ampelKey;
    /* Nichts doppelt: Titel und Basis stehen schon in der Ampel selbst (die Basis nur nicht in der kompakten
       Form), der Hinweis „nur geprüfte Aussagen“ steht auf der Videoseite schon unter der Ampel. */
    const showSub = el.classList.contains('compact');
    const showNote = !el.closest('.video-head');
    tip.innerHTML = `${showSub ? `<p class="tip-sub">${esc(d.ampelSub)}</p>` : ''}<p>${esc(d.ampelText)}</p>${showNote ? `<p class="tip-note">${esc(AMPEL_TIP_NOTE)}</p>` : ''}`;
    w = Math.max(el.getBoundingClientRect().width, 300);
  } else {
    anchor = el.closest('.dist') || el;
    tip.className = 'tip-panel';
    tip.innerHTML = `<p>${esc(el.dataset.tip)}</p>`;
    w = TIP_WIDTH;
  }
  w = Math.min(vw - 16, w);
  const a = anchor.getBoundingClientRect();
  tip.style.width = w + 'px';
  tip.style.left = (window.scrollX + Math.min(vw - w - 8, Math.max(8, a.left))) + 'px';
  tip.style.top = (window.scrollY + a.bottom + 4) + 'px';
  /* Ausklappen nur beim Öffnen, nicht beim Wechsel zwischen Elementen unter demselben Anker. */
  if (tip.hidden || state.tipAnchor !== anchor) { tip.style.animation = 'none'; void tip.offsetWidth; tip.style.animation = ''; }
  tip.hidden = false;
  state.tipFor = el; state.tipAnchor = anchor;
}
function hideTip() {
  if (state.tip) state.tip.hidden = true;
  state.tipFor = null; state.tipAnchor = null;
}
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest?.(TIP_SEL);
  if (el && el !== state.tipFor) showTip(el);
});
document.addEventListener('pointerout', e => {
  if (e.pointerType !== 'mouse' || !state.tipFor) return;
  const to = e.relatedTarget?.closest?.(TIP_SEL);
  if (to !== state.tipFor && !state.tipFor.contains(e.relatedTarget)) { if (to) showTip(to); else hideTip(); }
});
document.addEventListener('pointerdown', e => { state.lastPointer = e.pointerType; }, true);
document.addEventListener('click', e => {
  if (state.lastPointer === 'mouse') return;
  const el = e.target.closest?.(TIP_SEL);
  if (el && !el.closest('a, button')) { if (state.tipFor === el) hideTip(); else showTip(el); return; }
  if (state.tipFor) hideTip();
});
window.addEventListener('resize', hideTip);
window.addEventListener('hashchange', hideTip);

/* ---------- Kleiner Markdown-Renderer für die eigenen Berichte ---------- */
/* Unterstützt Überschriften, Absätze, Listen, Tabellen, Fett, Code und Links. HTML im Quelltext wird immer maskiert. */

function resolvePath(baseDir, href) {
  const parts = (baseDir ? baseDir.split('/') : []);
  for (const seg of href.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop(); else parts.push(seg);
  }
  return parts.join('/');
}

function decodeLinkPart(part) {
  try { return decodeURIComponent(part); } catch (_) { return part; }
}

function splitFragment(value) {
  const hash = value.indexOf('#');
  return hash === -1 ? [value, ''] : [value.slice(0, hash), value.slice(hash + 1)];
}

function reportHref(id, file, anchor = '') {
  return '#/video/' + encodeURIComponent(id) + '/bericht/' +
    file.split('/').map(encodeURIComponent).join('/') + (anchor ? '#' + encodeURIComponent(anchor) : '');
}

function reportRoute(hash) {
  const [path, frag] = splitFragment(hash.replace(/^#\/?/, ''));
  const m = /^video\/([^/]+)\/bericht\/(.*)$/.exec(path);
  return m && { id: decodeLinkPart(m[1]), file: decodeLinkPart(m[2]), anchor: decodeLinkPart(frag) };
}

function unescapeMdText(s) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
  return s.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => entities[name]);
}

function mdLink(text, href, ctx) {
  // Vergleichsberichte nutzen auch bereits ausgeformte portalinterne Routen.
  if (href.startsWith('#/')) {
    const report = reportRoute(href);
    if (report && /^[A-Za-z0-9_-]{11}$/.test(report.id) && /^[A-Za-z0-9_./-]+\.md$/.test(report.file) && entryOf(report.id)) {
      return `<a href="${esc(reportHref(report.id, report.file, report.anchor))}">${text}</a>`;
    }
    const route = /^#\/video\/([A-Za-z0-9_-]{11})(?:\/aussage\/[A-Za-z0-9_-]+)?$/.exec(href);
    if (route && entryOf(route[1])) return `<a href="${esc(href)}">${text}</a>`;
  }
  if (/^https:\/\//i.test(href)) return `<a href="${esc(href)}" rel="noopener noreferrer" target="_blank">${text}</a>`;
  if (/^[a-z]+:/i.test(href)) return text; // andere Schemata werden nicht verlinkt
  const [path, frag] = splitFragment(href);
  const anchor = decodeLinkPart(frag);
  if (!path && anchor) return `<a href="${esc(reportHref(ctx.videoId, ctx.file, anchor))}">${text}</a>`;
  // Repositorypfad relativ zur aktuellen Datei auflösen.
  const fileDir = ctx.file.includes('/') ? ctx.file.slice(0, ctx.file.lastIndexOf('/')) : '';
  const repoPath = resolvePath('faktenchecks/' + ctx.videoId + (fileDir ? '/' + fileDir : ''), decodeLinkPart(path));
  const prefix = 'faktenchecks/' + ctx.videoId + '/';
  if (repoPath.startsWith(prefix) && repoPath.endsWith('.md') && ctx.files.includes(repoPath.slice(prefix.length))) {
    return `<a href="${esc(reportHref(ctx.videoId, repoPath.slice(prefix.length), anchor))}">${text}</a>`;
  }
  if (repoPath.startsWith(prefix) && /strukturiert\/aussagen\.json$/.test(repoPath)) {
    return `<a href="#/video/${esc(ctx.videoId)}">${text}</a>`;
  }
  const url = blobUrl(repoPath) + (anchor ? '#' + encodeURIComponent(anchor) : '');
  return `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${text}</a>`;
}

function mdInline(src, ctx) {
  const codes = [];
  let s = esc(src).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => mdLink(text, unescapeMdText(href), ctx));
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])_([^_]+)_(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  return s;
}

function slug(text) {
  return 'h-' + text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

/* GitHub-Sprungmarken verwenden den sichtbaren Überschriftentext, nicht die h-IDs.
   Satzzeichen entfallen, Leerzeichen werden zu Bindestrichen, und gleiche Namen
   werden in Dokumentreihenfolge mit -1, -2 usw. unterschieden. */
function reportHeadingAnchor(html) {
  return unescapeMdText(html.replace(/<[^>]+>/g, '')).trim().toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
}

function uniqueHeadingName(name, used) {
  let value = name;
  for (let n = 1; used.has(value); n++) value = name + '-' + n;
  used.add(value);
  return value;
}

function renderMarkdown(src, ctx) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const anchors = new Set(), ids = new Set();
  let i = 0;
  const isBlockStart = l => /^(#{1,6}\s|\s*[-*]\s|\s*\d+\.\s|\||```)/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = /^```/.exec(line))) {
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      const lvl = Math.min(m[1].length, 4);
      const heading = m[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
      const html = mdInline(heading, ctx);
      const anchor = uniqueHeadingName(reportHeadingAnchor(html), anchors);
      const id = uniqueHeadingName(slug(heading), ids);
      out.push(`<h${lvl} id="${esc(id)}" data-report-anchor="${esc(anchor)}">${html}</h${lvl}>`);
      i++; continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.replace(/^\||\|\s*$/g, '').split('|').map(c => c.trim());
      const head = cells(rows[0]);
      const align = rows[1] && /^\|?[\s:|-]+$/.test(rows[1]) ? cells(rows[1]).map(a => /:$/.test(a) ? 'r' : '') : null;
      const body = rows.slice(align ? 2 : 1);
      const cls = j => (align && align[j] ? ` class="${align[j]}"` : '');
      out.push('<div class="table-wrap"><table><thead><tr>' + head.map((c, j) => `<th${cls(j)}>${mdInline(c, ctx)}</th>`).join('') +
        '</tr></thead><tbody>' + body.map(r => '<tr>' + cells(r).map((c, j) => `<td${cls(j)}>${mdInline(c, ctx)}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) {
        let item = lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '');
        const numMatch = /^\s*(\d+)\./.exec(lines[i]);
        i++;
        while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) item += ' ' + lines[i++].trim();
        items.push({ html: mdInline(item, ctx), n: numMatch ? numMatch[1] : null });
      }
      if (ordered) {
        out.push('<ol>' + items.map(it => `<li value="${esc(parseInt(it.n, 10))}">${it.html}</li>`).join('') + '</ol>');
      } else {
        out.push('<ul>' + items.map(it => `<li>${it.html}</li>`).join('') + '</ul>');
      }
      continue;
    }
    const buf = [line.trim()]; i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) buf.push(lines[i++].trim());
    out.push(`<p>${mdInline(buf.join(' '), ctx)}</p>`);
  }
  return out.join('\n');
}

/* Kennzeichnet in Berichten Bewertungszeilen zusätzlich mit dem Farbabzeichen. */
function decorateVerdicts(root) {
  root.querySelectorAll('li').forEach(li => {
    const strong = li.querySelector('strong');
    if (!strong || !/^Bewertung:?$/.test(strong.textContent.trim())) return;
    const txt = li.textContent.replace(/^\s*Bewertung:?\s*/, '').trim().toLowerCase();
    const v = VERDICTS.find(x => txt.startsWith(x.name.toLowerCase()));
    if (v) li.insertAdjacentHTML('beforeend', ` <i class="badge verdict-inline" aria-hidden="true"><i class="fill-${v.key}"></i></i>`);
  });
}

/* README-Stichpunkte („- Kanal: …“) als Metadaten lesen; nur eigene Projektangaben. */
function readmeMeta(md) {
  const meta = {};
  for (const line of md.split('\n')) {
    if (/^##\s/.test(line)) break;
    const m = /^-\s+([^:]{2,60}):\s+(.+)$/.exec(line.trim());
    if (m) meta[m[1].trim()] = m[2].trim();
  }
  const status = /\*\*Status:\s*([^*]+)\*\*/.exec(md);
  if (status) meta.Status = status[1].trim().replace(/\.$/, '');
  return meta;
}
function stripMd(s) { return String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, ''); }

/* ---------- Daten laden ---------- */

async function loadVideo(id) {
  if (state.videos.has(id)) return state.videos.get(id);
  const entry = state.index.videos.find(v => v.id === id);
  if (!entry) throw new Error('Unbekanntes Video: ' + id);
  const [readme, data, stats, rhet] = await Promise.all([
    getText(id + '/README.md').catch(() => ''),
    entry.structured ? getJson(id + '/strukturiert/aussagen.json') : Promise.resolve(null),
    entry.structured ? getJson(id + '/strukturiert/statistik.json').catch(() => null) : Promise.resolve(null),
    /* Zweite Ebene (Rhetorik) ist optional; fehlt sie, gilt das Video als rhetorisch noch nicht geprüft. */
    entry.rhetoric ? getJson(id + '/rhetorik.json').catch(() => null) : Promise.resolve(null)
  ]);
  const v = { ...entry, readme, meta: readmeMeta(readme), data, stats, rhet };
  state.videos.set(id, v);
  return v;
}

/* Übersichtsdaten aller Videos (daten/uebersicht.json, erzeugt von scripts/build-site.js): README-Kopf, Umfang,
   Darstellungshinweise und je Aussage nur die Felder für Faktenindex, Ampel und Verteilung. Startseite, Methodik und
   Rangliste brauchen nicht mehr; die vollständigen Daten lädt erst die Videoseite. Bereits vollständig geladene Videos
   werden bevorzugt. Fehlt die Datei (ältere Aufbauten, Tests), werden wie früher alle Videos vollständig geladen. */
async function loadOverview() {
  if (!state.overview) {
    state.overview = getJson('uebersicht.json').then(o => {
      if (!o || !Array.isArray(o.videos) || (state.index.commit && o.commit && o.commit !== state.index.commit)) return null;
      return new Map(o.videos.map(x => [x.id, x]));
    }).catch(() => null);
  }
  const ov = await state.overview;
  return Promise.all(state.index.videos.map(entry => {
    if (state.videos.has(entry.id)) return state.videos.get(entry.id);
    const o = ov?.get(entry.id);
    if (!o) return loadVideo(entry.id).catch(() => ({ ...entry, meta: {}, data: null }));
    return { ...entry, readme: '', meta: readmeMeta(o.readmeHead || ''), data: o.data, stats: null, rhet: o.rhet, intro: '', overview: true };
  }));
}

/* ---------- YouTube-Vorschaubilder nur nach Zustimmung ---------- */
/* Ohne Zustimmung lädt die Seite keine Bilder von YouTube. Die Wahl wird nur im eigenen Browser
   gespeichert und lässt sich in der unteren Werkzeugleiste jederzeit ändern. */
const THUMB_KEY = 'p4m3.ytVorschaubilder';
function thumbChoice() {
  try { const v = localStorage.getItem(THUMB_KEY); return v === 'ja' || v === 'nein' ? v : null; } catch (e) { return state.thumbChoice || null; }
}
function setThumbChoice(v) {
  state.thumbChoice = v;
  if (v !== 'ja') hideLinkThumb();
  try { localStorage.setItem(THUMB_KEY, v); } catch (e) { /* ohne Speicher gilt die Wahl nur für diesen Aufruf */ }
  updateThumbSetting();
  // Beim Neuzeichnen der Playeransicht wegen der Vorschaubilder dieselben Listenfilter behalten.
  const filters = [...document.querySelectorAll('#vc-q, #vc-v, #vc-c')].map(el => [el.id, el.value]);
  const hash = location.hash;
  route().then(() => {
    if (location.hash !== hash) return;
    for (const [id, value] of filters) {
      const field = document.getElementById(id);
      if (field && field.value !== value) {
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  });
}
function ytIdOf(videoId, url) {
  const fromUrl = FactSync.youtubeId(url);
  return fromUrl || (/^[A-Za-z0-9_-]{11}$/.test(videoId || '') ? videoId : null);
}
function thumbImg(videoId, url, cls = 'thumb') {
  if (thumbChoice() !== 'ja') return '';
  const id = ytIdOf(videoId, url);
  return id ? `<img class="${cls}" src="https://i.ytimg.com/vi/${esc(id)}/mqdefault.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="320" height="180">` : '';
}
function thumbPrompt() {
  if (thumbChoice()) return '';
  return `<div class="notice thumb-ask" role="region" aria-label="Vorschaubilder von YouTube">
    <p><strong>Vorschaubilder von YouTube anzeigen?</strong> Dann lädt dein Browser die Bilder direkt von YouTube (i.ytimg.com, Google); dabei werden mindestens deine IP-Adresse und technische Gerätedaten übertragen. Vorschaubilder werden nur mit deiner Zustimmung geladen. Die Wahl wird nur in deinem Browser gespeichert und lässt sich unten mit „YouTube an / aus“ ändern. Den Player erlaubst du separat in der Videoansicht.</p>
    <div class="btn-row"><button type="button" class="btn" data-thumbs="ja">Vorschaubilder anzeigen</button><button type="button" class="btn ghost" data-thumbs="nein">Nein, danke</button></div>
  </div>`;
}
function youtubeActive() {
  return thumbChoice() === 'ja' || state.youtubeEmbedActive;
}
function updateThumbSetting() {
  const b = document.getElementById('thumb-setting');
  if (!b) return;
  const on = youtubeActive();
  const label = on ? 'YouTube aus: Vorschaubilder und eingebetteten Player deaktivieren' : 'YouTube an: nur Vorschaubilder einschalten';
  const status = b.querySelector('[data-thumb-state]');
  if (status) status.textContent = on ? 'YouTube an' : 'YouTube aus'; else b.textContent = label;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-thumbs]');
  if (b) { setThumbChoice(b.dataset.thumbs); return; }
  if (e.target.closest('#thumb-setting')) setThumbChoice(youtubeActive() ? 'nein' : 'ja');
});

/* ---------- Vorschaubild unter Videolinks ---------- */
/* Sind die YouTube-Vorschaubilder eingeschaltet, klappt beim Überfahren eines Links auf ein Video
   (Seite hier oder auf YouTube) direkt unter dem Link eine Tafel mit dessen Vorschaubild auf – im
   selben Stil wie die Hinweistafeln. Ohne Zustimmung lädt nichts. Keine Vorschau bekommen Links, die
   schon ein Vorschaubild zeigen oder neben einem stehen (Videokarten, Listen mit Bild), Links auf
   Stellen im gerade geöffneten Video und Elemente mit eigenem Hinweis. Tastatur: Fokus zeigt die
   Vorschau ebenfalls. Touch: Ein Tippen öffnet den Link sofort, deshalb dort keine Vorschau; die
   Videokarten und Listen zeigen die Bilder dort ohnehin direkt. */
const LINK_THUMB_DELAY = 120;
function linkThumbCurrentId() {
  const m = /^#\/video\/([A-Za-z0-9_-]+)/.exec(location.hash);
  return m ? m[1] : null;
}
function linkThumbEntry(id) { return (state.index?.videos || []).find(v => v.id === id) || null; }
function linkThumbEntryUrl(e) { return e?.video?.videoUrl || e?.scope?.videoUrl || ''; }
function linkThumbId(a) {
  if (!a || thumbChoice() !== 'ja' || a.hasAttribute('data-tip') || a.querySelector('img')) return null;
  const href = a.getAttribute('href') || '';
  const cur = linkThumbCurrentId();
  let id = null;
  const internal = /^#\/video\/([A-Za-z0-9_-]+)/.exec(href);
  if (internal) {
    if (internal[1] === cur) return null;
    const e = linkThumbEntry(internal[1]);
    if (!e) return null;
    id = ytIdOf(internal[1], linkThumbEntryUrl(e));
  } else {
    id = FactSync.youtubeId(href);
    /* Zeitmarken im gerade geöffneten Video zeigen immer dasselbe Bild – dort keine Vorschau. */
    if (id && cur && /[?&](?:t|start)=/.test(href) && id === ytIdOf(cur, linkThumbEntryUrl(linkThumbEntry(cur)))) return null;
  }
  if (!id) return null;
  /* Nichts doppelt zeigen: Steht das Bild schon daneben, braucht es keine Vorschau. */
  const box = a.closest('li, .card');
  if (box && box.querySelector(`img[src*="/vi/${id}/"]`)) return null;
  return id;
}
function linkThumbPanel() {
  if (!state.linkThumb) {
    const d = document.createElement('div');
    d.className = 'thumb-tip'; d.hidden = true; d.setAttribute('aria-hidden', 'true');
    d.innerHTML = '<img alt="" width="320" height="180" decoding="async" referrerpolicy="no-referrer">';
    d.querySelector('img').addEventListener('error', hideLinkThumb);
    document.body.appendChild(d);
    state.linkThumb = d;
  }
  return state.linkThumb;
}
function showLinkThumb(a, id) {
  const tip = linkThumbPanel();
  const img = tip.querySelector('img');
  const src = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  const vw = document.documentElement.clientWidth;
  /* Bei umbrechenden Links unter der letzten Zeile, beginnend an deren Anfang. */
  const rects = a.getClientRects();
  const r = rects.length ? rects[rects.length - 1] : a.getBoundingClientRect();
  const w = Math.min(vw - 16, 248);
  tip.style.width = w + 'px';
  tip.style.left = (window.scrollX + Math.min(vw - w - 8, Math.max(8, r.left))) + 'px';
  tip.style.top = (window.scrollY + r.bottom + 4) + 'px';
  if (tip.hidden || state.linkThumbFor !== a) { tip.style.animation = 'none'; void tip.offsetWidth; tip.style.animation = ''; }
  tip.hidden = false;
  state.linkThumbFor = a;
}
function hideLinkThumb() {
  clearTimeout(state.linkThumbTimer);
  if (state.linkThumb) state.linkThumb.hidden = true;
  state.linkThumbFor = null;
}
function linkThumbTarget(node) {
  if (!node?.closest || node.closest('[data-tip], .ampel[data-ampel-key]')) return null;
  const a = node.closest('a[href]');
  const id = linkThumbId(a);
  return id ? { a, id } : null;
}
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const t = linkThumbTarget(e.target);
  if (t && t.a === state.linkThumbFor) return;
  clearTimeout(state.linkThumbTimer);
  if (!t) { if (state.linkThumbFor && !state.linkThumbFor.contains(e.target)) hideLinkThumb(); return; }
  state.linkThumbTimer = setTimeout(() => showLinkThumb(t.a, t.id), state.linkThumbFor ? 0 : LINK_THUMB_DELAY);
});
document.addEventListener('pointerout', e => {
  if (e.pointerType !== 'mouse') return;
  const from = e.target.closest?.('a[href]');
  if (from && !from.contains(e.relatedTarget)) { clearTimeout(state.linkThumbTimer); if (state.linkThumbFor === from) hideLinkThumb(); }
});
document.addEventListener('focusin', e => {
  const t = e.target.matches?.(':focus-visible') ? linkThumbTarget(e.target) : null;
  if (t) showLinkThumb(t.a, t.id); else hideLinkThumb();
});
document.addEventListener('focusout', () => hideLinkThumb());
document.addEventListener('pointerdown', hideLinkThumb, true);
window.addEventListener('resize', hideLinkThumb);
window.addEventListener('hashchange', hideLinkThumb);

/* ---------- Originale, Reaktionen und Beziehungen (site/relations.js) ---------- */

function roleOf(id) { return state.index.videos.find(v => v.id === id)?.video?.role || null; }
function entryOf(id) { return state.index.videos.find(v => v.id === id) || null; }
function videoName(id) {
  const e = entryOf(id);
  return e ? (e.video?.title || e.title) : id;
}
function shortClaim(id, videoId) { return String(id || '').replace(videoId + '-', ''); }
function reactionTypeName(t) { return FactRelations.REACTION_TYPES[t] || t || ''; }
function stateBadge(st) {
  const cls = st === 'konflikt' ? 'conflict' : st === 'geklaert' ? 'resolved' : st === 'stimmig' ? 'ok' : 'neutral';
  return `<span class="badge rel-state rel-${cls}">${st === 'konflikt' ? '⚠ ' : ''}${esc(FactRelations.STATE_TEXT[st])}</span>`;
}
/* Verknüpfte Videos (beide Seiten) laden, damit Aussagen gegenübergestellt werden können. */
async function loadLinked(relations) {
  const ids = new Set();
  for (const r of relations) { ids.add(r.originalVideoId); ids.add(r.reactionVideoId); }
  const out = new Map();
  await Promise.all([...ids].map(async id => { out.set(id, await loadVideo(id).catch(() => null)); }));
  return out;
}
function claimOf(videos, videoId, claimId) {
  return (videos.get(videoId)?.data?.claims || []).find(c => c.id === claimId) || null;
}
function linkView(r, l, videos) {
  const oc = claimOf(videos, r.originalVideoId, l.originalClaimId);
  const rc = l.reactionClaimId ? claimOf(videos, r.reactionVideoId, l.reactionClaimId) : null;
  return { oc, rc, cmp: FactRelations.compareLink(l, oc, rc) };
}
function claimSide(label, videoId, claimId, c) {
  if (!claimId) return `<div class="cmp-side"><div class="cmp-label">${esc(label)}</div><p class="small">Keine eigene Aussage verknüpft.</p></div>`;
  const srcs = c ? Object.fromEntries(sourcesOf(videoId).map(s => [s.id, s])) : {};
  const refs = (c?.sourceRefs || []).slice(0, 4).map(ref => {
    const s = srcs[ref.sourceId];
    return `<li>${s ? extLink(s.url, esc(s.title)) : esc(ref.sourceId)}</li>`;
  }).join('');
  return `<div class="cmp-side"><div class="cmp-label">${esc(label)} · <a href="#/video/${esc(videoId)}/aussage/${esc(claimId)}">${esc(shortClaim(claimId, videoId))}</a></div>
    ${c ? `${verdictBadge(c.verdict, c.status, c.reason)}<p class="cmp-desc">${esc(c.description)}</p><p class="small">${esc(c.reason)}</p>${refs ? `<ul class="sources small">${refs}</ul>` : ''}` : '<p class="small">Aussage nicht gefunden.</p>'}
  </div>`;
}
function sourcesOf(videoId) { return state.videos.get(videoId)?.data?.sources || []; }

function linkCard(r, l, videos) {
  const { oc, rc, cmp } = linkView(r, l, videos);
  const t = l.reactionSeconds != null ? ` · Stelle in der Reaktion ${hms(l.reactionSeconds)}` : '';
  const res = l.resolution ? `<div class="notice"><strong>${esc(FactRelations.RESOLUTIONS[l.resolution.status])}</strong> (${esc(deDate(l.resolution.date))}): ${esc(l.resolution.note)}
      <ul class="small">${l.resolution.sources.map(u => `<li>${extLink(u, esc(u))}</li>`).join('')}</ul></div>` : '';
  const rev = l.review ? `<p class="small">Review-Aufgabe: ${extLink(l.review.task, esc(l.review.task))} – ${esc(l.review.note)}</p>` : '';
  const hist = (l.history || []).map(h => `<li>${esc(deDate(h.date))}: ${esc(h.change)}</li>`).join('');
  return `<article class="cmp${cmp.state === 'konflikt' ? ' cmp-conflict' : ''}" id="${esc(l.id)}">
    <div class="claim-top">${stateBadge(cmp.state)}<span class="badge kind">${esc(FactRelations.LINK_TYPES[l.type])}</span><span class="small">${esc(l.id)}${t}</span></div>
    <p>${esc(l.note)}</p>
    ${cmp.state === 'konflikt' ? '<p class="notice warn"><strong>Prüfkonflikt:</strong> Die beiden Bewertungen widersprechen sich und sind noch nicht geklärt. Keine der beiden Bewertungen ist deshalb automatisch richtig; die Quellen beider Seiten stehen unten gegenüber.</p>' : ''}
    <div class="cmp-grid">${claimSide('Original: ' + videoName(r.originalVideoId), r.originalVideoId, l.originalClaimId, oc)}${claimSide('Reaktion: ' + videoName(r.reactionVideoId), r.reactionVideoId, l.reactionClaimId, rc)}</div>
    ${res}${rev}${hist ? `<details><summary>Korrekturverlauf</summary><ul class="small">${hist}</ul></details>` : ''}
  </article>`;
}

function relationSummary(r, videos, side) {
  const other = side === 'original' ? r.reactionVideoId : r.originalVideoId;
  const e = entryOf(other);
  const conflicts = (r.claimLinks || []).filter(l => linkView(r, l, videos).cmp.state === 'konflikt').length;
  const thumb = thumbImg(other, e?.video?.videoUrl, 'rel-thumb');
  return `<li class="rel-item${thumb ? ' has-thumb' : ''}">
    ${thumb ? `<a href="#/video/${esc(other)}" tabindex="-1" aria-hidden="true">${thumb}</a>` : ''}
    <div class="rel-body">
    <a href="#/video/${esc(other)}"><strong>${esc(videoName(other))}</strong></a>
    <div>${ampelView(videos.get(other), 'compact')}</div>
    <div class="small">${channelLink(e?.video?.channel || '')}${side === 'original' && e?.video?.reactionType ? ' · ' + esc(reactionTypeName(e.video.reactionType)) : ''} · Analyse: ${esc(e?.video?.workStatus || 'unbekannt')} · Zuordnung ${esc(r.certainty.toLowerCase())}</div>
    <div class="small">${esc(r.basis)}</div>
    <div class="small">${(r.claimLinks || []).length} verknüpfte Aussagen${conflicts ? ` · <span class="rel-conflict-text">⚠ ${conflicts} offene${conflicts === 1 ? 'r' : ''} Prüfkonflikt${conflicts === 1 ? '' : 'e'}</span>` : ''}</div>
    </div>
  </li>`;
}

/* Abschnitt auf der Detailseite: Reaktionen zu einem Original bzw. Bezüge einer Reaktion. */
async function relationsSection(v) {
  const role = v.video?.role;
  if (role === 'original') {
    const rels = state.rel.byOriginal.get(v.id) || [];
    const videos = await loadLinked(rels);
    const links = rels.flatMap(r => (r.claimLinks || []).map(l => linkCard(r, l, videos))).join('');
    return `<section class="section" id="reaktionen" aria-labelledby="h-reaktionen">
      <div class="section-head"><h2 id="h-reaktionen">Reaktionen und weitere Faktenchecks</h2>
      <p>Videos anderer Kanäle, die sich nachweislich auf dieses Interview beziehen. Ihre Aussagen werden eigenständig geprüft; der Faktencheck dieses Interviews ist dafür Kontext, kein Wahrheitsmaßstab.</p></div>
      ${v.files.includes('vergleich.md') ? `<p><a class="case-comparison" href="#/video/${esc(v.id)}/bericht/vergleich.md">Gemeinsamer Vergleich der Prüfungen</a></p>` : ''}
      ${rels.length ? `${thumbPrompt()}<ul class="rel-list">${rels.map(r => relationSummary(r, videos, 'original')).join('')}</ul>` : '<p class="muted">Noch keine Reaktionen zugeordnet.</p>'}
      ${links ? `<h3 style="margin-top:20px">Gegenüberstellung verknüpfter Aussagen</h3><div class="cmp-list">${links}</div>` : ''}
    </section>`;
  }
  if (role === 'reaction') {
    const rels = state.rel.byReaction.get(v.id) || [];
    const videos = await loadLinked(rels);
    const links = rels.flatMap(r => (r.claimLinks || []).map(l => linkCard(r, l, videos))).join('');
    return `<section class="section" id="bezuege" aria-labelledby="h-bezuege">
      <div class="section-head"><h2 id="h-bezuege">Bezüge auf Originalinterviews</h2>
      <p>Wiedergaben und eigene Behauptungen dieser Reaktion, verknüpft mit den geprüften Aussagen des Originals.</p></div>
      ${rels.filter(r => videos.get(r.originalVideoId)?.files?.includes('vergleich.md')).map(r => `<p><a class="case-comparison" href="#/video/${esc(r.originalVideoId)}/bericht/vergleich.md">Gemeinsamer Vergleich: ${esc(videoName(r.originalVideoId))}</a></p>`).join('')}
      ${rels.length ? `${thumbPrompt()}<ul class="rel-list">${rels.map(r => relationSummary(r, videos, 'reaction')).join('')}</ul>` : '<p class="muted">Noch keinem Original zugeordnet.</p>'}
      ${links ? `<div class="cmp-list">${links}</div>` : ''}
    </section>`;
  }
  return '';
}

/* Kurze Rolle im Kopf jeder Videoseite, bei Reaktionen mit Rückverlinkung. */
/* Kennzeichen für YouTube Shorts (docs/SHORTS.md): kurzes Hochkantvideo. */
function shortBadge(v) {
  return FactRelations.isShort(v?.video, v?.data?.scope?.videoUrl) ? '<span class="badge format-short" data-tip="Kurzes Hochkantvideo von YouTube; der ganze Short ist erfasst">Short</span> ' : '';
}

function roleLine(v) {
  const m = v.video;
  if (!m) return `<p class="role-line small">${shortBadge(v)}Noch nicht als Original oder Reaktion eingeordnet.</p>`;
  if (m.role === 'original') {
    const n = (state.rel.byOriginal.get(v.id) || []).length;
    return `<p class="role-line">${shortBadge(v)}<span class="badge kind">Originalinterview</span>${n ? ` <a class="rel-cta" href="#/video/${esc(v.id)}/reaktionen">${n} zugeordnete Reaktion${n === 1 ? '' : 'en'} ansehen <span aria-hidden="true">↓</span></a>` : ''}</p>`;
  }
  const origs = (state.rel.byReaction.get(v.id) || []).map(r => `<a href="#/video/${esc(r.originalVideoId)}">${esc(videoName(r.originalVideoId))}</a>`);
  return `<p class="role-line">${shortBadge(v)}<span class="badge kind">${esc(reactionTypeName(m.reactionType))}</span> von ${channelLink(m.channel)}${origs.length ? ` · bezieht sich auf: ${origs.join(', ')}` : ''}</p>`;
}

/* ---------- Seiten ---------- */

const main = () => document.getElementById('inhalt');

function setPage(html, nav) {
  hideTip();
  main().style.minHeight = '';
  main().innerHTML = html;
  document.querySelectorAll('.mainnav a[data-nav]').forEach(a => {
    if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

/* Kanalname als Link auf die Rangliste dieses Kanals (site/rangliste.js). label: angezeigter Text. */
function channelLink(name, label) {
  const n = String(name || '').trim();
  const text = label ?? n;
  if (!n || typeof FactRanking === 'undefined') return esc(text);
  return `<a class="channel-link" href="${esc(FactRanking.channelHref(n))}" title="Rangliste dieses Kanals">${esc(text)}</a>`;
}

function videoFacts(v, link = false) {
  const m = v.meta;
  const items = [];
  const channel = m.Kanal || v.video?.channel;
  if (channel) items.push(`<li>Kanal: <strong>${link ? channelLink(typeof FactRanking === 'undefined' ? stripMd(channel) : FactRanking.channelOf(v) || stripMd(channel), stripMd(channel)) : esc(stripMd(channel))}</strong></li>`);
  const pub = FactRelations.videoPublication(m);
  if (pub) items.push(`<li>Veröffentlicht: <strong>${esc(stripMd(pub))}</strong></li>`);
  const duration = m.Laufzeit || (v.data?.scope?.durationSeconds > 0 ? hms(v.data.scope.durationSeconds) : null);
  if (duration) items.push(`<li>Laufzeit: <strong>${esc(stripMd(duration))}</strong></li>`);
  if (v.data?.scope?.asOf) items.push(`<li>Datenstand: <strong>${esc(deDate(v.data.scope.asOf))}</strong></li>`);
  return items.join('');
}

/* Arbeitsstand aus den aktuellen Einzelstatus, getrennt von Ergebnis und Ampel.
   Auch ein Bestand ohne offene Einträge kann eine unvollständige Videoauswahl sein. */
function pendingClaims(v) {
  return FactProgress.pendingClaims(v.data);
}
function assessmentProgress(v) {
  const p = FactProgress.assessment(v.data);
  if (!p.total) return '<div class="assessment-progress"><strong>Abgearbeitet: –</strong><p class="small">Noch keine strukturierten Aussagen erfasst.</p></div>';
  return `<div class="assessment-progress"><strong>Abgearbeitet: ${p.percent} % der erfassten Aussagen</strong>
    <progress value="${p.done}" max="${p.total}" aria-label="Abgearbeitete erfasste Aussagen">${p.done} von ${p.total}</progress>
    <p class="small">${p.done} von ${p.total} eingeordnet · ${p.pending} offene Prüfaufgaben</p>
    <p class="small muted">Meinungen und nicht überprüfbare Aussagen zählen als eingeordnet. Offene Sachprüfungen und ungeklärte Zurechnungen bleiben ausstehend. 100 % bezieht sich auf den erfassten Bestand; Umfang und Grenzen stehen im Prüfbericht.</p></div>`;
}
function ampelTasks(v) {
  const a = FactProgress.audit(v.data, v.video);
  return a.blockers.length ? `<div class="small"><strong>Für eine farbige Ampel noch erforderlich:</strong><ul>${a.blockers.map(b => `<li>${esc(b.text)}</li>`).join('')}</ul></div>` : '';
}
function progressOverview(videos) {
  if (!videos.length) return '';
  const sorted = [...videos].sort((a, b) => (a.video?.role === 'reaction') - (b.video?.role === 'reaction') || FactRelations.compareVideoRecency(a, b));
  const row = v => {
    const pending = pendingClaims(v);
    const status = !v.data ? 'Keine strukturierten Aussagen' : pending.length ? `${pending.length} offene Prüfaufgaben (Sachprüfung oder Zurechnung)` : 'Keine offenen erfassten Aussagen';
    const rhetoric = FactRhetoric.reviewState(v.rhet);
    return `<tr><th scope="row"><a href="#/video/${esc(v.id)}">${esc(v.title)}</a><div class="small muted">${v.video?.role === 'reaction' ? 'Reaktion' : 'Originalinterview'}</div></th><td>${assessmentProgress(v)}${esc(status)}${ampelTasks(v)}${v.data ? `<br><a href="#/video/${esc(v.id)}/pruefaufgaben">Umfang und nächste Schritte</a>` : ''}</td><td>${ampelView(v, 'compact')}</td><td>${esc(rhetoric.status)}${v.rhet ? ` · ${rhetoric.annotations} KI-Hinweise` : ''}</td></tr>`;
  };
  return `<section class="section" id="pruefstand" aria-labelledby="h-pruefstand"><div class="section-head"><h2 id="h-pruefstand">Prüfstand aller Videos</h2><p>Originale und zugehörige Reaktionen: Was ist noch zu bearbeiten? „Abgearbeitet“ zählt alle abschließend eingeordneten erfassten Aussagen, einschließlich Meinungen und nicht überprüfbarer Angaben. Offene Aussagen sind bereits erfasst, aber noch nicht abgearbeitet. Auch bei 100 % ist damit keine vollständige Prüfung des Videos bestätigt. Die Prüfabdeckung der Ampel betrifft nur relevante Tatsachenbehauptungen. Darstellungshinweise werden getrennt geprüft.</p></div><div class="table-wrap"><table><thead><tr><th>Video</th><th>Bearbeitungsstand</th><th>Faktenampel</th><th>Darstellung</th></tr></thead><tbody>${sorted.map(row).join('')}</tbody></table></div></section>`;
}
function pendingSection(v) {
  const pending = pendingClaims(v);
  const item = c => {
    const attribution = FactIndex.classify(c) === 'zuordnung_offen';
    return `<li><a href="#/video/${esc(v.id)}/aussage/${esc(c.id)}">${esc(c.description)}</a><p class="small">${esc(attribution ? 'Zurechnung zum Video ungeklärt' : c.status === 'Offen' ? 'Noch nicht geprüft' : c.status)} · ${esc(c.id)}</p>${attribution ? '<p>Originalstelle im Zusammenhang prüfen: Übernimmt das Video die fremde Aussage, gibt es sie nur wieder oder widerspricht es?</p>' : ''}${c.openQuestions?.length ? `<ul>${c.openQuestions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : `<p>${esc(c.reason)}</p>`}</li>`;
  };
  return `<section class="section" id="pruefaufgaben" aria-labelledby="h-pruefaufgaben"><h2 id="h-pruefaufgaben">Umfang und nächste Prüfschritte</h2><p>${esc(v.data.scope.coverageNote)}</p>${ampelTasks(v)}${pending.length ? `<details><summary>${pending.length} offene Prüfaufgaben (Sachprüfung oder Zurechnung)</summary><ol>${pending.map(item).join('')}</ol></details>` : '<p>Keine offenen erfassten Aussagen. Das bestätigt keine Vollerfassung sämtlicher Aussagen oder eine vollständige Hör- und Sichtprüfung.</p>'}<p class="small">„Nicht überprüfbar“ ist eine abgeschlossene Einordnung ohne Wahr/Falsch-Urteil. „Nicht ausreichend belegbar“ ist ein Rechercheergebnis. Beide werden hier nicht als unbearbeitete Aussagen gezählt. Eine ungeklärte Zurechnung bleibt unabhängig vom Faktenurteil eine Prüfaufgabe. Konkrete Grenzen und weitere Fragen stehen bei den Einzelprüfungen.</p></section>`;
}

/* Übersicht der Darstellungshinweise eines Videos: Anzahl je Merkmal, getrennt von der Faktenstatistik.
   interactive: Merkmale als Filterknöpfe (Detailseite); sonst reine Anzeige (Startseitenkarte). */
function rhetSummary(v, interactive) {
  const st = FactRhetoric.reviewState(v.rhet);
  if (!v.rhet) return `<div class="rhet-sum"><div class="rhet-label">Darstellung · KI-Hinweise</div><p class="small">Noch nicht geprüft</p></div>`;
  const counts = Object.entries(FactRhetoric.featureCounts(v.rhet)).filter(([, n]) => n > 0);
  const chip = ([k, n]) => {
    const f = FactRhetoric.FEATURES[k];
    const inner = `${esc(f.name)} <b>${n}</b>`;
    return interactive
      ? `<li><button type="button" class="badge rhet-badge rhet-chip" data-rhet-filter="${esc(k)}" data-tip="${esc(f.hint)}">${inner}</button></li>`
      : `<li><span class="badge rhet-badge" data-tip="${esc(f.hint)}">${inner}</span></li>`;
  };
  return `<div class="rhet-sum" aria-label="Darstellungshinweise">
    <div class="rhet-label">Darstellung · ${st.annotations} KI-Hinweis${st.annotations === 1 ? '' : 'e'} zu ${st.claims} Aussage${st.claims === 1 ? '' : 'n'}</div>
    ${counts.length ? `<ul class="rhet-chips">${counts.map(chip).join('')}</ul>` : '<p class="small">Keine Hinweise erfasst.</p>'}
    <p class="small">${esc(st.status)}. Wie etwas gesagt wird, getrennt von richtig/falsch; keine Fehlerpunkte.</p>
  </div>`;
}

/* Faktenampel mit Faktenindex (site/faktenindex.js, Anzeige in site/faktenindex-ui.js): nur aus der Faktenbewertung,
   nie aus Darstellungshinweisen. variant: '' (Karte), 'compact' (Listen), 'big' (Methodik-Übersicht). */
function ampelDemo(key) {
  const l = FactIndex.LEVELS[key];
  const title = `${l.name} · ${l.label}`;
  return `<span class="ampel compact ampel-${key}"><span class="ampel-lights" aria-hidden="true"><i></i><i></i><i></i></span><span class="ampel-text"><span class="ampel-title">${esc(title)}</span></span></span>`;
}
function ampelView(v, variant = '') { return fiAmpelView(v, variant); }

/* Methodik, Abschnitt Faktenampel: aktuelle Einstufung aller Videos, Originale zuerst.
   Steht nicht auf der Startseite, damit dort direkt die geprüften Videos folgen. */
function ampelOverview(all) {
  const list = all.filter(v => v.data).sort((a, b) => (a.video?.role === 'reaction') - (b.video?.role === 'reaction') || FactRelations.compareVideoRecency(a, b));
  if (!list.length) return '';
  const item = v => {
    const role = v.video?.role === 'reaction' ? `Reaktion von ${v.video.channel}` : (v.video?.channel || v.meta?.Kanal && stripMd(v.meta.Kanal) || 'Faktencheck');
    return `<li><a class="ampel-row" href="#/video/${esc(v.id)}">${ampelView(v, 'big')}<span class="ampel-row-title"><strong>${esc(v.video?.title || v.title)}</strong><span class="small">${esc(role)}</span></span></a></li>`;
  };
  return `<div id="ampel-uebersicht">
      <h3 id="h-ampel">Alle Videos auf einen Blick</h3>
      <p>So stehen die Ampeln nach dieser Regel gerade. Die Ampeln der Reaktionsvideos stehen zusätzlich auf der Seite des jeweiligen Interviews.</p>
      <ul class="ampel-overview">${list.map(item).join('')}</ul>
    </div>`;
}

async function pageHome() {
  const all = await loadOverview();
  all.sort(FactRelations.compareVideoRecency);
  /* Hauptübersicht: nur Originalinterviews; Reaktionen erscheinen bei ihrem Original. */
  const videos = all.filter(v => v.video?.role === 'original');
  const unclassified = all.filter(v => !v.video);
  const shown = videos.concat(unclassified);
  const allClaims = shown.flatMap(v => v.data?.claims || []);
  const done = allClaims.filter(c => c.status === 'Abgeschlossen').length;
  const sources = shown.reduce((n, v) => n + (v.data?.sources?.length || 0), 0);
  const rhetTotal = shown.reduce((n, v) => n + FactRhetoric.reviewState(v.rhet).annotations, 0);

  const card = v => {
    const claims = v.data?.claims || [];
    const nReact = (state.rel.byOriginal.get(v.id) || []).length;
    const scope = v.data?.scope;
    return `<a class="card" href="#/video/${esc(v.id)}">
      ${thumbImg(v.id, v.video?.videoUrl || scope?.videoUrl, 'card-thumb')}
      ${ampelView(v)}
      ${assessmentProgress(v)}
      <div class="claim-top">${shortBadge(v)}${scope ? `<span class="badge kind">${esc(scope.kind)}</span>` : '<span class="badge kind">Bericht</span>'}
      ${v.meta.Status ? `<span class="small">${esc(v.meta.Status)}</span>` : ''}</div>
      <h3>${esc(v.title)}</h3>
      <ul class="facts">${videoFacts(v)}</ul>
      ${claims.length ? `<div>${distribution(claims)}</div>
        <p class="meta">${claims.length} strukturierte Aussagen · ${claims.filter(c => c.status === 'Abgeschlossen').length} abgeschlossen${scope && scope.totalLegacyPoints ? ` · ${scope.totalLegacyPoints - scope.unmigratedLegacyPoints} von ${scope.totalLegacyPoints} Prüfpunkten des Erststands strukturiert` : ''}</p>`
        : '<p class="meta">Noch keine strukturierten Aussagen; Berichte als Text verfügbar.</p>'}
      ${rhetSummary(v, false)}
      ${v.video?.role === 'original' ? `<p class="meta${nReact ? ' rel-hint' : ''}">${nReact ? `${nReact} zugeordnete Reaktion${nReact === 1 ? '' : 'en'} und weitere Faktenchecks` : 'Noch keine Reaktionen zugeordnet'}</p>` : ''}
      <span class="more">Zum Faktencheck →</span>
    </a>`;
  };
  const cards = videos.map(card).join('');
  const otherCards = unclassified.map(card).join('');

  setPage(`
  <section class="hero">
    <div class="wrap">
      <p class="eyebrow">Offenes Lernprojekt · Quellen statt Schlagworte</p>
      <h1>Ben ungeskriptet: Was stimmt – und was hält einer Überprüfung nicht stand?</h1>
      <p class="lead">Bei „ungeskriptet by Ben“ kommen Menschen mit sehr unterschiedlichen, teils kontroversen Ansichten zu Wort. Manche Aussagen sind gut belegt, andere falsch, irreführend oder noch ungeklärt. Auch Aussagen und Nachfragen des Moderators können Gegenstand unserer Prüfung sein. Wir nehmen nach und nach Interviews unter die Lupe – mit Zeitmarken, Quellen und einer fairen Trennung zwischen Tatsachen, Meinungen und offenen Fragen.</p>
      <p class="small">Dieses unabhängige Projekt ist weder eine offizielle Prüfung im Auftrag von Ben Berndt noch eine Zusammenarbeit mit dem Kanal.</p>
      <ul class="hero-facts">
        <li>${videos.length} ${videos.length === 1 ? 'Originalinterview' : 'Originalinterviews'}</li>
        <li>${allClaims.length} strukturierte Aussagen</li>
        <li>${done} abgeschlossen</li>
        <li>${sources} verlinkte Quellen</li>
        ${rhetTotal ? `<li>${rhetTotal} Darstellungshinweise (KI)</li>` : ''}
      </ul>
    </div>
  </section>
  <div class="wrap">
    <section class="section" aria-labelledby="h-hintergrund">
      <div class="section-head"><h2 id="h-hintergrund">Warum wir „ungeskriptet“ prüfen</h2></div>
      <p>Die Frage nach der Verantwortung für Tatsachenbehauptungen in Interviews wurde 2026 öffentlich diskutiert: Nach einem Interview mit Björn Höcke wies die Landesanstalt für Medien NRW in einem Hinweisschreiben darauf hin, dass eine nachweislich falsche Aussage über eine Losung der SA im Interview nicht eingeordnet worden war. Die Behörde ordnet „ungeskriptet by Ben“ als journalistisch-redaktionelles Angebot ein und verweist auf die journalistischen Sorgfaltspflichten.</p>
      <p>Am 24. September 2026 teilte die Medienanstalt mit, dass sie ihre Prüfung dieses Falls abgeschlossen habe und derzeit keine weiteren Aufsichtsmaßnahmen ergreife. Berndts Produktionsfirma ging nach Medienberichten Ende Oktober gerichtlich gegen die behördliche Bewertung und die Aufforderung vor, auch weitere Folgen auf journalistische Sorgfalt zu prüfen. Der Streit betrifft also die Sorgfaltspflichten und ihre Anwendung – nicht eine pauschale Feststellung, sämtliche Videos enthielten verfassungswidrige Aussagen.</p>
      <p>Wir möchten einen konstruktiven Beitrag leisten: Statt pauschaler Vorwürfe prüfen wir Schritt für Schritt nachprüfbare Aussagen aus den Interviews. Dabei kann sich herausstellen, dass ein Gast oder Ben richtigliegt, dass eine Aussage falsch ist oder dass Belege fehlen. Auch externe Reaktionen und Faktenchecks sollen mit den jeweiligen Interviews verknüpft und an denselben Maßstäben gemessen werden. Unsere Prüfungen ersetzen keine rechtliche oder behördliche Kontrolle.</p>
      <p class="small">Zum Hintergrund: <a href="https://www.medienanstalt-nrw.de/presse/pressemitteilungen/pressemitteilungen-2026/2026/september/landesanstalt-fuer-medien-nrw-schliesst-pruefung-im-fall-ungeskriptet-by-ben-ab.html" target="_blank" rel="noopener noreferrer">Mitteilung der Landesanstalt für Medien NRW vom 24.09.2026</a> · <a href="https://www.tagesschau.de/inland/regional/nordrheinwestfalen/wdr-hoecke-interview-podcaster-verklagt-die-nrw-medienaufsicht-wegen-pruefung-100.html" target="_blank" rel="noopener noreferrer">WDR-Bericht vom 29.10.2026 zur Klage</a></p>
    </section>
    <section class="section" aria-labelledby="h-videos">
      <div class="section-head"><h2 id="h-videos">Geprüfte Originalinterviews</h2><p>Zuletzt veröffentlichte oder geprüfte Interviews zuerst. Reaktionen und Faktenchecks anderer Kanäle stehen jeweils auf der Seite des Interviews, auf das sie sich beziehen. Was Faktenindex, Ampel und Prüfabdeckung auf jeder Karte bedeuten, erklärt die <a href="#/methodik#faktenindex">Methodik</a>.</p></div>
      ${cards ? thumbPrompt() : ''}
      <div class="cards">${cards || '<p class="muted">Noch keine Faktenchecks veröffentlicht.</p>'}</div>
    </section>
    ${progressOverview(all)}
    ${otherCards ? `<section class="section" aria-labelledby="h-other">
      <div class="section-head"><h2 id="h-other">Noch nicht eingeordnet</h2><p>Für diese Analysen ist noch nicht belegt, ob es sich um ein Originalinterview oder eine Reaktion handelt.</p></div>
      <div class="cards">${otherCards}</div>
    </section>` : ''}
    <section class="section" aria-labelledby="h-team">
      <div class="section-head"><h2 id="h-team">Menschen hinter dem Projekt</h2></div>
      <div class="roles">
        <a class="role person-link" href="#/jens">
          <span class="tag">Initiator und Projektverantwortlicher</span>
          <h3>Jens der Christ</h3>
          <p>Christ, politisch interessiert und Entwickler von Politik4M3. Er hat dieses unabhängige Faktencheck-Projekt ins Leben gerufen.</p>
          <span class="person-more">Mehr über Jens der Christ →</span>
        </a>
      </div>
      <p class="small" style="margin-top:16px">Für Recherche und technische Umsetzung werden auch KI-Werkzeuge eingesetzt. Wie Aussagen überprüft werden, steht in der <a href="#/methodik">Methodik</a>.</p>
    </section>
  </div>`, 'start');
  document.title = 'Politik4M3 Faktencheck Ungeskriptet';
}

/* ---------- Zweite Ebene: Rhetorik und Darstellung (siehe docs/RHETORIK.md) ---------- */
/* Rhetorik-Hinweise stehen getrennt neben der Faktenbewertung, ändern sie nie und zählen nicht als Fehler. */
const RHET_KEY = 'p4m3.rhetorikHinweise';
function rhetShown() {
  try { return localStorage.getItem(RHET_KEY) !== 'aus'; } catch (e) { return true; }
}
function setRhetShown(on) {
  try { localStorage.setItem(RHET_KEY, on ? 'an' : 'aus'); } catch (e) { /* nur Anzeigevorliebe */ }
  document.documentElement.classList.toggle('hide-rhet', !on);
}
function rhetBadge(a) {
  const f = FactRhetoric.FEATURES[a.feature];
  return `<span class="badge rhet-badge" data-tip="${esc(f?.hint || '')}">${esc(f?.name || a.feature)}${a.assessment !== 'Erkennbar' ? ' · ' + esc(a.assessment.toLowerCase()) : ''}</span>`;
}
function rhetSpeaker(a, d) {
  const sp = (d?.speakers || []).find(s => s.id === a.speaker?.id);
  const name = sp ? (sp.name || 'Unbenannte Stimme ' + sp.id) : null;
  if (a.speaker?.attribution === 'Bestätigt' && name) return esc(name);
  if (a.speaker?.attribution === 'Plausibel' && name) return 'vermutlich ' + esc(name);
  return 'Sprecher ungeklärt';
}
function rhetBlock(list, v) {
  if (!list || !list.length) return '';
  const url = v.data?.scope?.videoUrl || v.video?.videoUrl;
  const items = list.map(a => {
    const t = `${hms(a.startSeconds)}–${hms(a.endSeconds)}`;
    const time = videoTimeUrl(url, a.startSeconds) ? extLink(videoTimeUrl(url, a.startSeconds), `<span class="time">${t}</span>`) : `<span class="time">${t}</span>`;
    return `<li class="rhet-item">
      <div class="rhet-top">${rhetBadge(a)}<span class="small">${time} · ${rhetSpeaker(a, v.data)}</span></div>
      <p class="rhet-obs">${esc(a.observation)}</p>
      <details class="rhet-more"><summary>Begründung, Kontext und Unsicherheit</summary>
        <dl class="kv">
          <dt>Begründung</dt><dd>${esc(a.reason)}</dd>
          <dt>Kontext</dt><dd>${esc(a.context)}</dd>
          ${a.missingInformation ? `<dt>Fehlende Information</dt><dd>${esc(a.missingInformation.what)}${a.missingInformation.source ? ' · ' + extLink(a.missingInformation.source, 'Quelle') : ''}${a.missingInformation.reasoning ? ' · ' + esc(a.missingInformation.reasoning) : ''}</dd>` : ''}
          <dt>Unsicherheit</dt><dd>${esc(a.uncertainty)}</dd>
          <dt>Zuverlässigkeit</dt><dd>${esc(a.reliability)}</dd>
          <dt>Sprecherzuordnung</dt><dd>${esc(a.speaker?.basis)}</dd>
          <dt>Grundlage</dt><dd>${esc(a.basis)}</dd>
          <dt>Prüfstand</dt><dd>${esc(a.status)} · ${(a.history || []).map(h => `${esc(deDate(h.date))} ${esc(h.by)}: ${esc(h.change)}`).join(' · ')}</dd>
        </dl>
      </details>
    </li>`;
  }).join('');
  return `<section class="rhet" aria-label="Darstellung: Rhetorik-Hinweise">
    <div class="rhet-label">Darstellung · KI-Hinweis, getrennt von der Faktenbewertung</div>
    <ul class="rhet-list">${items}</ul>
  </section>`;
}
function rhetPanel(v) {
  const r = v.rhet;
  const st = FactRhetoric.reviewState(r);
  if (!r) {
    return `<div class="panel rhet-panel"><h3>Darstellung (zweite Ebene)</h3>
      <p><strong>Noch nicht geprüft.</strong> Für dieses Video gibt es noch keine Rhetorik-Einordnung. Das heißt nicht, dass es rhetorisch unauffällig ist.</p></div>`;
  }
  const counts = FactRhetoric.featureCounts(r);
  const rows = Object.entries(counts).filter(([, n]) => n > 0)
    .map(([k, n]) => `<li>${esc(FactRhetoric.FEATURES[k].name)} <b>${n}</b></li>`).join('');
  return `<div class="panel rhet-panel"><h3>Darstellung (zweite Ebene)</h3>
    <p><strong>${esc(st.status)}</strong> · Stand ${esc(deDate(r.review.checkedOn))} · ${esc(r.review.by)}</p>
    <p>${esc(r.review.coverage)}</p>
    ${rows ? `<ul class="rhet-counts">${rows}</ul>` : ''}
    <p class="small">Hinweise darauf, <em>wie</em> etwas gesagt wird: abwertend, ironisch, pauschal, emotionalisierend, einseitig. Sie sind KI-Einschätzungen, ändern keine Faktenbewertung, zählen nicht als Fehler und ergeben keine Note für Personen.</p>
    <details class="rhet-more"><summary>Grundlage und Grenzen</summary>
      <p class="small">${esc(r.review.basis)}</p>
      <ul class="questions">${(r.review.limits || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    </details></div>`;
}

/* ---------- Gegendarstellungen aus anderen geprüften Videos (site/gegendarstellung.js) ---------- */
/* Lädt die Videos, deren belegte Aussagen einer kritischen Aussage dieses Videos widersprechen, und liefert
   eine Funktion Aussage -> Gegendarstellungen (beste zuerst). Ändert keine Bewertung. */
async function counterContext(v) {
  if (!state.counter || !v?.data) return () => [];
  const ids = FactCounter.neededVideos(state.counter, v.data.claims.filter(FactCounter.isCritical).map(c => c.id));
  await Promise.all(ids.map(id => loadVideo(id).catch(() => null)));
  const lookup = claimId => {
    const ov = state.videos.get(FactCounter.videoOf(claimId));
    const claim = (ov?.data?.claims || []).find(c => c.id === claimId);
    if (!claim) return null;
    return { claim, ampel: FactIndex.rate(ov.data || null, ov.video || null).key };
  };
  return c => FactCounter.forClaim(c, state.counter, lookup);
}

/* Hinweis „Hier wird es anders und belegt erklärt“: die beste Gegenaussage mit Zeitmarke, weitere aufklappbar.
   compact: kurze Form neben dem laufenden Video. */
function counterBlock(list, compact) {
  if (!list || !list.length) return '';
  const item = (x, main) => {
    const ov = state.videos.get(x.videoId);
    const sec = FactCounter.startSeconds(x);
    const yt = sec != null ? videoTimeUrl(ov?.data?.scope?.videoUrl || ov?.video?.videoUrl, sec) : null;
    const href = `#/video/${esc(x.videoId)}/aussage/${esc(x.claimId)}`;
    const how = x.via === 'reaktion' ? 'Reaktion auf diese Aussage' : 'über die Wissensdatenbank verknüpft';
    return `<div class="counter-item${main ? ' counter-main' : ''}">
      <div class="claim-top">${verdictBadge(x.claim.verdict, x.claim.status, x.claim.reason)}<a href="${href}"><strong>${esc(videoName(x.videoId))}</strong></a></div>
      ${ov ? `<div class="occ-ampel">${ampelView(ov, 'compact')}</div>` : ''}
      <p class="counter-desc">${esc(x.claim.description)}</p>
      ${main && !compact ? `<p class="small">${esc(x.claim.reason)}</p>` : ''}
      <p class="small occ-links">${yt ? extLink(yt, `ab ${hms(sec)} bei YouTube`) + ' · ' : ''}<a href="${href}">Geprüfte Aussage ${esc(shortClaim(x.claimId, x.videoId))}</a> · <span class="muted">${esc(how)}</span></p>
    </div>`;
  };
  const [best, ...rest] = list;
  return `<aside class="counter${compact ? ' counter-compact' : ''}" aria-label="Gegendarstellung in einem anderen Video">
    <div class="counter-head"><span class="badge counter-badge">Gegendarstellung</span>
      <span class="small">Ein anderes geprüftes Video sagt hierzu etwas anderes – und das ist belegt.</span></div>
    ${item(best, true)}
    ${rest.length ? `<details class="counter-more"><summary>${rest.length} weitere ${rest.length === 1 ? 'Gegendarstellung' : 'Gegendarstellungen'}</summary>${rest.map(x => item(x, false)).join('')}</details>` : ''}
    ${compact ? '' : '<p class="small muted">Hinweis aus verknüpften Prüfungen; die Bewertung dieser Aussage bleibt davon unberührt. <a href="#/methodik#gegendarstellung">Wie das ausgewählt wird</a></p>'}
  </aside>`;
}

function claimCard(c, v, chapterTitles, linkedVideos, rhetList, counters) {
  const d = v.data;
  const speakers = Object.fromEntries((d.speakers || []).map(s => [s.id, s]));
  const sources = Object.fromEntries((d.sources || []).map(s => [s.id, s]));
  const shortId = c.id.replace(v.id + '-', '');
  const color = c.verdict ? `var(--v-${VKEY[c.verdict]})` : isUnverifiable(c) ? 'var(--s-nichtpruefbar)' : (c.status === 'In Bearbeitung' ? 'var(--s-bearbeitung)' : 'var(--s-offen)');
  const spk = id => (id && speakers[id] ? (speakers[id].name || 'Unbenannte Stimme ' + id) : id);

  const chapter = chapterTitles[c.chapter];
  const xlinks = (state.rel?.byClaim.get(c.id) || []).map(({ relation: r, link: l }) => {
    const cmp = linkedVideos ? linkView(r, l, linkedVideos).cmp : { state: 'kein_vergleich' };
    const otherVideo = c.id === l.originalClaimId ? r.reactionVideoId : r.originalVideoId;
    const otherClaim = c.id === l.originalClaimId ? l.reactionClaimId : l.originalClaimId;
    const target = otherClaim ? `#/video/${otherVideo}/aussage/${otherClaim}` : `#/video/${otherVideo}`;
    return { cmp, html: `<li>${stateBadge(cmp.state)} <a href="${esc(target)}">${esc(videoName(otherVideo))}${otherClaim ? ' · ' + esc(shortClaim(otherClaim, otherVideo)) : ''}</a> – ${esc(FactRelations.LINK_TYPES[l.type])}</li>` };
  });
  const hasConflict = xlinks.some(x => x.cmp.state === 'konflikt');

  /* Inhalt der aufklappbaren Details erst beim Öffnen erzeugen (fillClaimBody): Lange Videos haben Hunderte Aussagen
     mit je vielen Fundstellen und Quellen; zugeklappt würden sie nur Speicher und Aufbauzeit kosten. */
  state.claimBodies.set(c.id, () => {
    const occ = (c.occurrences || []).map(o => {
      let who;
      if (o.attributionStatus === 'Bestätigt') who = `<strong>${esc(spk(o.speakerId))}</strong> <span class="badge plain">Zuordnung bestätigt</span>`;
      else if (o.attributionStatus === 'Plausibel') who = `vermutlich <strong>${esc(spk(o.candidateSpeakerId))}</strong> <span class="badge plain">Zuordnung plausibel, nicht bestätigt</span>`;
      else who = `<span class="badge plain">Sprecher ungeklärt</span>`;
      const url = videoTimeUrl(d.scope.videoUrl, o.startSeconds);
      const hist = (o.timeHistory || []).map(h => `<li>${hms(h.startSeconds)}–${hms(h.endSeconds)} (${esc(h.precision)}): ${esc(h.basis)}</li>`).join('');
      return `<div class="occ">
        <div class="occ-top">${url ? extLink(url, `<span class="time">${hms(o.startSeconds)}–${hms(o.endSeconds)}</span>`) : `<span class="time">${hms(o.startSeconds)}–${hms(o.endSeconds)}</span>`}
          <span class="badge plain">Zeit ${esc(o.precision)}</span>${who}<span class="badge plain">${esc(o.role)} (${esc(o.roleStatus)})</span></div>
        <dl class="kv">
          ${o.note ? `<dt>Hinweis</dt><dd>${esc(o.note)}</dd>` : ''}
          <dt>Sprecherzuordnung</dt><dd>${esc(o.attributionBasis)}</dd>
          <dt>Aussagebezug</dt><dd>${esc(o.roleBasis)}</dd>
          <dt>Zeitgrundlage</dt><dd>${esc(o.timeBasis)}</dd>
          ${o.legacySpeaker ? `<dt>Frühere Angabe</dt><dd>${esc(o.legacySpeaker)}</dd>` : ''}
          ${hist ? `<dt>Frühere Fundstellen</dt><dd><ul class="questions">${hist}</ul></dd>` : ''}
        </dl></div>`;
    }).join('');

    const srcs = (c.sourceRefs || []).map(r => {
      const s = sources[r.sourceId];
      if (!s) return `<li><span class="src-title">${esc(r.sourceId)}</span><div class="src-note">${esc(r.note)}</div></li>`;
      return `<li><div class="src-title">${extLink(s.url, esc(s.title))}</div>
        <div class="src-meta">${esc(s.details)} · abgerufen ${esc(deDate(s.accessedOn))}</div>
        <div class="src-meta">Zugriff: ${esc(s.accessBasis)}</div>
        ${r.note ? `<div class="src-note">Bezug: ${esc(r.note)}</div>` : ''}</li>`;
    }).join('');

    const rel = (c.relations || []).map(r => `<li>${esc(r.type)} <a href="#/video/${esc(v.id)}/aussage/${esc(r.claimId)}">${esc(r.claimId.replace(v.id + '-', ''))}</a>: ${esc(r.note)}</li>`).join('');
    const q = (c.openQuestions || []).map(x => `<li>${esc(x)}</li>`).join('');
    const research = researchBlock(c);
    return `      <div class="claim-body">
        <div><h4>Grundlage der Bewertung</h4><p class="small" style="color:var(--text-2)">${esc(c.assessmentBasis)}</p></div>
        <div><h4>Fundstellen im Video (${(c.occurrences || []).length})</h4>${occ}</div>
        <div><h4>Quellen</h4>${srcs ? `<ul class="sources">${srcs}</ul>` : '<p class="small">Dieser Aussage sind keine Sachquellen zugeordnet.</p>'}</div>
        ${q ? `<div><h4>${isUnverifiable(c) ? 'Was für eine Prüfung fehlt' : 'Offene Fragen'}</h4><ul class="questions">${q}</ul></div>` : ''}
        ${fiClaimBlock(c, v)}
        ${research}
        ${rel ? `<div><h4>Beziehungen</h4><ul class="questions">${rel}</ul></div>` : ''}
        ${xlinks.length ? `<div><h4>Verknüpfte Aussagen in anderen Videos</h4><ul class="questions">${xlinks.map(x => x.html).join('')}</ul></div>` : ''}
        <div><h4>Herkunft</h4><dl class="kv">
          <dt>Erfassung</dt><dd>${esc(c.migration?.changeType)}${c.legacyId ? ' · früherer Prüfpunkt ' + esc(c.legacyId) : ''}</dd>
          <dt>Zuordnung</dt><dd>${esc(c.migration?.mapping)}</dd>
          <dt>Bewertungsänderung</dt><dd>${esc(c.migration?.assessmentChange)}</dd>
        </dl></div>
      </div>`;
  });

  return `<article class="claim" id="${esc(c.id)}">
    <div class="claim-head">
      <span class="claim-stripe" style="background:${color}" aria-hidden="true"></span>
      <div class="claim-main">
        <div class="claim-top">${verdictBadge(c.verdict, c.status, c.reason)}
          <span class="badge kind">${esc(c.kind)}</span>
          <span class="badge kind">Kapitel ${esc(c.chapter)}${chapter ? ' · ' + esc(chapter) : ''}</span>
          ${fiClaimBadge(c)}
          <a class="claim-id" href="#/video/${esc(v.id)}/aussage/${esc(c.id)}" data-tip="Direktlink zu dieser Aussage">${esc(shortId)}</a>
          ${hasConflict ? '<span class="badge rel-state rel-conflict">⚠ Prüfkonflikt mit verknüpfter Aussage</span>' : ''}
          ${[...new Set((rhetList || []).map(a => a.feature))].map(k => `<span class="badge rhet-badge rhet-flag" data-tip="Darstellungshinweis (KI), getrennt von der Faktenbewertung">Darstellung: ${esc(FactRhetoric.FEATURES[k]?.name || k)}</span>`).join('')}</div>
        <div class="claim-desc-label">Prüfgegenstand – unsere Beschreibung, kein Zitat</div>
        <p class="claim-desc">${esc(c.description)}</p>
        <p class="claim-reason">${esc(c.reason)}</p>
        ${fiAttributionNotice(c)}
        ${rhetBlock(rhetList, v)}
        ${counterBlock(counters, false)}
      </div>
    </div>
    <details data-claim-body="pending">
      <summary>Fundstellen, Quellen und Prüfgrundlage</summary>
    </details>
  </article>`;
}

/* Details einer Aussagekarte beim ersten Öffnen füllen. Gibt den Inhalt als HTML zurück (auch für die Textsuche). */
function claimBodyHtml(id) {
  const make = state.claimBodies.get(id);
  return make ? make() : '';
}
function fillClaimBody(details) {
  if (!details || details.dataset.claimBody !== 'pending') return;
  details.dataset.claimBody = 'done';
  details.insertAdjacentHTML('beforeend', claimBodyHtml(details.closest('.claim')?.id));
}
/* Text der zugeklappten Details für die Suche, ohne sie ins Dokument einzufügen. */
function claimBodyText(id) {
  const t = document.createElement('template');
  t.innerHTML = claimBodyHtml(id);
  return t.content.textContent;
}

/* Recherchedokumentation (optional, docs/AGENTEN_RECHERCHE.md): tatsächlich durchgeführte Durchgänge,
   fehlende Informationen, Quellenwidersprüche und Sicherheit der Einordnung. Keine eigene Bewertungskategorie. */
function researchBlock(c) {
  const r = c.research;
  if (!r) return '';
  const rounds = (r.rounds || []).map((x, i) => `<li>Durchgang ${i + 1} am ${esc(deDate(x.date))} (${esc(x.agent)}): ${esc(x.strategy)}
    <div class="src-meta">Geprüfte Quellen: ${x.sourceIds?.length ? esc(x.sourceIds.join(', ')) : 'keine geeignete Quelle gefunden'} · Ergebnis: ${esc(x.result)}</div></li>`).join('');
  return `<div class="research"><h4>Recherchedokumentation</h4><dl class="kv">
    ${r.gap ? `<dt>Warum offen</dt><dd>${esc(r.gap)}${r.gap === 'Recherche ohne ausreichendes Ergebnis' ? ' – das heißt nicht, dass es keine Belege gibt.' : ''}</dd>` : ''}
    <dt>Sicherheit der Einordnung</dt><dd>${esc(r.confidence)}</dd>
    ${r.missingInformation ? `<dt>Was fehlt</dt><dd>${esc(r.missingInformation)}</dd>` : ''}
    ${r.conflicts ? `<dt>Widersprüchliche Quellen</dt><dd>${esc(r.conflicts)}</dd>` : ''}
  </dl>${rounds ? `<ul class="questions">${rounds}</ul>` : ''}</div>`;
}

function chapterTitlesFor(v) {
  const titles = {};
  for (const f of v.files) {
    const m = /^kapitel\/(\d+)_/.exec(f);
    if (m) titles[parseInt(m[1], 10)] = null;
  }
  return titles;
}

async function fillChapterTitles(v, titles) {
  const files = v.files.filter(f => /^kapitel\/\d+_.*\.md$/.test(f));
  await Promise.all(files.map(async f => {
    const t = await getText(v.id + '/' + f).catch(() => '');
    const h = /^#\s+(?:\d+\s+)?(.+)$/m.exec(t);
    titles[parseInt(/^kapitel\/(\d+)_/.exec(f)[1], 10)] = h ? h[1].trim() : null;
  }));
}

/* Brotkrumen: nur die Videotitel (aus video.json, ohne Zusätze wie „unabhängiger Faktencheck“); bei Reaktionen steht das geprüfte Original dazwischen. */
function videoCrumbs(v) {
  const origs = v.video?.role === 'reaction'
    ? (state.rel.byReaction.get(v.id) || []).map(r => `<a href="#/video/${esc(r.originalVideoId)}">${esc(videoName(r.originalVideoId))}</a>`)
    : [];
  return `<nav class="crumbs" aria-label="Brotkrumen"><a href="#/">Faktenchecks</a> / ${origs.length ? origs.join(' · ') + ' / ' : ''}<span aria-current="page">${esc(v.video?.title || v.title || v.id)}</span></nav>`;
}

/* Reiter „Reaktionen“ mit Zählerblase; vorhandene Reaktionen hervorgehoben, damit man sie bemerkt. */
function relTabLabel(n) {
  return `Reaktionen <span class="tab-count${n ? ' has' : ''}">${n}</span>`;
}

function videoHeader(v, tab) {
  const scope = v.data?.scope;
  const youtubeUrl = scope?.videoUrl || v.video?.videoUrl;
  const playerPath = v.data && FactSync.youtubeId(youtubeUrl) ? `#/video/${esc(v.id)}/video` : null;
  const playPath = playerPath && tab !== 'video' ? playerPath + '/start' : null;
  const preview = playPath ? thumbImg(v.id, youtubeUrl, 'video-preview-img') : '';
  const playbackTip = 'Startet den YouTube-Player (youtube-nocookie.com) direkt neben dem Faktencheck. Dabei werden Daten an YouTube übertragen.';
  const tabs = [
    v.data ? ['aussagen', `#/video/${v.id}`, 'Aussagen'] : null,
    playerPath ? ['video', playerPath, 'Video mit Faktencheck'] : null,
    ['berichte', `#/video/${v.id}/bericht/README.md`, 'Berichte'],
    v.video?.role === 'original' ? ['reaktionen', `#/video/${v.id}/reaktionen`, relTabLabel((state.rel.byOriginal.get(v.id) || []).length)] : null,
    v.video?.role === 'reaction' ? ['reaktionen', `#/video/${v.id}/reaktionen`, 'Bezug zum Original'] : null,
  ].filter(Boolean);
  return `${videoCrumbs(v)}
  <header class="video-head">
    <h1>${esc(v.title)}</h1>
    ${roleLine(v)}
    ${typeof videoTopicLine === 'function' ? videoTopicLine(v.id) : ''}
    ${fiHeader(v)}
    ${assessmentProgress(v)}
    <ul class="facts">${videoFacts(v, true)}</ul>
    ${preview ? `<a class="video-preview" href="${playPath}" aria-label="Video mit Faktencheck hier abspielen" data-tip="${playbackTip}">${preview}<span class="video-preview-play" aria-hidden="true">▶</span></a>` : ''}
    <div class="btn-row">
      ${playPath ? `<a class="btn" href="${playPath}" data-tip="${playbackTip}">▶ Video mit Faktencheck hier abspielen</a>` : ''}
      ${youtubeUrl ? extLink(youtubeUrl, `<span class="btn">${v.video?.playbackUrl ? 'Musikvideo' : v.video?.role === 'reaction' ? 'Video' : 'Originalvideo'} auf YouTube</span>`) : ''}
      <a class="btn ghost" href="${esc(blobUrl('faktenchecks/' + v.id))}" rel="noopener noreferrer" target="_blank">Daten auf GitHub</a>
      <button type="button" class="btn ghost" data-share-video="${esc(v.id)}" data-tip="Kopiert einen Link mit Titel und Kurzbeschreibung für Messenger und soziale Netzwerke">Link teilen</button>
    </div>
    <p class="small share-status" role="status" aria-live="polite"></p>
    ${playPath ? '<p class="small btn-note">„Hier abspielen“ lädt den YouTube-Player im erweiterten Datenschutzmodus; dabei werden Daten wie deine IP-Adresse an YouTube (Google) übertragen.</p>' : ''}
  </header>
  <nav class="tabs" aria-label="Ansicht">${tabs.map(t => `<a href="${esc(t[1])}"${t[0] === tab ? ' aria-current="page"' : ''}>${t[2]}</a>`).join('')}</nav>`;
}

async function pageVideo(id, focusClaim) {
  const v = await loadVideo(id);
  if (!v.data) { location.replace(`#/video/${id}/bericht/README.md`); return; }
  state.claimBodies.clear();
  const d = v.data, s = v.stats, scope = d.scope;
  const titles = chapterTitlesFor(v);
  await fillChapterTitles(v, titles);
  const chapters = [...new Set(d.claims.map(c => c.chapter))].sort((a, b) => a - b);

  const nUnver = d.claims.filter(isUnverifiable).length;
  const nWork = d.claims.filter(c => c.status === 'In Bearbeitung' && !isUnverifiable(c)).length;
  const nOpen = d.claims.filter(c => c.status === 'Offen' && !isUnverifiable(c)).length;
  const statBlock = s ? `
    <dl class="stats">
      <div class="stat"><dt>Eigenständige Aussagen</dt><dd>${num(s.uniqueStatements)}</dd></div>
      <div class="stat"><dt>Bewertet oder Meinung</dt><dd>${num(s.statusCounts?.Abgeschlossen ?? 0)}</dd></div>
      ${nUnver ? `<div class="stat"><dt>Nicht überprüfbar</dt><dd>${num(nUnver)}</dd></div>` : ''}
      ${nWork ? `<div class="stat"><dt>In Bearbeitung</dt><dd>${num(nWork)}</dd></div>` : ''}
      ${nOpen ? `<div class="stat stat-todo"><dt>Noch nicht geprüft</dt><dd>${num(nOpen)}</dd></div>` : ''}
      <div class="stat"><dt>Quellen</dt><dd>${num(d.sources.length)}</dd></div>
    </dl>` : '';

  const catRows = s?.categories ? s.categories.map(cat =>
    `<li><i class="fill-${VKEY[cat.category]}" aria-hidden="true"></i>${esc(cat.category)} <b>${cat.completedCount}</b>${cat.completedFactPercent != null ? ` <span class="muted">(${pct(cat.completedFactPercent)})</span>` : ''}</li>`).join('') : '';

  const linkedVideos = await loadLinked([...(state.rel.byOriginal.get(v.id) || []), ...(state.rel.byReaction.get(v.id) || [])]);
  const rhetByClaim = FactRhetoric.byClaim(v.rhet);
  const counterOf = await counterContext(v);
  const speakers = (d.speakers || []).map(sp => `<li><strong>${esc(sp.name || 'Unbenannte Stimme')}</strong> (${esc(sp.id)}, ${esc(sp.videoRole)})<br><span class="small">${esc(sp.identityBasis)}</span></li>`).join('');

  setPage(`<div class="wrap">
    ${videoHeader(v, 'aussagen')}
    ${scope.kind === 'Teilbestand' && !researchDone(scope) ? `<p class="notice warn"><strong>Teilbestand – keine Bilanz des ganzen Videos.</strong> ${esc(scope.coverageNote)}</p>` : `<p class="notice"><strong>Umfang der Prüfung.</strong> ${esc(scope.coverageNote)}</p>`}
    ${nOpen ? `<p class="notice todo"><strong>${num(nOpen)} ${nOpen === 1 ? 'Aussage ist' : 'Aussagen sind'} noch nicht geprüft.</strong> Sie wären mit öffentlichen Quellen prüfbar, die Recherche steht aber noch aus; sie werden nachgearbeitet. Das ist etwas anderes als „nicht überprüfbar“ oder „nicht ausreichend belegbar“ – <a href="#/methodik#pruefstatus">zur Erklärung</a>.</p>` : ''}
    ${pendingSection(v)}
    <div class="grid-2" style="margin-top:20px">
      <div>
        <section class="section" style="margin-bottom:28px">
          ${statBlock}
          <div style="margin-top:16px">
            <h2>Verteilung aller erfassten Aussagen</h2>
            <p class="small">Hier zählen auch zitierte, hinterfragte und zurückgewiesene Aussagen mit.</p>
            ${distribution(d.claims, 'claims')}
          </div>
          <div style="margin-top:16px">${rhetSummary(v, true)}</div>
        </section>
        <div class="filters" role="search">
          <label class="sr" for="f-q" hidden>Suche</label>
          <input id="f-q" type="search" placeholder="Aussagen durchsuchen …" aria-label="Aussagen durchsuchen">
          <select id="f-v" aria-label="Nach Bewertung filtern">
            <option value="">Alle Bewertungen</option>
            ${VERDICTS.map(x => `<option value="${x.key}">${esc(x.name)}</option>`).join('')}
            ${STATUS.map(x => `<option value="${x.key}">${esc(x.name)}${x.key === 'nichtpruefbar' ? '' : ' (ohne Bewertung)'}</option>`).join('')}
          </select>
          <select id="f-c" aria-label="Nach Kapitel filtern">
            <option value="">Alle Kapitel</option>
            ${chapters.map(n => `<option value="${n}">Kapitel ${n}${titles[n] ? ' · ' + esc(titles[n]) : ''}</option>`).join('')}
          </select>
          ${v.rhet ? `<select id="f-r" aria-label="Nach Rhetorik-Hinweis filtern">
            <option value="">Darstellung: alle</option>
            <option value="*">Mit Rhetorik-Hinweis</option>
            ${Object.entries(FactRhetoric.featureCounts(v.rhet)).filter(([, n]) => n > 0).map(([k]) => `<option value="${k}">${esc(FactRhetoric.FEATURES[k].name)}</option>`).join('')}
          </select>
          <label class="rhet-toggle"><input type="checkbox" id="f-rs"${rhetShown() ? ' checked' : ''}> Rhetorik-Hinweise anzeigen</label>` : ''}
        </div>
        <p class="result-count" id="count" aria-live="polite"></p>
        <div class="claims" id="claims">${d.claims.map(c => claimCard(c, v, titles, linkedVideos, rhetByClaim.get(c.id), counterOf(c))).join('')}</div>
      </div>
      <aside class="aside">
        ${catRows ? `<div class="panel"><h3>Abgeschlossene Prüfungen eigener Aussagen</h3>
          <p class="small">Hier zählen eigene Behauptungen, ausdrückliche Zustimmungen und Selbstkorrekturen. Reine Fremdbezüge findest du in der Verteilung aller erfassten Aussagen.</p>
          <ul class="legend" style="flex-direction:column;align-items:flex-start">${catRows}</ul>
          <p class="small" style="margin-top:10px">Die Prozentwerte beziehen sich auf ${num(s.percentageDenominator)} abgeschlossene eigene Tatsachenbehauptungen. Meinungen und Prognosen erscheinen als Anzahl.</p></div>` : ''}
        ${rhetPanel(v)}
        <div class="panel"><h3>Recherchegrundlage</h3><p>${esc(scope.researchNote)}</p></div>
        ${speakers ? `<div class="panel"><h3>Personen im Video</h3><ul>${speakers}</ul><p class="small" style="margin-top:8px">Sprecherzuordnungen werden je Fundstelle als bestätigt, plausibel oder ungeklärt angegeben. Es gibt bewusst keine Glaubwürdigkeitsnoten oder Ranglisten von Personen.</p></div>` : ''}
        <div class="panel"><h3>Prüfung und Diskussion</h3><p>Erstellt von Codex. ChatGPT und Claude prüfen unabhängig; ihre Hinweise, Widersprüche und Codex’ Entscheidungen stehen öffentlich auf GitHub. Nicht jede Aussage ist bereits gegengeprüft.</p>
          <p style="margin:0"><a href="${esc(repoUrl())}/issues?q=${encodeURIComponent(v.id)}" rel="noopener noreferrer" target="_blank">Diskussionen zu diesem Video →</a></p></div>
      </aside>
    </div>
  </div>`, 'start');
  document.title = v.title + ' – Politik4M3 Faktencheck Ungeskriptet';

  const q = document.getElementById('f-q'), fv = document.getElementById('f-v'), fc = document.getElementById('f-c');
  const fr = document.getElementById('f-r'), frs = document.getElementById('f-rs');
  setRhetShown(rhetShown());
  if (frs) frs.addEventListener('change', () => { setRhetShown(frs.checked); if (!frs.checked && fr) fr.value = ''; apply(); });
  const cards = [...document.querySelectorAll('#claims .claim')];
  const byId = Object.fromEntries(d.claims.map(c => [c.id, c]));
  /* Die Suche findet auch Text aus noch nicht geöffneten Details (Quellen, Fundstellen, Prüfgrundlage). */
  const searchText = new Map();
  const textOf = el => {
    if (!searchText.has(el.id)) {
      const body = el.querySelector(':scope > details[data-claim-body="pending"]') ? claimBodyText(el.id) : '';
      searchText.set(el.id, (el.textContent + ' ' + body).toLowerCase());
    }
    return searchText.get(el.id);
  };
  const claimsEl = document.getElementById('claims');
  claimsEl.addEventListener('toggle', e => { if (e.target.open) fillClaimBody(e.target); }, true);
  claimsEl.addEventListener('click', e => {
    const sum = e.target.closest('summary');
    if (sum && sum.parentElement?.dataset.claimBody === 'pending') fillClaimBody(sum.parentElement);
  });
  const apply = () => {
    const term = q.value.trim().toLowerCase();
    let n = 0;
    for (const el of cards) {
      const c = byId[el.id];
      const rl = rhetByClaim.get(c.id) || [];
      const okR = !fr || !fr.value || (fr.value === '*' ? rl.length > 0 : rl.some(a => a.feature === fr.value));
      const ok = (!fv.value || bucketOf(c) === fv.value) && (!fc.value || String(c.chapter) === fc.value) && okR &&
        (!term || textOf(el).includes(term));
      el.hidden = !ok; if (ok) n++;
    }
    document.getElementById('count').textContent = n === cards.length ? `${n} Aussagen` : `${n} von ${cards.length} Aussagen`;
  };
  [q, fv, fc, fr].filter(Boolean).forEach(el => el.addEventListener('input', apply));
  bindVerdictLegend(main(), fv, cards, document.getElementById('count'));
  document.querySelectorAll('[data-rhet-filter]').forEach(b => b.addEventListener('click', () => {
    if (!fr) return;
    fr.value = fr.value === b.dataset.rhetFilter ? '' : b.dataset.rhetFilter;
    fr.dispatchEvent(new Event('input'));
    document.getElementById('count').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }));
  if (fr) fr.addEventListener('input', () => { if (fr.value && frs && !frs.checked) { frs.checked = true; setRhetShown(true); } });
  apply();

  if (focusClaim) {
    const el = document.getElementById(focusClaim);
    if (el) {
      el.classList.add('highlight');
      fillClaimBody(el.querySelector(':scope > details'));
      el.querySelector(':scope > details').open = true;
      requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
    }
  } else {
    window.scrollTo(0, 0);
  }
}

function reportGroups(v) {
  const label = f => ({
    'README.md': 'Überblick', '01_kurz.md': 'Kurzbeschreibung', '02_analyse.md': 'Thematische Analyse',
    '03_faktencheck.md': 'Faktencheck-Übersicht', 'strukturiert/README.md': 'Strukturierte Übersicht',
    'strukturiert/migration.md': 'Herkunftsvergleich'
  }[f]);
  const main = v.files.filter(f => !f.includes('/') ).sort();
  const kapitel = v.files.filter(f => /^kapitel\//.test(f)).sort();
  const struct = v.files.filter(f => /^strukturiert\//.test(f)).sort();
  const name = f => label(f) || f.replace(/^.*\//, '').replace(/\.md$/, '').replace(/^(\d+)_/, '$1 ').replace(/[-_]/g, ' ');
  return [
    ['Berichte', main.sort((a, b) => (a === 'README.md' ? -1 : b === 'README.md' ? 1 : a.localeCompare(b))), name],
    ['Kapitelprüfungen', kapitel, name],
    ['Aus Strukturdaten erzeugt', struct.sort((a, b) => (a === 'strukturiert/README.md' ? -1 : b === 'strukturiert/README.md' ? 1 : a.localeCompare(b))), name]
  ].filter(g => g[1].length);
}

async function pageReport(id, file, anchor = '', hash = location.hash, rjump = null) {
  const v = await loadVideo(id);
  if (!v.files.includes(file)) throw new Error('Bericht nicht gefunden: ' + file);
  const groups = reportGroups(v);
  const kapTitle = async f => {
    const t = await getText(v.id + '/' + f).catch(() => '');
    const h = /^#\s+(.+)$/m.exec(t);
    return h ? h[1] : null;
  };
  const navHtml = (await Promise.all(groups.map(async ([title, files, name]) => {
    const items = await Promise.all(files.map(async f => {
      const label = /^kapitel\//.test(f) ? (await kapTitle(f)) || name(f) : name(f);
      return `<li><a href="${esc(reportHref(v.id, f))}"${f === file ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`;
    }));
    return `<h3>${esc(title)}</h3><ul>${items.join('')}</ul>`;
  }))).join('');

  const src = await getText(v.id + '/' + file);
  if (hash !== location.hash) return false;
  const html = renderMarkdown(src, { videoId: v.id, file, files: v.files });
  setPage(`<div class="wrap">
    ${videoHeader(v, 'berichte')}
    <div class="report-layout">
      <nav class="report-nav" aria-label="Berichte">${navHtml}</nav>
      <div>
        <article class="prose">${html}</article>
        <p class="small" style="margin-top:10px">Quelltext dieser Seite: <a href="${esc(blobUrl('faktenchecks/' + v.id + '/' + file))}" rel="noopener noreferrer" target="_blank">${esc('faktenchecks/' + v.id + '/' + file)}</a></p>
      </div>
    </div>
  </div>`, 'start');
  decorateVerdicts(main());
  const h1 = /^#\s+(.+)$/m.exec(src);
  document.title = (h1 ? stripMd(h1[1]) + ' – ' : '') + 'Politik4M3 Faktencheck Ungeskriptet';
  if (anchor && showReportAnchor(anchor, rjump)) return true;
  window.scrollTo(0, 0);
  return false;
}

/* Reiter „Reaktionen“ (Original) bzw. „Bezug zum Original“ (Reaktion). */
async function pageRelations(id) {
  const v = await loadVideo(id);
  if (!v.video) { location.replace(`#/video/${id}`); return; }
  const html = await relationsSection(v);
  /* Kommt man von einer Ansicht desselben Videos (gleicher Kopf), bleibt die Position, damit der Sprung zum
     Abschnitt von dort aus sichtbar weich nach unten gleitet (revealRelations). */
  const same = main()?.querySelector('[data-share-video]')?.dataset.shareVideo === id;
  setPage(`<div class="wrap">
    ${videoHeader(v, 'reaktionen')}
    ${html}
  </div>`, 'start');
  document.title = (v.video.role === 'original' ? 'Reaktionen: ' : 'Bezug zum Original: ') + v.title + ' – Politik4M3 Faktencheck Ungeskriptet';
  if (!same) window.scrollTo(0, 0);
}

async function pageMethod() {
  const all = await loadOverview();
  setPage(`<div class="wrap">
    <nav class="crumbs" aria-label="Brotkrumen"><a href="#/">Faktenchecks</a> / Methodik</nav>
    <header class="video-head"><h1>So prüfen wir</h1>
      <p class="lead" style="color:var(--text-2);max-width:70ch">Wir bewerten einzelne, überprüfbare Aussagen – nie ein ganzes Video pauschal. Die Faktenampel je Video ist nur eine offengelegte Rechnung aus diesen Einzelbewertungen. Entscheidend sind nachvollziehbare Quellen und die Trennung von Tatsachen, Meinungen und Prognosen. Dafür gibt es zwei getrennte Maßstäbe: die <strong>Faktenbewertung</strong> (stimmt die Aussage?) und die <strong>Darstellung</strong> (wie wird sie gesagt?).</p></header>

    <section class="section" id="bewertung"><h2>Maßstab 1 – Faktenbewertung: sechs feste Bewertungen</h2>
      <ul class="verdict-list">${VERDICTS.map(x => `<li><span class="badge"><i class="fill-${x.key}" aria-hidden="true"></i>${esc(x.name)}</span><p>${esc(x.text)}</p></li>`).join('')}</ul>
      <p class="small">Solange eine Prüfung <strong>offen</strong> oder <strong>in Bearbeitung</strong> ist, gibt es bewusst keine Bewertung. Eine nicht belegte Aussage ist nicht automatisch falsch.</p>
    </section>

    <section class="section prose-plain" id="pruefstatus"><h2>Noch nicht geprüft, nicht überprüfbar oder nicht belegbar?</h2>
      <p><strong>Abgearbeitet: … % der erfassten Aussagen</strong> zeigt den Bearbeitungsstand aller strukturierten Einträge, einschließlich Meinungen und nicht überprüfbarer Angaben. Eingeordnet sind Einträge mit abschließendem Status und ohne noch ungeklärte Zurechnung. Offene und laufende Prüfungen bleiben ausstehend; eine erfasste offene Aussage ist noch nicht abgearbeitet. Ohne erfasste Aussagen wird kein Prozentwert angezeigt. Die Prozentzahl wird abgerundet.</p>
      <p>100 % bedeutet, dass alle bisher erfassten Aussagen eingeordnet sind. Ob sämtliche Aussagen des Videos erfasst wurden, beschreibt der Prüfbericht. Die <strong>Prüfabdeckung</strong> des Faktenindex zählt dagegen nur relevante Tatsachenbehauptungen nach der gemeinsamen Indexregel. Bearbeitungsstand, Faktenurteil und Darstellungshinweise sind voneinander unabhängig; ein abgeschlossener Bearbeitungsstand legt keine Ampelfarbe fest.</p>
      <p>Drei Fälle ohne Wahr/Falsch-Urteil sehen ähnlich aus, bedeuten aber Verschiedenes. Wir halten sie strikt auseinander:</p>
      <ul class="verdict-list">
        <li><span class="badge plain badge-todo"><i class="fill-offen" aria-hidden="true"></i>Noch nicht geprüft</span><p>Die Aussage ließe sich mit öffentlichen Quellen prüfen, wir haben es aber noch nicht getan. Das ist ein offener Arbeitsauftrag, kein Ergebnis – solche Aussagen werden nachgearbeitet.</p></li>
        <li><span class="badge"><i class="fill-nichtpruefbar" aria-hidden="true"></i>Nicht überprüfbar</span><p>Es gibt grundsätzlich keine öffentliche Prüfgrundlage: private Erlebnisse, interne Vorgänge, unbenannte Personen oder eine zu unbestimmte Behauptung. Die Einordnung ist abgeschlossen; der Grund steht dabei.</p></li>
        <li><span class="badge"><i class="fill-unbelegbar" aria-hidden="true"></i>Nicht ausreichend belegbar</span><p>Die Aussage ist prüfbar und wir haben recherchiert, die gelesenen Quellen reichen aber weder für eine Bestätigung noch für eine Widerlegung. Die Quellen sind angegeben.</p></li>
      </ul>
      <p class="small">Fehlt uns nur der Zugang zu einer Quelle oder die Zeit, steht eine Aussage als „Noch nicht geprüft“ – nie als „nicht überprüfbar“. Keiner der drei Fälle bedeutet „falsch“, und keiner zählt in der Faktenampel als Fehler.</p>
      <p class="small"><strong>Ein fehlender Suchtreffer ist kein Gegenbeweis.</strong> Bevor eine prüfbare Aussage als „nicht ausreichend belegbar“ gilt, recherchieren wir mindestens ein zweites Mal gezielt anders: mit anderen Suchbegriffen, über Primärquellen wie amtliche Statistiken, Gesetzestexte und Studien, im zeitlichen Zusammenhang der Aussage und über indirekte, belastbare Wege. Wo vorhanden, steht bei der Aussage eine Recherchedokumentation: welche Quellen geprüft wurden, was fehlt, wo sich Quellen widersprechen und wie sicher die Einordnung ist. Belegte Aussagen sind dabei genauso ein Ergebnis wie widerlegte.</p>
    </section>

    <div id="ampel"></div>${fiMethod(ampelDemo)}
    <section class="section prose-plain" id="ampel-alle">${ampelOverview(all)}</section>

    <section class="section prose-plain" id="gegendarstellung"><h2>Gegendarstellung aus einem anderen Video</h2>
      <p>Ist eine Aussage widerlegt, irreführend, nicht ausreichend belegbar, eine Meinung oder Vermutung oder noch nicht fertig geprüft, und sagt ein anderes geprüftes Video an seiner Stelle etwas anderes, das selbst als <strong>belegt</strong> oder <strong>teilweise belegt</strong> bewertet ist, erscheint diese Gegenaussage als Hinweis mit Zeitmarke: in der Auswertung und neben dem laufenden Video.</p>
      <ul>
        <li><strong>Woher die Zuordnung kommt:</strong> nur aus bereits geprüften Verknüpfungen, nämlich einem Reaktionsvideo, das der Aussage ausdrücklich widerspricht, oder einem Eintrag der Themen-Wissensdatenbank, dem die eine Aussage entspricht und die andere widerspricht. Ähnliche Wörter allein reichen nie.</li>
        <li><strong>Bei mehreren Gegenaussagen</strong> steht die besser bewertete vorn (belegt vor teilweise belegt), danach die aus dem Video mit der besseren Faktenampel. Die übrigen lassen sich aufklappen.</li>
        <li><strong>Belegte und teilweise belegte Aussagen</strong> bekommen keine Gegendarstellung.</li>
        <li>Der Hinweis ändert keine Bewertung und fließt nicht in Statistik oder Faktenampel ein.</li>
      </ul>
    </section>

    <section class="section prose-plain"><h2>Grundsätze</h2>
      <ul>
        <li><strong>Eigene Worte statt Zitate.</strong> Jeder Prüfgegenstand ist unsere Beschreibung. Wir veröffentlichen keine Transkripte, Untertitel, Mitschnitte oder Ausschnitte – nur Zeitmarken mit Link zum Original.</li>
        <li><strong>Quellen direkt zugeordnet.</strong> Jede Quelle steht bei der Aussage, die sie stützt, mit Abrufdatum und Angabe, ob sie tatsächlich gelesen wurde. Primärquellen wie amtliche Statistiken, Gesetzestexte und Originalstudien haben Vorrang.</li>
        <li><strong>Zeitbezug.</strong> Wir trennen den Wissensstand zur Zeit der Aufnahme von späteren Daten.</li>
        <li><strong>Vorsichtige Sprecherzuordnung.</strong> Je Fundstelle steht, ob die Person bestätigt, nur plausibel oder ungeklärt ist – und ob es eine eigene Behauptung, Zustimmung, Rückfrage oder Wiedergabe war.</li>
        <li><strong>Keine Doppelzählung.</strong> Wiederholungen werden als weitere Fundstellen derselben Aussage geführt, nicht als neue Aussagen.</li>
        <li><strong>Teilbestände ehrlich kennzeichnen.</strong> Wenn nur ein Teil eines Videos strukturiert geprüft ist, gibt es keine Gesamtbilanz des ganzen Videos; die Faktenampel nennt deshalb immer ihre Grundlage.</li>
        <li><strong>Keine Personenrankings.</strong> Wir vergeben keine Glaubwürdigkeitsnoten für Personen. Die <a href="#/rangliste">Rangliste</a> ordnet Videos allein nach ihrem berechneten Faktenindex.</li>
      </ul>
    </section>

    <section class="section prose-plain" id="darstellung"><h2>Maßstab 2 – Darstellung: wie etwas gesagt wird</h2>
      <p>Getrennt von der Frage, ob eine Aussage stimmt, kann eine Stelle einen <strong>Hinweis zur Darstellung</strong> erhalten. Eine sachlich richtige Aussage kann abwertend formuliert sein, eine falsche Aussage höflich. Dafür gibt es sechs feste Merkmale:</p>
      <ul class="verdict-list">${Object.values(FactRhetoric.FEATURES).map(f => `<li><span class="badge rhet-badge">${esc(f.name)}</span><p>${esc(f.hint)}</p></li>`).join('')}</ul>
      <p class="small">Je Hinweis steht, wie deutlich das Merkmal ist (${FactRhetoric.ASSESSMENTS.map(esc).join(', ')}), wie belastbar die Einschätzung ist und ob sie redaktionell bestätigt wurde.</p>
      <ul>
        <li><strong>Getrennt und ausblendbar.</strong> Die Hinweise stehen unter der Faktenbewertung, sind als KI-Einschätzung gekennzeichnet und lassen sich ausblenden.</li>
        <li><strong>Keine Fehlerpunkte.</strong> Rhetorik-Hinweise ändern keine Bewertung, fließen in keine Statistik ein und ergeben keine Note für Personen.</li>
        <li><strong>Beobachtung statt Urteil.</strong> Beschrieben wird die Stelle, nicht die Person; Motive werden nicht unterstellt. Ironie und Satire sind Stilmittel und nicht automatisch negativ.</li>
        <li><strong>Möglicher Tunnelblick</strong> wird nur markiert, wenn eine konkret benennbare, relevante Gegeninformation fehlt, mit Quelle oder Begründung.</li>
        <li><strong>Ehrlicher Prüfstand.</strong> Je Video steht, wie weit die Einordnung reicht. Fehlt ein Hinweis, heißt das nicht, dass die Stelle unauffällig ist. Für alle Kanäle, Gäste und Faktenchecker gelten dieselben Maßstäbe.</li>
      </ul>
    </section>

    <section class="section prose-plain" id="themen"><h2>Themen und Wissensdatenbank</h2>
      <p>Jede geprüfte Aussage kann einem oder mehreren Themen zugeordnet werden, zum Beispiel „Energie › Windkraft“. Die Zuordnung beruht auf dem Inhalt der Aussagen, nicht auf dem Videotitel. Daraus entsteht die <a href="#/themen">Themenübersicht</a>: Je Thema zeigen wir belegte Tatsachen, teilweise belegte, widerlegte oder irreführende Behauptungen und nicht ausreichend belegte Aussagen. Bewertet wird dabei nichts neu; es sind dieselben Einzelbewertungen wie auf den Videoseiten.</p>
      <p>Ein Thema erhält eine eigene Kategorie, wenn es in mindestens zwei geprüften Videos mit jeweils mindestens zwei Aussagen behandelt wird. Eine beiläufige Erwähnung reicht nicht. Seltenere Themen bleiben über die Suche und an den Videos auffindbar. Wenn wir dieselbe Behauptung in mehreren Videos geprüft haben, steht „In n von uns geprüften Videos“ dabei; aufgeklappt zeigt die Liste neben der Bewertung der einzelnen Aussage auch die Faktenampel des ganzen Videos. Die Angabe „In n Videos“ beschreibt nur unseren Videobestand, nicht wie verbreitet eine Behauptung allgemein ist.</p>
      <p><strong>Passende Videos</strong> werden nur aus den Aussagen zum jeweiligen Thema berechnet: Mindestens drei entschiedene Tatsachenbehauptungen zum Thema, davon weniger als ein Viertel widerlegt oder irreführend. Reihenfolge nach der Zahl belegter Aussagen und verschiedener Quellen. Die Gesamtbewertung des Videos, die Person und ihre politische Haltung spielen keine Rolle. Ein Video kann deshalb zu einem Thema empfohlen werden, auch wenn andere Teile problematisch sind.</p>
      <p>Wird ein Fehler in einer früheren Prüfung bestätigt, korrigieren wir die betroffenen Aussagen gezielt und dokumentieren alte und neue Bewertung. Themenseiten, Statistiken und Ampel werden danach automatisch neu berechnet. Jede umgesetzte Korrektur steht mit Datum, Grund und Quellen im <a href="#/themen">Korrekturprotokoll</a> und auf den betroffenen Themenseiten. Betrifft eine Korrektur mehr als drei Aussagen oder das Ergebnis eines Wissenseintrags, entscheidet Jens selbst. Eine Aussage, die zu ihrem Zeitpunkt stimmte, wird nicht nachträglich als falsch markiert, nur weil sich die Lage geändert hat. Die Regeln stehen in <a href="${esc(blobUrl('docs/WISSENSDATENBANK.md'))}" rel="noopener noreferrer" target="_blank">docs/WISSENSDATENBANK.md</a>.</p>
    </section>

    <section class="section prose-plain"><h2>Originalinterviews und Reaktionen</h2>
      <p>Die Übersicht zeigt Originalinterviews. Videos anderer Kanäle, die sich nachweislich auf ein Interview beziehen, stehen auf dessen Seite und werden mit demselben Verfahren eigenständig geprüft, zustimmende wie kritische. Der Faktencheck des Originals dient dabei als Kontext, nicht als Wahrheitsmaßstab.</p>
      <p>Prüfen Original und Reaktion dieselbe Behauptung mit gegensätzlichem Ergebnis, erscheint ein sichtbarer <strong>Prüfkonflikt</strong> mit Gegenüberstellung der Quellen und einer offenen Review-Aufgabe, bis die Abweichung begründet geklärt ist. Bewertungen werden nie nur angeglichen, damit sie übereinstimmen.</p>
    </section>

    <section class="section prose-plain"><h2>Wer arbeitet daran – und mit welchen Werkzeugen?</h2>
      <p>Hinter dem Projekt steht derzeit <a href="#/jens">Jens</a>. Er verantwortet die Faktenchecks und gibt jede Veröffentlichung frei. Für Recherche, Datenaufbereitung, Gegenprüfung und technische Umsetzung nutzt er KI-Werkzeuge wie ChatGPT, Claude und Codex. Sie sind Hilfsmittel, keine Mitwirkenden; ihre Ergebnisse werden nicht ungeprüft übernommen. In der Versionsgeschichte auf GitHub ist nachvollziehbar gekennzeichnet, mit welchem Werkzeug ein Beitrag entstanden ist.</p>
      <p>Trotz sorgfältiger Prüfung können Fehler passieren. Wenn du einen findest, melde ihn gern über ein <a href="${esc(repoUrl())}/issues/new?template=korrektur.md" rel="noopener noreferrer" target="_blank">Korrektur-Issue auf GitHub</a>.</p>
      <p>Die verbindlichen Regeln stehen in <a href="${esc(blobUrl('AGENTS.md'))}" rel="noopener noreferrer" target="_blank">AGENTS.md</a>, das Datenmodell in <a href="${esc(blobUrl('docs/STRUKTURIERTE_DATEN.md'))}" rel="noopener noreferrer" target="_blank">docs/STRUKTURIERTE_DATEN.md</a>.</p>
    </section>
  </div>`, 'methodik');
  document.title = 'Methodik – Politik4M3 Faktencheck Ungeskriptet';
  window.scrollTo(0, 0);
}

function pageJens() {
  setPage(`<div class="wrap">
    <nav class="crumbs" aria-label="Brotkrumennavigation"><a href="#/">Faktenchecks</a> / Jens der Christ</nav>
    <section class="section prose">
      <p class="eyebrow">Über den Projektgründer</p>
      <h1>Jens der Christ</h1>
      <p class="lead">Hinter Politik4M3 Faktencheck Ungeskriptet steht Jens der Christ – Initiator, Entwickler und Projektverantwortlicher.</p>
      <h2>Wer ist Jens?</h2>
      <p>Jens interessiert sich für Politik und gesellschaftliche Debatten. Als Christ ist ihm wichtig, Menschen respektvoll zu begegnen und unterschiedliche Standpunkte ernst zu nehmen. Er beschäftigt sich außerdem mit Webentwicklung und digitalen Projekten.</p>
      <h2>Warum dieses Projekt?</h2>
      <p>Politische Aussagen in Interviews und Reaktionsvideos sollen nachvollziehbar überprüft werden können. Dafür werden Behauptungen, Quellen, Zeitmarken und Unsicherheiten transparent dokumentiert – auch dann, wenn eine Aussage zutrifft oder sich nicht abschließend prüfen lässt.</p>
      <h2>Wie wird gearbeitet?</h2>
      <p>Jens verantwortet das Projekt. Bei Recherche, Datenaufbereitung und technischer Entwicklung kommen KI-Werkzeuge wie ChatGPT, Claude und Codex zum Einsatz. Ihre Ergebnisse sind nicht automatisch richtig und ersetzen keine sorgfältige Prüfung. Hinweise und Korrekturen sind willkommen.</p>
      <p><a href="#/methodik">Mehr zur Prüfmethode</a> · <a href="${esc(repoUrl())}/issues" rel="noopener noreferrer" target="_blank">Fehler oder Ergänzungen auf GitHub melden</a></p>
      <p class="small">Dies ist ein unabhängiges Projekt von Politik4M3 und keine offizielle Zusammenarbeit mit dem YouTube-Kanal „ungeskriptet“.</p>
    </section>
  </div>`, 'jens');
  document.title = 'Jens der Christ – Politik4M3 Faktencheck Ungeskriptet';
  window.scrollTo(0, 0);
}

/* Verlauf: jedes Video genau einmal, nach seiner letzten Änderung sortiert. Die Ereignisse werden beim Aufbau der
   Webseite aus der Git-Historie berechnet (scripts/verlauf.js, daten/verlauf.json), nicht von Hand gepflegt. */
function verlaufDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return deDate(iso);
  return d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
}
function verlaufItems(items) {
  return items.slice(1).map(i => esc(i.text)).join(' · ');
}
async function pageVerlauf() {
  if (!state.verlauf) state.verlauf = await getJson('verlauf.json').catch(() => null);
  const h = state.verlauf;
  const byId = new Map(state.index.videos.map(v => [v.id, v]));
  const list = (h?.videos || []).filter(v => byId.has(v.id) && v.events?.length);
  const commitLink = sha => `<a href="${esc(repoUrl())}/commit/${esc(sha)}" rel="noopener noreferrer" target="_blank">Änderung ansehen</a>`;
  const row = v => {
    const meta = byId.get(v.id);
    const name = meta.video?.title || meta.title || v.id;
    const role = meta.video?.role === 'reaction' ? `Reaktion von ${channelLink(meta.video.channel)}` : meta.video?.role === 'original' ? 'Originalinterview' : 'Faktencheck';
    const [last, ...older] = v.events;
    const rest = verlaufItems(last.items);
    return `<li class="verlauf-item" id="verlauf-${esc(v.id)}">
      <div class="verlauf-when"><time datetime="${esc(last.date)}">${esc(verlaufDate(last.date))}</time></div>
      <div class="verlauf-body">
        <p class="verlauf-event"><span class="badge verlauf-kind verlauf-${esc(last.items[0].kind)}">${esc(last.items[0].text)}</span></p>
        <h2 class="verlauf-title"><a href="#/video/${esc(v.id)}">${esc(name)}</a></h2>
        <p class="small muted">${role}${rest ? ' · ' + rest : ''} · ${commitLink(last.commit)}</p>
        ${older.length ? `<details class="verlauf-older"><summary>Früherer Verlauf (${older.length})</summary><ol>${older.map(e => `<li><time datetime="${esc(e.date)}">${esc(verlaufDate(e.date))}</time>: ${e.items.map(i => esc(i.text)).join(' · ')} · ${commitLink(e.commit)}</li>`).join('')}</ol></details>` : ''}
      </div>
    </li>`;
  };
  setPage(`<div class="wrap">
    <nav class="crumbs" aria-label="Brotkrumennavigation"><a href="#/">Faktenchecks</a> / Verlauf</nav>
    <section class="section">
      <div class="section-head"><h1>Verlauf</h1>
      <p>Was sich zuletzt getan hat: Jedes Video steht hier genau einmal. Sobald es aufgenommen, die Prüfung begonnen, ein Faktencheck veröffentlicht oder später eine Aussage oder Bewertung geändert wird, rutscht es nach oben. Angezeigt wird jeweils die letzte Änderung; ältere stehen darunter zum Aufklappen.</p>
      <p class="small">Die Einträge werden automatisch aus der öffentlichen Versionsgeschichte auf GitHub berechnet und nicht von Hand gepflegt.${h?.start ? ` Die Versionsgeschichte beginnt am ${esc(verlaufDate(h.start.date))}; was davor geschah, ist dort als „bereits vorhanden“ zusammengefasst.` : ''}</p></div>
      ${list.length ? `<ol class="verlauf">${list.map(row).join('')}</ol>` : '<p class="muted">Noch kein Verlauf vorhanden.</p>'}
    </section>
  </div>`, 'verlauf');
  document.title = 'Verlauf – Politik4M3 Faktencheck Ungeskriptet';
  window.scrollTo(0, 0);
}

/* Rangliste: Videos nach ihrem berechneten Faktenindex, gute oben (site/rangliste.js, docs/RANGLISTE.md). */
async function pageRangliste(view = 'videos', channel = '') {
  const all = await loadOverview();
  setPage(FactRanking.renderPage(all, {
    view, channel,
    roleKey: v => v.video?.role || '',
    roleLabel: v => v.video?.role === 'reaction' ? `${reactionTypeName(v.video.reactionType)} von ${v.video.channel}` : v.video?.role === 'original' ? 'Originalinterview' : ''
  }), 'rangliste');
  FactRanking.bindFilter(main());
  const name = view === 'kanal' ? (main().querySelector('h1')?.textContent || 'Kanal') + ' – ' : view === 'kanaele' ? 'Kanäle – ' : '';
  document.title = name + 'Rangliste – Politik4M3 Faktencheck Ungeskriptet';
  window.scrollTo(0, 0);
}

function pageError(err) {
  setPage(`<div class="wrap"><p class="notice warn" style="margin-top:32px"><strong>Diese Seite konnte nicht geladen werden.</strong> ${esc(err.message || err)}</p><p><a href="#/">Zur Übersicht</a></p></div>`, '');
}

/* ---------- Routing ---------- */

/* Reiterwechsel: Die Reiterleiste bleibt an derselben Stelle im Fenster, statt nach oben zu springen. */
document.addEventListener('click', e => {
  const a = e.target.closest('.tabs a');
  if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.getAttribute('href') === location.hash) return;
  state.tabJump = { top: a.closest('.tabs').getBoundingClientRect().top, at: Date.now() };
});
function keepTabsInView(jump) {
  const t = main().querySelector('.tabs');
  if (!t) return;
  const bar = document.querySelector('.topbar');
  const min = (bar ? bar.getBoundingClientRect().height : 0) + 8;
  const want = Math.min(Math.max(jump.top, min), window.innerHeight * 0.6);
  const y = window.scrollY + t.getBoundingClientRect().top - want;
  /* Kurzer Reiterinhalt: Seite so weit verlängern, dass die Leiste trotzdem stehen bleibt. */
  const missing = y + window.innerHeight - document.documentElement.scrollHeight;
  if (missing > 0) main().style.minHeight = (main().offsetHeight + missing) + 'px';
  window.scrollTo(0, y);
}

/* Berichtswechsel: direkt zum Anfang des gewählten Berichts scrollen statt an den Seitenanfang. */
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"][href*="/bericht/"]');
  if (!a || e.defaultPrevented || !main().contains(a) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = a.getAttribute('href');
  const report = reportRoute(href);
  if (!report) return;
  if (href === location.hash) {
    if (report.anchor && showReportAnchor(report.anchor)) e.preventDefault();
    return;
  }
  const nav = main().querySelector('.report-nav');
  state.reportJump = { at: Date.now(), navScroll: nav ? nav.scrollTop : 0 };
});
function scrollToReportTarget(target, jump) {
  const nav = main().querySelector('.report-nav');
  if (nav && jump) nav.scrollTop = jump.navScroll;
  const bar = document.querySelector('.topbar');
  const offset = (bar ? bar.getBoundingClientRect().height : 0) + 16;
  window.scrollTo(0, Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset));
}

function showReportStart(jump) {
  const art = main().querySelector('.report-layout .prose');
  if (art) scrollToReportTarget(art, jump);
}

function showReportAnchor(anchor, jump) {
  const art = main().querySelector('.report-layout .prose');
  if (!art) return false;
  const headings = Array.from(art.querySelectorAll('[data-report-anchor]'));
  const target = headings.find(h => h.dataset.reportAnchor === anchor) || headings.find(h => h.id === anchor);
  if (!target) return false;
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  scrollToReportTarget(target, jump);
  return true;
}

async function route() {
  const hash = location.hash;
  const first = !state.routed;
  state.routed = true;
  const fresh = j => (j && Date.now() - j.at < 2000 ? j : null);
  const jump = fresh(state.tabJump), rjump = fresh(state.reportJump);
  state.tabJump = null; state.reportJump = null;
  const anchored = await routePage(hash, rjump);
  /* Fertig gezeichnete Ansicht kennzeichnen (für Browsertests und Hilfsmittel; ohne Wirkung auf die Darstellung). */
  if (hash === location.hash && document.documentElement) document.documentElement.dataset.route = hash;
  if (hash !== location.hash || anchored) return;
  const rel = isRelationsHash(hash);
  if (jump) keepTabsInView(jump);
  else if (rjump) showReportStart(rjump);
  else if (rel) revealRelations(!first);
  else if (!first) focusNewPage();
  if (rel) flashRelations();
}

/* Reaktionen: Der Videokopf ist lang, der Abschnitt steht darunter. Ohne Sprung merkt man nach dem Klick auf
   „… zugeordnete Reaktionen“ nicht, dass sich etwas geändert hat. Daher die Reiterleiste unter die Kopfleiste
   scrollen (weich, außer bei reduzierter Bewegung oder beim ersten Aufruf) und den Abschnitt kurz hervorheben.
   Ein Reiterklick behält dagegen seine Position (keepTabsInView), der Abschnitt steht dann direkt darunter. */
function isRelationsHash(hash) { return /^#\/video\/[^/]+\/reaktionen$/.test(hash || ''); }
function relationsSectionEl() { return main()?.querySelector('#reaktionen, #bezuege'); }
function revealRelations(smooth) {
  const sec = relationsSectionEl();
  if (!sec) return;
  const t = main().querySelector('.tabs') || sec;
  const bar = document.querySelector('.topbar');
  const y = Math.max(0, window.scrollY + t.getBoundingClientRect().top - (bar ? bar.getBoundingClientRect().height : 0) - 8);
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: y, behavior: smooth && !calm ? 'smooth' : 'auto' });
  if (!smooth) return;
  const h = sec.querySelector('h2');
  if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
}
function flashRelations() {
  const sec = relationsSectionEl();
  if (!sec) return;
  sec.classList.remove('flash');
  void sec.offsetWidth; /* Animation neu starten */
  sec.classList.add('flash');
  clearTimeout(state.flashTimer);
  state.flashTimer = setTimeout(() => sec.classList.remove('flash'), 2000);
}
/* Erneuter Klick auf einen Reaktionen-Link der schon offenen Ansicht: kein hashchange, also selbst hinscrollen. */
if (typeof document !== 'undefined') document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const a = e.target.closest?.('a[href]');
  if (!a || a.getAttribute('href') !== location.hash || !isRelationsHash(location.hash)) return;
  e.preventDefault();
  revealRelations(true);
  flashRelations();
});

/* Nach einem Seitenwechsel die Hauptüberschrift fokussieren, damit Screenreader und Tastatur auf der neuen Seite
   beginnen. Nur wenn der Fokus nicht schon sinnvoll im Inhalt liegt (z. B. auf einer gezielt geöffneten Aussage oder
   einem Filter) und nicht beim ersten Aufruf der Seite. Verschiebt die Scrollposition nicht. */
function focusNewPage() {
  const content = main();
  const active = document.activeElement;
  if (content && active && active !== document.body && active.isConnected && content.contains(active)) return;
  const h1 = content?.querySelector('h1');
  if (!h1) return;
  if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
  h1.focus({ preventScroll: true });
}

async function routePage(hash = location.hash, rjump = null) {
  const report = reportRoute(hash);
  const h = decodeLinkPart(hash.replace(/^#\/?/, ''));
  const parts = h.split('/');
  if (state.cleanup) { try { state.cleanup(); } catch (e) { console.error(e); } state.cleanup = null; }
  try {
    if (parts[0].split('#')[0] === 'hilfe' && window.PortalTools) {
      setPage('<div class="wrap" id="portal-help-page"></div>', 'hilfe');
      return await window.PortalTools.renderHelpPage(document.getElementById('portal-help-page'), parts[0].split('#')[1], hash);
    }
    if (!state.index) {
      state.index = await getJson('index.json');
      const b = document.getElementById('build-info');
      if (b && state.index.commit) {
        b.innerHTML = `Erzeugt am ${esc(deDate(state.index.generated))} aus Commit <a href="${esc(repoUrl())}/commit/${esc(state.index.commit)}" rel="noopener noreferrer" target="_blank">${esc(state.index.commit.slice(0, 7))}</a>`;
      }
      document.getElementById('repo-link').href = repoUrl();
      const licenseLink = document.getElementById('license-link');
      if (licenseLink) licenseLink.href = blobUrl('LICENSE');
      /* Fehlende Beziehungsdatei ist kein Fehler: dann gibt es schlicht keine Zuordnungen. */
      state.relations = await getJson('beziehungen.json').catch(() => ({ schemaVersion: 1, relations: [] }));
      state.rel = FactRelations.buildIndex(state.relations);
      /* Themen-Wissensdatenbank (themen.js); fehlt sie, erscheinen schlicht keine Themen. */
      if (typeof loadKnowledge === 'function') await loadKnowledge();
      /* Gegendarstellungen: nur aus gepflegten Verknüpfungen (Reaktionen, Wissenseinträge) berechnet. */
      if (typeof FactCounter !== 'undefined') state.counter = FactCounter.buildIndex(state.relations, state.wissen?.raw?.entries || []);
      updateThumbSetting();
    }
    if (hash !== location.hash) return;
    if (report) return await pageReport(report.id, report.file, report.anchor, hash, rjump);
    if (parts[0] === 'video' && parts[1]) {
      if (parts[2] === 'video') return await pageVideoSync(parts[1], { autostart: parts[3] === 'start' });
      if (parts[2] === 'reaktionen') return await pageRelations(parts[1]);
      if (parts[2] === 'aussage') return await pageVideo(parts[1], parts[3]);
      if (parts[2] === 'pruefaufgaben') {
        await pageVideo(parts[1]);
        document.getElementById('pruefaufgaben')?.scrollIntoView();
        return;
      }
      return await pageVideo(parts[1]);
    }
    if (parts[0].split('#')[0] === 'methodik') {
      await pageMethod();
      const anchor = parts[0].split('#')[1];
      if (anchor) document.getElementById(anchor)?.scrollIntoView();
      return;
    }
    if (parts[0] === 'jens') return pageJens();
    if (parts[0] === 'verlauf') return await pageVerlauf();
    if (parts[0] === 'rangliste') {
      if (parts[1] === 'kanaele') return await pageRangliste('kanaele');
      if (parts[1] === 'kanal' && parts[2]) return await pageRangliste('kanal', parts.slice(2).join('/'));
      return await pageRangliste();
    }
    if (parts[0] === 'themen') return await pageTopics();
    if (parts[0] === 'thema' && parts[1]) return await pageTopic(parts.slice(1).join('/'));
    return await pageHome();
  } catch (e) {
    if (hash !== location.hash) return;
    console.error(e);
    pageError(e);
  }
}

/* Link teilen: Die Einstiegsseite video/<ID>/ (scripts/build-site.js) trägt Titel und Beschreibung für die Vorschau in
   Messengern und leitet zur Videoseite weiter. Auf dem Handy öffnet sich das Teilen-Menü, sonst wird der Link kopiert. */
function shareUrl(id) {
  return new URL('video/' + encodeURIComponent(id) + '/', location.href.split('#')[0]).href;
}
document.addEventListener('click', async e => {
  const b = e.target.closest?.('[data-share-video]');
  if (!b) return;
  const id = b.dataset.shareVideo;
  const url = shareUrl(id);
  const status = b.closest('.video-head')?.querySelector('.share-status');
  const say = html => { if (status) status.innerHTML = html; };
  const title = entryOf(id)?.title || document.title;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); return; } catch (err) { if (err?.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    say(`Link kopiert: <a href="${esc(url)}">${esc(url)}</a>`);
  } catch (_) {
    say(`Diesen Link kannst du teilen: <a href="${esc(url)}">${esc(url)}</a>`);
  }
});

/* Der Inhaltssprung darf den Hash der aktuellen Ansicht nicht überschreiben. */
document.querySelector('a.skip[href="#inhalt"]')?.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const content = main();
  if (!content) return;
  e.preventDefault();
  content.focus({ preventScroll: true });
  content.scrollIntoView({ block: 'start' });
});

window.addEventListener('hashchange', route);
document.addEventListener('DOMContentLoaded', updateThumbSetting);
document.addEventListener('DOMContentLoaded', route);

/* Dropdown „weitere Faktenchecks“ am Titel. Mit Maus öffnet es per Hover (CSS);
   auf Touchgeräten und per Tastatur über den Pfeil-Knopf. Ein Klick auf den Titel führt zur Startseite. */
(function brandMenu() {
  // Node-Tests laden app.js mit einem minimalen document ohne getElementById.
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  const menu = document.getElementById('brand-menu');
  const toggle = document.getElementById('brand-toggle');
  if (!menu || !toggle) return;
  const setOpen = open => {
    menu.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  toggle.addEventListener('click', e => { e.stopPropagation(); setOpen(!menu.classList.contains('open')); });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) setOpen(false); });
  menu.addEventListener('click', e => { if (e.target.closest('.brand-dropdown a, .brand')) setOpen(false); });
  menu.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.classList.contains('open')) { setOpen(false); toggle.focus(); }
  });
  menu.addEventListener('focusout', e => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) setOpen(false); });
  window.addEventListener('hashchange', () => setOpen(false));
})();

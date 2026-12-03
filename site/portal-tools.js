/* Bedienoberfläche: keine Bewertungslogik, kein Player-Aufruf und keine externen Abrufe. */
'use strict';
(() => {
  const root = document.documentElement;
  const $ = id => document.getElementById(id);
  const dock = document.querySelector('.portal-tools');
  if (!dock) return;
  const toolsVersion = new URL(document.currentScript.src).searchParams.get('v');
  const helpSource = new URL('help-topics.json', document.currentScript.src);
  if (toolsVersion) helpSource.searchParams.set('v', toolsVersion);
  const measureDock = () => {
    const height = dock.hidden ? Math.ceil($('portal-fullscreen-exit').getBoundingClientRect().height + 14) : Math.ceil(dock.getBoundingClientRect().height);
    root.style.setProperty('--portal-tools-height', height + 'px');
  };
  if (window.ResizeObserver) new ResizeObserver(measureDock).observe(dock);
  else window.addEventListener('resize', measureDock);

  const themeKey = '4m3.theme.v1';
  const themeInputs = [...document.querySelectorAll('input[name="portal-theme"]')];
  function readTheme() {
    try { return localStorage.getItem(themeKey); } catch { return null; }
  }
  function applyTheme(value) {
    const theme = value === 'light' || value === 'dark' ? value : 'system';
    if (theme === 'system') delete root.dataset.theme; else root.dataset.theme = theme;
    themeInputs.forEach(input => { input.checked = input.value === theme; });
  }
  applyTheme(readTheme());
  themeInputs.forEach(input => input.addEventListener('change', () => {
    if (!input.checked) return;
    applyTheme(input.value);
    try { localStorage.setItem(themeKey, input.value); } catch { /* Nur für diese Ansicht. */ }
  }));
  window.addEventListener('storage', event => { if (event.key === themeKey || event.key === null) applyTheme(readTheme()); });

  const dialogOpeners = new WeakMap();
  function openDialog(id, opener) {
    const dialog = $(id);
    if (dialog.open) return;
    dialogOpeners.set(dialog, { opener, href: location.href });
    dialog.showModal();
    dialog.querySelector('.portal-dialog-close').focus({ preventScroll: true });
  }
  for (const dialog of document.querySelectorAll('.portal-dialog')) {
    dialog.querySelector('.portal-dialog-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      const current = dialogOpeners.get(dialog);
      if (current?.href === location.href) current.opener.focus({ preventScroll: true });
    });
  }
  $('portal-settings-open').addEventListener('click', () => openDialog('portal-settings', $('portal-settings-open')));

  const full = $('portal-fullscreen-toggle'), exit = $('portal-fullscreen-exit');
  let fullscreen = '', changing = false;
  function showFullscreen(mode) {
    fullscreen = mode;
    root.classList.toggle('portal-focus-mode', Boolean(mode));
    dock.hidden = Boolean(mode);
    exit.hidden = !mode;
    full.setAttribute('aria-pressed', String(Boolean(mode)));
    measureDock();
    (mode ? exit : full).focus({ preventScroll: true });
  }
  async function leaveFullscreen() {
    if (fullscreen === 'native' && document.fullscreenElement === root) {
      try { await document.exitFullscreen(); } catch { return; }
    }
    showFullscreen('');
  }
  full.addEventListener('click', async () => {
    if (changing || fullscreen) return;
    changing = true;
    try {
      if (document.fullscreenEnabled && typeof root.requestFullscreen === 'function') {
        try {
          await root.requestFullscreen();
          if (document.fullscreenElement === root) { showFullscreen('native'); return; }
        } catch { /* Browser ohne Vollbildfreigabe nutzen die Fokusansicht. */ }
      }
      showFullscreen('focus');
    } finally { changing = false; }
  });
  exit.addEventListener('click', leaveFullscreen);
  document.addEventListener('fullscreenchange', () => {
    if (fullscreen === 'native' && document.fullscreenElement !== root) showFullscreen('');
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && fullscreen === 'focus' && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      void leaveFullscreen();
    }
  });

  const share = $('portal-share-open'), shareLink = $('portal-share-link'), shareStatus = $('portal-share-status'), native = $('portal-share-native');
  share.addEventListener('click', () => {
    shareLink.value = location.href;
    shareStatus.textContent = '';
    native.hidden = typeof navigator.share !== 'function';
    openDialog('portal-share', share);
  });
  $('portal-share-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareLink.value);
      shareStatus.textContent = 'Link kopiert.';
    } catch {
      shareLink.focus();
      shareLink.select();
      shareStatus.textContent = 'Der Link ist markiert und kann manuell kopiert werden.';
    }
  });
  native.addEventListener('click', async () => {
    try { await navigator.share({ title: document.title, url: shareLink.value }); }
    catch (error) { if (error?.name !== 'AbortError') shareStatus.textContent = 'Du kannst den Link stattdessen kopieren.'; }
  });

  const choices = $('portal-help-topic'), help = $('portal-help'), helpOpen = $('portal-help-open'), helpContent = $('portal-help-content'), all = $('portal-help-all');
  const topicIds = [...choices.options].map(option => option.value);
  const validTopic = id => topicIds.includes(id);
  let topicsRequest, revision = 0;
  function loadTopics() {
    topicsRequest ??= fetch(helpSource, { credentials: 'same-origin' }).then(response => {
      if (!response.ok) throw new Error('Hilfetexte nicht verfügbar');
      return response.json();
    }).then(data => {
      if (!data || !topicIds.every(id =>
        typeof data[id]?.title === 'string' && Array.isArray(data[id].paragraphs) && data[id].paragraphs.every(text => typeof text === 'string')
      )) throw new Error('Ungültiger Hilfekatalog');
      return data;
    }).catch(error => {
      topicsRequest = null;
      throw error;
    });
    return topicsRequest;
  }
  function text(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }
  function topicSection(id, topic, heading) {
    const section = document.createElement('section');
    section.className = 'portal-help-topic';
    if (heading === 'h2') section.id = 'hilfe-' + id;
    section.append(text(heading, topic.title), ...topic.paragraphs.map(p => text('p', p)));
    return section;
  }
  function retryMessage(target, retry) {
    const button = text('button', 'Erneut versuchen');
    button.type = 'button';
    button.className = 'portal-control';
    button.addEventListener('click', retry, { once: true });
    target.replaceChildren(text('p', 'Die Hilfe konnte nicht geladen werden.'), button);
  }
  function currentTopic() {
    const hash = location.hash;
    if (hash.startsWith('#/hilfe#')) {
      const topic = hash.split('#')[2];
      if (validTopic(topic)) return topic;
    }
    if (/^#\/video\/[^/]+\/video(?:\/|$)/.test(hash)) return 'player';
    if (/^#\/video\/[^/]+\/aussage(?:\/|$)/.test(hash)) return 'aussagen';
    if (hash.startsWith('#/rangliste') || hash.startsWith('#/methodik') || hash.endsWith('/pruefaufgaben')) return 'ampel';
    if (/^#\/video\//.test(hash)) return 'verteilung';
    return 'navigation';
  }
  async function showTopic() {
    const token = ++revision, id = choices.value;
    all.href = '#/hilfe#' + id;
    helpContent.replaceChildren(text('p', 'Hilfe wird geladen …'));
    try {
      const data = await loadTopics();
      if (!help.open || token !== revision) return;
      helpContent.replaceChildren(topicSection(id, data[id], 'h3'));
      help.querySelector('.portal-dialog-body').scrollTop = 0;
    } catch { if (help.open && token === revision) retryMessage(helpContent, showTopic); }
  }
  choices.addEventListener('change', showTopic);
  helpOpen.addEventListener('click', () => {
    choices.value = currentTopic();
    openDialog('portal-help', helpOpen);
    void showTopic();
  });
  help.addEventListener('close', () => { revision++; });
  all.addEventListener('click', () => help.close());

  async function renderHelpPage(target, requestedTopic, hash) {
    if (!target) return false;
    document.title = 'Hilfe – ' + document.querySelector('meta[name=application-name]')?.content;
    const h = text('h1', 'Hilfe zu den Faktenchecks');
    const sections = document.createElement('div');
    sections.setAttribute('aria-live', 'polite');
    sections.append(text('p', 'Hilfe wird geladen …'));
    target.replaceChildren(h, text('p', 'Hier erfährst du, wie du Ergebnisse, Quellen und den Prüfstand findest.'), sections);
    try {
      const data = await loadTopics();
      if (hash !== location.hash || !target.isConnected) return false;
      const jumpList = document.createElement('ul');
      for (const id of topicIds) {
        const li = document.createElement('li'), a = text('a', data[id].title);
        a.href = '#/hilfe#' + id;
        li.append(a); jumpList.append(li);
      }
      const method = text('a', 'Zur vollständigen Methodik');
      method.href = '#/methodik';
      sections.replaceChildren(jumpList, ...topicIds.map(id => topicSection(id, data[id], 'h2')), method);
      if (validTopic(requestedTopic)) {
        const section = $('hilfe-' + requestedTopic), heading = section.querySelector('h2');
        heading.tabIndex = -1; heading.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'start' });
        return true;
      }
    } catch {
      if (hash === location.hash && target.isConnected) retryMessage(sections, () => renderHelpPage(target, requestedTopic, hash));
    }
    return false;
  }
  window.PortalTools = Object.freeze({ renderHelpPage });
  measureDock();
})();

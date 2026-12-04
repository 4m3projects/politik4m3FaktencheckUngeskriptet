/* Read-only Arbeitsdiagnose. Farbe und Index kommen ausschließlich aus FactIndex.rate.
 * Zeigt alle gleichzeitig bestehenden Hürden, auch wenn rate nur die erste nennt. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./faktenindex.js'));
  else root.FactProgress = factory(root.FactIndex);
})(typeof self !== 'undefined' ? self : this, function (FactIndex) {
  'use strict';
  /* Bearbeitungsstand aller erfassten Einträge, einschließlich Meinungen und
     fremder Aussagen. Die engere Index-Abdeckung bleibt in FactIndex. */
  function attributionPending(c) {
    return ['zuordnung_offen', 'gast_vorlaeufig'].includes(FactIndex.classify(c));
  }
  function pendingClaims(data) {
    return (data?.claims || []).filter(c => !['Abgeschlossen', 'Nicht überprüfbar'].includes(c.status)
      || attributionPending(c));
  }
  function assessment(data) {
    const claims = Array.isArray(data?.claims) ? data.claims : [];
    const pending = pendingClaims(data);
    const total = claims.length, done = total - pending.length;
    return {
      total, done, pending: pending.length,
      percent: total ? Math.floor(done / total * 100 + 1e-9) : null,
      completed: claims.filter(c => c.status === 'Abgeschlossen').length,
      unverifiable: claims.filter(c => c.status === 'Nicht überprüfbar').length,
      unchecked: claims.filter(c => c.status === 'Offen').length,
      inProgress: claims.filter(c => c.status === 'In Bearbeitung').length,
      attributionOpen: claims.filter(attributionPending).length
    };
  }
  function audit(data, video) {
    const rating = FactIndex.rate(data, video);
    const blockers = [];
    const add = (code, text) => blockers.push({ code, text });
    const pending = pendingClaims(data);
    const progress = assessment(data);
    if (!Array.isArray(data?.claims)) {
      add('daten', 'Strukturierte Aussagen mit Originalfundstellen und Quellen erfassen und prüfen.');
      return { rating, blockers, pending, progress };
    }
    if (video?.workStatus === 'In Bearbeitung') add('arbeitsstand', 'Die Analyse läuft noch. Erfassung und Quellenprüfung abschließen; den Arbeitsstand erst danach aktualisieren.');
    if (rating.provisionalGuests) add('zurechnung', `${rating.provisionalGuests} bereits bewertete Gastaussagen zählen vorläufig. Zuerst klären, wie das Video zu ihnen Stellung nimmt.`);
    if (rating.index == null) add('kein_index', 'Noch keine bewertbare Tatsachenbehauptung im Faktenindex.');
    if (rating.indexed < rating.minIndexed) add('mindestzahl', `${rating.indexed} bewertete Tatsachenbehauptungen im Index; mindestens ${rating.minIndexed} erforderlich.`);
    if (rating.coverage != null && rating.coverage < FactIndex.CONFIG.minCoverage) add('abdeckung', `Prüfabdeckung ${FactIndex.percent(rating.coverage)}; mindestens ${FactIndex.percent(FactIndex.CONFIG.minCoverage)} erforderlich. Offene Sachprüfungen und ungeklärte Zurechnungen bearbeiten.`);
    const seconds = Number(data.scope?.durationSeconds);
    const minimum = seconds > 0 ? Math.ceil(seconds / 3600 * FactIndex.CONFIG.minFactsPerHour) : null;
    if (minimum != null && rating.facts < minimum) add('erfassungsdichte', `${rating.facts} Tatsachenbehauptungen erfasst; bei dieser Laufzeit mindestens ${minimum} erforderlich. Mindestens ${minimum - rating.facts} weitere eigenständige Tatsachen aus dem gesamten Video erfassen und prüfen. Keine Wiederholungen zum Auffüllen zählen.`);
    return { rating, blockers, pending, progress };
  }
  return { audit, assessment, pendingClaims, attributionPending };
});

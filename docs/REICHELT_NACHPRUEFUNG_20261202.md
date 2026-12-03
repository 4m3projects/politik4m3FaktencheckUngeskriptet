# Reichelt: transkriptgestützte Nachprüfung

Bearbeitet von: Codex. Inhaltlicher Prüfstichtag: 02.12.2026. Technische Abschlusskontrolle: 03.12.2026.

Auftrag von Jens: die gesamte Folge erneut nach prüfbaren Aussagen durchsuchen, den bisherigen knappen Bestand erweitern, Aussagen recherchieren und veröffentlichen. Koordination: [Issue #164](https://github.com/4m3projects/politik4m3FaktencheckUngeskriptet/issues/164). Der Arbeitsstand integriert Kais [PR #166](https://github.com/4m3projects/politik4m3FaktencheckUngeskriptet/pull/166), ohne dessen Branch zu bearbeiten.

## Umfang und Ergebnis

Das deutsche automatische Transkript wurde zuerst im Originalplayer geöffnet und über den gesamten Zeitverlauf bis 03:20:28 chronologisch durchgearbeitet. Eine private Arbeitskopie bleibt außerhalb von Git. Veröffentlicht werden eigene Paraphrasen, ungefähre Fundstellen und Quellenverweise.

Der Bestand wächst von 17 auf 148 Prüfpunkte mit 152 Fundstellen und 167 Quellenverweisen. Er enthält 126 recherchierte Tatsachenbehauptungen, 14 Meinungen oder Prognosen und acht nicht öffentlich überprüfbare persönliche beziehungsweise interne Vorgänge. Die Einordnungen: 35 belegt, 26 teilweise belegt, 36 irreführend beziehungsweise Kontext fehlt, zwölf widerlegt, 17 nicht ausreichend belegbar. Kein erfasster Prüfpunkt bleibt offen. Wiederholungen erhöhen die Zahl eigenständiger Aussagen nicht. A0001–A0017 bleiben erhalten; A0106 wurde als weitere Fundstelle in A0104 zusammengeführt.

Die Wissensdatenbank wurde vor den Sachrecherchen gezielt durchsucht. Frühere KI-Urteile wurden nicht als Quellenbeweis übernommen. Neue Belege wurden nach Thema, Zeitbezug und Reichweite geprüft; für nicht ausreichend belegbare beziehungsweise nicht öffentlich überprüfbare Fälle sind zwei unterschiedliche Recherchewege dokumentiert. Quellenzugriff und verbleibende Unsicherheiten stehen im Datensatz. Zwei vermutete frühere Fehler im Lüning-Interview sind lediglich als Korrekturvorgänge UG-C0006 und UG-C0007 samt [Issue #167](https://github.com/4m3projects/politik4m3FaktencheckUngeskriptet/issues/167) gemeldet; dessen Bewertungen wurden nicht geändert.

## Grenzen und getrennte Bewertungen

Der Durchgang über das ganze Transkript bestätigt weder die Erfassung jedes gesprochenen Tatsachensatzes noch eine lückenlose Hör- und Bildprüfung. Automatische Untertitel sind fehleranfällig; Zeitmarken bleiben ungefähr und die Sprecherzuordnung aus dem Gesprächskontext plausibel. Teilweise nur indirekt kontrollierbare Details sind ausdrücklich eingeschränkt. `scope.kind` bleibt deshalb `Teilbestand`; 100 Prozent abgearbeiteter erfasster Aussagen bedeuten keine audiovisuelle Vollprüfung.

Die Bedeutungsfaktoren wurden durch einen getrennten Codex-Prüfagenten kontrolliert. Dokumentiert sind [Einzelreview](REICHELT_FAKTOREN_REVIEW_20261202.md) und [Abschlusskontrolle](REICHELT_FAKTOREN_ABSCHLUSS_20261202.md). Die Abschlusskontrolle betraf einen Zwischenstand mit 127 Faktoren. A0080 wurde danach als Prognose abgegrenzt; sein Tatsachenfaktor entfällt. Alle 126 verbliebenen Tatsachenfaktoren tragen eine dokumentierte Gegenprüfung. Das ist keine unabhängige Zweitprüfung der Sachurteile. Fünf Rhetorik-Hinweise bleiben von Faktenurteilen und Fehlerstatistik getrennt. Index und Ampel werden ausschließlich durch die vorhandene zentrale Regel berechnet.

## Tatsächlich ausgeführte technische Kontrollen

- `Build-Factcheck.ps1 -VideoId VY9G2VmAe4s -Check`: generierte Berichte und Statistik stimmen mit JSON überein.
- `Test-Publication.ps1`: Dateifilter bestanden; keine fremden Transkripte oder Medien im Veröffentlichungsbestand.
- `Test-Factcheck.ps1`: 117 Testfälle bestanden.
- Node-Regression über die Testdateien in `site`, ohne Browser-Testdateien: 199 Tests bestanden, keine übersprungen.
- `node scripts/faktenindex.js pruefen` und `node scripts/wissen.js pruefen`: bestanden. Gemeldete Korrekturvorgänge sind Arbeitsaufträge, keine stillen Änderungen fremder Bewertungen.
- `node scripts/wissen.js aenderung --basis origin/main`: keine Wissenseinträge überschrieben.
- Statischer Seitenbau bestanden. Am gebauten Reichelt-Detailstand beide Ansichten „Aussagen“ und „Video mit Faktencheck“ bei 1280 × 900 und 390 × 844 geprüft: farbige Verteilungsleiste, Beschriftung und Anzahlen sichtbar, Listen vorhanden, Filter wirksam. 148 eigenständige Aussagen beziehungsweise 152 Fundstellen; der Filter „Widerlegt“ zeigt zwölf Aussagen beziehungsweise 13 Fundstellen. Temporäre Größenänderung zurückgesetzt.

Diese Kontrollen ersetzen keine inhaltliche Zweitprüfung. CI und Kontrolle der öffentlichen Seite nach dem Deployment werden im zugehörigen PR beziehungsweise Issue nachgetragen; sie werden hier nicht vorweg als bestanden behauptet.

## Technischer Befund im Veröffentlichungsdurchlauf

Der erste vollständige CI-Durchlauf bestand Datenprüfungen, Regressionstests und Seitenbau, scheiterte danach an der Browserprüfung der Verlaufsreihenfolge. `scripts/verlauf.js` verglich ISO-Zeitstempel als Text. Bei unterschiedlichen Zeitzonen, etwa 09:10+01:00 gegenüber 08:15Z, ist diese Reihenfolge falsch. Die Sortierung vergleicht nun die tatsächlichen Zeitpunkte. Ein gezielter Regressionstest deckt verschiedene Offsets und gleiche Zeitpunkte ab; der bestehende Browsertest bleibt unverändert. Faktenurteile, Prüfstichtage und Indexregel werden dafür nicht geändert. Der erneute vollständige CI-Durchlauf ist vor dem Merge erforderlich.

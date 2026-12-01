# Bearbeitungsstand der erfassten Aussagen

[Codex], 01.12.2026. Auftrag: Einordnungen und verbleibende Arbeit je Video sichtbar machen.

`site/pruefstand.js` berechnet zusätzlich zur unveränderten Faktenampel:

- **Abgearbeitet**: Status `Abgeschlossen` oder `Nicht überprüfbar`, sofern die Zurechnung nicht noch `Ungeklärt` ist. Dazu gehören Meinungen, Prognosen und nach Recherche nicht ausreichend belegbare Aussagen.
- **Ausstehend**: `Offen`, `In Bearbeitung` oder ungeklärte Zurechnung. Ein Eintrag mit beiden offenen Fragen zählt nur einmal.
- **Prozentwert**: abgearbeitet / alle erfassten Einträge, abgerundet. Ohne Einträge kein Prozentwert. Eine letzte offene Aufgabe darf nicht auf 100 % aufgerundet werden.

Anders als die engere Faktenindex-Abdeckung umfasst dieser Arbeitsstand auch fremde, nicht dem Video zugerechnete Aussagen. Deren offene Sachprüfung bleibt eine Arbeitsaufgabe. Das verändert weder Zurechnung noch Index. Die bestehende Verteilungsleiste zeigt weiterhin alle Faktenkategorien und Status getrennt.

100 % bestätigt ausschließlich die Einordnung des vorhandenen Bestands. Es bestätigt keine vollständige audiovisuelle Erfassung des Videos. Tatsächlicher Umfang und Einschränkungen stehen in `scope.coverageNote` und im Prüfbericht. Der Videostatus und die Ampelfarbe werden daraus nicht automatisch geändert.

Die Startseitenkarten und Videoköpfe zeigen den Fortschritt; die Übersicht aller Originale und Reaktionen stellt ihm die jeweilige berechnete Ampel gegenüber. Die Methodik erklärt den Unterschied zur Prüfabdeckung. `node scripts/ampel-audit.js` bzw. `--json` liefert dieselben Zahlen und verbleibenden Aufgaben für die Redaktion. Der Bericht schreibt keine Daten.

Regressionsfälle: leere Daten, Meinung und nicht überprüfbare Angabe als fertige Einordnungen, offene Fremdaussage trotz Indexausschluss, fertiges Sachurteil mit ungeklärter Zurechnung, keine Doppelzählung und kein Aufrunden auf 100 %. `site/progress-test.js`, `site/pruefstand-test.js` und `site/portal-browser-test.js` prüfen Logik und Anzeige.

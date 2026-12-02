# learning-harness

Harness für interaktive Lern-Artefakte: eigenständige HTML-Dateien, die Verständnis vermitteln, abprüfen und über verteilte Wiederholung festigen. Sie laufen als Claude-Artefakt, als Datei offline im Browser oder ausgeliefert von einem eigenen Server.

Stand: früher Prototyp. Die Spezifikation entsteht im Harness-Entwurf (Claude-Dokument), dieses Repo setzt sie schrittweise um.

## Inhalt

| Pfad | Inhalt | Stand |
| --- | --- | --- |
| `schemas/event.schema.json` | Ereignisformat des Lernprotokolls (englisch, gemeinsamer Vertrag mit dem Server) | fertig |
| `runtime/src/events.js`, `ulid.js` | Ereignisse erzeugen, prüfen, sortieren | fertig, getestet |
| `runtime/src/log-file.js` | Export und Import als Protokolldatei (`learning-log/1`, NDJSON) | fertig, getestet |
| `runtime/src/storage/` | Speicherschnittstelle und Adapter: Speicher, Browser (IndexedDB), eigener Server, Claude-Datenbank | Speicher und Server getestet, Browser und Claude noch im echten Umfeld zu prüfen |
| `docs/server-prompt.md` | Prompt zum Bau des Servers in einem FastAPI-Projekt | fertig |
| `schemas/content.schema.json` | Inhaltspaket | folgt |
| Prüf-Engine, FSRS, Lern-Chat, Bausteine, Build-Skript | | folgt |

## Grundsätze

- Gespeichert wird nur ein Lernprotokoll aus unveränderlichen Ereignissen. Lesezeichen, Lernstand und Wiederholungsplan werden daraus berechnet.
- Die Runtime hat keine Abhängigkeiten zur Laufzeit und braucht keinen Build-Schritt für die Entwicklung.
- Alles, was zum Server geht, ist englisch benannt.

## Tests

```
cd runtime && npm test
```

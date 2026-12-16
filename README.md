# HasOS Pakete

Home-Assistant-Integration für Paketsendungen, Teil von [HasOS](https://github.com/txmscr/HasOS). Sie liest Versand- und Zustellmails aus deinem Postfach (IMAP, z. B. Gmail), erkennt die Sendungen von Amazon, DHL, DPD, GLS, Hermes, UPS, eBay, AliExpress, Eventim u. a. und legt für jedes Paket einen Sensor `sensor.paket_<nummer>` an. Die Daten zeigt die **[Paket-Karte](https://github.com/txmscr/HasOS/tree/main/paket-karte)** aus HasOS an.

**Aktuelle Version:** 1.0.0

> Diese Integration ist eine angepasste Kopie von **[Paket Tracker](https://github.com/SoerenKaiser99/parcel_tracker)** von Sören Kaiser (MIT-Lizenz, Stand 0.3.70). Der Lizenzhinweis steht in [LICENSE](LICENSE). Danke an den Autor für die Grundlage.

## Was sie macht

- Liest **ungelesene** Mails aus einem IMAP-Ordner (Standard `INBOX`) und erkennt Versand-, Zustell- und Abholmails
- Ein Sensor pro Paket (`sensor.paket_…`) mit Status, Liefertag, Zeitfenster, Standort, Abholpunkt, Zoll und Sendungsverlauf
- Sammel-Sensoren `sensor.pakete_heute` und `sensor.pakete_unterwegs`
- Live-Abfrage bei DPD, GLS, Hermes und UPS; DHL optional mit kostenlosem API-Key
- Dienste unter `hasos_pakete.*`: `refresh`, `add_parcel`, `remove_parcel`, `rename_parcel`, `mark_delivered`, `set_tracking_number`, `set_outgoing`, `set_gift`, `set_owner`
- Gerätetrigger für Automationen (z. B. „Paket in Zustellung“)

## Installation über HACS

1. **HACS** öffnen → oben rechts **⋮** → **Benutzerdefinierte Repositories**
2. Repository: `https://github.com/txmscr/HasOS_Mail` · Typ: **Integration** → **Hinzufügen**
3. In HACS nach **HasOS Pakete** suchen → **Herunterladen**
4. **Home Assistant neu starten** (Einstellungen → System → Neustart)
5. **Einstellungen → Geräte & Dienste → Integration hinzufügen** → „HasOS Pakete“
   - Land und PLZ eintragen (optional, hilft bei DHL und GLS)
   - DHL-API-Key leer lassen, wenn du keinen hast

Mindestens Home Assistant 2025.10.

## Gmail einrichten

1. **IMAP einschalten:** Gmail im Browser → Zahnrad → **Alle Einstellungen aufrufen** → **Weiterleitung und POP/IMAP** → **IMAP aktivieren** → **Änderungen speichern**
2. **App-Passwort erstellen:** [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) (die Bestätigung in zwei Schritten muss an sein) → Name z. B. „Home Assistant“ → **Erstellen**. Das Passwort hat 16 Buchstaben. Das normale Gmail-Passwort funktioniert **nicht**.
3. **HasOS Pakete → Konfigurieren → Einstellungen → E-Mail-Import:**

| Feld | Wert |
|---|---|
| E-Mail-Import aktiv | an |
| IMAP-Server | `imap.gmail.com` |
| Port | `993` |
| Verbindung | Verschlüsselt (TLS, Standard) |
| Benutzername | deine Gmail-Adresse |
| Passwort | das App-Passwort, **ohne Leerzeichen** |
| Ordner | `INBOX` |
| Verarbeitete Mails in Ordner verschieben | aus (Mails bleiben im Posteingang) |
| Postfach abfragen alle | `5` Minuten |

Gut zu wissen:

- Gelesen werden nur **ungelesene** Mails. Eine schon geöffnete Versandmail wird übersprungen. Dann einfach wieder als ungelesen markieren.
- Gelesene Mails sind danach in Gmail als gelesen markiert. Verschoben oder gelöscht wird nichts, solange „Verschieben“ aus ist.
- **„Der Mailserver ist nicht erreichbar“**, obwohl Server und Port stimmen: fast immer ist IMAP in Gmail aus oder es steht das normale Passwort statt des App-Passworts drin.

## Umstieg von „Paket Tracker“

Beide Integrationen legen dieselben Sensoren an (`sensor.paket_…`). Deshalb **nicht beide gleichzeitig** betreiben.

1. **Einstellungen → Geräte & Dienste → Paket Tracker → ⋮ → Löschen**
2. **HACS → Paket Tracker → ⋮ → Entfernen**
3. Unter **Einstellungen → Dashboards → ⋮ → Ressourcen** einen übrig gebliebenen Eintrag `/parcel_tracker/parcel-tracker-card.js` löschen (falls vorhanden)
4. Home Assistant neu starten
5. HasOS Pakete wie oben installieren und Gmail neu eintragen
6. Pakete, die schon unterwegs sind: die Versandmails in Gmail wieder **als ungelesen markieren**, beim nächsten Abruf werden sie übernommen

Die Paket-Karte aus HasOS (ab 1.2.0) erkennt die neue Integration von selbst, an der Karte musst du nichts ändern.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Ursprünglicher Code © 2026 Sören Kaiser ([Paket Tracker](https://github.com/SoerenKaiser99/parcel_tracker)), Anpassungen © 2026 txmscr.

## Changelog

### 1.0.0

- Erste Version auf Basis von Paket Tracker 0.3.70
- Eigener Name und eigene Domain `hasos_pakete`, damit HasOS ohne fremde Integration läuft
- Sensoren bleiben gleich (`sensor.paket_…`, `sensor.pakete_heute`, `sensor.pakete_unterwegs`)

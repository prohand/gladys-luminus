# Luminus

Die Preise Ihres belgischen Energieversorgers Luminus in Gladys: der Stundenpreis eines **dynamischen** Vertrags und die Tarife von **Fest-** und **variablen** Verträgen (Strom und Gas).

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Luminus** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container startet: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **E-Mail-Adresse** und **Passwort**: die Ihres Kundenbereichs [My Luminus](https://www.luminus.be/myluminus/). Die Integration meldet sich wie Ihr Browser an; das Passwort bleibt in Gladys und erscheint nie in den Logs.
- **Strompreisberechnung**: _Automatisch_ erkennt einen dynamischen Vertrag am Produktnamen („Dynamic“). Wählen Sie _Dynamisch_ oder _Fest oder variabel_, um es zu erzwingen.
- **Dynamische Formel** (optional): nur wenn My Luminus für Ihren dynamischen Vertrag keine Formel liefert. Übernehmen Sie die Ihres Preisblatts, z. B. `0.00102 x Belpex + 0.0145` (€/kWh ohne MwSt., angewandt auf den Belpex-Preis in €/MWh).
- **Vertragsaktualisierung**: Stunden zwischen zwei Abrufen der Verträge bei My Luminus (standardmäßig 6).

Speichern Sie und klicken Sie auf **Verbindung testen**: Die Anzahl der gefundenen Zähler und ihre Produkte erscheinen unter der Schaltfläche.

## Geräte

Jeder Zähler (EAN) des Kontos wird im Reiter **Erkennung** zu einem Gerät: _Luminus electricity 5414…_ oder _Luminus gas 5414…_. Fügen Sie es hinzu und erhalten Sie:

- einen Preis pro Tarif des Vertrags, in €/kWh inkl. MwSt.: Einheitstarif, Tag, Nacht, Exklusiv-Nacht, Spitze / Nebenzeit / Super-Nebenzeit (SmartFlex) und die Einspeisetarife;
- die jährliche Grundgebühr in €.

Bei einem **Fest- oder variablen Vertrag** sind die Preise die des laufenden Monats, wie My Luminus sie anzeigt. Bei einem **dynamischen Vertrag** ändert sich der Preis jede Stunde: Die Integration wendet die Formel Ihres Vertrags auf den belgischen Day-Ahead-Preis (Belpex) der Stunde an und fügt 6 % MwSt. hinzu. Die Marktpreise stammen aus der öffentlichen API [Energy-Charts](https://energy-charts.info) (Fraunhofer ISE, EPEX-SPOT-Daten); die Preise des nächsten Tages sind gegen 13 Uhr bekannt.

Die Geräte speichern den Preisverlauf: Zeigen Sie ihn in einem Gladys-Diagramm an.

## Szenen und Dashboards

### Auslöser

- **Neuer Stundenpreis** (dynamischer Vertrag): zu Beginn jeder Stunde. Filtern Sie nach Zähler und Preisniveau: _negativ_, _niedrig_ (das günstigste Drittel des Tages), _normal_, _hoch_ (das teuerste Drittel). Variablen: `price`, `level`, `next_price`.
- **Preise für morgen veröffentlicht** (dynamischer Vertrag): gegen 13 Uhr, wenn die Stundenpreise des nächsten Tages bekannt sind. Variablen: `min_price`, `max_price`, `average_price`, `cheapest_hour` (HH:MM).
- **Vertragspreise geändert** (Fest- oder variabler Vertrag): wenn sich ein Tarif bei My Luminus ändert (neuer Monat, neues Produkt). Variablen: `product`, `price`, `previous_price`.

Beispiel: „Wenn der Stundenpreis _negativ_ oder _niedrig_ ist, den Warmwasserbereiter einschalten“.

### Aktionen

- **Luminus-Preise aktualisieren**: liest Verträge und Markt neu. Ergebnisse: `meters`, `dynamic_meters`.
- **Aktuellen Preis abrufen**: der Preis eines Zählers in diesem Moment. Ergebnisse: `available`, `price`, `level`, `next_price`, `dynamic`.
- **Günstigste Stunden finden**: der günstigste Block von N aufeinanderfolgenden Stunden (dynamischer Vertrag). Ergebnisse: `found`, `start_time`, `end_time`, `start_date`, `average_price`. Beispiel: den Geschirrspüler auf `start_time` programmieren.

### Widget „Luminus-Preise“

Wählen Sie in den Widget-Einstellungen einen Zähler (sonst den ersten dynamischen Vertrag oder den ersten Zähler). Für einen dynamischen Vertrag: der Live-Preis der Stunde, die nächste Stunde, Tagesminimum und -maximum, die Preiskurve von heute und morgen, das Niveau der Stunde und die günstigste Stunde. Für einen Fest- oder variablen Vertrag: jeder Tarif und die Grundgebühr. Die Schaltfläche **Aktualisieren** liest My Luminus neu.

## Grenzen

- Luminus veröffentlicht keine API: Die Integration liest den Web-Kundenbereich My Luminus. Ändert Luminus seine Website, kann das Lesen fehlschlagen; der Verbindungsstatus zeigt es in der Konfiguration an.
- Der Verbrauch des Kontos wird noch nicht gelesen: Der Kundenbereich dokumentiert dafür keinen Zugangspunkt.
- Konten mit mehreren Geschäftspartnern (mehreren Adressen) lesen nur den aktiven Partner.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-luminus/issues).

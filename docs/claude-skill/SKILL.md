---
name: focustrack-dagoverzicht
description: Geeft een overzicht van wat de gebruiker vandaag of op een andere dag heeft gedaan, per klant/tenant en per dienst, op basis van FocusTrack AI en AIO Dashboard. Gebruik bij vragen als "kun je de AIO desktop app vragen wat ik vandaag heb gedaan", "waar heb ik gisteren aan gewerkt", "voor welke klanten was ik bezig", "urenoverzicht", "tijdregistratie", "hoeveel tijd heb ik aan <klant> besteed".
---

# FocusTrack-dagoverzicht (via AIO Dashboard / FocusTrack AI)

FocusTrack zit ingebouwd in AIO Dashboard (geen aparte service of poort). Het registreert elke seconde
het voorgrondvenster en je activiteit, weet binnen AIO welke dienst/pagina/vaste klant actief is, en koppelt
de tijd aan klanten (vaste klant op de dienst, klantnaam of trefwoord in titel/domein). AIO schrijft elke
minuut het dagoverzicht van vandaag naar `%APPDATA%\AIO Dashboard\focustrack\export\`. Deze skill leest
die bestanden; er wordt niets gewijzigd.

## Zo werkt het

1. Draai het script:

   ```
   python "%USERPROFILE%\.claude\skills\focustrack-dagoverzicht\dagoverzicht.py"
   ```

   Opties: `--date 2026-10-29` (andere dag), `--days 5` (laatste 5 dagen, met totaal per klant),
   `--json` (ruwe gegevens, alleen nodig als je zelf wilt rekenen).
   Datum van vandaag/gisteren: reken zelf om naar `YYYY-MM-DD`.

2. Toon het resultaat netjes in het Nederlands:
   - begin met één zin met de totalen (productieve tijd, tijd voor klanten, niet toegewezen);
   - de tabel per klant (tijd, diensten, meest gezien), tijdlijn daaronder;
   - noem expliciet voor welke klant/tenant de gebruiker bezig was als dat uit de data blijkt
     (bijv. "RMM — Acme BV, 1u 20m");
   - sluit af met de "Let op"-punten uit het script, als die er zijn.

3. Wees eerlijk over onzekerheid: tijd onder "Niet toegewezen", "Onbekend" of een lage klantzekerheid
   is niet aan een klant gekoppeld. Verzin geen klantnamen. Stel bij "mogelijke nieuwe klanten" voor
   om die in FocusTrack (scherm Klanten) toe te voegen; voeg zelf niets toe.

## Als het script faalt

- "Geen FocusTrack-gegevens gevonden": AIO Dashboard draait niet of FocusTrack staat uit
  (Instellingen > Gedrag > FocusTrack). Oude FocusTrack-data kan daar ook geïmporteerd worden.
- Melding dat het overzicht oud is: AIO Dashboard draait niet; recente activiteit ontbreekt.
- Alles staat onder "Niet toegewezen": geef de gebruiker het advies om bij diensten een vaste klant in te stellen
  (Dienst bewerken > Klant) en klanten met trefwoorden aan te maken in FocusTrack (scherm Klanten).

## Privacy

Het overzicht bevat alleen aggregaten en de meest gezien paginatitels; geen screenshots, geen
volledige URL's. Praat niet over schermafbeeldingen tenzij de gebruiker erom vraagt.

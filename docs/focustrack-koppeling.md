# FocusTrack 4 in AIO Dashboard

Tijdregistratie die in AIO Dashboard zelf draait: geen aparte service, geen Python, geen poort. 

## Hoe het werkt
```
registratie ─ elke seconde ─▶ span (voorgrondvenster; in AIO: dienst, host, paginatitel, vaste klant)   append-only
               idle / lock ─▶ afk-laag (wordt afgetrokken, nooit een gat in de data)
leerlaag    ─ rule: patroon → klant, met gewicht. Elke correctie schrijft regels; ze zijn zichtbaar en ongedaan te maken
blokken     ─ worden berekend uit span + afk + regels + overrides (niet opgeslagen); handmatig wint altijd
```
- Eén begrip: **klant** (plus vaste `Intern` en `Privé`, die niet meetellen als klanturen).
- **Eerst raden, dan vragen:** een blok is `auto` (herkend), `voorstel` (best passende klant, nog niet zeker) of `onbekend` (inbox).
- **Leren:** je wijst één blok toe → de sterkste kenmerken (omgeving/tenant, website, ticketnummer-prefix, titelwoorden) worden regels.
  Het scherm zegt wat er geleerd is en je kunt het met één klik ongedaan maken. *Dag bevestigen* versterkt alles wat klopte.
- **Klantvoorstellen:** terugkerende namen in werk dat nog nergens bij hoort ("Initech" op 3 dagen, 40 minuten) worden voorgesteld;
  woorden die op bijna elke dag voorkomen (gereedschap, eigen bedrijf) en Windows-vensters tellen niet mee. *Maak klant* of *Negeer*.
- Blokregels: samenvoegen bij gelijke klant (gap ≤ 2 min), korte afleiding (< 90 s) tussen twee blokken van dezelfde klant verdwijnt,
  minimumblok 2 min, afwezig ≥ 20 min = pauze. Onbekend werk wordt per dienst/programma gegroepeerd.
- Alleen host en paginatitel worden bewaard, nooit de volledige URL. Woorden die je opgeeft worden in titels verborgen.

## In AIO
- **FocusTrack-icoon** (indigo ring) rechtsboven in de balk opent de schermen: Vandaag · Week · Klanten · Instellingen.
- **Dienst bewerken › Klant** maakt een dienst vast van één klant (ook `Intern` of `Privé`).
- **Instellingen › Gedrag › FocusTrack** zet de registratie aan of uit. De rest staat in het FocusTrack-scherm (Instellingen).
- Browser-extensie (optioneel, standaard uit; bron: `src/tt/ui/extensie`): FocusTrack › Instellingen › *Extensie installeren* zet de map klaar en zet de
  koppeling aan; op de website is dezelfde extensie als zip te downloaden. Opent `127.0.0.1:7601`, alleen voor de actieve tab, alleen extensie-origins.
  De extensie stuurt alleen het adres van de site (origin), geen pad en geen titel, en alleen als het browservenster vooraan staat.
- **Oude FocusTrack importeren**: FocusTrack › Instellingen. Werkt, klanten, trefwoorden en afwezigheid worden overgenomen.

## Claude Code
Skill `focustrack-dagoverzicht` leest `%APPDATA%\AIO Dashboard\focustrack\export\summary-YYYY-MM-DD.json` (vandaag elke minuut,
de 14 dagen ervoor eenmalig). Vraag: *"kun je de AIO desktop app vragen wat ik vandaag heb gedaan"*. Kopie in `docs/claude-skill/`.

## Bewust niet
Geen regeleditor als hoofdscherm, geen categorieën of productiviteitsscores, geen timers, geen AI-aanroepen of screenshots,
geen CSV/Excel-export.

## Tests
`npm test`: opslag-/engine-/API-/capture-tests (`test/tt-*.test.js`), linkregels, iconen en de pure helpers van de schermen.

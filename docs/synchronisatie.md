# Synchronisatie en back-up

## Wat wordt gesynchroniseerd
- **Instellingen, diensten (kleuren, eigen CSS/JS, donker/licht), werkruimten:** `services.json`. Dat bestand staat op de opslaglocatie
  (AIO Dashboard › Instellingen › Bestand › Locatie wijzigen). Kies op elke pc dezelfde map in OneDrive.
- **FocusTrack:** de map `focustrack-sync` naast `services.json`. Elke pc schrijft alleen zijn eigen submap
  (`<pcnaam>-<id>/`) en leest die van de andere pc's:
  - `state.json`: klanten, geleerde regels, handmatige toewijzingen, bevestigde dagen, verwijderingen;
  - `days/<datum>.json`: de ruwe registratie (vensters en afwezigheid) van die pc op die dag;
  - `device.json`: naam en id van de pc.
- De lokale database (`%APPDATA%\AIO Dashboard\focustrack\tijd.db`) blijft de werkkopie. OneDrive raakt nooit een open SQLite-bestand aan.

## Samenvoegen
- Klanten: op `uid`. Intern en Privé, of een klant die op twee pc's met dezelfde naam is gemaakt, worden samengevoegd; de nieuwste wijziging wint.
- Regels: samenvoegen, de zwaarste telt, "uit" volgt de nieuwste.
- Toewijzingen: samenvoegen, minus wat is verwijderd. Overlappen ze, dan wint de nieuwste.
- Registratie: de dagen van een andere pc worden als geheel vervangen en nooit opnieuw weggeschreven.
  Werk op twee pc's tegelijk telt één keer; afwezigheid telt alleen voor de pc waar die was.
- Elke minuut, bij het opstarten en bij afsluiten; "Nu synchroniseren" staat in FocusTrack › Instellingen.

## Back-up
Instellingen › Bestand › Exporteren maakt één bestand met alles (instellingen, diensten en alle FocusTrack-gegevens).
Importeren vervangt de instellingen en voegt FocusTrack samen met wat er al is; niets wordt dubbel toegevoegd.

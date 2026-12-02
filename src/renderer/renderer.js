'use strict';

const IS_MAC = !!(window.api && window.api.platform === 'darwin');
const CHROME_UA = navigator.userAgent;
document.documentElement.classList.add('plat-' + ((window.api && window.api.platform) || 'win32'));
const WEBVIEW_PRELOAD = new URL('../webview-preload.js', location.href).href;
const ACCENT_PRESETS = ['#2B84AE', '#5E6AD2', '#3B82F6', '#0EA5E9', '#0D9488', '#22C55E',
  '#F59E0B', '#EA580C', '#EF4444', '#EC4899', '#8B5CF6'];

// ---------- i18n ----------
const I18N = {
  nl: {
    tabAccount: 'Opslag', tabBackup: 'Back-up & updates', stAccount: 'Account', stLocal: 'Lokaal', stLocalTitle: 'Lokaal beheren', stLocalHint: 'Zonder account staan je diensten en instellingen in een bestand op deze pc, of in een map die je kiest (bijvoorbeeld in OneDrive). FocusTrack synchroniseert dan via de map focustrack-sync ernaast: zet dezelfde map op een andere pc en alles komt daar ook.', stLocalCopy: 'Deze pc bewaart een kopie van je account in dit bestand; de server is leidend zolang je verbonden bent.', stLocalNow: 'Nu in gebruik', stAccountNow: 'Nu in gebruik', acTitle: 'AIO-account', acHint: 'Verbind AIO Dashboard met je account om je diensten (met hun afbeeldingen), instellingen en FocusTrack op al je werkplekken gelijk te houden. Alles staat dan op de server; deze pc houdt een kopie en werkt ook zonder verbinding.', acKey: 'API-sleutel', acKeyHelp: 'Maak een sleutel op de website: klik rechtsboven op je account-bolletje › API-sleutels.', acConnect: 'Verbinden', acConnecting: 'Bezig met verbinden…', acDisconnect: 'Verbinding verbreken', acConnected: 'Verbonden: alles wordt nu gesynchroniseerd', acDisconnected: 'Verbinding verbroken', acDisconnectConfirm: 'Verbinding verbreken? Deze pc houdt zijn kopie, maar synchroniseert niet meer.', acKeyWeb: 'Sleutel maken op de website', acServer: 'Server', acEmail: 'E-mailadres', acPassword: 'Wachtwoord', acLogin: 'Inloggen', acLoggingIn: 'Bezig met inloggen…', acLogout: 'Afmelden', acSyncNow: 'Nu synchroniseren', acWeb: 'Website openen', acSignedIn: 'Verbonden als {e}', acThisPc: 'Deze werkplek: {n}', acLast: 'Laatst gesynchroniseerd: {t}', acNever: 'nog niet', acDevices: 'Werkplekken', acDevicesHint: 'Elke werkplek heeft een eigen kleur in FocusTrack, zodat je ziet waar je wat deed. Klik op een kleur om hem te wijzigen; dat kan ook op de website.', acThis: 'deze pc', acChooseTitle: 'Welke configuratie gebruiken?', acChooseText: 'Je account heeft {r} diensten, deze pc {l}. Welke wil je houden? De andere wordt vervangen (deze pc bewaart een .bak-kopie).', acUseServer: 'Die van je account', acUseServerSub: 'Deze pc neemt de diensten en instellingen van je account over.', acUseLocal: 'Die van deze pc', acUseLocalSub: 'Je account krijgt de diensten en instellingen van deze pc.', acLoggedIn: 'Ingelogd: alles wordt nu gesynchroniseerd', acLoggedOut: 'Afgemeld', acSynced: 'Gesynchroniseerd', acLogoutConfirm: 'Afmelden? Deze pc houdt zijn kopie, maar synchroniseert niet meer.', acColorSaved: 'Kleur opgeslagen', acOffline: 'Geen verbinding: {e}', frAccount: 'Verbinden met je account', frAccountSub: 'Met het serveradres en een API-sleutel van de website. Diensten, instellingen en FocusTrack komen van de server en blijven op al je werkplekken gelijk.', frLocal: 'Zonder account doorgaan', frLocalSub: 'Alles blijft in een bestand op deze pc of in een map die je kiest (bijvoorbeeld in OneDrive).', frBack: 'Terug',
    brand: 'AIO Dashboard', dnd: 'Niet storen', workspaces: 'Werkruimten', addService: 'Dienst toevoegen',
    settings: 'Instellingen', back: 'Terug', forward: 'Vooruit', reload: 'Herladen', home: 'Startpagina',
    openExternal: 'Openen in externe browser', welcomeBody: 'Al je web-diensten — WhatsApp, Teams, Gmail, Slack en honderden meer — op één plek. Je instellingen staan in een leesbaar bestand in je Documenten, niet in een online database.',
    svcThemeH: 'Donker / licht voor deze dienst', svcThemeHint: 'Automatisch volgt het thema van AIO Dashboard. Voor WhatsApp wordt de ingebouwde donkere stijl gebruikt, voor andere diensten Dark Reader.', svcThemeShort: 'Thema', autoShort: 'Auto',
    defaultSvcThemeH: 'Standaard voor diensten (donker / licht)', defaultSvcThemeHint: 'Geldt voor diensten waarvoor je niets hebt gekozen.',
    tabInject: 'CSS & JS', injectIntro: 'Wordt in elke dienst geladen, na de pagina zelf. Per dienst kan het extra via Bewerken of de rechtermuisknop. JavaScript heeft toegang tot de hele pagina: gebruik alleen code die je vertrouwt.',
    globalCssH: 'CSS voor alle diensten', globalJsH: 'JavaScript voor alle diensten', injectSvcH: 'Eigen CSS en JS voor deze dienst',
    injectJsHint: 'JS draait bij het laden van de pagina. Thema in je code: window.__AIO.dark en de gebeurtenis "aio-theme" (event.detail.dark).',
    darkCssH: 'CSS alleen in donkere modus', presetsH: 'Sjablonen', presetsHint: 'Worden één keer in het CSS/JS-veld van de passende dienst gezet, tussen markeringen. Daarna kun je ze daar aanpassen. "Opnieuw toepassen" vervangt alleen het gemarkeerde blok.', presetReapply: 'Opnieuw toepassen', presetReapplied: 'Opnieuw toegepast op diensten: ', presetNoService: 'Geen passende dienst gevonden', presetsNone: 'Geen.', injectApplied: 'Toegepast', 
    iconH: 'Pictogram', iconPick: 'Afbeelding kiezen…', iconReset: 'Standaard', iconFetch: 'Ophalen', iconUrlPh: 'https://… (link naar een afbeelding of een website)', iconFail: 'Dit pictogram kon niet worden gemaakt', iconBusy: 'Ophalen…', iconErr_http: 'De site gaf foutcode {s} en heeft geen los pictogram', iconErr_timeout: 'De site antwoordde niet op tijd', iconErr_net: 'De site is niet bereikbaar. Klopt het adres?', iconErr_none: 'Geen pictogram gevonden op dit adres', iconErr_big: 'Deze afbeelding is te groot (maximaal 1,5 MB)', iconErr_url: 'Dit is geen geldig adres', iconErr_type: 'Dit bestand is geen afbeelding', iconDrop: 'Sleep hier een afbeelding heen', iconHint: 'Kies of sleep een afbeelding, of haal er een op. Die blijft staan en synchroniseert mee. Standaard = het icoon van de website, dat wijzigt vanzelf mee.',
    frTitle: 'Welkom bij AIO Dashboard', frIntro: 'AIO Dashboard start voor het eerst op deze pc. Verbind met je account, dan staat alles (diensten, werkruimten, instellingen en FocusTrack) meteen klaar.', frOpen: 'Andere locatie openen', frOpenSub: 'Kies een map, bijvoorbeeld in OneDrive. Staat er een services.json, dan wordt die geladen (met FocusTrack uit focustrack-sync ernaast); anders komt er een nieuwe. Die map wordt je vaste locatie.', frBackup: 'Back-up terugzetten', frBackupSub: 'Kies een back-upbestand dat je met Exporteren hebt gemaakt.', frNew: 'Nieuwe configuratie', frNewSub: 'Begint leeg in je Documenten. De locatie kun je later wijzigen in Instellingen › Bestand.', frUseFound: 'Deze configuratie gebruiken', frUseFoundSub: 'Ga verder met wat er al op deze pc staat.', frFound: 'In {p} staat al een configuratie met {n} diensten.', frNoConfig: 'In deze map staat geen AIO-configuratie (services.json). Er is niets aangemaakt.', frOpened: 'Geopend: {n} diensten', frNotBackup: 'Dit is geen AIO-back-up',
    frNoBtn: 'Nee', frYesReload: 'Ja, herladen', frYesRepair: 'Ja, herstellen en laden', frFoundOk: 'Configuratie gevonden in {p}: {n} diensten en {w} werkruimten. Herladen?', frFoundBad: 'Configuratie gevonden in {p}, maar die lijkt beschadigd. Herstellen en laden?', frNewSubKeep: 'Begint leeg in je Documenten. Het gevonden bestand blijft bewaard als services.oud-….json.', frMakeHere: 'In {p} staat nog geen configuratie. Hier een nieuwe maken?', frMade: 'Nieuwe configuratie gemaakt', rpTitleDamaged: 'Configuratie beschadigd', rpTitleIncomplete: 'Configuratie onvolledig', rpTextDamaged: 'services.json kan niet worden gelezen. Er wordt niets opgeslagen tot dit is opgelost, zodat je gegevens niet worden overschreven.', rpTextIncomplete: 'services.json is leesbaar, maar er klopt iets niet in.', rpUnreadable: 'Het bestand is geen geldige JSON (afgebroken of met de hand verkeerd bewerkt).', rpNoServices: 'De lijst met diensten ontbreekt.', rpBadSettings: 'De instellingen zijn ongeldig.', rpBroken: '{n} dienst(en) zonder geldig adres.', rpNoIds: '{n} dienst(en) zonder id.', rpDupIds: '{n} dienst(en) met een dubbel id.', rpDangling: '{n} verwijzing(en) in werkruimten naar diensten die niet bestaan.', rpFromBackup: 'Voorstel: de automatische back-up van {t} terugzetten ({n} diensten, {w} werkruimten).', rpFromStructure: 'Voorstel: de fouten rechtzetten ({n} diensten, {w} werkruimten blijven over).', rpFromRescue: 'Voorstel: redden wat nog heel is ({n} diensten, {w} werkruimten).', rpNone: 'Er is niets bruikbaars terug te halen. Open de map om het bestand zelf te bekijken.', rpFix: 'Herstellen en laden', rpSkip: 'Niet nu', rpDone: 'Hersteld: {n} diensten geladen. Het origineel staat ernaast als services.corrupt-….json.',
    welcomeAdd: 'Eerste dienst toevoegen', searchServices: 'Zoek in 400+ diensten…', ownService: 'Eigen dienst',
    name: 'Naam', add: 'Toevoegen', editService: 'Dienst bewerken', zoom: 'Zoom', enabled: 'Ingeschakeld',
    notifications: 'Meldingen toestaan', muted: 'Geluid dempen', darkModeSvc: 'Donkere modus (forceren)',
    keepAwake: 'Wakker houden (nooit in slaapstand)', pinEnd: 'Rechts uitlijnen (aan het eind van de balk)', pinToggle: 'Rechts uitlijnen', pinEndV: 'Onderaan uitlijnen (aan het eind van de balk)', pinToggleV: 'Onderaan uitlijnen', save: 'Opslaan', delete: 'Verwijderen',
    tabLook: 'Weergave', tabBehave: 'Gedrag', tabWs: 'Werkruimten', tabFile: 'Bestand', theme: 'Thema',
    dark: 'Donker', light: 'Licht', language: 'Taal', accent: 'Accentkleur', custom: 'Eigen',
    sidebarPos: 'Positie', sidebarH: 'Menubalk', awTitle: 'Welkom terug', awText: 'Je was {d} weg ({van}–{tot}). Wat deed je in die tijd?', awPause: 'Pauze', awPauseSub: 'Telt niet mee', awClient: 'Bij een klant', awClientSub: 'Afspraak, bezoek of telefoon', awIntern: 'Intern', awInternSub: 'Overleg, administratie', awPrive: 'Privé', awPriveSub: 'Telt als privé', awSearch: 'Zoek klant…', awLater: 'Later', awNone: 'Geen klant gevonden', awSaved: 'Opgeslagen in FocusTrack', updAskTitle: 'Versie {v} is beschikbaar', updAskText: 'Je gebruikt versie {c}. Wil je de nieuwe versie downloaden en installeren?', updNo: 'Nee', updYes: 'Ja, bijwerken', updDlTitle: 'Versie {v} downloaden', updDlText: 'Even geduld, de update wordt gedownload.', updOf: '{a} van {b} MB', updInstTitle: 'Versie {v} installeren', updInstText: 'AIO Dashboard sluit nu en start na de installatie vanzelf opnieuw.', updSavedTitle: 'Update gedownload', updSavedText: 'Het bestand staat in je map Downloads. Pak het uit en zet AIO Dashboard in Apps.', updFailTitle: 'Bijwerken mislukt', updClose: 'Sluiten', backdrop: 'Achtergrond', backdropHint: 'Rondom het venster', bgSubtle: 'Subtiel', bgSolid: 'Effen', bgGradient: 'Verloop', bgImage: 'Afbeelding', bgPick: 'Kiezen…', bgRemove: 'Verwijderen', bgImageHint: 'Alleen zichtbaar langs de rand van het venster', bgNoImage: 'Nog geen afbeelding gekozen', bgReadFail: 'Kon de afbeelding niet lezen', bgInherit: 'Zoals Alles', bgForAll: 'Voor Alles en werkruimten zonder eigen achtergrond', bgForWs: 'Voor werkruimte {n}', bgPresets: 'Of kies een standaard achtergrond', ieTitle: 'Afbeelding aanpassen', ieHint: 'Sleep om te verschuiven, scroll of gebruik de schuif om te zoomen. Het donkere vlak is waar de app komt; alleen de rand eromheen blijft zichtbaar.', ieZoom: 'Zoom', ieBlur: 'Vervagen', ieBright: 'Helderheid', ieReset: 'Herstellen', ieCancel: 'Annuleren', ieApply: 'Toepassen', ieEdit: 'Aanpassen…', wsSummary: '{n} diensten · achtergrond: {b}', wsActive: 'Actief', wsName: 'Naam', wsColours: 'Kleuren', bgWsHint: 'Zoals Alles volgt de achtergrond die je bij Weergave kiest.', wsDelete: 'Werkruimte verwijderen', wsDelConfirm: 'Werkruimte "{n}" verwijderen? De diensten zelf blijven bestaan.', wsDone: 'Gereed', wsHint2: 'Klik op een werkruimte om naam, kleuren, achtergrond en diensten in te stellen. Wissel via het lagen-icoon in de balk.', customCssHint: 'Voor het uiterlijk van AIO Dashboard zelf.', left: 'Links', right: 'Rechts', top: 'Boven', bottom: 'Onder',
    navBar: 'Navigatiebalk', off: 'Uit', auto: 'Automatisch', on: 'Altijd', iconSize: 'Pictogramgrootte',
    small: 'Klein', normal: 'Normaal', large: 'Groot', display: 'Weergave',
    showNames: 'Dienstnamen tonen in de balk (bij links/rechts)', showBrand: 'Logo tonen in de balk',
    customCssH: 'Eigen CSS', apply: 'Toepassen', unreadH: 'Ongelezen & meldingen',
    showUnread: 'Ongelezen-badges tonen (op basis van de paginatitel)', dndOpt: 'Niet storen (meldingen & geluid uit)',
    servicesH: 'Diensten', showDisabled: 'Uitgeschakelde diensten tonen (gedimd)',
    hibernate: 'Inactieve diensten in slaapstand zetten', after: 'Na', minutes: 'minuten',
    reloadResume: 'Herladen na ontwaken uit slaapstand', reloadEvery: 'Automatisch herladen elke', hours: 'uur (0 = uit)',
    spellH: 'Spellingcontrole', spellOn: 'Spellingcontrole inschakelen', spellLangs: 'Talen (komma-gescheiden)',
    trayH: 'Systeemvak (tray)', showTray: 'Pictogram in systeemvak tonen', closeTray: 'Bij sluiten verbergen naar systeemvak',
    minTray: 'Bij minimaliseren verbergen naar systeemvak', startupH: 'Opstarten', autostart: 'Starten met Windows',
    startMin: 'Geminimaliseerd starten', shortcutsH: 'Sneltoetsen',
    shortcutsBody: 'Ctrl+1..9 wisselt van dienst · Ctrl+Tab volgende · Ctrl+Shift+Tab vorige · Ctrl +/−/0 zoom',
    wsHint: 'Maak werkruimten aan, selecteer er een, en vink hieronder de diensten aan die erin horen. Wissel via het lagen-icoon in de balk.',
    wsAssignTitle: 'Diensten in werkruimte', wsSelect: 'Selecteer hierboven een werkruimte.',
    wsNoServices: 'Je hebt nog geen diensten — voeg eerst diensten toe.', wsNone: 'Nog geen werkruimten. Maak er hieronder een aan.',
    newWsName: 'Naam nieuwe werkruimte…', configFile: 'Configuratiebestand',
    configHint: 'Al je diensten en instellingen staan in dit bestand. Je mag het met de hand bewerken.',
    openFolder: 'Map openen', changeLocation: 'Locatie wijzigen…', importExport: 'Importeren & exporteren',
    restoreAllConfirm: 'Alle instellingen en diensten in deze app worden vervangen door die uit de back-up. FocusTrack-gegevens worden samengevoegd met wat er al is. Doorgaan?', ftRows: 'registraties', ftOffShort: 'staat uit, niet hersteld',
    importHint: 'Een back-up bevat alles: instellingen, diensten (kleuren, CSS/JS, donker/licht), werkruimten en FocusTrack. Je kunt ook een Ferdium-export (.ferdium-data) importeren.', import: 'Importeren…', export: 'Exporteren…',
    updatesH: 'Updates', updateUrlLabel: 'Update-URL', checkUpdates: 'Controleren op updates', autoCheck: 'Bij opstarten controleren',
    noUpdateUrl: 'Geen update-URL ingesteld', updateFail: 'Kon niet controleren op updates', upToDate: 'Je hebt de nieuwste versie', checking: 'Controleren…', updNeedAccount: 'Verbind eerst met je account (Opslag) om updates te controleren',
    editEllipsis: 'Bewerken…', toggleEnabled: 'In-/uitschakelen', toHome: 'Naar startpagina',
    allServices: 'Alles', wsAccent: 'Accentkleur van deze werkruimte', wsAccent2: 'Tweede kleur (verloop)', wsGrad: 'Verloop met een tweede kleur aan/uit', gradTo: 'Verloop naar', manageWs: 'Beheer werkruimten…', addToDict: '',
    saved: 'Opgeslagen', deleted: 'verwijderd', locationChanged: 'Locatie gewijzigd', cssApplied: 'CSS toegepast',
    reloaded: 'Configuratie opnieuw geladen', imported: 'diensten geïmporteerd', noImport: 'Geen diensten gevonden om te importeren',
    backupRestored: 'Back-up hersteld', backupExported: 'Back-up geëxporteerd', invalidFile: 'Ongeldig bestand',
    readError: 'Kon bestand niet lezen: ', fillUrl: 'Vul een URL in', fillValue: 'Vul een geldige waarde in',
    giveName: 'Geef een naam op', disabledToast: 'Dienst is uitgeschakeld', servicesAvail: 'diensten beschikbaar — typ om te zoeken',
    results: 'resultaten', defaultLoc: 'Dit is de standaardlocatie (map Documenten).', customLoc: 'Aangepaste locatie.',
    saveFail: 'Opslaan mislukt: ', configErr: 'Config-fout: ', linksH: 'Externe links', linksHint: "Toepassingen waarvoor je 'Altijd toestaan' hebt gekozen. Verwijder een regel om weer te vragen.", noRules: 'Nog geen onthouden toepassingen.', ruleAllow: 'toegestaan', ruleDeny: 'geblokkeerd', paletteSearch: 'Ga naar een dienst of voer een opdracht uit…', cmdSettings: 'Instellingen openen', cmdAdd: 'Dienst toevoegen', cmdDnd: 'Niet storen aan/uit', cmdReloadAll: 'Actieve dienst herladen', noMatch: 'Geen resultaten', ftExtBusy: 'poort 7601 is bezet (sluit de oude FocusTrack-agent)', ftHint: 'Alle instellingen van FocusTrack (afwezigheid, privacy, oude data importeren) vind je in het FocusTrack-scherm zelf.', ftRunning: 'FocusTrack registreert', ftStopped: 'FocusTrack staat uit', ftExtOn: 'extensie-poort 7601 open', ftExt: 'Browser-extensie ondersteunen (opent poort 7601, alleen op deze pc)', ftImport: 'Importeren uit bestaande FocusTrack…', ftExport: 'Dagoverzichten (voor Claude) openen', ftImported: 'Geïmporteerd', ftCustomers: 'klanten', ftImportFail: 'Importeren mislukt', ftEnable: 'FocusTrack', ftOpen: 'FocusTrack openen', ftRetry: 'Opnieuw proberen', ftStarting: 'FocusTrack wordt gestart…', customerLabel: 'Klant (vast, optioneel)', customerPh: 'bijv. Acme BV, Intern of Privé', customerHint: 'Alle tijd in deze dienst telt voor deze klant in FocusTrack. Leeg laten als de klant uit de pagina blijkt (bijv. een RMM of mailbox).', trackH: 'FocusTrack', trackOn: 'Activiteit delen met FocusTrack (welke dienst/pagina je gebruikt)', trackUrl: 'FocusTrack-adres', trackConnected: 'Verbonden met FocusTrack', trackDown: 'FocusTrack reageert niet (start het via het FocusTrack-icoon)', trackOff: 'Delen staat uit', saveBlocked: 'services.json is onleesbaar — niets opgeslagen. Herstel het bestand of importeer een back-up.',
  },
  en: {
    tabAccount: 'Storage', tabBackup: 'Backup & updates', stAccount: 'Account', stLocal: 'Local', stLocalTitle: 'Manage locally', stLocalHint: 'Without an account your services and settings live in a file on this PC, or in a folder you choose (e.g. in OneDrive). FocusTrack then syncs via the focustrack-sync folder next to it: pick the same folder on another PC and everything shows up there too.', stLocalCopy: 'This PC keeps a copy of your account in this file; the server leads while you are connected.', stLocalNow: 'In use now', stAccountNow: 'In use now', acTitle: 'AIO account', acHint: 'Connect AIO Dashboard to your account to keep your services (with their images), settings and FocusTrack the same on all your workplaces. Everything is kept on the server; this PC keeps a copy and also works offline.', acKey: 'API key', acKeyHelp: 'Make a key on the website: click your account button top right › API keys.', acConnect: 'Connect', acConnecting: 'Connecting…', acDisconnect: 'Disconnect', acConnected: 'Connected: everything is synced now', acDisconnected: 'Disconnected', acDisconnectConfirm: 'Disconnect? This PC keeps its copy but no longer syncs.', acKeyWeb: 'Make a key on the website', acServer: 'Server', acEmail: 'Email', acPassword: 'Password', acLogin: 'Sign in', acLoggingIn: 'Signing in…', acLogout: 'Sign out', acSyncNow: 'Sync now', acWeb: 'Open website', acSignedIn: 'Connected as {e}', acThisPc: 'This workplace: {n}', acLast: 'Last synced: {t}', acNever: 'not yet', acDevices: 'Workplaces', acDevicesHint: 'Each workplace has its own colour in FocusTrack, so you can see where you did what. Click a colour to change it; the website can do that too.', acThis: 'this PC', acChooseTitle: 'Which configuration?', acChooseText: 'Your account has {r} services, this PC {l}. Which do you want to keep? The other one is replaced (this PC keeps a .bak copy).', acUseServer: 'The one from your account', acUseServerSub: 'This PC takes over the services and settings of your account.', acUseLocal: 'The one on this PC', acUseLocalSub: 'Your account gets the services and settings of this PC.', acLoggedIn: 'Signed in: everything is synced now', acLoggedOut: 'Signed out', acSynced: 'Synced', acLogoutConfirm: 'Sign out? This PC keeps its copy but no longer syncs.', acColorSaved: 'Colour saved', acOffline: 'No connection: {e}', frAccount: 'Connect to your account', frAccountSub: 'With the server address and an API key from the website. Services, settings and FocusTrack come from the server and stay the same on all your workplaces.', frLocal: 'Continue without an account', frLocalSub: 'Everything stays in a file on this PC or in a folder you choose (e.g. in OneDrive).', frBack: 'Back',
    brand: 'AIO Dashboard', dnd: 'Do not disturb', workspaces: 'Workspaces', addService: 'Add service',
    settings: 'Settings', back: 'Back', forward: 'Forward', reload: 'Reload', home: 'Home page',
    openExternal: 'Open in external browser', welcomeBody: 'All your web services — WhatsApp, Teams, Gmail, Slack and hundreds more — in one place. Your settings live in a readable file in your Documents, not in an online database.',
    svcThemeH: 'Dark / light for this service', svcThemeHint: 'Automatic follows the AIO Dashboard theme. WhatsApp uses its built-in dark style, other services use Dark Reader.', svcThemeShort: 'Theme', autoShort: 'Auto',
    defaultSvcThemeH: 'Default for services (dark / light)', defaultSvcThemeHint: 'Applies to services you have not set.',
    tabInject: 'CSS & JS', injectIntro: 'Loaded into every service after the page itself. Per service it can be added via Edit or the right-click menu. JavaScript can access the whole page: only use code you trust.',
    globalCssH: 'CSS for all services', globalJsH: 'JavaScript for all services', injectSvcH: 'Custom CSS and JS for this service',
    injectJsHint: 'JS runs when the page loads. Theme in your code: window.__AIO.dark and the "aio-theme" event (event.detail.dark).',
    darkCssH: 'CSS only in dark mode', presetsH: 'Templates', presetsHint: 'Copied once into the CSS/JS fields of the matching service, between markers. After that you can edit them there. "Apply again" only replaces the marked block.', presetReapply: 'Apply again', presetReapplied: 'Applied again on services: ', presetNoService: 'No matching service found', presetsNone: 'None.', injectApplied: 'Applied', 
    iconH: 'Icon', iconPick: 'Choose image…', iconReset: 'Default', iconFetch: 'Fetch', iconUrlPh: 'https://… (link to an image or a website)', iconFail: 'Could not make this icon', iconBusy: 'Fetching…', iconErr_http: 'The site returned error {s} and has no separate icon', iconErr_timeout: 'The site did not answer in time', iconErr_net: 'The site cannot be reached. Is the address right?', iconErr_none: 'No icon found at this address', iconErr_big: 'This image is too large (1.5 MB at most)', iconErr_url: 'This is not a valid address', iconErr_type: 'This file is not an image', iconDrop: 'Drop an image here', iconHint: 'Choose or drop an image, or fetch one. It stays and syncs. Default = the site\'s own icon, which follows changes by itself.',
    frTitle: 'Welcome to AIO Dashboard', frIntro: 'This is the first time AIO Dashboard starts on this PC. Connect to your account and everything (services, workspaces, settings and FocusTrack) is ready right away.', frOpen: 'Open existing', frOpenSub: 'Choose the folder with your services.json, e.g. in OneDrive. Services, workspaces and FocusTrack (the focustrack-sync folder next to it) come along.', frBackup: 'Restore a backup', frBackupSub: 'Choose a backup file you made with Export.', frNew: 'Start fresh', frNewSub: 'Empty start in your Documents. You can change the location later in Settings › File.', frUseFound: 'Use this configuration', frUseFoundSub: 'Continue with what is already on this PC.', frFound: '{p} already holds a configuration with {n} services.', frNoConfig: 'This folder has no AIO configuration (services.json). Nothing was created.', frOpened: 'Opened: {n} services', frNotBackup: 'This is not an AIO backup',
    frNoBtn: 'No', frYesReload: 'Yes, reload', frYesRepair: 'Yes, repair and load', frFoundOk: 'Configuration found in {p}: {n} services and {w} workspaces. Reload it?', frFoundBad: 'Configuration found in {p}, but it looks damaged. Repair and load it?', frNewSubKeep: 'Starts empty in your Documents. The file that was found is kept as services.oud-….json.', frMakeHere: 'There is no configuration in {p} yet. Create a new one here?', frMade: 'New configuration created', rpTitleDamaged: 'Configuration damaged', rpTitleIncomplete: 'Configuration incomplete', rpTextDamaged: 'services.json cannot be read. Nothing is saved until this is solved, so your data is not overwritten.', rpTextIncomplete: 'services.json can be read, but something in it is wrong.', rpUnreadable: 'The file is not valid JSON (cut off, or edited by hand).', rpNoServices: 'The list of services is missing.', rpBadSettings: 'The settings are invalid.', rpBroken: '{n} service(s) without a valid address.', rpNoIds: '{n} service(s) without an id.', rpDupIds: '{n} service(s) with a duplicate id.', rpDangling: '{n} workspace link(s) to services that do not exist.', rpFromBackup: 'Proposal: restore the automatic backup from {t} ({n} services, {w} workspaces).', rpFromStructure: 'Proposal: fix the errors ({n} services, {w} workspaces remain).', rpFromRescue: 'Proposal: rescue what is still whole ({n} services, {w} workspaces).', rpNone: 'Nothing usable can be recovered. Open the folder to look at the file yourself.', rpFix: 'Repair and load', rpSkip: 'Not now', rpDone: 'Repaired: {n} services loaded. The original is next to it as services.corrupt-….json.',
    welcomeAdd: 'Add your first service', searchServices: 'Search 400+ services…', ownService: 'Custom service',
    name: 'Name', add: 'Add', editService: 'Edit service', zoom: 'Zoom', enabled: 'Enabled',
    notifications: 'Allow notifications', muted: 'Mute audio', darkModeSvc: 'Dark mode (force)',
    keepAwake: 'Keep awake (never hibernate)', pinEnd: 'Align right (at the end of the bar)', pinToggle: 'Align right', pinEndV: 'Align at the bottom (end of the bar)', pinToggleV: 'Align at the bottom', save: 'Save', delete: 'Delete',
    tabLook: 'Appearance', tabBehave: 'Behaviour', tabWs: 'Workspaces', tabFile: 'File', theme: 'Theme',
    dark: 'Dark', light: 'Light', language: 'Language', accent: 'Accent colour', custom: 'Custom',
    sidebarPos: 'Position', sidebarH: 'Sidebar', awTitle: 'Welcome back', awText: 'You were away for {d} ({van}–{tot}). What were you doing?', awPause: 'Break', awPauseSub: 'Not counted', awClient: 'At a client', awClientSub: 'Meeting, visit or call', awIntern: 'Internal', awInternSub: 'Meeting, admin', awPrive: 'Private', awPriveSub: 'Counted as private', awSearch: 'Search client…', awLater: 'Later', awNone: 'No client found', awSaved: 'Saved in FocusTrack', updAskTitle: 'Version {v} is available', updAskText: 'You are on version {c}. Download and install the new version?', updNo: 'No', updYes: 'Yes, update', updDlTitle: 'Downloading version {v}', updDlText: 'Please wait while the update downloads.', updOf: '{a} of {b} MB', updInstTitle: 'Installing version {v}', updInstText: 'AIO Dashboard closes now and starts again by itself after the installation.', updSavedTitle: 'Update downloaded', updSavedText: 'The file is in your Downloads folder. Unzip it and move AIO Dashboard to Applications.', updFailTitle: 'Update failed', updClose: 'Close', backdrop: 'Background', backdropHint: 'Around the window', bgSubtle: 'Subtle', bgSolid: 'Solid', bgGradient: 'Gradient', bgImage: 'Image', bgPick: 'Choose…', bgRemove: 'Remove', bgImageHint: 'Only visible along the edge of the window', bgNoImage: 'No image chosen yet', bgReadFail: 'Could not read the image', bgInherit: 'Same as All', bgForAll: 'For All and workspaces without their own background', bgForWs: 'For workspace {n}', bgPresets: 'Or pick a standard background', ieTitle: 'Adjust image', ieHint: 'Drag to move, scroll or use the slider to zoom. The dark area is where the app sits; only the edge around it stays visible.', ieZoom: 'Zoom', ieBlur: 'Blur', ieBright: 'Brightness', ieReset: 'Reset', ieCancel: 'Cancel', ieApply: 'Apply', ieEdit: 'Adjust…', wsSummary: '{n} services · background: {b}', wsActive: 'Active', wsName: 'Name', wsColours: 'Colours', bgWsHint: 'Same as All follows the background you choose under Appearance.', wsDelete: 'Delete workspace', wsDelConfirm: 'Delete workspace "{n}"? The services themselves are kept.', wsDone: 'Done', wsHint2: 'Click a workspace to set its name, colours, background and services. Switch via the layers icon in the bar.', customCssHint: 'For the look of AIO Dashboard itself.', left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom',
    navBar: 'Navigation bar', off: 'Off', auto: 'Automatic', on: 'Always', iconSize: 'Icon size',
    small: 'Small', normal: 'Normal', large: 'Large', display: 'Display',
    showNames: 'Show service names in the bar (left/right)', showBrand: 'Show logo in the bar',
    customCssH: 'Custom CSS', apply: 'Apply', unreadH: 'Unread & notifications',
    showUnread: 'Show unread badges (based on page title)', dndOpt: 'Do not disturb (mute notifications & sound)',
    servicesH: 'Services', showDisabled: 'Show disabled services (dimmed)',
    hibernate: 'Hibernate inactive services', after: 'After', minutes: 'minutes',
    reloadResume: 'Reload after waking from sleep', reloadEvery: 'Auto-reload every', hours: 'hours (0 = off)',
    spellH: 'Spellcheck', spellOn: 'Enable spellcheck', spellLangs: 'Languages (comma-separated)',
    trayH: 'System tray', showTray: 'Show tray icon', closeTray: 'Hide to tray on close',
    minTray: 'Hide to tray on minimise', startupH: 'Startup', autostart: 'Launch with Windows',
    startMin: 'Start minimised', shortcutsH: 'Shortcuts',
    shortcutsBody: 'Ctrl+1..9 switch service · Ctrl+Tab next · Ctrl+Shift+Tab previous · Ctrl +/−/0 zoom',
    wsHint: 'Create workspaces, select one, and tick the services that belong in it below. Switch via the layers icon in the bar.',
    wsAssignTitle: 'Services in workspace', wsSelect: 'Select a workspace above.',
    wsNoServices: 'You have no services yet — add services first.', wsNone: 'No workspaces yet. Create one below.',
    newWsName: 'New workspace name…', configFile: 'Configuration file',
    configHint: 'All your services and settings live in this file. You may edit it by hand.',
    openFolder: 'Open folder', changeLocation: 'Change location…', importExport: 'Import & export',
    restoreAllConfirm: 'All settings and services in this app will be replaced by the ones in the backup. FocusTrack data is merged with what is already there. Continue?', ftRows: 'records', ftOffShort: 'is off, not restored',
    importHint: 'Import your Ferdium export (.ferdium-data) or an AIO backup.', import: 'Import…', export: 'Export…',
    updatesH: 'Updates', updateUrlLabel: 'Update URL', checkUpdates: 'Check for updates', autoCheck: 'Check on startup',
    noUpdateUrl: 'No update URL set', updateFail: 'Could not check for updates', upToDate: "You're on the latest version", checking: 'Checking…', updNeedAccount: 'Connect to your account first (Storage) to check for updates',
    editEllipsis: 'Edit…', toggleEnabled: 'Enable/disable', toHome: 'Go to home page',
    allServices: 'All', wsAccent: 'Accent colour of this workspace', wsAccent2: 'Second colour (gradient)', wsGrad: 'Gradient with a second colour on/off', gradTo: 'Gradient to', manageWs: 'Manage workspaces…',
    saved: 'Saved', deleted: 'deleted', locationChanged: 'Location changed', cssApplied: 'CSS applied',
    reloaded: 'Configuration reloaded', imported: 'services imported', noImport: 'No services found to import',
    backupRestored: 'Backup restored', backupExported: 'Backup exported', invalidFile: 'Invalid file',
    readError: 'Could not read file: ', fillUrl: 'Enter a URL', fillValue: 'Enter a valid value',
    giveName: 'Enter a name', disabledToast: 'Service is disabled', servicesAvail: 'services available — type to search',
    results: 'results', defaultLoc: 'This is the default location (Documents folder).', customLoc: 'Custom location.',
    saveFail: 'Save failed: ', configErr: 'Config error: ', linksH: 'External links', linksHint: "Apps you chose 'Always allow' for. Remove a rule to be asked again.", noRules: 'No remembered apps yet.', ruleAllow: 'allowed', ruleDeny: 'blocked', paletteSearch: 'Go to a service or run a command…', cmdSettings: 'Open settings', cmdAdd: 'Add service', cmdDnd: 'Toggle do not disturb', cmdReloadAll: 'Reload active service', noMatch: 'No results', ftExtBusy: 'port 7601 is in use (close the old FocusTrack agent)', ftHint: 'All FocusTrack settings (away time, privacy, importing old data) are in the FocusTrack screen itself.', ftRunning: 'FocusTrack is tracking', ftStopped: 'FocusTrack is off', ftExtOn: 'extension port 7601 open', ftExt: 'Support the browser extension (opens port 7601, this PC only)', ftImport: 'Import from existing FocusTrack…', ftExport: 'Open daily summaries (for Claude)', ftImported: 'Imported', ftCustomers: 'customers', ftImportFail: 'Import failed', ftEnable: 'FocusTrack', ftOpen: 'Open FocusTrack', ftRetry: 'Try again', ftStarting: 'Starting FocusTrack…', customerLabel: 'Customer (fixed, optional)', customerPh: 'e.g. Acme BV, Internal or Personal', customerHint: 'All time in this service counts for this customer in FocusTrack. Leave empty when the customer shows in the page (e.g. an RMM or mailbox).', trackH: 'FocusTrack', trackOn: 'Share activity with FocusTrack (which service/page you use)', trackUrl: 'FocusTrack address', trackConnected: 'Connected to FocusTrack', trackDown: 'FocusTrack is not responding (start it via the FocusTrack icon)', trackOff: 'Sharing is off', saveBlocked: 'services.json is unreadable — nothing saved. Fix the file or import a backup.',
  },
};
function lang() { return I18N[settings().language] ? settings().language : 'nl'; }
function t(key) { return (I18N[lang()][key] != null) ? I18N[lang()][key] : (I18N.nl[key] != null ? I18N.nl[key] : key); }
function applyLanguage() {
  document.documentElement.lang = lang();
  const vertical = !state.config.settings || ['left', 'right'].includes(state.config.settings.sidebarPosition);
  document.querySelectorAll('[data-i18n]').forEach((e) => { const k = e.dataset.i18n; e.textContent = t(vertical && (k === 'pinEnd' || k === 'pinToggle') ? k + 'V' : k); });
  document.querySelectorAll('[data-i18n-title]').forEach((e) => { e.title = t(e.dataset.i18nTitle); if (!e.textContent.trim()) e.setAttribute('aria-label', e.title); });
  document.querySelectorAll('[data-i18n-ph]').forEach((e) => { e.placeholder = t(e.dataset.i18nPh); if (!e.closest('label')) e.setAttribute('aria-label', e.placeholder); });
}

window.addEventListener('error', (e) => { try { console.error('WERR', e.message, e.filename + ':' + e.lineno); } catch (_) {} });
window.addEventListener('unhandledrejection', (e) => { try { console.error('WREJ', (e.reason && e.reason.stack) || String(e.reason)); } catch (_) {} });

const state = {
  config: { version: 1, settings: {}, services: [], workspaces: [] },
  catalog: [], favicons: {}, unread: {}, titleCount: {}, notif: {}, lastActive: {}, lastReload: {},
  ctxTargetId: null, editTargetId: null, inputEntry: null, darkReaderCode: '', wsEditId: null, version: '0',
};

function verGt(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y; }
  return false;
}
const webviews = new Map();
const ft = { open: false, wv: null, loadedTheme: null, ready: false };
const pageTitles = {};
let saveTimer = null;
let maintTimer = null;

const el = (id) => document.getElementById(id);
function uuid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.floor(Math.random() * 1e6); }
function nowMs() { return Date.now(); }
function colorFor(name) { let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360; return `hsl(${h}, 45%, 42%)`; }
function initial(name) { return (name || '?').trim().charAt(0).toUpperCase(); }
function toast(msg) { const el0 = el('toast'); el0.textContent = msg; el0.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(() => el0.classList.add('hidden'), 2800); }
const isShown = (x) => x.offsetParent !== null || getComputedStyle(x).position === 'fixed';
const focusables = (m) => [...m.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(isShown);
/** The open dialog that is painted on top: highest z-index, on a tie the later one in the document. */
function topModal() {
  let top = null, tz = -1;
  for (const m of document.querySelectorAll('.modal:not(.hidden):not(.closing)')) { const z = parseInt(getComputedStyle(m).zIndex, 10) || 0; if (z >= tz) { top = m; tz = z; } }
  return top;
}

function settings() { return state.config.settings; }
function workspaces() { return state.config.workspaces; }

function ensureDefaults() {
  const s = state.config.settings || (state.config.settings = {});
  const d = {
    theme: 'dark', accent: '#2B84AE', sidebarPosition: 'left', protocolRules: {}, focustrackEnabled: true, showServiceNames: false, customCss: '', defaultServiceTheme: 'light', globalCss: '', globalJs: '',
    unreadBadges: true, hibernate: false, hibernateMinutes: 10, showTray: true, closeToTray: false,
    minimizeToTray: false, navBar: 'off', showBrand: true, iconSize: 'normal', autostart: false,
    startMinimized: false, zoomLevel: 1, spellcheck: true, spellLangs: 'nl,en-US', showDisabled: true,
    dnd: false, reloadOnResume: false, reloadAfterHours: 0, language: 'nl',
  };
  for (const k in d) if (s[k] === undefined) s[k] = d[k];
  if (!Array.isArray(state.config.services)) state.config.services = [];
  if (!Array.isArray(state.config.workspaces)) state.config.workspaces = [];
}

function servicesSorted() { return [...state.config.services].sort((a, b) => (a.order || 0) - (b.order || 0)); }
function findService(id) { return state.config.services.find((s) => s.id === id) || null; }
function activeWorkspace() { return workspaces().find((w) => w.id === settings().activeWorkspaceId) || null; }
function visibleServices() {
  const ws = activeWorkspace();
  let list = servicesSorted();
  if (ws) list = list.filter((s) => (ws.serviceIds || []).includes(s.id));
  if (!settings().showDisabled) list = list.filter((s) => !s.disabled);
  return list;
}

// ---------- colors ----------
function hexToRgb(hex) { hex = (hex || '').replace('#', ''); if (hex.length === 3) hex = hex.split('').map((c) => c + c).join(''); const n = parseInt(hex || '5E6AD2', 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHex(r, g, b) { return '#' + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join(''); }
function mix(hex, tg, a) { const [r, g, b] = hexToRgb(hex); return rgbToHex(r + (tg[0] - r) * a, g + (tg[1] - g) * a, b + (tg[2] - b) * a); }
const lighten = (h, a) => mix(h, [255, 255, 255], a);
const darken = (h, a) => mix(h, [0, 0, 0], a);
function hueShift(hex, deg) {
  const [r, g, b] = hexToRgb(hex).map((x) => x / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0; const sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = ((h * 60 + deg) % 360 + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * sat, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}
const colourGap = (a, b) => { const x = hexToRgb(a), y = hexToRgb(b); return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]); };

// ---------- avatars & badges ----------
function letterSpan(name, color) { const s = document.createElement('span'); s.className = 'avatar'; s.style.background = color || colorFor(name); s.textContent = initial(name); return s; }
function faviconUrl(u) { try { return 'https://' + new URL(u).host + '/favicon.ico'; } catch (_) { return null; } }
function imgWithFallback(src, fallbacks, name, color) {
  const img = document.createElement('img'); img.alt = ''; let i = 0;
  img.addEventListener('error', () => { if (i < fallbacks.length) img.src = fallbacks[i++]; else img.replaceWith(letterSpan(name, color)); });
  img.src = src; return img;
}
// Generic "any website" recipes carry a placeholder globe: use the site's own icon instead.
const GENERIC_RECIPES = new Set(['franz-custom-website', 'custom-website', 'custom']);
function bundledIcon(recipeId) { return recipeId && !GENERIC_RECIPES.has(recipeId) ? recipeId : null; }
function avatarNode({ recipeId, name, color, favicon, url, icon }) {
  recipeId = bundledIcon(recipeId);
  const fbs = [];
  if (icon) { const rest = []; if (recipeId) rest.push('svcicon://' + recipeId); if (favicon) rest.push(favicon); return imgWithFallback(icon, rest, name, color); }
  if (favicon) fbs.push(favicon);                                  // the site's own icon is the default
  if (recipeId) fbs.push('svcicon://' + recipeId);
  const fav = url ? faviconUrl(url) : null; if (fav) fbs.push(fav);
  if (fbs.length) return imgWithFallback(fbs[0], fbs.slice(1), name, color);
  return letterSpan(name, color);
}
function badgeFor(id) {
  if (!settings().unreadBadges || settings().dnd) return null;
  const t0 = state.unread[id], n = state.titleCount[id] ? 0 : state.notif[id] || 0;
  const c = t0 > 0 ? t0 : n > 0 ? n : t0;               // a page that keeps its own count is trusted alone; otherwise the notifications since you last looked
  if (c > 0) { const s = document.createElement('span'); s.className = 'unread'; s.textContent = c > 99 ? '99+' : String(c); return s; }
  if (c === -1) { const s = document.createElement('span'); s.className = 'unread dot'; return s; }
  return null;
}
function updateBadge(id) { const btn = document.querySelector(`.svc[data-id="${id}"]`); if (!btn) return; const old = btn.querySelector('.unread'); if (old) old.remove(); const b = badgeFor(id); if (b) btn.appendChild(b); }
function updateAggregate() {
  let total = 0, hasDot = false;
  if (!settings().dnd) for (const svc of state.config.services) { const c = state.unread[svc.id] > 0 ? state.unread[svc.id] : ((state.titleCount[svc.id] ? 0 : state.notif[svc.id]) || state.unread[svc.id]); if (c > 0) total += c; else if (c === -1) hasDot = true; }
  try { window.api.setUnread(total, hasDot); } catch (_) {}
}
function addNotification(id) {
  if (id === settings().activeServiceId && document.hasFocus() && !ft.open) return;   // you are looking at it
  state.notif[id] = (state.notif[id] || 0) + 1; updateBadge(id); updateAggregate();
}
function clearNotifications(id) { if (state.notif[id]) { delete state.notif[id]; updateBadge(id); updateAggregate(); } }
function setUnread(id, info) {
  const c = info && typeof info.count === 'number' ? info.count : 0;
  if (c > 0) state.titleCount[id] = true;
  if (c <= 0 && state.unread[id] > 0) delete state.notif[id];   // read elsewhere (phone, other pc): the notifications are read too
  state.unread[id] = c; updateBadge(id); updateAggregate();
}

// ---------- persistence ----------
async function persist(immediate, force) {
  const doSave = async () => {
    try {
      const r = await window.api.saveConfig(state.config, !!force);
      if (r && r._blocked) toast(t('saveBlocked'));
    } catch (e) { toast(t('saveFail') + e); }
  };
  clearTimeout(saveTimer);
  if (immediate) await doSave(); else saveTimer = setTimeout(doSave, 500);
}

// ---------- appearance & behaviour ----------
/** The accent of the open workspace, or the general one ("Alles"). */
function effectiveAccent() { const w = activeWorkspace(); return (w && w.accent) || settings().accent; }
/** Optional second colour: the workspace's own when it has its own colour, otherwise the general one. */
function effectiveAccent2() { const w = activeWorkspace(); return w && w.accent ? (w.accent2 || null) : (settings().accent2 || null); }
function applyAccent(accent, accent2) {
  const root = document.documentElement;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', lighten(accent, 0.16));
  root.style.setProperty('--accent-press', darken(accent, 0.12));
  // gradients run light -> dark; with a second colour they run from the first (lit) to the second (shaded)
  root.style.setProperty('--accent-light', lighten(accent, accent2 ? 0.2 : 0.38));
  root.style.setProperty('--accent-dark', darken(accent2 || accent, accent2 ? 0.12 : 0.3));
  root.style.setProperty('--accent-2', accent2 || accent);
  root.style.setProperty('--accent-g2', gradEnd(accent, accent2));
  const [r, g, b] = hexToRgb(accent);
  root.style.setProperty('--accent-glow', `rgba(${r},${g},${b},0.35)`);
  root.style.setProperty('--accent-rgb', `${r},${g},${b}`);
  window.dispatchEvent(new Event('aio-accent'));
}
function applyAppearance() {
  const s = settings();
  applyAccent(effectiveAccent(), effectiveAccent2());
  const ws = activeWorkspace();
  if (typeof window.aioWsTitle === 'function') window.aioWsTitle(ws ? ws.name : ''); else el('tbWs').textContent = ws ? ws.name : '';
  document.body.classList.toggle('light', s.theme === 'light');
  applyBackdrop();
  el('app').className = 'pos-' + s.sidebarPosition;
  const vertical = s.sidebarPosition === 'left' || s.sidebarPosition === 'right';
  const sb = el('sidebar');
  sb.classList.toggle('named', s.showServiceNames && vertical);
  sb.classList.toggle('no-brand', s.showBrand === false);
  sb.classList.remove('icon-small', 'icon-large');
  if (s.iconSize === 'small') sb.classList.add('icon-small'); else if (s.iconSize === 'large') sb.classList.add('icon-large');
  el('userCss').textContent = s.customCss || '';
  el('dndBtn').classList.toggle('active', !!s.dnd);
  updateToolbarVisibility();
  try { window.api.setNativeTheme(s.theme); } catch (_) {}
  refreshThemes(false);
  if (ft.open && ft.loadedTheme && ft.loadedTheme !== s.theme) openFocusTrack();
}
const BACKDROPS = ['subtle', 'solid', 'gradient', 'image'];
const backdropTarget = () => settings();
function effectiveBackdrop() { return backdropOf(activeWorkspace()); }
const gradEnd = (accent, accent2) => (accent2 && colourGap(accent, accent2) > 60 ? accent2 : darken(hueShift(accent, 42), 0.12));
function backdropOf(ws) {
  const src = ws && BACKDROPS.includes(ws.backdrop) ? ws : settings();
  const mode = BACKDROPS.includes(src.backdrop) ? src.backdrop : 'subtle';
  return { mode: mode === 'image' && !src.backdropImage ? 'subtle' : mode, image: src.backdropImage || null };
}
function applyBackdrop() {
  const b = effectiveBackdrop();
  const root = document.documentElement;
  root.classList.remove('bg-solid', 'bg-gradient', 'bg-image');
  if (b.mode !== 'subtle') root.classList.add('bg-' + b.mode);
  root.style.setProperty('--bg-img', b.mode === 'image' ? `url("${b.image}")` : 'none');
}
function refreshBackdropRow() {
  const tg = settings();
  const cur = BACKDROPS.includes(tg.backdrop) ? tg.backdrop : 'subtle';
  document.querySelectorAll('#bgSeg button').forEach((b) => b.classList.toggle('active', b.dataset.bg === cur));
  el('bgFor').textContent = t('bgForAll');
  el('bgImageRow').classList.toggle('hidden', cur !== 'image');
  el('bgThumb').style.backgroundImage = tg.backdropImage ? `url("${tg.backdropImage}")` : '';
  el('bgImageInfo').textContent = tg.backdropImage ? t('bgImageHint') : t('bgNoImage');
  el('bgRemove').disabled = !tg.backdropImage;
  el('bgEdit').classList.toggle('hidden', !tg.backdropImage);
  el('bgPresetRow').classList.toggle('hidden', cur !== 'image');
  if (!el('bgPresets').childElementCount) el('bgPresets').append(presetPicker((url) => { const s = settings(); s.backdropImage = url; s.backdrop = 'image'; applyAppearance(); refreshBackdropRow(); persist(false); }));
}
const seeded = (n) => () => { n = (n + 0x6D2B79F5) | 0; let x = Math.imul(n ^ (n >>> 15), 1 | n); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const vgrad = (c, w, h, stops) => { const g = c.createLinearGradient(0, 0, 0, h); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); c.fillStyle = g; c.fillRect(0, 0, w, h); };
const blobs = (c, w, h, list, soft) => { c.save(); c.filter = `blur(${Math.round(w * soft)}px)`; for (const [col, x, y, r, a] of list) { c.globalAlpha = a; c.fillStyle = col; c.beginPath(); c.arc(x * w, y * h, r * w, 0, Math.PI * 2); c.fill(); } c.restore(); };
const waves = (c, w, h, list) => { for (const [col, y0, amp, len, ph] of list) { c.fillStyle = col; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += w / 120) c.lineTo(x, y0 * h + Math.sin((x / w) * Math.PI * 2 * len + ph) * amp * h + Math.sin((x / w) * Math.PI * 5.3 * len + ph * 1.7) * amp * h * 0.35); c.lineTo(w, h); c.closePath(); c.fill(); } };
const BG_PRESETS = [
  { id: 'aurora', nl: 'Noorderlicht', en: 'Aurora', draw: (c, w, h) => { vgrad(c, w, h, ['#070b1a', '#0b1330', '#071020']); blobs(c, w, h, [['#16d3a0', 0.22, 0.32, 0.22, 0.75], ['#6a5cff', 0.62, 0.28, 0.24, 0.7], ['#1f9bff', 0.42, 0.72, 0.2, 0.55], ['#c04dff', 0.88, 0.78, 0.18, 0.55]], 0.09); } },
  { id: 'sunset', nl: 'Zonsondergang', en: 'Sunset', draw: (c, w, h) => { vgrad(c, w, h, ['#24104f', '#7a2a7a', '#d8466a', '#ff9a4a', '#ffc76b']); blobs(c, w, h, [['#ffe3a0', 0.68, 0.7, 0.12, 0.9]], 0.04); waves(c, w, h, [['rgba(60,16,70,.55)', 0.8, 0.03, 1.2, 1], ['rgba(36,10,50,.8)', 0.88, 0.025, 1.6, 2.4]]); } },
  { id: 'ocean', nl: 'Oceaan', en: 'Ocean', draw: (c, w, h) => { vgrad(c, w, h, ['#03142e', '#06365f', '#0b6a96']); blobs(c, w, h, [['#38c6ff', 0.3, 0.2, 0.2, 0.35]], 0.1); waves(c, w, h, [['rgba(20,140,190,.35)', 0.6, 0.04, 1.1, 0.4], ['rgba(10,90,140,.5)', 0.7, 0.035, 1.5, 2], ['rgba(3,40,80,.75)', 0.82, 0.03, 2, 3.3]]); } },
  { id: 'forest', nl: 'Bos', en: 'Forest', draw: (c, w, h) => { vgrad(c, w, h, ['#06130d', '#0b2418', '#08160f']); blobs(c, w, h, [['#2fa36b', 0.2, 0.7, 0.24, 0.6], ['#8bd46a', 0.7, 0.3, 0.18, 0.45], ['#1d6b4a', 0.85, 0.8, 0.22, 0.6], ['#d6e98a', 0.45, 0.15, 0.1, 0.3]], 0.1); } },
  { id: 'night', nl: 'Sterrennacht', en: 'Starry night', draw: (c, w, h) => { vgrad(c, w, h, ['#03040c', '#0d1430', '#1c2552']); blobs(c, w, h, [['#5b4bd6', 0.75, 0.85, 0.25, 0.35]], 0.12); const r = seeded(7); c.fillStyle = '#fff'; for (let i = 0; i < 260; i++) { const s = r() * r() * 2.4 * (w / 1920) + 0.4; c.globalAlpha = 0.3 + r() * 0.7; c.beginPath(); c.arc(r() * w, r() * h * 0.9, s, 0, Math.PI * 2); c.fill(); } c.globalAlpha = 1; } },
  { id: 'dunes', nl: 'Duinen', en: 'Dunes', draw: (c, w, h) => { vgrad(c, w, h, ['#f6d6a2', '#efb073', '#d8844c']); waves(c, w, h, [['rgba(214,128,72,.6)', 0.55, 0.06, 0.7, 0.5], ['rgba(180,96,54,.7)', 0.7, 0.05, 0.9, 2.1], ['rgba(140,68,40,.8)', 0.84, 0.04, 1.1, 3.7]]); } },
  { id: 'mesh', nl: 'Pastel', en: 'Pastel', draw: (c, w, h) => { vgrad(c, w, h, ['#e9e4ff', '#ffe3ef', '#dff4ff']); blobs(c, w, h, [['#b9a7ff', 0.2, 0.3, 0.26, 0.7], ['#ffb3cf', 0.75, 0.25, 0.24, 0.7], ['#9fe2ff', 0.55, 0.8, 0.28, 0.7]], 0.1); } },
  { id: 'graphite', nl: 'Grafiet', en: 'Graphite', draw: (c, w, h) => { vgrad(c, w, h, ['#15181e', '#20242d', '#111318']); c.strokeStyle = 'rgba(255,255,255,.045)'; c.lineWidth = Math.max(1, w / 1600); for (let x = -h; x < w; x += w / 48) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + h, 0); c.stroke(); } blobs(c, w, h, [['#3a4252', 0.3, 0.3, 0.3, 0.5]], 0.12); } },
];
function presetImage(p, w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; p.draw(c.getContext('2d'), w, h); return c; }
function presetPicker(onPick) {
  const grid = mk('div', { className: 'bg-presets' });
  for (const p of BG_PRESETS) {
    const b = mk('button', { type: 'button', className: 'bg-preset', title: p[lang()] || p.nl });
    const thumb = presetImage(p, 168, 96); thumb.className = 'bg-preset-img';
    b.append(thumb, mk('span', { textContent: p[lang()] || p.nl }));
    b.onclick = async () => {
      const W = 1920, H = Math.round(W * Math.max(0.4, Math.min(1.2, innerHeight / innerWidth)));
      const url = await editBackdrop(presetImage(p, W, H));
      if (url) onPick(url);
    };
    grid.append(b);
  }
  return grid;
}
function editBackdrop(src) {
  return new Promise(async (resolve) => {
    let img;
    try { if (typeof src === 'string') { const im = new Image(); im.src = src; await im.decode(); src = im; } img = await createImageBitmap(src); } catch (_) { toast(t('bgReadFail')); resolve(null); return; }
    const W = 1920, H = Math.round(W * Math.max(0.4, Math.min(1.2, innerHeight / innerWidth)));
    const cv = el('ieCanvas'), ctx = cv.getContext('2d'), stage = el('ieStage');
    const st = { zoom: 1, cx: 0, cy: 0, blur: 0, bright: 100 };
    const dims = () => { const s = Math.max(W / img.width, H / img.height) * st.zoom; return [img.width * s, img.height * s]; };
    const clamp = () => { const [dw, dh] = dims(); const mx = (dw - W) / 2, my = (dh - H) / 2; st.cx = Math.max(-mx, Math.min(mx, st.cx)); st.cy = Math.max(-my, Math.min(my, st.cy)); };
    const paint = (c, k) => {
      const [dw, dh] = dims(), pad = st.blur * 2;
      c.save(); c.scale(k, k);
      c.filter = `blur(${st.blur * k}px) brightness(${st.bright}%)`;
      c.drawImage(img, W / 2 + st.cx - dw / 2 - pad, H / 2 + st.cy - dh / 2 - pad, dw + pad * 2, dh + pad * 2);
      c.restore();
    };
    const draw = () => {
      const pw = Math.round(Math.min(stage.parentElement.clientWidth, (innerHeight * 0.4) * W / H)), k = pw / W, dpr = devicePixelRatio || 1;
      stage.style.width = pw + 'px';
      cv.width = Math.round(pw * dpr); cv.height = Math.round(H * k * dpr); cv.style.height = Math.round(H * k) + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, pw, H * k);
      paint(ctx, k);
      const top = 44 * (pw / innerWidth), side = 12 * (pw / innerWidth);
      ctx.fillStyle = 'rgba(12,15,20,.5)';
      ctx.beginPath(); ctx.roundRect(side, top, pw - side * 2, H * k - top - side, 6 * (pw / innerWidth) + 2); ctx.fill();
    };
    const sync = () => { el('ieZoom').value = Math.round(st.zoom * 100); el('ieBlur').value = st.blur; el('ieBright').value = st.bright; };
    let drag = null;
    stage.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, cx: st.cx, cy: st.cy }; stage.setPointerCapture(e.pointerId); stage.classList.add('drag'); };
    stage.onpointermove = (e) => { if (!drag) return; const k = stage.clientWidth / W; st.cx = drag.cx + (e.clientX - drag.x) / k; st.cy = drag.cy + (e.clientY - drag.y) / k; clamp(); draw(); };
    stage.onpointerup = stage.onpointercancel = () => { drag = null; stage.classList.remove('drag'); };
    stage.onwheel = (e) => { e.preventDefault(); st.zoom = Math.max(1, Math.min(4, st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); clamp(); sync(); draw(); };
    el('ieZoom').oninput = (e) => { st.zoom = e.target.value / 100; clamp(); draw(); };
    el('ieBlur').oninput = (e) => { st.blur = Number(e.target.value); draw(); };
    el('ieBright').oninput = (e) => { st.bright = Number(e.target.value); draw(); };
    el('ieReset').onclick = () => { st.zoom = 1; st.cx = 0; st.cy = 0; st.blur = 0; st.bright = 100; sync(); draw(); };
    const finish = (val) => { hide('imgEditModal'); window.removeEventListener('resize', draw); resolve(val); };
    el('ieCancel').onclick = () => finish(null);
    el('ieApply').onclick = () => {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      paint(c.getContext('2d'), 1);
      finish(c.toDataURL('image/jpeg', 0.82));
    };
    sync(); show('imgEditModal'); window.addEventListener('resize', draw);
    requestAnimationFrame(draw);
  });
}
function applyBehaviour() {
  const s = settings();
  applyFocusTrack();
  try { Promise.resolve(window.api.ftConfig({ enabled: ftOn() })).then(() => refreshFtStatus()); } catch (_) {}
  try { window.api.setTrayOptions({ showTray: s.showTray, closeToTray: s.closeToTray, minimizeToTray: s.minimizeToTray }); } catch (_) {}
  try { window.api.setLoginItem({ openAtLogin: !!s.autostart, openMinimized: !!s.startMinimized }); } catch (_) {}
  try { window.api.setSpellcheck({ enabled: !!s.spellcheck, languages: (s.spellLangs || '').split(',').map((x) => x.trim()).filter(Boolean) }); } catch (_) {}
  try { window.api.setDnd(!!s.dnd); } catch (_) {}
  startMaintenance();
  updateAggregate();
}
function safeCan(wv, fn) { try { return wv[fn](); } catch (_) { return false; } }
function updateToolbarVisibility() {
  const s = settings();
  const active = s.activeServiceId && findService(s.activeServiceId);
  let showBar = false;
  if (active && !ft.open) {
    if (s.navBar === 'on') showBar = true;
    else if (s.navBar === 'auto') { const wv = webviews.get(s.activeServiceId); showBar = !!(wv && (safeCan(wv, 'canGoBack') || safeCan(wv, 'canGoForward'))); }
  }
  el('toolbar').classList.toggle('hidden', !showBar);
}

// ---------- webview per-service effects ----------
function effectiveZoom(svc) { return svc.zoom || settings().zoomLevel || 1; }
function applyZoom(wv, svc) { try { wv.setZoomFactor(effectiveZoom(svc)); } catch (_) {} }
function applyMute(wv, svc) { try { wv.setAudioMuted(!!svc.muted || !!settings().dnd); } catch (_) {} }
// ---------- per-service theme + injected CSS / JS ----------
const THEMES = ['auto', 'light', 'dark'];
function serviceTheme(svc) {
  if (THEMES.includes(svc.theme)) return svc.theme;
  if (svc.darkMode) return 'dark';                                  // setting from before the three-way choice
  return THEMES.includes(settings().defaultServiceTheme) ? settings().defaultServiceTheme : 'light';
}
const appIsDark = () => settings().theme !== 'light';
function serviceIsDark(svc) { const th = serviceTheme(svc); return th === 'dark' || (th === 'auto' && appIsDark()); }
function presetsFor(svc) {
  let host = '';
  try { host = new URL(svc.url).hostname; } catch (_) { return []; }
  return (state.presets || []).filter((p) => p.match.some((m) => host === m || host.endsWith('.' + m)));
}
// Built-in templates (ported Ferdium recipes) are copied once into the service's own CSS / dark CSS / JS fields,
// between marker comments, so they stay visible and editable. Re-applying replaces only the marked block.
const markA = (id, js) => (js ? '// ' : '/* ') + 'AIO-preset:' + id + ':start' + (js ? '' : ' */');
const markB = (id, js) => (js ? '// ' : '/* ') + 'AIO-preset:' + id + ':end' + (js ? '' : ' */');
function putBlock(text, id, body, js) {
  const a = markA(id, js), b = markB(id, js), i = text.indexOf(a), j = text.indexOf(b);
  const block = a + '\n' + body.trim() + '\n' + b;
  if (i >= 0 && j > i) return text.slice(0, i) + block + text.slice(j + b.length);
  return (text.trim() ? text.replace(/\s+$/, '') + '\n\n' : '') + block + '\n';
}
function seedPreset(svc, p) {
  if (p.css) svc.css = putBlock(svc.css || '', p.id, p.css, false);
  if (p.darkCss) svc.darkCss = putBlock(svc.darkCss || '', p.id, p.darkCss, false);
  if (p.js) svc.js = putBlock(svc.js || '', p.id, p.js, true);
  if (p.darkEngine === 'native') svc.darkEngine = 'native';
  svc.presets = [...new Set([...(svc.presets || []), p.id])];
}
/** Applies templates that were never applied to a service. Returns true when the config changed. */
function dropBlock(text, id, js) {
  const a = markA(id, js), b = markB(id, js), i = text.indexOf(a), j = text.indexOf(b);
  return i >= 0 && j > i ? (text.slice(0, i) + text.slice(j + b.length)).trim() : text;
}
function seedPresets() {
  let changed = false;
  for (const svc of state.config.services) {
    // parts of a template that were withdrawn (e.g. WhatsApp's old dark CSS, now its own dark theme does it)
    for (const p of state.presets || []) {
      if (p.retired && p.retired.darkCss && svc.darkCss && svc.darkCss.includes(markA(p.id, false))) {
        const rest = dropBlock(svc.darkCss, p.id, false); if (rest) svc.darkCss = rest; else delete svc.darkCss; changed = true;
      }
    }
    for (const p of presetsFor(svc)) if (!(svc.presets || []).includes(p.id)) { seedPreset(svc, p); changed = true; }
  }
  return changed;
}
const wrapJs = (code, label) => `(function(){try{
${code}
}catch(e){console.error('[AIO ${label}]',e)}})();`;

function darkReader(wv, on) {
  const code = state.darkReaderCode;
  if (!code) return Promise.resolve();
  const js = on
    ? code + ';(function(){try{DarkReader.enable({brightness:100,contrast:90,sepia:0});}catch(e){}})();'
    : '(function(){try{DarkReader.disable();}catch(e){}})();';
  try { return wv.executeJavaScript(js).catch(() => {}); } catch (_) { return Promise.resolve(); }
}

/** (Re)applies everything that depends on settings: dark/light, injected CSS and, on page load, JS. Calls are queued per webview. */
function injectService(wv, svc, runJs) {
  if (!wv || !svc) return Promise.resolve();
  wv._aioChain = (wv._aioChain || Promise.resolve()).then(async () => {
    const dark = serviceIsDark(svc), s = settings();
    const native = svc.darkEngine === 'native';            // the service brings its own dark palette (e.g. WhatsApp)
    try { await window.api.setColorScheme(wv.getWebContentsId(), dark); } catch (_) { /* old main process */ }
    const css = [];
    if (s.globalCss) css.push(s.globalCss);
    if (svc.css) css.push(svc.css);
    if (dark && svc.darkCss) css.push(svc.darkCss);
    for (const k of wv._aioCss || []) { try { await wv.removeInsertedCSS(k); } catch (_) {} }
    wv._aioCss = [];
    for (const c of css) { try { wv._aioCss.push(await wv.insertCSS(c)); } catch (_) {} }
    // theme state for page scripts: window.__AIO.dark + 'aio-theme' event
    const boot = `window.__AIO=window.__AIO||{};window.__AIO.dark=${dark};window.dispatchEvent(new CustomEvent('aio-theme',{detail:{dark:${dark}}}));`;
    try { await wv.executeJavaScript(boot); } catch (_) {}
    if (!native) await darkReader(wv, dark); else if (wv._aioDark === undefined || wv._aioDark) await darkReader(wv, false);
    wv._aioDark = dark;
    if (runJs) {
      for (const [code, label] of [[s.globalJs, 'global JS'], [svc.js, 'service JS']]) {
        if (code && code.trim()) { try { await wv.executeJavaScript(wrapJs(code, label)); } catch (_) {} }
      }
    }
  }).catch(() => {});
  return wv._aioChain;
}
function popupPakket(svc) {
  const dark = serviceIsDark(svc), s = settings(), native = svc.darkEngine === 'native';
  const css = [s.globalCss, svc.css, dark ? svc.darkCss : ''].filter((c) => c && c.trim());
  const js = [`window.__AIO=window.__AIO||{};window.__AIO.dark=${dark};`];
  if (dark && !native && state.darkReaderCode) js.push(state.darkReaderCode + ';(function(){try{DarkReader.enable({brightness:100,contrast:90,sepia:0});}catch(e){}})();');
  for (const [code, label] of [[s.globalJs, 'global JS'], [svc.js, 'service JS']]) if (code && code.trim()) js.push(wrapJs(code, label));
  return { css, js, dark };
}
function onPopupCreated({ parentId, childId }) {
  for (const [id, wv] of webviews.entries()) {
    let wcId = null; try { wcId = wv.getWebContentsId(); } catch (_) {}
    if (wcId !== parentId) continue;
    const svc = findService(id);
    if (svc) window.api.popupInject(childId, popupPakket(svc)).catch(() => {});
    return;
  }
}
function refreshService(id, runJs) { const wv = webviews.get(id), svc = findService(id); return injectService(wv, svc, !!runJs); }
/** App theme or defaults changed: update every loaded service whose dark/light state flipped (or all, when forced). */
function refreshThemes(force) {
  for (const [id, wv] of webviews.entries()) {
    const svc = findService(id);
    if (svc && (force || wv._aioDark !== serviceIsDark(svc))) injectService(wv, svc, false);
  }
}

// ---------- sidebar ----------
function makeSvcButton(svc, draggable) {
  const btn = document.createElement('button');
  btn.className = 'svc' + (svc.id === settings().activeServiceId ? ' active' : '') + (svc.disabled ? ' disabled' : '');
  btn.title = svc.name;
  btn.dataset.id = svc.id;
  if (svc.id === settings().activeServiceId) btn.setAttribute('aria-current', 'page');
  if (draggable) btn.draggable = true;
  btn.appendChild(avatarNode({ recipeId: svc.recipeId, name: svc.name, color: svc.color, favicon: state.favicons[svc.id], url: svc.url, icon: svc.icon }));
  const label = document.createElement('span'); label.className = 'svc-label'; label.textContent = svc.name; btn.appendChild(label);
  const badge = badgeFor(svc.id); if (badge) btn.appendChild(badge);
  btn.addEventListener('click', () => { if (svc.disabled) { toast(t('disabledToast')); return; } activate(svc.id); });
  btn.addEventListener('contextmenu', (e) => { e.preventDefault(); openContextMenu(svc.id, e.clientX, e.clientY); });
  if (draggable) {
    btn.addEventListener('dragstart', () => btn.classList.add('dragging'));
    btn.addEventListener('dragend', () => { btn.classList.remove('dragging'); commitOrder(); });
  }
  return btn;
}
function renderSidebar() {
  const main = el('services'); main.innerHTML = '';
  const pinned = el('pinnedServices'); pinned.innerHTML = '';
  for (const svc of visibleServices()) {
    if (svc.pinned) pinned.appendChild(makeSvcButton(svc, false));
    else main.appendChild(makeSvcButton(svc, true));
  }
  if (typeof cpMerken === 'function') cpMerken();
}
// A sign-in page on another host (Microsoft, Google) shows that host's icon, not the one of the service.
function isLoginPage(wv, svc) {
  try {
    const h = new URL(wv.getURL()).hostname;
    return h !== new URL(svc.url).hostname && /^(login|accounts?|auth|sso|signin|idp)\./i.test(h);
  } catch (_) { return false; }
}
function updateSidebarIcon(id, fade) {
  const btn = document.querySelector(`.svc[data-id="${id}"]`); const svc = findService(id);
  if (!btn || !svc) return;
  const label = btn.querySelector('.svc-label'); const badge = btn.querySelector('.unread');
  btn.innerHTML = '';
  btn.appendChild(avatarNode({ recipeId: svc.recipeId, name: svc.name, color: svc.color, favicon: state.favicons[id], url: svc.url, icon: svc.icon }));
  if (fade && !svc.icon) btn.firstChild.classList.add('icon-in');
  if (label) btn.appendChild(label);
  if (badge) btn.appendChild(badge);
}

// ---------- drag reorder ----------
function dragAfterElement(container, horizontal, x, y) {
  const els = [...container.querySelectorAll('.svc:not(.dragging)')];
  let closest = { offset: -Infinity, el: null };
  for (const child of els) {
    const box = child.getBoundingClientRect();
    const offset = horizontal ? (x - box.left - box.width / 2) : (y - box.top - box.height / 2);
    if (offset < 0 && offset > closest.offset) closest = { offset, el: child };
  }
  return closest.el;
}
function commitOrder() {
  const ids = [...el('services').querySelectorAll('.svc')].map((e) => e.dataset.id);
  let i = 0;
  for (const id of ids) { const s = findService(id); if (s) s.order = i++; }
  for (const s of servicesSorted()) { if (!ids.includes(s.id)) s.order = i++; }
  persist(true);
}

// ---------- webviews ----------
function getOrCreateWebview(svc) {
  let wv = webviews.get(svc.id);
  if (wv) return wv;
  wv = document.createElement('webview');
  wv.setAttribute('partition', 'persist:svc-' + svc.id);
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('useragent', CHROME_UA);
  wv.setAttribute('preload', WEBVIEW_PRELOAD);
  wv.dataset.id = svc.id;
  const cur = () => findService(svc.id) || svc;      // the config may have been reloaded since this webview was made
  let favSeq = 0;
  wv.addEventListener('page-favicon-updated', (e) => {
    const favs = [...(e.favicons || [])].reverse(), s = cur(), seq = ++favSeq;
    if (!favs.length || isLoginPage(wv, s)) return;
    // Kept on disk per service, so it is there after a restart. Only the newest announcement counts.
    window.api.liveIcon(svc.id, s.url, favs).then((data) => {
      if (!data || seq !== favSeq || cur().url !== s.url || state.favicons[svc.id] === data) return;
      state.favicons[svc.id] = data; updateSidebarIcon(svc.id, true);
      if (state.editTargetId === svc.id && !el('editModal').classList.contains('hidden')) renderEditIcon(cur());
    }).catch(() => {});
  });
  wv.addEventListener('page-title-updated', (e) => { pageTitles[svc.id] = e.title; if (svc.id === settings().activeServiceId) el('tbTitle').textContent = e.title; trackSoon(); });
  wv.addEventListener('ipc-message', (e) => {
    if (e.channel === 'aio-unread') setUnread(svc.id, e.args[0]);
    else if (e.channel === 'aio-notify') addNotification(svc.id);
    else if (e.channel === 'aio-key') window.dispatchEvent(new KeyboardEvent('keydown', { key: e.args[0].key, shiftKey: !!e.args[0].shift, ctrlKey: true }));
  });
  wv.addEventListener('did-navigate', () => { if (svc.id === settings().activeServiceId) updateToolbarVisibility(); trackSoon(); });
  wv.addEventListener('did-navigate-in-page', () => { if (svc.id === settings().activeServiceId) updateToolbarVisibility(); });
  // page loader: a main-frame navigation shows the three dots until the new page has drawn something
  wv.addEventListener('did-start-navigation', (e) => { if (e.isMainFrame && !e.isInPlace) setLoading(svc.id, true); });
  wv.addEventListener('dom-ready', () => setTimeout(() => setLoading(svc.id, false), 120));
  wv.addEventListener('did-stop-loading', () => setLoading(svc.id, false));
  wv.addEventListener('did-fail-load', (e) => { if (e.isMainFrame) setLoading(svc.id, false); });
  wv.addEventListener('dom-ready', () => {
    const s = cur(); applyZoom(wv, s); applyMute(wv, s);
    injectService(wv, s, true);
  });
  el('views').appendChild(wv);
  webviews.set(svc.id, wv);
  state.lastActive[svc.id] = nowMs();
  state.lastReload[svc.id] = nowMs();
  // Set proxy (if any) before loading, then load.
  const load = () => wv.setAttribute('src', svc.url);
  if (svc.proxy) { Promise.resolve(window.api.setProxy('persist:svc-' + svc.id, svc.proxy)).then(load, load); }
  else load();
  return wv;
}
const loadingIds = new Set();
const loadTimers = {};
function setLoading(id, on) {
  clearTimeout(loadTimers[id]);
  if (on) { loadingIds.add(id); loadTimers[id] = setTimeout(() => setLoading(id, false), 20000); }
  else loadingIds.delete(id);
  updateLoader();
}
function updateLoader() {
  const id = settings().activeServiceId;
  const show = !!id && loadingIds.has(id) && !ft.open;
  const elx = el('pageLoader');
  clearTimeout(elx._t);
  if (show) elx._t = setTimeout(() => elx.classList.add('on'), 180);   // short loads never flash the dots
  else elx.classList.remove('on');
}
function destroyWebview(id) { setLoading(id, false); const wv = webviews.get(id); if (wv) { wv.remove(); webviews.delete(id); } }
function reconcileWebviews() {
  const ids = new Set(state.config.services.map((s) => s.id));
  for (const [id, wv] of [...webviews.entries()]) { if (!ids.has(id)) { wv.remove(); webviews.delete(id); delete state.favicons[id]; delete state.unread[id]; } }
  for (const svc of state.config.services) {
    if (svc.disabled) { destroyWebview(svc.id); continue; }
    const wv = webviews.get(svc.id);
    if (wv && wv.getAttribute('src') !== svc.url) wv.setAttribute('src', svc.url);
  }
}

function activate(id) {
  const svc = findService(id);
  if (!svc || svc.disabled) return;
  closeFocusTrack();
  const prev = settings().activeServiceId;
  if (prev && prev !== id) state.lastActive[prev] = nowMs();   // sleep counts from the moment you left it
  settings().activeServiceId = id;
  state.lastActive[id] = nowMs();
  clearNotifications(id);
  el('welcome').classList.add('hidden');
  getOrCreateWebview(svc);
  for (const [wid, w] of webviews.entries()) w.classList.toggle('active', wid === id);
  setTimeout(updateLoader, 0);
  el('tbTitle').textContent = svc.name;
  updateToolbarVisibility();
  markActive(id);
  cpWissel();
  persist(false);
}
/** Moves the selection in the existing sidebar; only rebuilds it when the button is not there. */
function markActive(id) {
  if (!document.querySelector(`#sidebar .svc[data-id="${id}"]`)) { renderSidebar(); return; }
  document.querySelectorAll('#sidebar .svc').forEach((b) => { const on = b.dataset.id === id; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
}
function ensureActive() {
  const list = visibleServices().filter((s) => !s.disabled);
  if (!list.length) { el('welcome').classList.remove('hidden'); el('toolbar').classList.add('hidden'); for (const w of webviews.values()) w.classList.remove('active'); return; }
  let active = settings().activeServiceId;
  if (!active || !list.find((s) => s.id === active)) active = list[0].id;
  activate(active);
}

// ---------- maintenance: hibernate + auto-reload ----------
function startMaintenance() {
  clearInterval(maintTimer); maintTimer = null;
  const s = settings();
  if (!s.hibernate && !(s.reloadAfterHours > 0)) return;
  maintTimer = setInterval(() => {
    const t0 = nowMs();
    for (const [id, wv] of [...webviews.entries()]) {
      if (id === settings().activeServiceId) continue;
      const svc = findService(id); if (!svc) continue;
      if (s.hibernate && !svc.keepAwake && t0 - (state.lastActive[id] || 0) > Math.max(1, s.hibernateMinutes) * 60000) {
        destroyWebview(id); state.unread[id] = 0; updateBadge(id); continue;
      }
      if (s.reloadAfterHours > 0 && t0 - (state.lastReload[id] || 0) > s.reloadAfterHours * 3600000) {
        try { wv.reload(); state.lastReload[id] = t0; } catch (_) {}
      }
    }
    updateAggregate();
  }, 30000);
}

// ---------- CRUD ----------
function addService({ name, url, color, recipeId }) {
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  const svc = { id: uuid(), name: (name || '').trim() || url, url: (url || '').trim(), recipeId: recipeId || undefined, color: color || colorFor(name || url), notifications: true, theme: 'auto', order: state.config.services.length };
  state.config.services.push(svc);
  const ws = activeWorkspace(); if (ws) ws.serviceIds = [...(ws.serviceIds || []), svc.id];
  renderSidebar(); reconcileWebviews(); activate(svc.id); persist(true);
  return svc;
}
function deleteService(id) {
  const svc = findService(id); if (!svc) return;
  state.config.services = state.config.services.filter((s) => s.id !== id);
  for (const w of workspaces()) w.serviceIds = (w.serviceIds || []).filter((sid) => sid !== id);
  destroyWebview(id); delete state.favicons[id]; delete state.unread[id];
  renderSidebar(); ensureActive(); updateAggregate(); persist(true);
  toast(`"${svc.name}" ${t('deleted')}`);
}

// ---------- import / export ----------
function buildUrl(entry, value) {
  let url = entry.url || ''; value = (value || '').trim();
  if (entry.inputType === 'team') { let team = value.replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (entry.inputSuffix && team.endsWith(entry.inputSuffix)) team = team.slice(0, -entry.inputSuffix.length); url = url.replace(/\{[^}]+\}/, team); }
  else if (entry.needsInput) { if (url.includes('{')) { const host = value.replace(/^https?:\/\//, '').replace(/\/+$/, ''); url = url.replace(/\{[^}]+\}/, host); } else url = value; }
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  return url;
}
function importFerdium(data) {
  const list = Array.isArray(data.services) ? data.services : [];
  const idMap = {}; let count = 0;
  list.forEach((fs, idx) => {
    const st = (fs && fs.settings && typeof fs.settings === 'object') ? fs.settings : fs;
    const recipeId = fs.recipeId || fs.recipe || (fs.recipe && fs.recipe.id) || st.recipeId;
    const entry = state.catalog.find((e) => e.id === recipeId);
    const name = fs.name || st.name || (entry && entry.name) || recipeId || 'Dienst';
    const team = st.team || fs.team || ''; const custom = st.customUrl || fs.customUrl || st.url || fs.url || '';
    let url = entry ? (entry.needsInput ? buildUrl(entry, team || custom) : entry.url) : custom;
    if (!url) url = custom; if (!url) return;
    const svc = { id: uuid(), name, url, recipeId: entry ? entry.id : undefined, color: colorFor(name), notifications: !(fs.isNotificationEnabled === false || st.isNotificationEnabled === false), order: state.config.services.length };
    if (fs.isMuted || st.isMuted) svc.muted = true;
    if (fs.isDarkModeEnabled || st.isDarkModeEnabled) svc.darkMode = true;
    if (fs.isEnabled === false || st.isEnabled === false) svc.disabled = true;
    state.config.services.push(svc);
    if (fs.id != null) idMap[fs.id] = svc.id; idMap['#' + idx] = svc.id; count++;
  });
  (Array.isArray(data.workspaces) ? data.workspaces : []).forEach((fw) => {
    if (!fw || !fw.name) return;
    const refs = fw.services || fw.serviceIds || [];
    const serviceIds = refs.map((r) => (idMap[r] != null ? idMap[r] : idMap['#' + r])).filter(Boolean);
    state.config.workspaces.push({ id: uuid(), name: fw.name, serviceIds });
  });
  return count;
}
async function importData(data, noConfirm) {
  if (!data || typeof data !== 'object') { toast(t('invalidFile')); return; }
  if (data.format === 'aio-backup' && data.config) {
    if (!noConfirm && !confirm(t('restoreAllConfirm'))) return;
    let msg = t('backupRestored');
    if (data.focustrack) {
      const r = await window.api.ftRestore(data.focustrack);
      msg += r && r.ok ? ` — FocusTrack: ${r.spans} ${t('ftRows')}` : ` — FocusTrack: ${(r && r.error) || t('ftOffShort')}`;
    }
    state.config = data.config; ensureDefaults(); applyConfig(state.config); persist(true, true); toast(msg); return;
  }
  const s = data.settings;
  const looksOurs = s && typeof s === 'object' && !Array.isArray(s) && (s.accent || s.theme || s.sidebarPosition) && Array.isArray(data.services);
  if (looksOurs) { state.config = data; ensureDefaults(); applyConfig(state.config); persist(true, true); toast(t('backupRestored')); return; }
  const n = importFerdium(data);
  applyConfig(state.config); persist(true, true);
  toast(n > 0 ? `${n} ${t('imported')}` : t('noImport'));
}

// ---------- modals ----------
function show(id) {
  const m = el(id); clearTimeout(m._hideT);
  const was = m.classList.contains('hidden') || m.classList.contains('closing');
  m.classList.remove('hidden', 'closing');
  if (!m.classList.contains('modal') || !was) return;
  if (!m._ret) m._ret = document.activeElement;
  // focus the first control, unless the caller already put focus inside (e.g. a search field)
  requestAnimationFrame(() => {
    if (m.classList.contains('hidden') || m.contains(document.activeElement)) return;
    const f = focusables(m); (f.find((x) => !x.classList.contains('modal-close')) || f[0] || m.querySelector('.modal-box') || m).focus();
  });
}
function hide(id) {
  const m = el(id); if (!m.classList.contains('modal')) { m.classList.add('hidden'); return; }
  if (m.classList.contains('hidden')) return;
  m.classList.add('closing'); clearTimeout(m._hideT);
  m._hideT = setTimeout(() => { m.classList.add('hidden'); m.classList.remove('closing'); }, 150);
  const r = m._ret; m._ret = null;
  if (r && r.isConnected && r !== document.body && !m.contains(r) && (m.contains(document.activeElement) || document.activeElement === document.body)) { try { r.focus(); } catch (_) {} }
}
const away = { range: null, klanten: [] };
const hhmm = (ms) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
const durTxt = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}u ${m % 60}m` : `${m} min`; };
function showAway(r) {
  const open = !el('awayModal').classList.contains('hidden') && away.range;
  away.range = open && r.start - away.range.end < 3 * 60000 ? { start: Math.min(away.range.start, r.start), end: Math.max(away.range.end, r.end) } : { start: r.start, end: r.end };
  el('awText').textContent = t('awText').replace('{d}', durTxt(away.range.end - away.range.start)).replace('{van}', hhmm(away.range.start)).replace('{tot}', hhmm(away.range.end));
  el('awKlantRow').classList.add('hidden');
  document.querySelectorAll('#awayModal [data-aw]').forEach((b) => b.classList.remove('aan'));
  show('awayModal');
}
async function awaySave(arg) {
  const r = await window.api.ftWriteRange({ start: away.range.start, end: away.range.end, ...arg });
  if (!r || !r.ok) { toast((r && r.error) || t('updateFail')); return; }
  hide('awayModal');
  toast(r.leerzin || t('awSaved'));
  if (ft.wv && ft.open) try { ft.wv.reload(); } catch (_) {}
}
async function awayPick(kind) {
  if (kind === 'pauze') { hide('awayModal'); return; }
  if (kind === 'intern' || kind === 'prive') { await awaySave({ soort: kind }); return; }
  document.querySelectorAll('#awayModal [data-aw]').forEach((b) => b.classList.toggle('aan', b.dataset.aw === 'klant'));
  away.klanten = (await window.api.ftKlanten()).filter((k) => k.soort === 'klant');
  el('awKlantRow').classList.remove('hidden');
  el('awZoek').value = '';
  awayList();
  el('awZoek').focus();
}
function awayList() {
  const q = el('awZoek').value.trim().toLowerCase();
  const items = away.klanten.filter((k) => k.naam.toLowerCase().includes(q)).slice(0, 40);
  const box = el('awLijst'); box.textContent = '';
  if (!items.length) { box.append(mk('div', { className: 'hint', textContent: t('awNone') })); return; }
  for (const k of items) {
    const b = mk('button', { type: 'button', className: 'away-item' }, mk('i', { style: `background:${k.kleur}` }), document.createTextNode(k.naam));
    b.onclick = () => awaySave({ klantId: k.id });
    box.append(b);
  }
}
const cp = { open: false };
const cpEsc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Markdown as Claude writes it: headings, tables, bullet and numbered lists (also with blank lines between the
// items), quotes, rules, code. The text is escaped first, so only these tags are ever made.
function cpMarkdown(t) {
  const inline = (x) => x
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,:;!?]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<span class="cp-link" title="$2">$1</span>');
  const cellen = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const isRij = (l) => /^\s*\|.*\|\s*$/.test(l);
  const isScheid = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const lijstSoort = (l) => (/^\s*[-*•]\s+/.test(l) ? 'ul' : /^\s*\d+[.)]\s+/.test(l) ? 'ol' : null);
  const blok = (txt) => {
    const lines = txt.split('\n'), out = [];
    let i = 0, para = [];
    const flush = () => { if (para.length) { out.push(`<p>${inline(para.join('<br>'))}</p>`); para = []; } };
    const volgende = (j) => { while (j < lines.length && !lines[j].trim()) j++; return j; };
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { flush(); i++; continue; }
      const h = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
      if (h) { flush(); const n = Math.min(4, h[1].length + 1); out.push(`<h${n} class="cp-h">${inline(h[2])}</h${n}>`); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue; }
      if (isRij(l) && i + 1 < lines.length && isScheid(lines[i + 1])) {
        flush();
        const kop = cellen(l); i += 2;
        const rijen = [];
        while (i < lines.length && isRij(lines[i])) { rijen.push(cellen(lines[i])); i++; }
        out.push('<div class="cp-tabel"><table><thead><tr>' + kop.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>'
          + rijen.map((r) => '<tr>' + kop.map((c, k) => `<td data-kop="${c.replace(/\*\*/g, '').replace(/"/g, '&quot;')}">${inline(r[k] || '')}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
        continue;
      }
      const soort = lijstSoort(l);
      if (soort) {
        flush();
        const start = soort === 'ol' ? parseInt(l, 10) || 1 : 1;
        const items = [];
        const inspring = (y) => (y ? y.match(/^\s*/)[0].length : 0);
        const diep = inspring(l);   // items at this depth; deeper lines belong to the item above
        const dieper = (y) => !!y && !!y.trim() && inspring(y) >= diep + 2;
        while (i < lines.length) {
          const x = lines[i];
          if (lijstSoort(x) === soort && inspring(x) < diep + 2) { items.push(x.replace(/^\s*([-*•]|\d+[.)])\s+/, '')); i++; continue; }
          if (!x.trim()) { const j = volgende(i); if (j < lines.length && (dieper(lines[j]) || (lijstSoort(lines[j]) === soort && inspring(lines[j]) < diep + 2))) { i = j; continue; } break; }
          if (items.length && dieper(x)) {
            // indented under an item: a sub-list or more text of that item, rendered as its own block
            const sub = [];
            while (i < lines.length && (dieper(lines[i]) || (!lines[i].trim() && dieper(lines[volgende(i)])))) { sub.push(lines[i]); i++; }
            const n = Math.min(...sub.filter((y) => y.trim()).map((y) => y.match(/^\s*/)[0].length));
            items[items.length - 1] += '\u0001' + blok(sub.map((y) => y.slice(n)).join('\n'));
            continue;
          }
          break;
        }
        const li = (x) => {
          const [tekst, ...rest] = x.split('\u0001');
          const taak = /^\[( |x|X)\]\s+/.exec(tekst);
          const kop = taak ? `<span class="cp-taak${taak[1] === ' ' ? '' : ' af'}" aria-hidden="true"></span>${inline(tekst.slice(taak[0].length))}` : inline(tekst);
          return `<li${taak ? ' class="cp-taak-li"' : ''}>${kop}${rest.join('')}</li>`;
        };
        out.push(`<${soort}${soort === 'ol' && start !== 1 ? ` start="${start}"` : ''}>${items.map(li).join('')}</${soort}>`);
        continue;
      }
      if (/^\s*&gt;\s?/.test(l)) {
        flush();
        const q = [];
        while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s*&gt;\s?/, '')); i++; }
        out.push(`<blockquote>${inline(q.join('<br>'))}</blockquote>`);
        continue;
      }
      para.push(l); i++;
    }
    flush();
    return out.join('');
  };
  return cpEsc(t).split(/```/).map((b, i) => (i % 2 ? `<pre><code>${b.replace(/^\w*\n/, '')}</code></pre>` : blok(b))).join('');
}
const TOOL_TEKST = { list_services: 'bekijkt je diensten', open_service: 'opent', get_page: 'leest', find: 'zoekt op de pagina', click: 'klikt', type: 'typt', select_option: 'kiest een optie', press_key: 'drukt op een toets', scroll: 'scrollt', navigate: 'navigeert', screenshot: 'maakt een schermafbeelding', evaluate: 'voert code uit', wait_for: 'wacht', ft_read: 'leest FocusTrack', ft_write: 'past FocusTrack aan', ft_open: 'opent FocusTrack', ft_werk: 'zet de klant in FocusTrack' };
const cpAtBottom = (log) => log.scrollHeight - log.scrollTop - log.clientHeight < 40;
// ---- chat sessions: 'vrij' follows you through the services; a pinned one stays with its own service ----
// Every session has its own log in the panel; only the one for the service on screen is shown.
const cpS = new Map();
let CP_LEEG = '';
function cpSes(k) {
  k = k || 'vrij';
  let x = cpS.get(k);
  if (x) return x;
  const basis = document.querySelector('#claudePanel .cp-log');
  if (!CP_LEEG) CP_LEEG = basis.innerHTML;
  let log;
  if (!basis._sessie) { log = basis; } else { log = document.createElement('div'); log.className = 'cp-log hidden'; log.innerHTML = CP_LEEG; basis.parentNode.insertBefore(log, basis.nextSibling); }
  x = { key: k, log, bubble: null, raw: '', raf: 0, busy: false, klaar: false };
  log._sessie = x;
  cpS.set(k, x);
  return x;
}
// the session for the service on screen (also asked by the bridge: that one works in front, the rest in the background)
// where you are: FocusTrack counts as a place of its own, like a service
function cpDienst() { return ft.open ? 'focustrack' : settings().activeServiceId; }
function cpZichtbaar() { const a = cpDienst(); return a && a !== 'vrij' && cpS.has(a) ? a : 'vrij'; }
const cpNu = () => cpSes(cpZichtbaar());
const cpLogNu = () => cpNu().log;
function cpAdd(cls, html, force, x) {
  const log = (x || cpNu()).log;
  log.querySelector('.cp-leeg')?.remove();
  const stick = force || cpAtBottom(log);     // only follow along when you were already at the bottom
  const d = document.createElement('div');
  d.className = cls;
  if (html != null) d.innerHTML = html;
  log.append(d);
  while (log.childElementCount > 400) log.firstElementChild.remove();
  if (stick) log.scrollTop = log.scrollHeight;
  return d;
}
// Streamed text is rendered at most once per frame (markdown of the whole answer is not cheap).
function cpFlush(x) {
  x.raf = 0;
  if (!x.bubble) return;
  const log = x.log, stick = cpAtBottom(log);
  // every answer keeps its own text (markdown) for the copy button
  x.bubble.innerHTML = cpMarkdown(x.raw) + '<button type="button" class="cp-kopie" title="Kopiëren" aria-label="Antwoord kopiëren"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>';
  x.bubble._raw = x.raw;
  if (stick) log.scrollTop = log.scrollHeight;
}
function cpFlushNow(x) { if (x.raf) { cancelAnimationFrame(x.raf); cpFlush(x); } }
// Old screenshots are replaced by a small placeholder so a long session does not hold dozens of large images.
function cpTrimImages(x) {
  const imgs = [...x.log.querySelectorAll('.cp-img:not(.weg)')];
  for (const d of imgs.slice(0, -6)) { d.classList.add('weg'); d.textContent = 'Schermafbeelding (opgeruimd)'; }
}
const cpDienstNaam = (k) => (k === 'focustrack' ? 'FocusTrack' : (findService(k) || { name: k }).name);
// header, buttons and the edge glow follow the session on screen
function cpKop() {
  const x = cpNu(), on = x.busy, a = cpDienst(), svc = a === 'focustrack' ? { name: 'FocusTrack' } : a ? findService(a) : null;
  el('cpSend').classList.toggle('hidden', on);
  el('cpStop').classList.toggle('hidden', !on);
  el('claudeFab').classList.toggle('bezig', on);
  claudeGloed().classList.toggle('bezig', on);
  const pin = x.key !== 'vrij';
  el('cpState').textContent = on ? 'Bezig…' : pin ? `Pin · ${cpDienstNaam(x.key)}` : 'Via Claude Code op deze pc';
  el('cpState').title = pin ? `Vastgepind aan ${cpDienstNaam(x.key)}` : '';
  const b = el('cpPin');
  b.classList.toggle('active', pin);
  b.setAttribute('aria-pressed', pin ? 'true' : 'false');
  b.disabled = !pin && !svc;
  b.title = pin ? `Losmaken van ${cpDienstNaam(x.key)} (gaat naar je geschiedenis)` : svc ? `Vastpinnen aan ${svc.name}: blijft hier staan en werkt door als je weggaat` : 'Open eerst een dienst';
  el('claudePanel').classList.toggle('gepind', pin);
}
// sidebar: a pin mark on services with their own session, a turning ring while it works, a dot when it is done
function cpMerken() {
  for (const btn of [...document.querySelectorAll('#sidebar .svc'), el('ftBtn')]) {
    if (!btn) continue;
    const x = cpS.get(btn === el('ftBtn') ? 'focustrack' : btn.dataset.id);
    let m = btn.querySelector('.cp-merk');
    if (!x) { m?.remove(); continue; }
    if (!m) { m = document.createElement('span'); m.className = 'cp-merk'; m.setAttribute('aria-hidden', 'true'); btn.append(m); }
    m.classList.toggle('bezig', x.busy);
    m.classList.toggle('klaar', !x.busy && x.klaar);
    btn.title = btn.title.split(' · Claude')[0] + (x.busy ? ' · Claude is bezig' : x.klaar ? ' · Claude is klaar' : ' · Claude vastgepind');
  }
}
// show the session that belongs to the service on screen
function cpWissel() {
  const x = cpNu();
  for (const y of cpS.values()) y.log.classList.toggle('hidden', y !== x || !el('cpGesch').classList.contains('hidden'));
  if (x.key !== 'vrij') x.klaar = false;
  cpKop(); cpMerken();
  if (cp.init) cpToggle(!!cpOpenPer()[x.key], true);
}
function cpBusy(on, x) {
  x.busy = on;
  if (!on) { x.bubble = null; x.raw = ''; x.log.querySelector('.cp-denk')?.remove(); if (x !== cpNu()) x.klaar = true; }
  else { x.klaar = false; if (!x.log.querySelector('.cp-denk')) cpAdd('cp-denk', '<i></i><i></i><i></i>', false, x); }
  if (x === cpNu()) cpKop();
  cpMerken();
}
function cpEvent(e) {
  if (e.type === 'usage') return cpUsage(e);
  const x = cpSes(e.sessie || 'vrij'), log = x.log;
  const denk = () => log.querySelector('.cp-denk');
  if (e.type !== 'delta') cpFlushNow(x);
  if (e.type === 'busy') return cpBusy(true, x);
  if (e.type === 'idle') return cpBusy(false, x);
  if (e.type === 'reset') { log.innerHTML = '<div class="cp-leeg"><strong>Nieuw gesprek</strong><span>Waar kan ik mee helpen?</span></div>'; return; }
  if (e.type === 'turn') { x.bubble = null; x.raw = ''; return; }
  if (e.type === 'delta') {
    if (!x.bubble) { x.bubble = cpAdd('cp-msg cp-claude', null, false, x); const d = denk(); if (d) log.append(d); }
    x.raw += e.text;
    if (!x.raf) x.raf = requestAnimationFrame(() => cpFlush(x));
    return;
  }
  if (e.type === 'tool') {
    x.bubble = null; x.raw = '';
    const svc = e.input && e.input.service ? (e.input.service === 'focustrack' ? 'FocusTrack' : (findService(e.input.service) || { name: e.input.service }).name) : '';
    const extra = e.name === 'ft_write' && e.input.action ? ` · ${e.input.action}${e.input.van ? ' ' + e.input.van + '–' + (e.input.tot || '') : ''}${e.input.klant ? ' → ' + e.input.klant : ''}` : e.name === 'ft_read' && e.input.what ? ` · ${e.input.what}${e.input.date ? ' ' + e.input.date : ''}` : e.name === 'type' && e.input.text ? ` "${String(e.input.text).slice(0, 40)}"` : e.name === 'find' && e.input.query ? ` "${e.input.query}"` : e.name === 'select_option' ? ` "${e.input.option}"` : '';
    cpAdd('cp-stap', `<span class="cp-punt"></span><span class="cp-stap-t">${cpEsc((TOOL_TEKST[e.name] || e.name) + (svc ? ' · ' + svc : '') + extra)}</span>`, false, x);
    const d = denk(); if (d) log.append(d); return;
  }
  if (e.type === 'image') { const im = cpAdd('cp-img', null, false, x); const i = new Image(); i.src = `data:${e.mime};base64,${e.data}`; i.alt = 'Schermafbeelding'; i.title = 'Klik om te vergroten'; i.onclick = () => cpZoom(i); im.append(i); cpTrimImages(x); return; }
  if (e.type === 'toolerror') { if (e.text && e.text.trim()) cpAdd('cp-stap cp-fout', cpEsc(e.text), false, x); return; }
  if (e.type === 'error' || (e.type === 'done' && e.error)) { cpAdd('cp-msg cp-fout', cpEsc(e.text || e.error), false, x); return; }
  if (e.type === 'stopped') { cpAdd('cp-stap', 'Gestopt', false, x); }
}
// ---- conversation history in the Claude panel ----
const cpDatum = (ms) => { const d = new Date(ms), nu = new Date(); const hm = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }); if (d.toDateString() === nu.toDateString()) return 'vandaag ' + hm; const gis = new Date(nu); gis.setDate(nu.getDate() - 1); if (d.toDateString() === gis.toDateString()) return 'gisteren ' + hm; return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: d.getFullYear() === nu.getFullYear() ? undefined : 'numeric' }) + ' ' + hm; };
function cpGeschToon(open) {
  el('cpGesch').classList.toggle('hidden', !open);
  el('cpHist').classList.toggle('active', open);
  cpWissel();
  if (open) cpGeschLijst();
}
async function cpGeschLijst() {
  const box = el('cpgLijst'); box.textContent = '';
  let lijst = []; try { lijst = await window.api.claudeGesprekken(cpZichtbaar()); } catch (_) {}
  el('cpgAlles').disabled = !lijst.length;
  if (!lijst.length) { box.append(mk('div', { className: 'cpg-leeg', textContent: 'Nog geen gesprekken.' })); return; }
  for (const g of lijst) {
    const x = mk('button', { type: 'button', className: 'cp-ic cpg-x', title: 'Wissen', ariaLabel: 'Gesprek wissen' }); x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
    x.onclick = async (e) => { e.stopPropagation(); await window.api.claudeWis(g.id); rij.classList.add('weg'); setTimeout(cpGeschLijst, 180); };
    const waar = g.elders ? (g.elders === 'vrij' ? ' · open bij de andere diensten' : ' · vastgepind aan ' + cpDienstNaam(g.elders)) : '';
    const rij = mk('div', { className: 'cpg-rij' + (g.actief ? ' actief' : '') + (g.elders ? ' elders' : ''), tabIndex: 0 },
      mk('div', { className: 'cpg-tekst' }, mk('span', { className: 'cpg-titel', textContent: g.titel || 'Gesprek' }), mk('span', { className: 'cpg-meta', textContent: cpDatum(g.laatst) + ' · ' + g.vragen + (g.vragen === 1 ? ' vraag' : ' vragen') + waar })), x);
    rij.onclick = () => cpOpenGesprek(g.id);
    rij.onkeydown = (e) => { if (e.key === 'Enter') cpOpenGesprek(g.id); };
    box.append(rij);
  }
}
// put a saved conversation into a session's log
function cpVul(x, g) {
  const log = x.log; log.textContent = '';
  x.bubble = null; x.raw = '';
  for (const it of g.items) {
    if (it.t === 'ik') cpAdd('cp-msg cp-ik', cpEsc(it.text).replace(/\n/g, '<br>'), false, x);
    else if (it.t === 'claude') { const d = cpAdd('cp-msg cp-claude', cpMarkdown(it.text) + '<button type="button" class="cp-kopie" title="Kopiëren" aria-label="Antwoord kopiëren"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>', false, x); if (d) d._raw = it.text; }
    else if (it.t === 'stap') cpEvent({ type: 'tool', name: it.name, input: it.input || {}, sessie: x.key });
    else if (it.t === 'fout') cpAdd('cp-stap cp-fout', cpEsc(it.text), false, x);
  }
  x.bubble = null; x.raw = '';
  log.scrollTop = log.scrollHeight;
}
async function cpOpenGesprek(id) {
  const k = cpZichtbaar();
  const g = await window.api.claudeHervat(id, k);
  if (g && g.elders) { toast(g.elders === 'vrij' ? 'Dit gesprek is al open bij de andere diensten' : `Dit gesprek is vastgepind aan ${cpDienstNaam(g.elders)}`); return; }
  if (!g) { toast('Gesprek niet gevonden'); cpGeschLijst(); return; }
  cpVul(cpSes(k), g);
  cpGeschToon(false);
  el('cpInput').focus();
}
// pin the session on screen to this service, or let a pinned one go (it stays in the history)
async function cpPinKlik() {
  const x = cpNu();
  if (x.key !== 'vrij') {
    const k = x.key;
    await window.api.claudeUnpin(k);
    cpS.delete(k); x.log.remove();
    cpOpenZet(k); cpOpenZet('vrij', true);   // you were looking at the panel here: keep it open
    toast(`Losgemaakt van ${cpDienstNaam(k)}; het gesprek staat in je geschiedenis`);
  } else {
    const a = cpDienst();
    if (!a || (a !== 'focustrack' && !findService(a))) return;
    const r = await window.api.claudePin(a);
    if (!r || !r.ok) { toast('Vastpinnen lukte niet'); return; }
    cpS.delete('vrij'); x.key = a; cpS.set(a, x);
    cpOpenZet(a, true); cpOpenZet('vrij', false);   // the other services start closed
    const n = cpSes('vrij');   // the other services get a fresh session
    n.log.innerHTML = CP_LEEG;
    toast(`Vastgepind aan ${cpDienstNaam(a)}`);
  }
  cpWissel();
}
async function cpSessiesLaden() {
  let lijst = []; try { lijst = await window.api.claudeSessies(); } catch (_) {}
  for (const s of lijst) {
    const x = cpSes(s.key);
    if (s.gesprek) cpVul(x, s.gesprek);
    if (s.busy) cpBusy(true, x);
  }
  cpWissel();
}
// Another session wants to work in the service on screen: a bar at the top asks first; "Dankjewel!" when it is done.
let cpVraagRij = Promise.resolve();
function cpBalk(html, cls) {
  const b = document.createElement('div');
  b.className = 'cp-balk ' + (cls || ''); b.setAttribute('role', 'alert');
  b.innerHTML = html;
  el('views').append(b);
  requestAnimationFrame(() => b.classList.add('in'));
  b.weg = () => { b.classList.remove('in'); b.classList.add('uit'); setTimeout(() => b.remove(), 260); };
  return b;
}
function cpToestemming(naam) {
  const vraag = () => new Promise((klaar) => {
    const b = cpBalk(`<span class="cp-logo-mini"></span><span>Mag ik heel even wat nakijken hier? – ${cpEsc(naam)}</span><button type="button" class="ja">Ja</button><button type="button" class="nee">Nee</button>`);
    const af = (v) => { clearTimeout(t); b.weg(); klaar(v); };
    const t = setTimeout(() => af(false), 60000);
    b.querySelector('.ja').onclick = () => af(true);
    b.querySelector('.nee').onclick = () => af(false);
  });
  const p = cpVraagRij.then(vraag, vraag);
  cpVraagRij = p.catch(() => {});
  return p;
}
function cpDank(naam) {
  const b = cpBalk(`<span class="cp-logo-mini"></span><span>Dankjewel! – ${cpEsc(naam)}</span>`, 'dank');
  setTimeout(() => b.weg(), 2200);
}
function cpPlace() {
  if (!cp.open || cp.placeRaf) return;
  // one measurement per frame; the ResizeObserver on #main follows the margin transition
  cp.placeRaf = requestAnimationFrame(() => {
    cp.placeRaf = 0;
    const m = el('main').getBoundingClientRect(), app = el('app'), a = app.getBoundingClientRect();
    const st = document.documentElement.style;
    st.setProperty('--cp-top', m.top + 'px');
    st.setProperty('--cp-h', m.height + 'px');
    st.setProperty('--cp-right', (innerWidth - a.right + (parseFloat(getComputedStyle(app).paddingRight) || 0)) + 'px');
  });
}
window.addEventListener('resize', () => cpPlace());
try { new ResizeObserver(() => cpPlace()).observe(document.getElementById('main')); } catch (_) {}
function cpUsage(u) {
  if (!u || !u.sessie) return;
  // never let an older reading overwrite a newer one (the chat stream is the freshest source)
  if (cp.usage && u.at && cp.usage.at && u.at < cp.usage.at) return;
  cp.usage = u;
  try { localStorage.setItem('aio.claudeUsage', JSON.stringify(u)); } catch (_) {}
  const tijd = (ms) => {
    if (!ms) return '';
    const d = new Date(ms), nu = new Date();
    const hm = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === nu.toDateString() ? hm : d.toLocaleDateString('nl-NL', { weekday: 'short' }) + ' ' + hm;
  };
  for (const k of ['sessie', 'week']) {
    const r = el('cpUsage').querySelector(`[data-k="${k}"]`), v0 = u[k];
    if (!r || !v0) continue;
    const v = v0.reset && v0.reset < Date.now() ? { ...v0, pct: 0, reset: null } : v0;   // that window has reset since
    r.querySelector('i').style.width = Math.min(100, v.pct) + '%';
    r.classList.toggle('hoog', v.pct >= 75);
    r.classList.toggle('vol', v.pct >= 95);
    r.querySelector('.cu-p').textContent = `${v.pct}%`;
    r.title = `${k === 'sessie' ? 'Sessie (5 uur)' : 'Week'}: ${v.pct}% gebruikt` + (v.reset ? ` · reset ${tijd(v.reset)}` : '');
  }
}
async function cpUsageVerversen() {
  if (cp.usage && Date.now() - (cp.usage.at || 0) < 2 * 60000) return;
  if (cp.peeking) return;
  cp.peeking = true;
  try { cpUsage(await window.api.claudeUsage()); } catch (_) {} finally { cp.peeking = false; }
}
try { const u = JSON.parse(localStorage.getItem('aio.claudeUsage') || 'null'); if (u) setTimeout(() => cpUsage(u), 0); } catch (_) {}
// Open or closed is kept per session: a pinned panel stays open in its own service, while the free one only opens
// where you open it; closing it in one service leaves the other alone.
function cpOpenPer() {
  if (!cp.openPer) { try { cp.openPer = JSON.parse(localStorage.getItem('aio.claudeOpenPer') || 'null'); } catch (_) {} }
  if (!cp.openPer || typeof cp.openPer !== 'object') { let v = false; try { v = localStorage.getItem('aio.claudeOpen') === '1'; } catch (_) {} cp.openPer = { vrij: v }; }
  return cp.openPer;
}
function cpOpenZet(k, v) {
  const o = cpOpenPer();
  if (v === undefined) delete o[k]; else o[k] = !!v;
  try { localStorage.setItem('aio.claudeOpenPer', JSON.stringify(o)); localStorage.setItem('aio.claudeOpen', o.vrij ? '1' : '0'); } catch (_) {}
}
function cpToggle(open, wissel) {
  const want = open === undefined ? !cp.open : open;
  if (!wissel) cpOpenZet(cpZichtbaar(), want);
  if (want === cp.open) return;
  cp.open = want;
  const panel = el('claudePanel');
  clearTimeout(cp.anim);
  el('claudeFab').classList.toggle('open', cp.open);
  if (cp.open) {
    cpPlace();
    panel.classList.remove('hidden', 'uit');
    panel.classList.add('in');
    void panel.offsetWidth;
    requestAnimationFrame(() => { document.body.classList.add('claude-open'); panel.classList.remove('in'); });
    setTimeout(() => el('cpInput').focus(), 60);
    cpUsageVerversen();
  } else {
    panel.classList.add('uit');
    document.body.classList.remove('claude-open');   // the service widens back while the panel slides out
    cp.anim = setTimeout(() => { panel.classList.add('hidden'); panel.classList.remove('uit'); }, 360);
  }
}
async function cpSend() {
  const v = el('cpInput').value.trim();
  if (!v) return;
  el('cpInput').value = ''; el('cpInput').style.height = '';
  const x = cpNu();
  cpAdd('cp-msg cp-ik', cpEsc(v).replace(/\n/g, '<br>'), true, x);
  const r = await window.api.claudeAsk(v, x.key);
  if (!r.ok) cpAdd('cp-msg cp-fout', cpEsc(r.error), false, x);
}
// The orange edge inside the service area: on while the chat works, and briefly whenever Claude acts in a service.
function claudeGloed() {
  let g = el('claudeGlow');
  if (!g) {
    g = document.createElement('div'); g.id = 'claudeGlow'; g.className = 'claude-glow'; g.setAttribute('aria-hidden', 'true');
    g.innerHTML = '<div class="cr-gloed"><div class="cr-ring"><i></i></div></div><div class="cr-ring"><i></i></div>';
    el('views').append(g);
  }
  return g;
}
function claudeActivity(a) {
  const wv = a.id === 'focustrack' ? ft.wv : webviews.get(a.id);
  if (!wv || !wv.classList.contains('active')) return;
  const g = claudeGloed();
  g.classList.add('aan');
  clearTimeout(g._t);
  g._t = setTimeout(() => g.classList.remove('aan'), 2800);
}
// Screenshot in the chat: opens large over the app; a click toggles fit / real size, Esc or the backdrop closes.
function cpZoom(src) {
  if (document.querySelector('.cp-lb')) return;
  const lb = document.createElement('div'); lb.className = 'cp-lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-label', 'Schermafbeelding');
  const box = document.createElement('div'); box.className = 'cp-lb-box';
  const img = new Image(); img.src = src.src; img.alt = src.alt || '';
  const x = document.createElement('button'); x.type = 'button'; x.className = 'cp-lb-x'; x.setAttribute('aria-label', 'Sluiten');
  x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  box.append(img); lb.append(box, x); document.body.append(lb);
  requestAnimationFrame(() => lb.classList.add('open'));
  const close = () => {
    document.removeEventListener('keydown', key, true);
    lb.classList.remove('open'); lb.classList.add('dicht');
    setTimeout(() => lb.remove(), 200);
  };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target === box) close(); });
  x.addEventListener('click', close);
  img.addEventListener('click', () => {
    const fits = img.naturalWidth <= box.clientWidth && img.naturalHeight <= box.clientHeight;
    if (!fits || lb.classList.contains('echt')) lb.classList.toggle('echt');
    else close();
  });
}
// Drag the left edge of the Claude panel to make it wider; double-click restores the default.
function cpGripInit() {
  const panel = el('claudePanel'), root = document.documentElement.style;
  const grip = document.createElement('div'); grip.className = 'cp-grip'; grip.title = 'Sleep om breder of smaller te maken'; panel.prepend(grip);
  const clamp = (w) => Math.round(Math.max(280, Math.min(w, Math.min(900, window.innerWidth * 0.6))));
  const zet = (w) => root.setProperty('--cp-w', clamp(w) + 'px');
  let saved = 0;
  try { saved = Number(localStorage.getItem('aio.cpW')) || 0; } catch (_) {}
  if (saved) zet(saved);
  window.addEventListener('resize', () => { if (saved) zet(saved); });
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const right = panel.getBoundingClientRect().right;
    document.body.classList.add('cp-sleept');
    const move = (ev) => zet(right - ev.clientX);
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      document.body.classList.remove('cp-sleept');
      saved = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cp-w')) || 0;
      try { localStorage.setItem('aio.cpW', String(saved)); } catch (_) {}
      cpPlace();
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => { saved = 0; root.removeProperty('--cp-w'); try { localStorage.removeItem('aio.cpW'); } catch (_) {} cpPlace(); });
}
// ---- Link with Claude Chat (CCC): settings and the "Claude bedient AIO" bar with a stop button
let cccHide = 0;
function cccBar() {
  let b = el('cccBar');
  if (!b) {
    b = document.createElement('div'); b.id = 'cccBar'; b.className = 'ccc-bar'; b.setAttribute('role', 'status');
    const t = document.createElement('span'); t.id = 'cccBarText';
    const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Stop'; x.addEventListener('click', () => window.api.cccStop());
    b.append(t, x); el('views').append(b);
  }
  return b;
}
function cccState(st) {
  if (!st) return;
  const b = cccBar();
  clearTimeout(cccHide);
  if (st.bezig) { el('cccBarText').textContent = 'Claude Chat bedient AIO'; b.classList.add('aan'); }
  else cccHide = setTimeout(() => b.classList.remove('aan'), 2500);   // stays a moment: a task is a series of calls
  cccPaint(st);
}
function cccPaint(st) {
  if (!el('cccSub')) return;
  el('cccForm').classList.toggle('hidden', !!st.gekoppeld);
  el('cccUnpair').classList.toggle('hidden', !st.gekoppeld);
  el('cccAllowRow').classList.toggle('hidden', !st.gekoppeld);
  el('cccAllow').checked = !st.gepauzeerd;
  el('cccSub').textContent = !st.gekoppeld ? 'Claude Chat kan je diensten bekijken en bedienen, ook zonder dat je ze deelt'
    : st.gepauzeerd ? `Gekoppeld met ${st.server}, besturing gepauzeerd` : st.online ? `Gekoppeld met ${st.server} als "${st.naam}"` : (st.fout || 'Verbinden…');
}
async function cccInit() {
  window.api.onCccState(cccState);
  el('cccPair').addEventListener('click', async () => {
    const st = el('cccSt'); st.textContent = 'Koppelen…';
    const r = await window.api.cccPair(el('cccServer').value, el('cccCode').value, 'AIO Dashboard');
    if (r.ok) { el('cccCode').value = ''; st.textContent = ''; } else st.textContent = r.fout || 'Koppelen mislukt';
    cccPaint(r);
  });
  el('cccUnpair').addEventListener('click', async () => { cccPaint(await window.api.cccUnpair()); });
  el('cccAllow').addEventListener('change', async (e) => { cccPaint(await window.api.cccPause(!e.target.checked)); });
  try { cccPaint(await window.api.cccStatus()); } catch (_) {}
}

async function refreshClaude() {
  let c; try { c = await window.api.claudeStatus(); } catch (_) { return; }
  el('optClaude').checked = c.aan;
  el('claudeFab').classList.toggle('hidden', !c.aan);
  if (!c.aan) cpToggle(false, true);
  else if (!cp.init) { cp.init = true; cpToggle(!!cpOpenPer()[cpZichtbaar()], true); }
  el('claudeMore').classList.toggle('hidden', !c.aan);
  el('claudeSub').textContent = !c.aan ? 'Claude kan diensten bekijken en bedienen die je hieronder toestaat' : c.gekoppeld ? 'Gekoppeld met Claude Code op deze pc' : c.fout ? c.fout : 'Koppelen…';
  el('claudeCmdRow').classList.toggle('hidden', !!c.gekoppeld);
  el('claudeCmd').textContent = c.command;
  geheugenToon();
  const box = el('claudeSvcs'); box.textContent = '';
  const ok = new Set(c.diensten);
  if (ftOn()) {
    const sw = mk('input', { type: 'checkbox', className: 'switch', checked: c.focustrack !== false });
    sw.onchange = () => window.api.claudeSet({ focustrack: sw.checked });
    const ic = mk('span', { className: 'claude-ft-ic' }); ic.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
    box.append(mk('label', { className: 'claude-svc' }, ic, mk('span', { className: 'claude-naam', textContent: 'FocusTrack' }), sw));
  }
  for (const svc of servicesSorted()) {
    const sw = mk('input', { type: 'checkbox', className: 'switch', checked: ok.has(svc.id) });
    sw.onchange = async () => { const set = new Set((await window.api.claudeStatus()).diensten); if (sw.checked) set.add(svc.id); else set.delete(svc.id); await window.api.claudeSet({ diensten: [...set] }); };
    box.append(mk('label', { className: 'claude-svc' }, avatarNode({ recipeId: svc.recipeId, name: svc.name, color: svc.color, favicon: state.favicons[svc.id], url: svc.url, icon: svc.icon }), mk('span', { className: 'claude-naam', textContent: svc.name }), sw));
  }
}
async function refreshGripp() {
  let g; try { g = await window.api.grippStatus(); } catch (_) { return; }
  el('optGripp').checked = g.aan;
  el('grippTokenRow').classList.toggle('hidden', !g.aan || el('grippRow').classList.contains('hidden'));
  el('grippToken').placeholder = g.heeftToken ? '••••••••••••' : 'API-token';
  const st = el('grippSt');
  st.className = 'gripp-st' + (g.laatsteTest ? ' ok' : '');
  st.textContent = g.laatsteTest ? 'Verbonden' : '';
}
const viewer = { file: null, name: '', pct: 45 };
try { viewer.pct = Math.min(80, Math.max(20, Number(localStorage.getItem('aio.viewerPct')) || 45)); } catch (_) {}
function viewerZet() { document.documentElement.style.setProperty('--viewer-w', viewer.pct + '%'); el('viewerPct').textContent = Math.round(viewer.pct) + '%'; }
// The viewer slides in from the right edge (like the Claude panel); Claude always stays to its right, the viewer lives inside #main.
function viewerToon(open) {
  const v = el('viewer'), was = !v.classList.contains('hidden') && !v.classList.contains('uit');
  el('viewerBtn').classList.toggle('active', open);
  viewerZet();
  if (open === was) return;
  const stil = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (v._anim) { v._anim.cancel(); v._anim = null; }
  if (open) {
    v.classList.remove('hidden', 'uit');
    document.body.classList.add('viewer-open');
    if (!stil) v._anim = v.animate([{ transform: 'translateX(100%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.32,.72,0,1)' });
  } else {
    v.classList.add('uit');
    document.body.classList.remove('viewer-open');   // the service widens back while the viewer slides out
    const klaar = () => { v._anim = null; v.classList.add('hidden'); v.classList.remove('uit'); };
    if (stil) return klaar();
    v._anim = v.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(100%)', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.32,.72,0,1)' });
    v._anim.onfinish = klaar;
  }
}
function viewerOpen(f) {
  if (!f || !f.path) return;
  const vorige = viewer.file;
  if (vorige && vorige !== f.path) setTimeout(() => window.api.viewerForget(vorige), 400);
  viewer.file = f.path; viewer.name = f.name || f.path.split(/[\\/]/).pop();
  const url = encodeURI('file:///' + f.path.split('\\').join('/')).replace(/#/g, '%23').replace(/\?/g, '%3F');
  const body = el('viewerBody'); body.textContent = '';
  if (/\.pdf$/i.test(viewer.name)) {
    const w = document.createElement('iframe'); w.className = 'viewer-pdf'; w.src = url; body.append(w);
  } else {
    const box = document.createElement('div'); box.className = 'viewer-img';
    const img = new Image(); img.src = url; img.alt = viewer.name; let z = 1;
    box.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); z = Math.max(0.2, Math.min(8, z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); img.style.width = (z * 100) + '%'; img.classList.toggle('zoom', z > 1); }, { passive: false });
    img.addEventListener('dblclick', () => { z = z === 1 ? 2 : 1; img.style.width = (z * 100) + '%'; img.classList.toggle('zoom', z > 1); });
    box.append(img); body.append(box);
  }
  el('viewerNaam').textContent = viewer.name; el('viewerNaam').title = f.path;
  viewerToon(true);
}
// Closing the viewer empties it and removes the temporary download copy (own files stay untouched).
let viewerLeeg = null;
function viewerWeg() {
  const f = viewer.file;
  viewer.file = null; viewer.name = '';
  const body = el('viewerBody'); body.textContent = ''; if (viewerLeeg) body.append(viewerLeeg);
  el('viewerNaam').textContent = ''; el('viewerNaam').title = '';
  viewerToon(false);
  if (f) setTimeout(() => window.api.viewerForget(f), 400);
}
async function viewerKies() { const f = await window.api.viewerPick(); if (f) viewerOpen(f); }
function viewerInit() {
  viewerZet();
  viewerLeeg = el('viewerBody').firstElementChild;
  window.api.onViewerOpen(viewerOpen);
  let dl = null;
  window.api.onViewerAsk((f) => { dl = f; el('dlNaam').textContent = f.name; show('dlModal'); });
  el('dlOpen').addEventListener('click', () => { hide('dlModal'); if (dl) viewerOpen(dl); });
  el('dlSave').addEventListener('click', async () => { hide('dlModal'); if (!dl) return; const d = dl; await window.api.viewerSave(d.path, d.name); window.api.viewerForget(d.path); });
  el('viewerBtn').addEventListener('click', () => { if (!el('viewer').classList.contains('hidden')) viewerWeg(); else viewerToon(true); });
  el('viewerClose').addEventListener('click', viewerWeg);
  el('viewerOpen').addEventListener('click', viewerKies);
  el('viewerKies').addEventListener('click', viewerKies);
  el('viewerSave').addEventListener('click', () => { if (viewer.file) window.api.viewerSave(viewer.file, viewer.name); });
  el('viewerExt').addEventListener('click', () => { if (viewer.file) window.api.viewerExternal(viewer.file); });
  const grip = el('viewerGrip');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); document.body.classList.add('viewer-sleept');
    const m = el('main').getBoundingClientRect();
    const move = (ev) => { viewer.pct = Math.min(80, Math.max(20, ((m.right - ev.clientX) / m.width) * 100)); viewerZet(); };
    const up = () => { for (const [k, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', up]]) grip.removeEventListener(k, f); document.body.classList.remove('viewer-sleept'); try { localStorage.setItem('aio.viewerPct', String(Math.round(viewer.pct))); } catch (_) {} };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up); grip.addEventListener('lostpointercapture', up);
  });
  grip.addEventListener('dblclick', () => { viewer.pct = 50; viewerZet(); try { localStorage.setItem('aio.viewerPct', '50'); } catch (_) {} });
  const drop = (e) => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return; const p = window.api.pathForFile(f); if (p && /\.(pdf|png|jpe?g|gif|webp|bmp|svg)$/i.test(p)) viewerOpen({ path: p, name: f.name }); };
  for (const t of [el('viewer'), el('viewerBtn'), el('sidebar'), el('titlebar')]) { if (!t) continue; t.addEventListener('dragover', (e) => e.preventDefault()); t.addEventListener('drop', drop); }
}
function closeAllModals() { document.querySelectorAll('.modal:not(.hidden):not([data-sticky])').forEach((m) => hide(m.id)); }
function renderUpdate(s) {
  const ph = s.phase;
  const mb = (n) => Math.round(n / 1048576);
  const title = { ask: 'updAskTitle', download: 'updDlTitle', install: 'updInstTitle', saved: 'updSavedTitle', error: 'updFailTitle' }[ph];
  if (!title) return;
  el('updTitle').textContent = t(title).replace('{v}', s.version || '');
  el('updText').textContent = ph === 'error' ? (s.message || '') : t({ ask: 'updAskText', download: 'updDlText', install: 'updInstText', saved: 'updSavedText' }[ph]).replace('{c}', s.current || '');
  el('updateModal').dataset.phase = ph;
  el('updBar').classList.toggle('hidden', ph !== 'download' && ph !== 'install');
  el('updBar').classList.toggle('busy', ph === 'install');
  el('updFill').style.width = ph === 'download' ? Math.round((s.p || 0) * 100) + '%' : '';
  el('updMeta').classList.toggle('hidden', ph !== 'download');
  if (ph === 'download') el('updMeta').textContent = (s.total ? t('updOf').replace('{a}', mb((s.p || 0) * s.total)).replace('{b}', mb(s.total)) + ' · ' : '') + Math.round((s.p || 0) * 100) + '%';
  el('updActions').classList.toggle('hidden', ph === 'download' || ph === 'install');
  el('updNo').classList.toggle('hidden', ph !== 'ask');
  el('updYes').classList.toggle('hidden', ph !== 'ask');
  el('updClose').classList.toggle('hidden', ph === 'ask');
  if (el('updateModal').classList.contains('hidden')) show('updateModal');
}

function renderPresetGrid(filter) {
  const grid = el('presetGrid'); grid.innerHTML = '';
  const q = (filter || '').trim().toLowerCase();
  let items = state.catalog;
  if (q) items = items.filter((e) => e.name.toLowerCase().includes(q) || e.id.includes(q));
  for (const e of items.slice(0, q ? 500 : 60)) {
    const btn = document.createElement('button'); btn.className = 'preset'; btn.title = e.name;
    btn.appendChild(avatarNode({ recipeId: e.icon ? e.id : null, name: e.name, color: colorFor(e.name), url: e.url }));
    const label = document.createElement('span'); label.className = 'label'; label.textContent = e.name; btn.appendChild(label);
    if (e.needsInput) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = e.inputType === 'team' ? 'team' : 'url'; btn.appendChild(b); }
    btn.addEventListener('click', () => chooseCatalogItem(e));
    grid.appendChild(btn);
  }
  el('presetCount').textContent = q ? `${items.length} ${t('results')}` : `${state.catalog.length} ${t('servicesAvail')}`;
}
function chooseCatalogItem(entry) { if (entry.needsInput) { openInputModal(entry); return; } addService({ name: entry.name, url: entry.url, recipeId: entry.id }); hide('addModal'); }
function openAddModal() { el('presetSearch').value = ''; el('customName').value = ''; el('customUrl').value = ''; renderPresetGrid(''); show('addModal'); el('presetSearch').focus(); }
function openInputModal(entry) {
  state.inputEntry = entry;
  el('inputTitle').textContent = `${entry.name} ${t('add').toLowerCase()}`;
  if (entry.inputType === 'team') { el('inputHint').textContent = `${entry.name}: team / ${entry.inputSuffix || ''}`; el('inputValue').placeholder = 'team'; }
  else { el('inputHint').textContent = entry.name + ' — URL'; el('inputValue').placeholder = 'https://…'; }
  el('inputValue').value = ''; show('inputModal'); el('inputValue').focus();
}
function renderEditWorkspaces(svcId) {
  const wrap = el('editWorkspacesWrap'), box = el('editWorkspaces'); box.innerHTML = '';
  if (!workspaces().length) { wrap.classList.add('hidden'); return; } wrap.classList.remove('hidden');
  for (const w of workspaces()) {
    const lbl = document.createElement('label'); const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.dataset.wsId = w.id; cb.checked = (w.serviceIds || []).includes(svcId);
    lbl.appendChild(cb); lbl.appendChild(document.createTextNode(' ' + w.name)); box.appendChild(lbl);
  }
}
function openEditModal(id) {
  const svc = findService(id); if (!svc) return;
  state.editTargetId = id;
  el('editName').value = svc.name; el('editUrl').value = svc.url; el('editCustomer').value = svc.customer || '';
  el('editZoom').value = Math.round(effectiveZoom(svc) * 100);
  el('editProxy').value = svc.proxy || '';
  el('editEnabled').checked = !svc.disabled;
  el('editNotifications').checked = svc.notifications !== false;
  el('editMuted').checked = !!svc.muted;
  state.editTheme = serviceTheme(svc);
  document.querySelectorAll('#editThemeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.svctheme === state.editTheme));
  el('editCss').value = svc.css || ''; el('editJs').value = svc.js || '';
  state.editIcon = svc.icon || null; state.editIconChanged = false; el('editIconUrl').value = ''; renderEditIcon(svc);
  el('editDarkCss').value = svc.darkCss || '';
  el('editKeepAwake').checked = !!svc.keepAwake;
  el('editPin').checked = !!svc.pinned;
  renderEditWorkspaces(id); show('editModal');
}

// ---------- settings ----------
// ---------- own icon per service: picture or URL, scaled down to a small PNG (it lives in services.json, so it syncs) ----------
const ICON_PX = 96;
function toSmallIcon(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || ICON_PX, h = img.naturalHeight || ICON_PX;
      const k = Math.min(ICON_PX / w, ICON_PX / h);
      const c = document.createElement('canvas'); c.width = c.height = ICON_PX;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(img, (ICON_PX - w * k) / 2, (ICON_PX - h * k) / 2, w * k, h * k);
      try { resolve(c.toDataURL('image/png')); } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}
function renderEditIcon(svc, fade) {
  const box = el('editIconPreview'); box.textContent = ''; box.title = t('iconDrop');
  box.appendChild(avatarNode({ recipeId: svc.recipeId, name: el('editName').value || svc.name, color: svc.color, favicon: state.favicons[svc.id], url: svc.url, icon: state.editIcon }));
  if (fade) box.firstChild.classList.add('icon-in');
}
async function setEditIcon(source) {
  const id = state.editTargetId, svc = findService(id); if (!svc) return;
  try {
    const icon = await toSmallIcon(source);
    if (state.editTargetId !== id) return;               // another service was opened meanwhile
    state.editIcon = icon; state.editIconChanged = true; renderEditIcon(svc, true);
  } catch (_) { toast(t('iconFail')); }
}
function setEditIconFile(f) {
  if (!f) return;
  if (!/^image\//.test(f.type)) { toast(t('iconErr_type')); return; }
  const r = new FileReader(); r.onload = () => setEditIcon(String(r.result)); r.onerror = () => toast(t('iconFail')); r.readAsDataURL(f);
}
async function fetchEditIcon(url) {
  const id = state.editTargetId, btn = el('editIconFetch');
  if (!url || btn.disabled) return;
  btn.disabled = true; btn.textContent = t('iconBusy');
  try {
    const r = await window.api.fetchIconImage(url, id);
    if (state.editTargetId !== id) return;
    if (r && r.data) await setEditIcon(r.data);
    else toast(t('iconErr_' + ((r && r.error) || 'net')).replace('{s}', (r && r.status) || ''));
  } catch (_) { toast(t('iconFail')); }
  finally { btn.disabled = false; btn.textContent = t('iconFetch'); }
}
// ---------- first start on this PC: open an existing setup, restore a backup or start fresh (nothing is ever overwritten) ----------
async function firstRun() {
  let info;
  try { info = await window.api.firstRun(); } catch (_) { return; }
  if (!info || !info.first) return false;
  const d = info.defaultInfo || {};
  const found = d.exists;
  const done = async () => { await window.api.firstRunDone(); hide('firstRunModal'); };
  // step 1: an AIO account, or carry on with a local file (the steps below)
  el('frStart').classList.remove('hidden'); el('frAsk').classList.add('hidden'); el('frChoices').classList.add('hidden'); el('frLogin').classList.add('hidden');
  el('frAccount').onclick = () => {
    el('frStart').classList.add('hidden');
    const box = el('frLogin'); box.textContent = ''; box.classList.remove('hidden');
    const back = document.createElement('button'); back.type = 'button'; back.className = 'btn-secondary'; back.textContent = t('frBack');
    back.onclick = () => { box.classList.add('hidden'); el('frStart').classList.remove('hidden'); };
    box.append(cloudLoginForm(async () => { await done(); }, back));
  };
  el('frLocal').onclick = () => { el('frStart').classList.add('hidden'); localSteps(); };
  const choices = (afterNo) => {
    el('frAsk').classList.add('hidden');
    el('frChoices').classList.remove('hidden');
    el('frNewSub').textContent = afterNo && found ? t('frNewSubKeep') : t('frNewSub');
  };
  const localSteps = () => { if (found) {
    el('frAsk').classList.remove('hidden'); el('frChoices').classList.add('hidden');
    el('frFound').textContent = (d.valid ? t('frFoundOk') : t('frFoundBad')).replace('{n}', d.services).replace('{w}', d.workspaces).replace('{p}', d.path);
    el('frYes').textContent = d.valid ? t('frYesReload') : t('frYesRepair');
  } else choices(false); };
  el('frYes').onclick = async () => {
    if (!d.valid) { const cfg = await window.api.configRepair(); applyConfig(cfg); }
    await done();
    if (d.valid) checkHealth();
  };
  el('frNo').onclick = () => choices(true);
  el('frNew').onclick = async () => {
    if (found) { const cfg = await window.api.configStartFresh(); applyConfig(cfg); }
    done();
  };
  el('frOpen').onclick = async () => {
    const folder = await window.api.pickFolder(); if (!folder) return;
    const x = await window.api.inspectConfig(folder);
    if (!x.exists && !confirm(t('frMakeHere').replace('{p}', folder))) return;
    const cfg = await window.api.setConfigPath(folder, { fresh: true });   // never carries the declined configuration along
    applyConfig(cfg);
    toast(x.exists ? t('frOpened').replace('{n}', x.services) : t('frMade'));
    await done();
    checkHealth();
  };
  el('frBackup').onclick = async () => {
    const res = await window.api.importBackup(); if (!res) return;
    if (res.error) { toast(t('readError') + res.error); return; }
    if (!res.data || res.data.format !== 'aio-backup') { toast(t('frNotBackup')); return; }
    if (found) await window.api.configStartFresh();
    await importData(res.data, true);
    done();
  };
  setTimeout(() => show('firstRunModal'), 1900);
  return true;
}

// ---------- AIO Cloud account (src/cloud.js in the main process) ----------
let cloudState = null;
const mk = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); for (const k of kids) if (k != null) e.append(k); return e; };

/** Server address + API key. onDone runs after connecting and choosing which configuration to keep. */
function cloudLoginForm(onDone, extra) {
  const field = (label, type, value, ac, ph) => { const i = mk('input', { type, value: value || '', autocomplete: ac, required: true, spellcheck: false, placeholder: ph || '' }); return [mk('label', { className: 'ac-field' }, mk('span', { textContent: label }), i), i]; };
  const [lServer, iServer] = field(t('acServer'), 'text', (cloudState && cloudState.server) || 'http://127.0.0.1:15990', 'url');
  const [lKey, iKey] = field(t('acKey'), 'password', '', 'off', 'aio_…');
  const help = mk('p', { className: 'hint' }, t('acKeyHelp') + ' ');
  const webLink = mk('a', { href: '#', textContent: t('acKeyWeb') });
  webLink.onclick = (e) => { e.preventDefault(); window.api.openExternal(iServer.value.trim().replace(/\/+$/, '') + '/#/sleutels'); };
  help.append(webLink);
  const err = mk('div', { className: 'ac-error' });
  const btn = mk('button', { type: 'submit', className: 'btn-primary', textContent: t('acConnect') });
  const form = mk('form', { className: 'ac-form' }, lServer, lKey, help, err, mk('div', { className: 'edit-actions' }, extra || null, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = ''; btn.disabled = true; btn.textContent = t('acConnecting');
    try {
      const r = await window.api.cloudConnect({ server: iServer.value.trim(), key: iKey.value.trim() });
      if (!r.ok) { err.textContent = r.error; return; }
      iKey.value = '';
      let which = 'local';
      if (r.remote.services > 0 && r.local.services > 0) which = await chooseCloudConfig(r.remote.services, r.local.services);
      else if (r.remote.services > 0) which = 'server';
      const a = await window.api.cloudAdopt(which);
      if (!a.ok) { err.textContent = a.error; return; }
      toast(t('acConnected'));
      storageView = 'account';
      await renderAccount();
      if (onDone) await onDone();
    } finally { btn.disabled = false; btn.textContent = t('acConnect'); }
  });
  setTimeout(() => iKey.focus(), 50);
  return form;
}

function chooseCloudConfig(remote, local) {
  return new Promise((resolve) => {
    if (!el('settingsModal').classList.contains('hidden')) hide('settingsModal');
    el('acChooseText').textContent = t('acChooseText').replace('{r}', remote).replace('{l}', local);
    const pick = (which) => { hide('cloudChooseModal'); resolve(which); };
    el('acUseServer').onclick = () => pick('server');
    el('acUseLocal').onclick = () => pick('local');
    show('cloudChooseModal');
  });
}

const fmtWhen = (ms) => (ms ? new Date(ms).toLocaleString(lang() === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : t('acNever'));
const lastLine = (s) => t('acLast').replace('{t}', fmtWhen(s.lastSync)) + (s.error ? ' · ' + t('acOffline').replace('{e}', s.error) : '');

let storageView = null;

/** The local file (and the FocusTrack folder next to it): where it is, open it, move it. */
async function renderLocal(box, connected) {
  const info = await window.api.getConfigPath();
  const reveal = mk('button', { type: 'button', className: 'btn-secondary', textContent: t('openFolder') });
  reveal.onclick = () => window.api.revealConfig();
  const change = mk('button', { type: 'button', className: 'btn-primary', textContent: t('changeLocation') });
  change.onclick = async () => { const folder = await window.api.pickFolder(); if (!folder) return; const cfg = await window.api.setConfigPath(folder); applyConfig(cfg); toast(t('locationChanged')); renderAccount(); };
  box.append(mk('section', { className: 'st-group' }, mk('h3', { textContent: t('stLocalTitle') }), mk('p', { className: 'st-hint', textContent: connected ? t('stLocalCopy') : t('stLocalHint') }),
    mk('div', { className: 'st-card' }, mk('div', { className: 'st-row' },
      mk('span', { className: 'st-text' }, mk('code', { className: 'st-path', textContent: info.path }), mk('span', { className: 'st-sub', textContent: info.isDefault ? t('defaultLoc') : t('customLoc') })),
      mk('span', { className: 'st-btns' }, reveal, connected ? null : change)))));
}

async function renderAccount() {
  const box = el('acBox');
  if (!box) return;
  let s;
  try { s = await window.api.cloudStatus(); } catch (_) { return; }
  cloudState = s;
  box.textContent = '';
  // Account (server) or Lokaal (a file / folder): both stay possible, for people without an account
  if (!storageView) storageView = s.active ? 'account' : 'local';
  const seg = mk('div', { className: 'seg st-seg' });
  for (const [v, label] of [['account', t('stAccount')], ['local', t('stLocal')]]) {
    const b = mk('button', { type: 'button', className: v === storageView ? 'active' : '' }, label);
    if ((v === 'account') === s.active) b.append(mk('span', { className: 'st-dot', title: v === 'account' ? t('stAccountNow') : t('stLocalNow') }));
    b.onclick = () => { storageView = v; renderAccount(); };
    seg.append(b);
  }
  box.append(seg);
  if (storageView === 'local') { await renderLocal(box, s.active); return; }
  if (!s.active) { box.append(mk('section', { className: 'st-group' }, mk('h3', { textContent: t('acTitle') }), mk('p', { className: 'st-hint', textContent: t('acHint') }), mk('div', { className: 'st-card st-pad' }, cloudLoginForm()))); return; }
  const syncBtn = mk('button', { type: 'button', className: 'btn-primary', textContent: t('acSyncNow') });
  syncBtn.onclick = async () => { syncBtn.disabled = true; try { await window.api.cloudSyncNow(); toast(t('acSynced')); await renderAccount(); } finally { syncBtn.disabled = false; } };
  const webBtn = mk('button', { type: 'button', className: 'btn-secondary', textContent: t('acWeb') });
  webBtn.onclick = () => window.api.cloudOpenWeb();
  const outBtn = mk('button', { type: 'button', className: 'btn-secondary', textContent: t('acDisconnect') });
  outBtn.onclick = async () => { if (!confirm(t('acDisconnectConfirm'))) return; await window.api.cloudLogout(); toast(t('acDisconnected')); renderAccount(); };
  box.append(mk('section', { className: 'st-group' }, mk('h3', { textContent: t('acTitle') }), mk('div', { className: 'st-card' },
    mk('div', { className: 'st-row' }, mk('span', { className: 'st-text' }, mk('span', { className: 'st-label', textContent: t('acSignedIn').replace('{e}', s.name || s.username || s.email) }), mk('span', { className: 'st-sub', textContent: [s.username && '@' + s.username, s.email, s.server].filter(Boolean).join(' · ') })), outBtn),
    mk('div', { className: 'st-row' }, mk('span', { className: 'st-text' }, mk('span', { className: 'st-label', textContent: t('acThisPc').replace('{n}', s.deviceName) }), mk('span', { className: 'st-sub', id: 'acLast', textContent: lastLine(s) })), mk('span', { className: 'st-btns' }, webBtn, syncBtn)))));
  const list = mk('div', { className: 'st-card ac-devices' });
  for (const d of s.devices) {
    const col = mk('input', { type: 'color', value: d.color || '#5E6AD2', className: 'ac-color', title: d.name });
    col.addEventListener('change', async () => { const r = await window.api.cloudSetDevice(d.id, { color: col.value }); toast(r.ok ? t('acColorSaved') : r.error); });
    list.append(mk('div', { className: 'st-row ac-device' }, col,
      mk('div', { className: 'ac-dname' }, mk('strong', { textContent: d.name + (d.id === s.deviceId ? ' (' + t('acThis') + ')' : '') }),
        mk('span', { className: 'st-sub', textContent: [d.platform === 'darwin' ? 'macOS' : d.platform === 'win32' ? 'Windows' : d.platform, d.app_version && 'v' + d.app_version, fmtWhen(d.last_seen)].filter(Boolean).join(' · ') }))));
  }
  box.append(mk('section', { className: 'st-group' }, mk('h3', { textContent: t('acDevices') }), mk('p', { className: 'st-hint', textContent: t('acDevicesHint') }), list));
}

// ---------- damaged or incomplete services.json: say what is wrong, propose a repair, then load ----------
const ISSUE_TEXT = { unreadable: 'rpUnreadable', no_services: 'rpNoServices', bad_settings: 'rpBadSettings', broken_services: 'rpBroken', missing_ids: 'rpNoIds', duplicate_ids: 'rpDupIds', dangling_links: 'rpDangling', not_object: 'rpUnreadable' };
async function checkHealth(delay = 0) {
  let h;
  try { h = await window.api.configHealth(); } catch (_) { return; }
  if (!h || h.ok) return;
  el('rpTitle').textContent = h.damaged ? t('rpTitleDamaged') : t('rpTitleIncomplete');
  el('rpText').textContent = h.damaged ? t('rpTextDamaged') : t('rpTextIncomplete');
  const ul = el('rpIssues'); ul.textContent = '';
  for (const i of h.issues || []) { const [k, n] = String(i).split(':'); const li = document.createElement('li'); li.textContent = t(ISSUE_TEXT[k] || 'rpUnreadable').replace('{n}', n || ''); ul.appendChild(li); }
  const p = h.proposal;
  el('rpFix').disabled = !p;
  el('rpProposal').textContent = !p ? t('rpNone') : (p.how === 'backup' ? t('rpFromBackup').replace('{t}', new Date(p.when).toLocaleString(lang() === 'en' ? 'en-GB' : 'nl-NL')) : p.how === 'structure' ? t('rpFromStructure') : t('rpFromRescue'))
    .replace('{n}', p ? p.services : 0).replace('{w}', p ? p.workspaces : 0);
  el('rpFix').onclick = async () => { const cfg = await window.api.configRepair(); applyConfig(cfg); hide('repairModal'); toast(t('rpDone').replace('{n}', (cfg.services || []).length)); };
  el('rpFolder').onclick = () => window.api.revealConfig();
  el('rpSkip').onclick = () => hide('repairModal');
  setTimeout(() => show('repairModal'), delay);
}
function renderPresetList() {
  const box = el('presetList'); box.textContent = '';
  const h = document.createElement('h3'); h.textContent = t('presetsH'); box.appendChild(h);
  const hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = t('presetsHint'); box.appendChild(hint);
  if (!(state.presets || []).length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = t('presetsNone'); box.appendChild(p); return; }
  for (const p of state.presets) {
    const row = document.createElement('div'); row.className = 'rule-row';
    const name = document.createElement('code'); name.textContent = p.name + ' \u2014 ' + p.match.join(', ');
    const what = document.createElement('span'); what.className = 'rule-state';
    what.textContent = [p.css && 'CSS', p.darkCss && 'dark CSS', p.js && 'JS'].filter(Boolean).join(' + ');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn-secondary'; btn.textContent = t('presetReapply');
    btn.addEventListener('click', () => {
      const hit = state.config.services.filter((svc) => presetsFor(svc).some((x) => x.id === p.id));
      for (const svc of hit) { seedPreset(svc, p); const wv = webviews.get(svc.id); if (wv) wv.reload(); }
      persist(true); toast(hit.length ? t('presetReapplied') + hit.length : t('presetNoService'));
    });
    row.append(name, what, btn); box.appendChild(row);
  }
}
function switchTab(name) {
  document.querySelectorAll('.tab').forEach((el0) => el0.classList.toggle('active', el0.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
}
function renderAccentSwatches() {
  const wrap = el('accentSwatches'); wrap.innerHTML = '';
  const cur = settings().accent.toLowerCase();
  for (const c of ACCENT_PRESETS) { const b = document.createElement('button'); b.className = 'swatch' + (c.toLowerCase() === cur ? ' active' : ''); b.style.background = c; b.title = c; b.addEventListener('click', () => setAccent(c)); wrap.appendChild(b); }
  const eigen = el('accentPicker').closest('.kleur-dot'); if (eigen) eigen.classList.toggle('active', !ACCENT_PRESETS.some((c) => c.toLowerCase() === cur));
}
function setAccent(hex) { settings().accent = hex; el('accentPicker').value = hex; applyAppearance(); renderAccentSwatches(); persist(false); }
function renderWorkspacesPanel() {
  const list = el('wsList'); list.textContent = '';
  if (!workspaces().length) { list.append(mk('div', { className: 'ws-empty', textContent: t('wsNone') })); return; }
  const bgName = (w) => t({ subtle: 'bgSubtle', solid: 'bgSolid', gradient: 'bgGradient', image: 'bgImage' }[w.backdrop] || 'bgInherit');
  for (const w of workspaces()) {
    const a1 = w.accent || settings().accent;
    const sw = mk('span', { className: 'ws-swatch' });
    sw.style.background = w.accent2 ? `linear-gradient(135deg, ${a1}, ${w.accent2})` : a1;
    const n = (w.serviceIds || []).filter((id) => (state.config.services || []).some((x) => x.id === id)).length;
    const row = mk('button', { type: 'button', className: 'ws-row' }, sw,
      mk('span', { className: 'st-text st-wide' }, mk('span', { className: 'st-label', textContent: w.name }), mk('span', { className: 'st-sub', textContent: t('wsSummary').replace('{n}', n).replace('{b}', bgName(w)) })),
      settings().activeWorkspaceId === w.id ? mk('span', { className: 'ws-badge', textContent: t('wsActive') }) : null,
      mk('span', { className: 'ws-chev', textContent: '›' }));
    row.onclick = () => openWsEditor(w.id);
    list.append(row);
  }
}
/** keep: only rebuild the open editor (after a config reload, so it never edits a stale workspace object). */
function openWsEditor(id, keep) {
  const w = workspaces().find((x) => x.id === id);
  if (!w) return;
  state.wsEditId = id;
  const body = el('wsEditBody'); body.textContent = '';
  el('wsEditTitle').textContent = w.name;
  const box = el('wsEditModal').querySelector('.modal-box');
  const tint = () => { const c = w.accent || settings().accent; box.style.setProperty('--accent', c); box.style.setProperty('--accent-light', lighten(c, 0.3)); box.style.setProperty('--accent-2', w.accent2 || c); };
  tint();
  const live = () => { tint(); if (settings().activeWorkspaceId === w.id) applyAppearance(); };
  const save = () => { persist(true); renderWorkspacesPanel(); };
  const row = (label, sub, ...ctl) => mk('div', { className: 'st-row' }, mk('span', { className: 'st-text' }, mk('span', { className: 'st-label', textContent: label }), sub ? mk('span', { className: 'st-sub', textContent: sub }) : null), ...ctl);
  const group = (title, ...kids) => mk('section', { className: 'st-group' }, title ? mk('h3', { textContent: title }) : null, ...kids);

  const name = mk('input', { type: 'text', className: 'st-input', value: w.name });
  name.onchange = () => { w.name = name.value.trim() || w.name; name.value = w.name; el('wsEditTitle').textContent = w.name; renderSidebar(); save(); };
  body.append(group(null, mk('div', { className: 'st-card' }, row(t('wsName'), null, name))));

  const col = mk('input', { type: 'color', className: 'ws-color', value: w.accent || settings().accent, title: t('wsAccent') });
  col.oninput = () => { w.accent = col.value; live(); };
  col.onchange = () => { w.accent = col.value; save(); };
  const col2 = mk('input', { type: 'color', className: 'ws-color', value: w.accent2 || '#E8743B', title: t('wsAccent2'), disabled: !w.accent2 });
  const on = mk('input', { type: 'checkbox', className: 'switch', checked: !!w.accent2 });
  on.onchange = () => { if (on.checked) { if (!w.accent) w.accent = col.value; w.accent2 = col2.value; } else delete w.accent2; col2.disabled = !on.checked; live(); save(); };
  col2.oninput = () => { w.accent2 = col2.value; live(); };
  col2.onchange = () => { w.accent2 = col2.value; save(); };
  body.append(group(t('wsColours'), mk('div', { className: 'st-card' }, row(t('accent'), null, col), row(t('gradTo'), null, mk('span', { className: 'st-btns' }, on, col2)))));

  const bgBox = mk('div', { className: 'st-card' });
  const drawBg = () => {
    bgBox.textContent = '';
    const cur = BACKDROPS.includes(w.backdrop) ? w.backdrop : 'inherit';
    const done = () => { live(); save(); drawBg(); };
    const pick = () => {
      const f = mk('input', { type: 'file', accept: 'image/*' });
      f.onchange = async () => { const file = f.files && f.files[0]; if (!file) return; const url = await editBackdrop(file); if (!url) return; w.backdropImage = url; w.backdrop = 'image'; done(); };
      f.click();
    };
    const seg = mk('div', { className: 'seg' });
    for (const [v, k] of [['inherit', 'bgInherit'], ['subtle', 'bgSubtle'], ['solid', 'bgSolid'], ['gradient', 'bgGradient'], ['image', 'bgImage']]) {
      const b = mk('button', { type: 'button', className: v === cur ? 'active' : '', textContent: t(k) });
      b.onclick = () => { if (v === 'inherit') { delete w.backdrop; delete w.backdropImage; } else w.backdrop = v; done(); if (v === 'image' && !w.backdropImage) pick(); };
      seg.append(b);
    }
    bgBox.append(mk('div', { className: 'st-row st-stack' }, seg));
    if (cur === 'image') {
      const thumb = mk('span', { className: 'bg-thumb' });
      if (w.backdropImage) thumb.style.backgroundImage = `url("${w.backdropImage}")`;
      const rm = mk('button', { type: 'button', className: 'btn-secondary', textContent: t('bgRemove'), disabled: !w.backdropImage });
      rm.onclick = () => { delete w.backdropImage; delete w.backdrop; done(); };
      const pk = mk('button', { type: 'button', className: 'btn-primary', textContent: t('bgPick') });
      pk.onclick = pick;
      const ed = w.backdropImage ? mk('button', { type: 'button', className: 'btn-secondary', textContent: t('ieEdit') }) : null;
      if (ed) ed.onclick = async () => { const url = await editBackdrop(w.backdropImage); if (url) { w.backdropImage = url; done(); } };
      bgBox.append(mk('div', { className: 'st-row' }, thumb, mk('span', { className: 'st-text st-wide' }, mk('span', { className: 'st-label', textContent: t('bgImage') }), mk('span', { className: 'st-sub', textContent: w.backdropImage ? t('bgImageHint') : t('bgNoImage') })), mk('span', { className: 'st-btns' }, rm, ed, pk)));
      bgBox.append(mk('div', { className: 'st-row st-stack' }, mk('span', { className: 'st-label', textContent: t('bgPresets') }), presetPicker((url) => { w.backdropImage = url; w.backdrop = 'image'; done(); })));
    }
  };
  drawBg();
  body.append(group(t('backdrop'), mk('p', { className: 'st-hint', textContent: t('bgWsHint') }), bgBox));

  const assign = mk('div', { className: 'ws-assign st-card' });
  w.serviceIds = w.serviceIds || [];
  const svcs = servicesSorted();
  if (!svcs.length) assign.append(mk('div', { className: 'ws-empty', textContent: t('wsNoServices') }));
  for (const svc of svcs) {
    const cb = mk('input', { type: 'checkbox', checked: w.serviceIds.includes(svc.id) });
    cb.onchange = () => {
      if (cb.checked) { if (!w.serviceIds.includes(svc.id)) w.serviceIds.push(svc.id); } else w.serviceIds = w.serviceIds.filter((x) => x !== svc.id);
      renderSidebar(); save();
    };
    assign.append(mk('label', {}, cb, avatarNode({ recipeId: svc.recipeId, name: svc.name, color: svc.color, favicon: state.favicons[svc.id], url: svc.url, icon: svc.icon }), document.createTextNode(' ' + svc.name)));
  }
  body.append(group(t('wsAssignTitle'), assign));

  const del = mk('button', { type: 'button', className: 'btn-danger', textContent: t('wsDelete') });
  del.onclick = () => {
    if (!confirm(t('wsDelConfirm').replace('{n}', w.name))) return;
    state.config.workspaces = workspaces().filter((x) => x.id !== w.id);
    if (settings().activeWorkspaceId === w.id) { settings().activeWorkspaceId = null; applyAppearance(); }
    hide('wsEditModal'); renderWorkspacesPanel(); renderSidebar(); ensureActive(); persist(true);
  };
  const ok = mk('button', { type: 'button', className: 'btn-primary', textContent: t('wsDone') });
  ok.onclick = () => hide('wsEditModal');
  body.append(mk('div', { className: 'ws-foot' }, del, ok));
  if (!keep) show('wsEditModal');
}
function renderRuleList() {
  const box = el('ruleList'); box.innerHTML = '';
  const rules = settings().protocolRules || {};
  const keys = Object.keys(rules);
  if (!keys.length) { const d = document.createElement('div'); d.className = 'ws-empty'; d.textContent = t('noRules'); box.appendChild(d); return; }
  for (const k of keys) {
    const row = document.createElement('div'); row.className = 'rule-row';
    const code = document.createElement('code'); code.textContent = k + ':';
    const st = document.createElement('span'); st.className = 'rule-state'; st.textContent = rules[k] === 'allow' ? t('ruleAllow') : t('ruleDeny');
    const del = document.createElement('button'); del.innerHTML = '&times;'; del.setAttribute('aria-label', (lang() === 'en' ? 'Remove ' : 'Verwijder ') + k);
    del.addEventListener('click', () => { delete settings().protocolRules[k]; renderRuleList(); persist(true); });
    row.appendChild(code); row.appendChild(st); row.appendChild(del); box.appendChild(row);
  }
}

// ---------- command palette (Ctrl+K) ----------
const palette = { items: [], sel: 0 };
function paletteCommands() {
  return [
    { id: 'cmd:settings', name: t('cmdSettings'), run: () => openSettings('look') },
    { id: 'cmd:add', name: t('cmdAdd'), run: () => openAddModal() },
    { id: 'cmd:dnd', name: t('cmdDnd'), run: () => el('dndBtn').click() },
    { id: 'cmd:reload', name: t('cmdReloadAll'), run: () => { const wv = activeWebview(); if (wv) wv.reload(); } },
  ];
}
function renderPalette() {
  const q = el('paletteInput').value.trim().toLowerCase();
  const svcs = visibleServices().filter((s) => !s.disabled).map((s) => ({ id: s.id, name: s.name, sub: (() => { try { return new URL(s.url).host; } catch (_) { return ''; } })(), svc: s, run: () => activate(s.id) }));
  const all = [...svcs, ...paletteCommands()];
  palette.items = q ? all.filter((i) => i.name.toLowerCase().includes(q) || (i.sub || '').includes(q)) : all;
  palette.sel = Math.min(palette.sel, Math.max(0, palette.items.length - 1));
  const list = el('paletteList'); list.innerHTML = '';
  if (!palette.items.length) { const d = document.createElement('div'); d.className = 'palette-empty'; d.textContent = t('noMatch'); list.appendChild(d); return; }
  palette.items.forEach((it, idx) => {
    const b = document.createElement('button'); b.className = 'palette-item' + (idx === palette.sel ? ' sel' : '');
    if (it.svc) b.appendChild(avatarNode({ recipeId: it.svc.recipeId, name: it.svc.name, color: it.svc.color, favicon: state.favicons[it.svc.id], url: it.svc.url, icon: it.svc.icon }));
    const n = document.createElement('span'); n.textContent = it.name; b.appendChild(n);
    if (it.sub) { const s = document.createElement('span'); s.className = 'pi-sub'; s.textContent = it.sub; b.appendChild(s); }
    b.addEventListener('click', () => runPalette(idx));
    list.appendChild(b);
  });
  const selEl = list.querySelector('.sel'); if (selEl) selEl.scrollIntoView({ block: 'nearest' });
}
function openPalette() { el('paletteInput').value = ''; palette.sel = 0; el('palette').classList.remove('hidden'); renderPalette(); el('paletteInput').focus(); }
function closePalette() { el('palette').classList.add('hidden'); }
function runPalette(idx) { const it = palette.items[idx]; closePalette(); if (it) it.run(); }
function wirePalette() {
  el('paletteInput').addEventListener('input', () => { palette.sel = 0; renderPalette(); });
  el('paletteInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); palette.sel = Math.min(palette.items.length - 1, palette.sel + 1); renderPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palette.sel = Math.max(0, palette.sel - 1); renderPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); runPalette(palette.sel); }
    else if (e.key === 'Escape') { e.stopPropagation(); closePalette(); }
  });
  el('palette').addEventListener('mousedown', (e) => { if (e.target === el('palette')) closePalette(); });
}

/** Panels built in code carry their texts at build time: rebuild them after a language switch. */
function rerenderPanels() {
  el('bgPresets').textContent = ''; refreshBackdropRow();
  renderPresetList(); renderWorkspacesPanel(); renderRuleList(); renderAccount(); refreshFtStatus();
  if (!el('wsEditModal').classList.contains('hidden') && state.wsEditId) openWsEditor(state.wsEditId, true);
}
function setZoomVal() { el('zoomVal').textContent = Math.round((settings().zoomLevel || 1) * 100) + '%'; }
async function openSettings(tab) {
  const s = settings();
  const seg = (id, attr, val) => document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('active', b.dataset[attr] === val));
  seg('themeSeg', 'theme', s.theme); seg('langSeg', 'lang', s.language); seg('posSeg', 'pos', s.sidebarPosition);
  seg('navSeg', 'navbar', s.navBar); seg('sizeSeg', 'size', s.iconSize); refreshBackdropRow(); seg('defThemeSeg', 'defsvctheme', THEMES.includes(s.defaultServiceTheme) ? s.defaultServiceTheme : 'light');
  el('globalCss').value = s.globalCss || ''; el('globalJs').value = s.globalJs || ''; renderPresetList(); refreshClaude(); refreshGripp();
  el('optNames').checked = !!s.showServiceNames; el('optBrand').checked = s.showBrand !== false;
  el('accent2On').checked = !!s.accent2; el('accent2Picker').value = s.accent2 || '#E8743B';
  el('accentPicker').value = s.accent; el('customCss').value = s.customCss || ''; setZoomVal();
  el('optUnread').checked = !!s.unreadBadges; el('optDnd').checked = !!s.dnd; el('optShowDisabled').checked = !!s.showDisabled;
  el('optHibernate').checked = !!s.hibernate; el('hibernateMin').value = s.hibernateMinutes || 10;
  el('optReloadResume').checked = !!s.reloadOnResume; el('reloadHours').value = s.reloadAfterHours || 0;
  el('optSpell').checked = !!s.spellcheck; el('spellLangs').value = s.spellLangs || '';
  el('optTray').checked = !!s.showTray; el('optCloseTray').checked = !!s.closeToTray; el('optMinTray').checked = !!s.minimizeToTray;
  el('optAutostart').checked = !!s.autostart; el('optStartMin').checked = !!s.startMinimized;
  el('optFt').checked = ftOn();
  refreshFtStatus();
  renderAccentSwatches(); startOptiesToon(); renderWorkspacesPanel(); renderRuleList(); renderAccount(); switchTab(tab || 'look'); show('settingsModal');
}

// ---------- menus ----------
function positionMenu(menu, x, y) { menu.classList.remove('hidden'); menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth - 8) + 'px'; menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px'; }
function openContextMenu(id, x, y) {
  state.ctxTargetId = id;
  const svc = findService(id), cur = svc ? serviceTheme(svc) : '';
  document.querySelectorAll('#ctxTheme button').forEach((b) => b.classList.toggle('on', b.dataset.ctx === 'theme-' + cur));
  positionMenu(el('ctxMenu'), x, y);
}
function closeMenus() { el('ctxMenu').classList.add('hidden'); el('wsMenu').classList.add('hidden'); state.ctxTargetId = null; }
function renderWsMenu() {
  const menu = el('wsMenu'); menu.innerHTML = '';
  const mk = (label, active, fn) => { const b = document.createElement('button'); b.textContent = (active ? '✓ ' : '') + label; b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); fn(); }); menu.appendChild(b); };
  mk(t('allServices'), !settings().activeWorkspaceId, () => setWorkspace(null));
  for (const w of workspaces()) mk(w.name, settings().activeWorkspaceId === w.id, () => setWorkspace(w.id));
  const sep = document.createElement('div'); sep.style.cssText = 'height:1px;background:var(--border-soft);margin:5px 0;'; menu.appendChild(sep);
  mk(t('manageWs'), false, () => openSettings('ws'));
}
function setWorkspace(id) {
  if ((settings().activeWorkspaceId || null) === (id || null)) return;
  const from = effectiveAccent(), from2 = effectiveAccent2();
  const target = id ? workspaces().find((w) => w.id === id) : null;
  const apply = () => { settings().activeWorkspaceId = id; applyAppearance(); refreshBackdropRow(); renderSidebar(); ensureActive(); persist(false); };
  const to = (target && target.accent) || settings().accent, to2 = target && target.accent ? (target.accent2 || null) : (settings().accent2 || null);
  const fromBg = { ...backdropOf(activeWorkspace()), g2: gradEnd(from, from2) }, toBg = { ...backdropOf(target), g2: gradEnd(to, to2) };
  if (typeof window.aioWorkspaceSwitch === 'function') window.aioWorkspaceSwitch({ name: target ? target.name : t('allServices'), from, from2, to, to2, fromBg, toBg, apply });
  else apply();
}

// ---------- toolbar & zoom ----------
function activeWebview() { const id = settings().activeServiceId; return id ? webviews.get(id) : null; }
function zoomActive(delta) {
  const id = settings().activeServiceId; const svc = findService(id); const wv = webviews.get(id);
  if (!svc || !wv) return;
  const cur = effectiveZoom(svc);
  svc.zoom = Math.max(0.3, Math.min(3, +(cur + delta).toFixed(2)));
  applyZoom(wv, svc); persist(false); toast(Math.round(svc.zoom * 100) + '%');
}
function resetZoomActive() { const id = settings().activeServiceId; const svc = findService(id); const wv = webviews.get(id); if (!svc || !wv) return; delete svc.zoom; applyZoom(wv, svc); persist(false); toast(Math.round(effectiveZoom(svc) * 100) + '%'); }

// ---------- events ----------
function wireEvents() {
  // navigation bar: acts on the service you are looking at
  el('toolbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-nav]'); if (!b) return;
    const svc = findService(settings().activeServiceId), wv = activeWebview(); if (!svc || !wv) return;
    try {
      const a = b.dataset.nav;
      if (a === 'back') { if (wv.canGoBack()) wv.goBack(); }
      else if (a === 'forward') { if (wv.canGoForward()) wv.goForward(); }
      else if (a === 'reload') wv.reload();
      else if (a === 'home') wv.loadURL(svc.url).catch(() => {});
      else if (a === 'external') window.api.openExternal(wv.getURL() || svc.url);
    } catch (_) {}
  });
  // dialogs: announce as modal, keep Tab inside the one on top
  document.querySelectorAll('.modal > .modal-box').forEach((b, i) => {
    b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); b.tabIndex = -1;
    const h = b.querySelector('h2'); if (h) { if (!h.id) h.id = 'dlgTitle' + i; b.setAttribute('aria-labelledby', h.id); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return;
    const m = topModal(); if (!m) return;
    const f = focusables(m); if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (!m.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }, true);
  // segmented buttons: the active one is "pressed" for screen readers
  const segSync = () => document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-pressed', b.classList.contains('active') ? 'true' : 'false'));
  let segT = 0; const segSoon = () => { if (!segT) segT = requestAnimationFrame(() => { segT = 0; segSync(); }); };
  for (const id of ['settingsModal', 'editModal', 'wsEditModal']) new MutationObserver(segSoon).observe(el(id), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  segSoon();
  el('addBtn').addEventListener('click', openAddModal);
  el('welcomeAdd').addEventListener('click', openAddModal);
  el('settingsBtn').addEventListener('click', () => openSettings('look'));
  el('dndBtn').addEventListener('click', () => { settings().dnd = !settings().dnd; applyAppearance(); applyBehaviour(); for (const [id, wv] of webviews.entries()) applyMute(wv, findService(id) || {}); renderSidebar(); persist(false); });
  el('wsBtn').addEventListener('click', (e) => { e.stopPropagation(); renderWsMenu(); const r = el('wsBtn').getBoundingClientRect(); positionMenu(el('wsMenu'), r.right + 6, r.top); });

  el('presetSearch').addEventListener('input', (e) => renderPresetGrid(e.target.value));
  el('customAdd').addEventListener('click', () => { const url = el('customUrl').value.trim(); if (!url) { toast(t('fillUrl')); return; } addService({ name: el('customName').value.trim(), url }); hide('addModal'); });
  el('inputConfirm').addEventListener('click', () => { const entry = state.inputEntry; if (!entry) return; const url = buildUrl(entry, el('inputValue').value); if (!url) { toast(t('fillValue')); return; } addService({ name: entry.name, url, recipeId: entry.id }); hide('inputModal'); hide('addModal'); });
  el('inputValue').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('inputConfirm').click(); });
  el('customUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('customAdd').click(); });

  el('editSave').addEventListener('click', () => {
    const svc = findService(state.editTargetId); if (!svc) return;
    svc.name = el('editName').value.trim() || svc.name;
    let url = el('editUrl').value.trim(); if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    if (url && url !== svc.url) { delete state.favicons[svc.id]; svc.url = url; }   // another address: another icon
    const cust = el('editCustomer').value.trim(); if (cust) svc.customer = cust; else delete svc.customer;
    const zpct = parseInt(el('editZoom').value, 10);
    if (zpct && Math.abs(zpct / 100 - (settings().zoomLevel || 1)) > 0.001) svc.zoom = zpct / 100; else delete svc.zoom;
    const oldProxy = svc.proxy || '';
    const proxy = el('editProxy').value.trim(); if (proxy) svc.proxy = proxy; else delete svc.proxy;
    const wasDisabled = !!svc.disabled;
    svc.disabled = !el('editEnabled').checked;
    svc.notifications = el('editNotifications').checked;
    svc.muted = el('editMuted').checked;
    if (state.editIconChanged) { if (state.editIcon) svc.icon = state.editIcon; else delete svc.icon; }
    const oldJs = svc.js || '';
    svc.theme = state.editTheme || svc.theme || 'auto'; delete svc.darkMode;
    const ecss = el('editCss').value; if (ecss.trim()) svc.css = ecss; else delete svc.css;
    const ejs = el('editJs').value; if (ejs.trim()) svc.js = ejs; else delete svc.js;
    const edark = el('editDarkCss').value; if (edark.trim()) svc.darkCss = edark; else delete svc.darkCss;
    const needsReload = oldJs !== (svc.js || '');
    svc.keepAwake = el('editKeepAwake').checked;
    svc.pinned = el('editPin').checked;
    el('editWorkspaces').querySelectorAll('input[type=checkbox]').forEach((cb) => {
      const w = workspaces().find((x) => x.id === cb.dataset.wsId); if (!w) return; w.serviceIds = w.serviceIds || [];
      const has = w.serviceIds.includes(svc.id);
      if (cb.checked && !has) w.serviceIds.push(svc.id);
      if (!cb.checked && has) w.serviceIds = w.serviceIds.filter((id) => id !== svc.id);
    });
    if (svc.disabled) destroyWebview(svc.id);
    const wv = webviews.get(svc.id);
    if (wv) {
      applyZoom(wv, svc); applyMute(wv, svc);
      // proxy changed (or cleared): set it on the session, then reload so the page goes through it
      const px = Promise.resolve(window.api.setProxy('persist:svc-' + svc.id, svc.proxy || '')).catch(() => {});
      if (oldProxy !== (svc.proxy || '')) px.then(() => { try { wv.reload(); } catch (_) {} });
      else if (needsReload) wv.reload(); else injectService(wv, svc, false);
    }
    renderSidebar(); reconcileWebviews(); ensureActive(); persist(true); loadServiceIcons(); hide('editModal'); toast(t('saved'));
  });
  el('editDelete').addEventListener('click', () => { const id = state.editTargetId; hide('editModal'); if (id) deleteService(id); });

  // settings — appearance
  document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => switchTab(tab.dataset.tab)));
  el('themeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings().theme = b.dataset.theme; applyAppearance(); openSettingsRefreshSeg('themeSeg', 'theme'); persist(false); });
  el('langSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings().language = b.dataset.lang; applyLanguage(); openSettingsRefreshSeg('langSeg', 'lang'); renderSidebar(); rerenderPanels(); persist(false); });
  el('posSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings().sidebarPosition = b.dataset.pos; applyAppearance(); applyLanguage(); openSettingsRefreshSeg('posSeg', 'pos'); persist(false); });
  el('navSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings().navBar = b.dataset.navbar; updateToolbarVisibility(); openSettingsRefreshSeg('navSeg', 'navbar'); persist(false); });
  window.api.onUpdateState(renderUpdate);
  window.api.onFtAway(showAway);
  viewerInit();
  window.api.onClaudeChat(cpEvent);
  window.api.onClaudeActivity(claudeActivity);
  cccInit();
  el('claudeFab').addEventListener('click', () => cpToggle());
  el('cpClose').addEventListener('click', () => cpToggle(false));
  el('cpNew').addEventListener('click', () => { cpGeschToon(false); window.api.claudeReset(cpZichtbaar()); });
  el('cpPin').addEventListener('click', () => cpPinKlik());
  cpSes('vrij'); cpSessiesLaden();
  el('cpHist').addEventListener('click', () => cpGeschToon(el('cpGesch').classList.contains('hidden')));
  el('cpgTerug').addEventListener('click', () => cpGeschToon(false));
  el('cpgAlles').addEventListener('click', async () => {
    if (!confirm('Alle gesprekken met Claude wissen? Dit kan niet ongedaan worden gemaakt.')) return;
    await window.api.claudeWisAlles(); cpGeschLijst(); toast('Alle gesprekken gewist');
  });
  el('cpStop').addEventListener('click', () => window.api.claudeStop(cpZichtbaar()));
  el('cpForm').addEventListener('submit', (e) => { e.preventDefault(); cpSend(); });
  // copy one answer as text (the markdown Claude wrote), with a short confirmation on the button
  el('cpLog').parentNode.addEventListener('click', async (e) => {
    const b = e.target.closest('.cp-kopie'); if (!b) return;
    const m = b.closest('.cp-msg'); if (!m) return;
    const tekst = m._raw || m.innerText;
    try { await navigator.clipboard.writeText(tekst); } catch (_) { window.api.copyText && window.api.copyText(tekst); }
    b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 1200);
  });
  el('cpInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); cpSend(); } if (e.key === 'Escape') cpToggle(false); });
  el('cpInput').addEventListener('input', (e) => { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; });
  cpGripInit();
  refreshClaude();
  el('optClaude').addEventListener('change', async (e) => { await window.api.claudeSet({ aan: e.target.checked }); refreshClaude(); });
  el('claudeCopy').addEventListener('click', () => { try { navigator.clipboard.writeText(el('claudeCmd').textContent); toast('Gekopieerd'); } catch (_) {} });
  if (window.api.onPopupCreated) window.api.onPopupCreated(onPopupCreated);
  el('optGripp').addEventListener('change', async (e) => { await window.api.grippSet({ aan: e.target.checked }); refreshGripp(); });
  el('grippTest').addEventListener('click', async () => {
    const b = el('grippTest'), st = el('grippSt'), v = el('grippToken').value.trim();
    b.disabled = true; st.className = 'gripp-st'; st.textContent = 'Testen…';
    const r = await window.api.grippTest(v || null);
    b.disabled = false;
    if (r.ok) { el('grippToken').value = ''; refreshGripp(); toast(r.klanten != null ? `Gripp verbonden · ${r.klanten} klanten` : 'Gripp verbonden'); }
    else { st.className = 'gripp-st fout'; st.textContent = r.error; }
  });
  el('grippToken').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('grippTest').click(); });
  window.api.onFtOpen(() => { closeAllModals(); openFocusTrack(); });
  el('awLater').addEventListener('click', () => hide('awayModal'));
  document.querySelectorAll('#awayModal [data-aw]').forEach((b) => b.addEventListener('click', () => awayPick(b.dataset.aw)));
  el('awZoek').addEventListener('input', awayList);
  el('awZoek').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('awLijst').querySelector('button')?.click(); });
  el('updYes').addEventListener('click', () => { el('updActions').classList.add('hidden'); window.api.updateAnswer(true); });
  el('updNo').addEventListener('click', () => { hide('updateModal'); window.api.updateAnswer(false); });
  el('updClose').addEventListener('click', () => hide('updateModal'));
  el('bgSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const tg = backdropTarget();
    if (b.dataset.bg === 'inherit') { delete tg.backdrop; delete tg.backdropImage; } else tg.backdrop = b.dataset.bg;
    applyAppearance(); refreshBackdropRow(); persist(false);
    if (b.dataset.bg === 'image' && !tg.backdropImage) el('bgFile').click();
  });
  el('bgPick').addEventListener('click', () => el('bgFile').click());
  el('bgEdit').addEventListener('click', async () => { const tg = backdropTarget(); if (!tg.backdropImage) return; const url = await editBackdrop(tg.backdropImage); if (!url) return; tg.backdropImage = url; applyAppearance(); refreshBackdropRow(); persist(false); });
  el('bgFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    const tg = backdropTarget();
    const url = await editBackdrop(f); if (!url) return; tg.backdropImage = url; tg.backdrop = 'image';
    applyAppearance(); refreshBackdropRow(); persist(false);
  });
  el('bgRemove').addEventListener('click', () => { const tg = backdropTarget(); delete tg.backdropImage; tg.backdrop = 'subtle'; applyAppearance(); refreshBackdropRow(); persist(false); });
  el('sizeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings().iconSize = b.dataset.size; applyAppearance(); openSettingsRefreshSeg('sizeSeg', 'size'); persist(false); });
  el('accentPicker').addEventListener('input', (e) => setAccent(e.target.value));
  el('accent2On').addEventListener('change', (e) => { if (e.target.checked) settings().accent2 = el('accent2Picker').value; else delete settings().accent2; applyAppearance(); persist(false); });
  el('accent2Picker').addEventListener('input', (e) => { settings().accent2 = e.target.value; el('accent2On').checked = true; applyAppearance(); persist(false); });
  el('zoomIn').addEventListener('click', () => { settings().zoomLevel = Math.min(3, +((settings().zoomLevel || 1) + 0.1).toFixed(2)); setZoomVal(); applyGlobalZoom(); persist(false); });
  el('zoomOut').addEventListener('click', () => { settings().zoomLevel = Math.max(0.3, +((settings().zoomLevel || 1) - 0.1).toFixed(2)); setZoomVal(); applyGlobalZoom(); persist(false); });
  el('optNames').addEventListener('change', (e) => { settings().showServiceNames = e.target.checked; applyAppearance(); persist(false); });
  el('optBrand').addEventListener('change', (e) => { settings().showBrand = e.target.checked; applyAppearance(); persist(false); });
  el('editIconPick').addEventListener('click', () => el('editIconFile').click());
  el('editIconFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    setEditIconFile(f);
  });
  const iconDrop = document.querySelector('#editModal .icon-edit');
  let dragDepth = 0;                                      // dragenter/-leave also fire for the children
  const dragOff = () => { dragDepth = 0; iconDrop.classList.remove('drop'); };
  iconDrop.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; iconDrop.classList.add('drop'); });
  iconDrop.addEventListener('dragleave', () => { if (--dragDepth <= 0) dragOff(); });
  iconDrop.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  iconDrop.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); dragOff();
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) return setEditIconFile(f);
    const u = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).split('\n').find((x) => /^\s*https?:/i.test(x));   // a picture dragged from a page
    if (u) fetchEditIcon(u.trim()); else toast(t('iconErr_type'));
  });
  el('editIconFetch').addEventListener('click', () => fetchEditIcon(el('editIconUrl').value.trim() || el('editUrl').value.trim()));
  el('editIconUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el('editIconFetch').click(); } });
  el('editIconReset').addEventListener('click', () => { const svc = findService(state.editTargetId); if (!svc) return; state.editIcon = null; state.editIconChanged = true; renderEditIcon(svc, true); });
  el('editThemeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state.editTheme = b.dataset.svctheme; document.querySelectorAll('#editThemeSeg button').forEach((x) => x.classList.toggle('active', x === b)); });
  el('defThemeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings().defaultServiceTheme = b.dataset.defsvctheme; document.querySelectorAll('#defThemeSeg button').forEach((x) => x.classList.toggle('active', x === b)); refreshThemes(false); persist(false); });
  el('injectApply').addEventListener('click', () => {
    const s = settings(), jsChanged = (s.globalJs || '') !== el('globalJs').value;
    s.globalCss = el('globalCss').value; s.globalJs = el('globalJs').value;
    for (const id of webviews.keys()) refreshService(id, jsChanged);   // CSS right away; changed JS also runs once in pages that are already open
    persist(true); toast(t('injectApplied'));
  });
  el('cssApply').addEventListener('click', () => { settings().customCss = el('customCss').value; applyAppearance(); persist(true); toast(t('cssApplied')); });

  // settings — behaviour
  const chk = (id, key, after) => el(id).addEventListener('change', (e) => { settings()[key] = e.target.checked; if (after) after(); persist(false); });
  chk('optUnread', 'unreadBadges', () => renderSidebar());
  chk('optDnd', 'dnd', () => { applyAppearance(); applyBehaviour(); for (const [id, wv] of webviews.entries()) applyMute(wv, findService(id) || {}); renderSidebar(); });
  chk('optShowDisabled', 'showDisabled', () => { renderSidebar(); ensureActive(); });
  chk('optHibernate', 'hibernate', () => startMaintenance());
  chk('optReloadResume', 'reloadOnResume');
  chk('optSpell', 'spellcheck', () => applyBehaviour());
  chk('optTray', 'showTray', () => applyBehaviour());
  chk('optCloseTray', 'closeToTray', () => applyBehaviour());
  chk('optMinTray', 'minimizeToTray', () => applyBehaviour());
  chk('optAutostart', 'autostart', () => applyBehaviour());
  chk('optStartMin', 'startMinimized', () => applyBehaviour());
  el('hibernateMin').addEventListener('change', (e) => { settings().hibernateMinutes = Math.max(1, Math.min(240, parseInt(e.target.value, 10) || 10)); e.target.value = settings().hibernateMinutes; startMaintenance(); persist(false); });
  el('reloadHours').addEventListener('change', (e) => { settings().reloadAfterHours = Math.max(0, Math.min(168, parseInt(e.target.value, 10) || 0)); e.target.value = settings().reloadAfterHours; startMaintenance(); persist(false); });
  el('spellLangs').addEventListener('change', (e) => { settings().spellLangs = e.target.value.trim(); applyBehaviour(); persist(false); });

  // focustrack
  el('ftBtn').addEventListener('click', () => (ft.open ? closeFocusTrack(true) : openFocusTrack()));
  el('ftRetry').addEventListener('click', () => openFocusTrack(true));
  chk('optFt', 'focustrackEnabled', () => applyBehaviour());
  el('optStartLaatst').addEventListener('change', (e) => { const s = settings(); s.startMode = e.target.checked ? 'laatst' : 'dienst'; if (!e.target.checked && !s.startDienst) s.startDienst = s.activeServiceId || ''; startOptiesToon(); persist(false); });
  el('optStartDienst').addEventListener('change', (e) => { settings().startDienst = e.target.value; persist(false); });

  // workspaces
  el('wsAdd').addEventListener('click', () => { const name = el('wsNewName').value.trim(); if (!name) { toast(t('giveName')); return; } const id = uuid(); workspaces().push({ id, name, serviceIds: [] }); el('wsNewName').value = ''; renderWorkspacesPanel(); persist(true); openWsEditor(id); });
  el('wsNewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('wsAdd').click(); });

  // file
  el('updateBtn').addEventListener('click', async () => {
    const b = el('updateBtn'); b.disabled = true; b.textContent = t('checking');
    try {
      const r = (await window.api.checkUpdate()) || {};
      if (r.offline) toast(t('updNeedAccount')); else if (r.error) toast(t('updateFail') + ': ' + r.error); else if (r.latest) toast(t('upToDate') + ' (v' + state.version + ')');
    } catch (_) { toast(t('updateFail')); }
    b.disabled = false; b.textContent = t('checkUpdates');
  });
  el('importBtn').addEventListener('click', async () => { const res = await window.api.importBackup(); if (!res) return; if (res.error) { toast(t('readError') + res.error); return; } importData(res.data); });
  el('exportBtn').addEventListener('click', async () => {
    // one file with everything: settings, services (colours, CSS/JS, dark/light), workspaces and all of FocusTrack
    let ft = null; try { ft = await window.api.ftBackup(); } catch (_) { /* FocusTrack off */ }
    const all = { format: 'aio-backup', version: 1, created: new Date().toISOString(), config: state.config, focustrack: ft };
    const ok = await window.api.exportBackup(JSON.stringify(all));
    if (ok) toast(t('backupExported'));
  });

  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => hide(b.dataset.close)));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m && !m.dataset.sticky) hide(m.id); }));

  el('ctxMenu').addEventListener('click', (e) => {
    const action = e.target.dataset.ctx; const id = state.ctxTargetId; closeMenus();
    if (!action || !id) return;
    const wv = webviews.get(id); const svc = findService(id); if (!svc) return;
    if (action === 'reload' && wv) wv.reload();
    else if (action === 'edit') openEditModal(id);
    else if (action.startsWith('theme-')) { svc.theme = action.slice(6); persist(true); refreshService(id, false); toast(t('svcThemeShort') + ': ' + t({ auto: 'auto', light: 'light', dark: 'dark' }[svc.theme])); }
    else if (action === 'home' && wv) wv.loadURL(svc.url);
    else if (action === 'pin') { svc.pinned = !svc.pinned; renderSidebar(); persist(true); }
    else if (action === 'toggle') { svc.disabled = !svc.disabled; if (svc.disabled) destroyWebview(id); renderSidebar(); ensureActive(); persist(true); }
    else if (action === 'delete') deleteService(id);
  });

  const services = el('services');
  services.addEventListener('dragover', (e) => {
    const dragging = services.querySelector('.svc.dragging'); if (!dragging) return; e.preventDefault();
    const horizontal = settings().sidebarPosition === 'top' || settings().sidebarPosition === 'bottom';
    const after = dragAfterElement(services, horizontal, e.clientX, e.clientY);
    if (after == null) services.appendChild(dragging); else if (after !== dragging) services.insertBefore(dragging, after);
  });

  window.addEventListener('click', () => closeMenus());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenus();
      if (!el('palette').classList.contains('hidden')) { closePalette(); return; }
      const m = topModal(); if (m && !m.dataset.sticky) hide(m.id);   // only the dialog on top; sticky ones stay
      return;
    }
    if (e.ctrlKey && !e.altKey) {
      if (e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
      if (e.key >= '1' && e.key <= '9') { const list = visibleServices().filter((s) => !s.disabled); const svc = list[parseInt(e.key, 10) - 1]; if (svc) { e.preventDefault(); activate(svc.id); } }
      else if (e.key === 'Tab') { const list = visibleServices().filter((s) => !s.disabled); if (list.length) { e.preventDefault(); const cur = list.findIndex((s) => s.id === settings().activeServiceId); activate(list[(cur + (e.shiftKey ? -1 : 1) + list.length) % list.length].id); } }
      else if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomActive(0.1); }
      else if (e.key === '-') { e.preventDefault(); zoomActive(-0.1); }
      else if (e.key === '0') { e.preventDefault(); resetZoomActive(); }
    }
  });

  window.api.onResume(() => { if (settings().reloadOnResume) for (const wv of webviews.values()) { try { wv.reload(); } catch (_) {} } });
}
function openSettingsRefreshSeg(id, attr) { document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('active', b.dataset[attr] === settings()[({ themeSeg: 'theme', langSeg: 'language', posSeg: 'sidebarPosition', navSeg: 'navBar', sizeSeg: 'iconSize' })[id]])); }
function applyGlobalZoom() { for (const [id, wv] of webviews.entries()) { const svc = findService(id); if (svc && !svc.zoom) applyZoom(wv, svc); } }

// ---------- FocusTrack: embedded panel + activity reporting ----------
function ftOn() { return settings().focustrackEnabled !== false; }
// Whole FocusTrack integration is optional: icon, embedded panel, activity sharing and the customer field.
function applyFocusTrack() {
  const on = ftOn();
  el('ftBtn').classList.toggle('hidden', !on);
  el('ftOptions').classList.toggle('hidden', !on);
  refreshClaude();
  el('grippRow').classList.toggle('hidden', !on);
  refreshGripp();
  el('editCustomerWrap').classList.toggle('hidden', !on);
  if (!on) {
    if (ft.open) closeFocusTrack(true);
    if (ft.wv) { ft.wv.remove(); ft.wv = null; ft.ready = false; }
  }
}
async function refreshFtStatus() {
  const box = el('ftStatus'); if (!box) return;
  const st = ftOn() ? await window.api.ftStatus().catch(() => null) : null;
  box.textContent = st && st.running ? t('ftRunning') : t('ftStopped');
}
function ftUrl() { return `focustrack://app/index.html?theme=${settings().theme === 'light' ? 'light' : 'dark'}`; }
function ftShowMessage(msg, retry) {
  el('ftOfflineMsg').textContent = msg; el('ftRetry').classList.toggle('hidden', !retry); el('ftOffline').classList.remove('hidden');
}
function openFocusTrack(force) {
  setTimeout(updateLoader, 0);
  ft.open = true;
  cpWissel();
  el('welcome').classList.add('hidden');
  for (const w of webviews.values()) w.classList.remove('active');
  el('ftBtn').classList.add('active'); el('toolbar').classList.add('hidden');
  if (!ft.wv) {
    ft.wv = document.createElement('webview');
    ft.wv.className = 'ft'; ft.wv.setAttribute('partition', 'persist:focustrack');
    ft.wv.setAttribute('preload', new URL('../tt/preload.js', location.href).href);
    ft.wv.addEventListener('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3) { ft.ready = false; ftShowMessage(t('trackDown'), true); } });
    el('views').appendChild(ft.wv);
  }
  ft.wv.classList.add('active');
  const theme = settings().theme;
  if (!ft.ready || force || ft.loadedTheme !== theme) {
    ft.ready = true; ft.loadedTheme = theme; el('ftOffline').classList.add('hidden');
    // a webview that already runs gets loadURL; setting src as well would abort that load (ERR_ABORTED)
    let geladen = false; try { geladen = !!ft.wv.getWebContentsId(); } catch (_) {}
    if (geladen) ft.wv.loadURL(ftUrl()).catch(() => {}); else ft.wv.setAttribute('src', ftUrl());
  } else { el('ftOffline').classList.add('hidden'); try { ft.wv.executeJavaScript("document.dispatchEvent(new Event('tt:ververs'))").catch(() => {}); } catch (_) {} }
  trackSoon();
}
// Claude (or anything else) opens FocusTrack at a view and date: '#/week/2026-11-09'
function ftGa(view, date) {
  closeAllModals();
  const hash = `#/${view || 'vandaag'}/${date || ''}`;
  const zet = () => { try { ft.wv.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {}); } catch (_) {} };
  const nieuw = !ft.wv || !ft.ready;
  openFocusTrack();
  if (nieuw) ft.wv.addEventListener('dom-ready', zet, { once: true }); else zet();
}
function startOptiesToon() {
  const s = settings(), laatst = s.startMode !== 'dienst';
  el('optStartLaatst').checked = laatst;
  el('startDienstRow').classList.toggle('hidden', laatst);
  const sel = el('optStartDienst'); sel.textContent = '';
  for (const svc of servicesSorted().filter((x) => !x.disabled)) sel.append(mk('option', { value: svc.id, textContent: svc.name, selected: svc.id === s.startDienst }));
}
// Claude's memory: notes in the configuration, so they sync with the account / config folder to every pc
function geheugenMuteer(op, x) {
  const s = settings();
  const lijst = Array.isArray(s.claudeGeheugen) ? s.claudeGeheugen.slice() : [];
  if (op === 'add') {
    if (lijst.some((n) => n.tekst.toLowerCase() === String(x).toLowerCase())) return { ok: true, dubbel: true, aantal: lijst.length };
    const n = { id: Math.random().toString(36).slice(2, 8), tekst: String(x), at: Date.now() };
    lijst.push(n); s.claudeGeheugen = lijst; persist(true); geheugenToon();
    return { ok: true, opgeslagen: n, aantal: lijst.length };
  }
  if (op === 'remove') {
    const na = lijst.filter((n) => n.id !== String(x));
    if (na.length === lijst.length) return { ok: false, error: 'Niet gevonden' };
    s.claudeGeheugen = na; persist(true); geheugenToon();
    return { ok: true, aantal: na.length };
  }
  return { ok: false };
}
function geheugenToon() {
  const box = el('claudeMem'); if (!box) return;
  const lijst = settings().claudeGeheugen || [];
  el('claudeMemN').textContent = lijst.length ? `${lijst.length}` : '';
  box.textContent = '';
  if (!lijst.length) { box.append(mk('div', { className: 'claude-mem-leeg', textContent: 'Nog niets. Zeg bijvoorbeeld: "onthoud dat ik uren voor Fabrikam onder Contoso schrijf".' })); return; }
  for (const n of lijst) {
    const x = mk('button', { type: 'button', className: 'cp-ic claude-mem-x', title: 'Vergeten', ariaLabel: 'Vergeten' }); x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    x.onclick = () => geheugenMuteer('remove', n.id);
    box.append(mk('div', { className: 'claude-mem-item' }, mk('span', { textContent: n.tekst }), x));
  }
}
function closeFocusTrack(restore) {
  setTimeout(updateLoader, 0);
  if (!ft.open) return;
  ft.open = false;
  queueMicrotask(() => cpWissel());   // after activate() has set the new service
  el('ftBtn').classList.remove('active'); el('ftOffline').classList.add('hidden');
  if (ft.wv) ft.wv.classList.remove('active');
  if (restore) ensureActive();
}

// What is the user looking at right now? Reported to FocusTrack so time is attributed per service.
function currentActivity() {
  if (document.querySelector('.modal:not(.hidden)')) return { service: 'AIO Dashboard', title: lang() === 'en' ? 'Settings' : 'Instellingen', customer: 'Intern' };
  if (ft.open) return { service: 'FocusTrack', title: '', host: '127.0.0.1', customer: 'Intern' };
  const svc = findService(settings().activeServiceId);
  if (!svc || svc.disabled) return null;
  let host = ''; try { host = new URL(svc.url).hostname; } catch (_) {}
  const wv = webviews.get(svc.id); try { if (wv && wv.getURL) host = new URL(wv.getURL()).hostname || host; } catch (_) {}
  return { service: svc.name, title: pageTitles[svc.id] || '', host, customer: svc.customer || '' };
}
let trackTimer = null;
function trackNow() {
  if (!ftOn()) return;
  if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
  const a = currentActivity(); if (a) window.api.trackReport(a).catch(() => {});
}
function trackSoon() { clearTimeout(trackSoon._t); trackSoon._t = setTimeout(trackNow, 400); }
function startTracking() { clearInterval(trackTimer); trackTimer = setInterval(trackNow, 5000); window.addEventListener('focus', trackSoon); }

// Resolve real icons (apple-touch-icon / manifest) for services without a bundled one.
let iconQueue = Promise.resolve();
function loadServiceIcons() {
  for (const { id } of state.config.services) {
    iconQueue = iconQueue.then(async () => {
      const svc = findService(id);
      if (!svc || svc.icon || state.favicons[id] || !svc.url) return;
      const url = svc.url;
      try {
        // what the page itself showed last time; a service with a bundled icon waits for its page instead of guessing from the login page
        const data = await window.api.liveIcon(id, url) || (bundledIcon(svc.recipeId) ? null : await window.api.getIcon(url));
        const now = findService(id);
        if (data && now && now.url === url && !state.favicons[id]) { state.favicons[id] = data; updateSidebarIcon(id); }
      } catch (_) {}
    });
  }
}

// ---------- live reload ----------
const injSig = (svc) => (svc ? JSON.stringify([svc.css, svc.darkCss, svc.theme, svc.darkMode, svc.darkEngine]) : '');
function applyConfig(cfg) {
  // what the open webviews run with now, so a reload (e.g. from another pc) can re-apply only what changed
  const g0 = settings() || {}, gCss0 = JSON.stringify([g0.globalCss, g0.defaultServiceTheme]), gJs0 = g0.globalJs || '';
  const before = {}; for (const id of webviews.keys()) { const s = findService(id); if (s) before[id] = { sig: injSig(s), js: s.js || '', proxy: s.proxy || '' }; }
  const shown = state.opgestart ? g0.activeServiceId : null;
  state.config = cfg || state.config;
  ensureDefaults();
  if (shown && findService(shown)) settings().activeServiceId = shown;   // a reload never switches the service you look at
  const seeded = seedPresets();
  applyLanguage();
  applyAppearance();
  applyBehaviour();
  renderSidebar();
  reconcileWebviews();
  if (!state.opgestart) {
    // start-up choice: continue where you left off (default) or always open one service
    state.opgestart = true;
    const s = settings();
    if (s.startMode === 'dienst' && s.startDienst && findService(s.startDienst)) s.activeServiceId = s.startDienst;
    ensureActive();
  } else if (!ft.open) {
    const id = settings().activeServiceId;
    if (!visibleServices().some((s) => s.id === id && !s.disabled)) ensureActive();
    else if (!webviews.has(id) || !webviews.get(id).classList.contains('active')) activate(id);
  }
  const g1 = settings(), gJsChanged = gJs0 !== (g1.globalJs || ''), gCssChanged = gCss0 !== JSON.stringify([g1.globalCss, g1.defaultServiceTheme]);
  for (const [id, wv] of webviews.entries()) {
    const svc = findService(id), b = before[id]; if (!svc || !b) continue;
    applyZoom(wv, svc); applyMute(wv, svc);
    if (b.proxy !== (svc.proxy || '')) { Promise.resolve(window.api.setProxy('persist:svc-' + id, svc.proxy || '')).catch(() => {}).then(() => { try { wv.reload(); } catch (_) {} }); continue; }
    const js = gJsChanged || b.js !== (svc.js || '');
    if (js || gCssChanged || b.sig !== injSig(svc)) refreshService(id, js);
  }
  if (!el('wsEditModal').classList.contains('hidden')) { if (workspaces().some((w) => w.id === state.wsEditId)) openWsEditor(state.wsEditId, true); else hide('wsEditModal'); }
  loadServiceIcons();
  if (seeded) persist(true);          // templates were copied into the services' own CSS/JS fields
}

// ---------- boot ----------
async function boot() {
  wireEvents();
  wirePalette();
  state.catalog = (await window.api.getCatalog()) || [];
  try { state.darkReaderCode = await window.api.getDarkReader(); } catch (_) {}
  try { state.presets = (await window.api.getPresets()) || []; } catch (_) { state.presets = []; }
  try { state.version = (await window.api.getVersion()) || '0'; el('appVersion').textContent = 'v' + state.version; } catch (_) {}
  applyConfig(await window.api.getConfig());
  if (!(await firstRun())) checkHealth(1900);
  window.api.onConfigChanged((data) => { applyConfig(data); toast(t('reloaded')); });
  window.api.onConfigError(() => checkHealth());
  renderAccount();
  window.api.onCloudStatus((s) => {
    if (!cloudState || s.active !== cloudState.active) { storageView = null; renderAccount(); return; }
    cloudState = s;
    const last = el('acLast');
    if (last) last.textContent = lastLine(s);
  });
  window.api.onProtocolRemember((scheme, decision) => { const r = settings().protocolRules || (settings().protocolRules = {}); r[scheme] = decision; persist(true); });
  startTracking();
}
boot();

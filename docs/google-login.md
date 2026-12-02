# Inloggen met Google in AIO Dashboard

Google weigert inloggen vanuit ingesloten browsers ("Deze browser of app is mogelijk niet veilig"). Het kijkt daarbij naar de user agent, naar de client hints (`Sec-CH-UA`) en naar hoe de pagina zich gedraagt.

## Aanpak (src/main.js, src/webview-preload.js)

1. **Geen Electron-kenmerk meer.** `app.userAgentFallback` en elke sessie krijgen een gewone Chrome-user-agent met de echte Chromium-versie, zonder "Electron" en zonder "aio-dashboard". Dat geldt ook voor pop-upvensters, die geen eigen useragent-attribuut hebben.
2. **Google-inlogpagina als Firefox.** Voor `accounts.google.com` gelden twee dingen:
   - Verzoeken krijgen een Firefox-user-agent en de `sec-ch-ua*`-headers worden verwijderd.
   - De webContents zet bij navigatie naar die pagina ook `navigator.userAgent` op Firefox. Bij het verlaten van de pagina gaat dat terug naar Chrome.
   Firefox stuurt geen client hints, dus header en JavaScript zijn met elkaar in overeenstemming. Dit geldt voor diensten en voor inlogpop-ups.
3. **Geen paginaaanpassing op Google-inlogpagina's.** De meldingenteller van AIO vervangt `Notification` in de pagina. Op `accounts.google.com` en `accounts.youtube.com` gebeurt dat niet.

## Gemeten

Testopzet: geautomatiseerd invullen van een e-mailadres en op "Volgende" klikken.

| Variant | Resultaat |
| --- | --- |
| Oude app (Chrome/126 in de user agent plus Electron-sessie) | 4 van 4 keer geweigerd |
| Met deze aanpak | ongeveer de helft komt door naar de volgende stap (captcha of wachtwoord) |
| Echte Chrome-identiteit, Google Chrome toegevoegd aan de client hints | 3 van 3 keer geweigerd |

Google beslist op risicoscore, en geautomatiseerd typen en veel pogingen vanaf één IP-adres verhogen die. Een gebruiker die zelf typt, komt daardoor vaker door dan de test.

## Als Google toch blijft weigeren

Er is geen methode die Google's controle gegarandeerd passeert. Een veilige uitweg is:

1. Log in één keer in een gewone browser.
2. Zet in die Google-account een app-wachtwoord aan, of gebruik de "Inloggen met"-pop-up van de dienst zelf. Die gaat via dezelfde aanpak.

# AIO Dashboard

All your web services (chat, mail, tickets, AI) as tabs in one desktop app, with a local configuration file, per-service
colours/CSS/dark mode, workspaces and built-in time tracking (FocusTrack). The interface is available in Dutch and English
(some parts are Dutch only).

The repository has two parts that work independently:

| Part | Folder | What it does |
| --- | --- | --- |
| Desktop app | `src/` | Electron app for Windows and macOS. Works fully on its own, without any server. |
| Online version (AIO Cloud, optional) | `server/` | Your own website: login, two-step verification, synchronised configuration, FocusTrack in the browser, installer downloads. |

## Desktop app

Requires Node 24.

```
npm ci
npm start            # run
npm test             # app and server tests
npm run dist         # Windows installer (run on Windows)
npm run dist:mac     # macOS package
```

The `build` workflow (GitHub Actions) makes the Windows installer and an Intune package. Run it by hand or push a `v*` tag.

Service icons follow the favicon of the site. An icon you choose yourself (file, URL or drag and drop in the edit dialog)
stays until you reset it.

## Online version (AIO Cloud)

Needs Docker and a reverse proxy with HTTPS (the session cookie is `Secure`).

```
cd server
docker compose up -d --build
docker compose logs aio-cloud     # shows the one-time setup code
```

The server listens on `127.0.0.1:15990`. Point your reverse proxy (Caddy, nginx, Traefik) at it, open the site, and create
the first account with the setup code; that account becomes the administrator.

Without Docker: `PORT=15990 DATA_DIR=./data node server/src/server.js` (Node 24, no dependencies to install).

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `8080` | port inside the container |
| `DATA_DIR` | `/data` in Docker, `server/data` otherwise | database, setup code and `downloads/` |
| `TZ` | `Europe/Amsterdam` | time zone for days and clock times |
| `AIO_SETUP_CODE` | random | fixed setup code for the first account |

Put installers in `downloads/` inside the data folder to offer them on the site and to the app.

The `server image` workflow builds the image, checks that it starts and publishes it as `ghcr.io/<owner>/<repository>`.
It only runs by hand or on a `v*` tag. To use that image, replace the `build:` block in `server/docker-compose.yml` with
`image: ghcr.io/<owner>/<repository>:latest`.

Connect the app: create an API key on the site (account menu, API keys) and enter your server address and the key in the app.

## License

MIT, see [LICENSE](LICENSE). Inter and Space Grotesk are licensed under the SIL Open Font License. Dark Reader is MIT.
Names and logos of services in `src/assets/service-icons` belong to their owners.

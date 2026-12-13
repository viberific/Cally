# Cally

A touch-first family wall calendar in the style of the digital wall calendars sold on Amazon
(Skylight, Hearth and similar), self-hosted on your **Umbrel**. Put a Raspberry Pi with a
touchscreen on the wall, and every phone, tablet and laptop in the house sees the same calendar.

```
 ┌──────────────┐        home network         ┌──────────────────────┐
 │   Umbrel     │◄────────────────────────────│ Raspberry Pi + screen │  Chromium kiosk
 │  Cally app   │◄──────────┐                 └──────────────────────┘
 │ (data lives  │           │   phones / laptops: http://umbrel.local:3838
 │   here)      │◄──────────┘
 └──────────────┘
```

Changes show up on every screen within a second (Server-Sent Events). If a screen briefly loses
the server it keeps working from its own copy, shows a red "Can't reach server" badge, and sends
its changes when the server is back.

## Features

- **Big clock and date**, readable from across the room
- **Color-coded family members**: tap a person to show only their events
- **Calendar views**: Day (timeline with a "now" line), Week, Month, Schedule; swipe to page
- **Events**: all-day, timed, multi-day, repeating (daily, weekdays, weekly, every 2 weeks, monthly,
  yearly), with "delete this day only" for repeating events
- **Chore charts** with progress rings, star rewards and weekly star totals
- **Meal planner** (breakfast / lunch / dinner / snack); tonight's dinner also shows on the week view
- **Shared lists**: groceries, to-dos, packing…
- **Photo frame**: after a period of inactivity the screen becomes a slideshow of your photos with the
  time and the next event; dims at night; tap to wake. Photos are stored on the Umbrel.
- Per-screen preferences (which view, who's filtered, photo-frame timeout) stay on each device
- Light and dark themes, JSON backup export/import

---

## 1. Install on Umbrel

Cally is packaged as an Umbrel **Community App Store** (this repository).

1. In umbrelOS open **App Store → ⋯ (top right) → Community App Stores**.
2. Paste `https://github.com/viberific/cally` and click **Add**.
3. Open the **Viberific** store and install **Cally**.
4. Open it at **http://umbrel.local:3838** (or `http://<umbrel-ip>:3838`).

On first launch Cally loads a demo family; rename or replace them in **Settings → Family**.

Data is stored in `~/umbrel/app-data/viberific-cally/data/` on the Umbrel (`state.json` plus a
`photos/` folder), so it's included in anything that backs up your Umbrel's app data.

> **No login:** Cally is set to skip the Umbrel login (`PROXY_AUTH_ADD: "false"`) so the wall display
> can open it unattended. Anyone on your home network can view and edit the calendar. Don't expose
> port 3838 to the internet.

### The Docker image

The Umbrel app runs `ghcr.io/viberific/cally:latest`, which GitHub Actions builds for both
`amd64` (Umbrel Home, x86 PCs) and `arm64` (Umbrel on a Raspberry Pi) on every push
(`.github/workflows/docker.yml`).

The package is public, so Umbrel pulls it without credentials. If an install ever fails with
"pull access denied", check GitHub → **Packages → cally → Package settings → visibility**.

**Shipping an update:** push your changes, wait for the Actions build to finish, then bump
`version:` in `viberific-cally/umbrel-app.yml` (e.g. `"1.0.1"`) and push that too. Umbrel will offer
the update in the App Store, which pulls the new image and keeps your data.
(Don't uninstall/reinstall to update: uninstalling an Umbrel app deletes its data.)

## 2. Set up the Raspberry Pi wall display

Use Raspberry Pi OS **with desktop** (Bookworm or newer). On the Pi, as your normal user:

```sh
curl -fsSL https://raw.githubusercontent.com/viberific/Cally/HEAD/pi/setup-kiosk.sh \
  | bash -s -- http://umbrel.local:3838
sudo reboot
```

(Or copy `pi/setup-kiosk.sh` to the Pi and run `bash setup-kiosk.sh http://umbrel.local:3838`.)

The script installs Chromium, turns on desktop autologin, disables screen blanking, and starts
Cally full-screen at every boot, waiting for the Umbrel to come up first. Re-run it to change the URL.

Tips:
- If `umbrel.local` doesn't resolve from the Pi, use the Umbrel's IP address and give it a
  DHCP reservation in your router.
- In Cally's **Settings → Photo frame after idle** pick how long before the slideshow starts on that screen.
- To exit kiosk mode: plug in a keyboard and press Alt+F4, or SSH in and run `pkill -f cally-kiosk-profile`.

---

## Development

No dependencies, no build step. Needs Node 18+.

```sh
npm start                 # http://localhost:3000, data in ./data
PORT=8080 DATA_DIR=/tmp/cally npm start
```

Or with Docker:

```sh
docker build -t cally .
docker run -p 3838:3000 -v "$PWD/data:/data" cally
```

### Layout

```
server/server.js            HTTP server: static files + JSON API + live updates
public/                     the web app (index.html, styles.css, js/)
  js/store.js               data model, recurrence rules, local cache, server sync
  js/photos.js              photo upload/list (server)
  js/app.js                 views, editors, photo frame, idle timer
Dockerfile                  container image
viberific-cally/            Umbrel app (umbrel-app.yml, docker-compose.yml)
umbrel-app-store.yml        makes this repo an Umbrel Community App Store
pi/setup-kiosk.sh           Raspberry Pi kiosk installer
```

### API

| Method | Path | |
|---|---|---|
| GET | `/api/state` | `{ version, data, updatedAt }` |
| PUT | `/api/state` | body `{ data, clientId }`, replaces the shared state (last write wins) |
| GET | `/api/events` | Server-Sent Events: `state`, `photos` |
| GET/POST/DELETE | `/api/photos` | list / upload a JPEG / delete all |
| GET/DELETE | `/api/photos/:id` | fetch / delete one photo |
| GET | `/api/health` | health check |

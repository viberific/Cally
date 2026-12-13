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
- **Recipe box**: import recipes from most recipe websites (or paste the text), add photos, tags and
  favorites, scale servings up or down, put a recipe on the meal plan, and send its ingredients
  (or the whole week's) to the grocery list. **Cook mode** shows one big step at a time, with tap-to-start timers.
- **Shared lists**: groceries, to-dos, packing…
- **Photo frame**: after a period of inactivity the screen becomes a slideshow of your photos with the
  time and the next event; dims at night; tap to wake. Photos are stored on the Umbrel.
- Per-screen preferences (which view, who's filtered, photo-frame timeout) stay on each device
- **First-run setup**: add your family and preferences. Sample data is optional ("Explore with sample data").
- **Updates itself from GitHub**; every screen reloads on its own to pick up the new version
- Light and dark themes, JSON backup export/import

---

## 1. Install on Umbrel

Cally is packaged as an Umbrel **Community App Store** (this repository).

1. In umbrelOS open **App Store → ⋯ (top right) → Community App Stores**.
2. Paste `https://github.com/viberific/cally` and click **Add**.
3. Open the **Viberific** store and install **Cally**.
4. Open it at **http://umbrel.local:3838** (or `http://<umbrel-ip>:3838`).

On first launch Cally walks you through adding your family. (If you installed an earlier version, which
created a sample family automatically, you'll see a banner offering to clear it and set up your own.)

Data is stored in `~/umbrel/app-data/viberific-cally/data/` on the Umbrel (`state.json` plus a
`photos/` folder), so it's included in anything that backs up your Umbrel's app data.

> **No login:** Cally is set to skip the Umbrel login (`PROXY_AUTH_ADD: "false"`) so the wall display
> can open it unattended. Anyone on your home network can view and edit the calendar. Don't expose
> port 3838 to the internet.

### Updates

**Cally updates itself.** Inside the container, a small supervisor (`server/supervisor.js`) checks
the repository on GitHub every 5 minutes. When there's a new commit on the default branch it:

1. downloads that commit's code into the app's data folder,
2. checks it (required files present, no JavaScript syntax errors),
3. restarts the server on the new code, and every screen, the wall display included, reloads by itself
   (screens wait until nobody is in the middle of editing something).

If the new version crashes on startup, Cally goes back to the version built into the image and skips
that commit; **Settings → Updates** shows what happened. Settings also has a switch to pause automatic
updates and a "Check for updates now" button.

So: **push to GitHub → within ~5 minutes the wall display is running it.**

What this doesn't cover: changes to `Dockerfile` or `server/supervisor.js` need a new Docker image.
GitHub Actions builds one on every push (`ghcr.io/viberific/cally`, amd64 + arm64). To roll it out, bump
`version:` in `viberific-cally/umbrel-app.yml` and push; Umbrel then offers the update in its App Store.
(Don't uninstall/reinstall to update: uninstalling an Umbrel app deletes its data.)

Settings for the updater (in `viberific-cally/docker-compose.yml`): `AUTO_UPDATE` (`"false"` turns it
off), `UPDATE_REPO` (default `viberific/Cally`), `UPDATE_BRANCH` (default: the repo's default branch),
`UPDATE_INTERVAL_SECONDS` (default 300).

> Anyone who can push to the repository can change the code running on your Umbrel. That's the point,
> but keep push access to people you trust.

### Recipe import

Paste a link and Cally reads the recipe data that most recipe sites publish for search engines
(schema.org). The request comes from your Umbrel and identifies itself as Cally. Some big recipe sites
block automated requests; for those, copy the recipe from your browser and use **Paste recipe text**:
Cally sorts it into ingredients and steps, and you review before saving.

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
npm run start:supervised  # same, plus the GitHub auto-updater
PORT=8080 DATA_DIR=/tmp/cally npm start
```

Or with Docker:

```sh
docker build -t cally .
docker run -p 3838:3000 -v "$PWD/data:/data" cally
```

### Layout

```
server/supervisor.js        runs the server, auto-updates from GitHub, rolls back bad versions
server/server.js            HTTP server: static files + JSON API + live updates
server/recipe-import.js     reads schema.org recipe data from web pages
public/                     the web app (index.html, styles.css, js/)
  js/store.js               data model, recurrence rules, local cache, server sync
  js/photos.js              photo upload/list (server)
  js/recipes.js             recipe box, import/paste, scaling, cook mode
  js/app.js                 views, editors, photo frame, idle timer
Dockerfile                  container image
viberific-cally/            Umbrel app (umbrel-app.yml, docker-compose.yml, icon, gallery)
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
| POST | `/api/images` | upload a recipe image (JPEG/PNG/WebP/GIF/AVIF) → `{ id }` |
| GET/DELETE | `/api/images/:id` | fetch / delete a recipe image |
| POST | `/api/recipes/import` | body `{ url }` → parsed recipe (+ `imageId`) |
| GET | `/api/version` | running version and updater status |
| POST | `/api/update/check` | ask the updater to check GitHub now |
| GET | `/api/health` | health check |

# Cally

A touch-first family wall calendar, in the style of the digital wall calendars sold on Amazon
(Skylight, Hearth and similar). Put it on a wall-mounted tablet or an old monitor and the whole family
can see the schedule at a glance.

## Features

- **Big clock and date** across the top, readable from across the room
- **Color-coded family members**: tap a person to filter the calendar to just their events
- **Four calendar views**: Day (timeline with a "now" line), Week (columns of event cards), Month, and Schedule (agenda)
- **Events**: all-day, timed, multi-day, repeating (daily, weekdays, weekly, every 2 weeks, monthly, yearly),
  with "delete this day only" for repeating events
- **Chore charts**: per-person columns with progress rings, star rewards, weekly star totals, and chores
  that repeat on chosen days of the week
- **Meal planner**: breakfast / lunch / dinner / snack for each day; tonight's dinner also shows on the week view
- **Lists**: groceries, to-dos, packing… with check-off and "clear completed"
- **Photo frame mode**: after a period of inactivity (or tap the picture icon) it turns into a slideshow of your
  photos with the time and the next upcoming event; dims at night; tap to wake
- Swipe left/right to move between weeks/months, large tap targets everywhere, light and dark themes
- Works offline; everything is stored on the device (export/import a JSON backup in Settings)

## Running it

It's a static site with no build step and no dependencies.

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Or host the folder on any static host (GitHub Pages, Netlify, etc.).

### Wall-display tips

- On a tablet, open it in the browser and use **Add to Home Screen**. It launches full-screen and landscape.
- Turn off the device's auto-lock / sleep so the photo frame can take over instead.
- Add your own photos under **Settings → Photos**. They're stored locally in the browser (IndexedDB),
  resized to 1920px max.

## Project layout

```
index.html            app shell
styles.css            all styling (light + dark)
js/dates.js           date helpers
js/store.js           data model, localStorage persistence, recurrence rules, demo data
js/photos.js          photo storage (IndexedDB)
js/app.js             views, editors, photo frame, idle timer
```

On first launch the app loads a demo family so you can see how it looks. Use **Settings → Family**
to rename or remove people and add your own.

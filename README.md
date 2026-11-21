# Abstract Deadline Watch

**Live site: https://abstract-deadlines.sashajoo.workers.dev**

A live countdown to abstract submission deadlines for urology, oncology and cancer biology meetings: AUA, EAU, ASCO GU, SUO, SBUR, ASCO, AACR, ESMO, Keystone, Gordon and about 80 more.

![Abstract Deadline Watch](docs/screenshot.png)

## What it does

- **Countdown to the next deadline** for every meeting, in your own time zone. Late-breaking, short-talk and poster-only deadlines are tracked too.
- **Rolls over every year by itself.** When a meeting's last deadline passes, it moves to next year's expected date and is marked *estimated* until the new date is posted.
- **Calendar subscription.** One click adds a separate "Abstract deadlines" calendar to Apple Calendar, Google Calendar or Outlook, with reminders 7 days and 1 day before. Single deadlines can also be added one at a time.
- **Filters** by field (urology, oncology, basic science), group, time window, search and a personal star list.
- **A timeline for each meeting** that shows the deadline, the wait, and the meeting dates on one shared axis.

Every date links to the meeting's own page and was checked there. Dates that are not posted yet are clearly marked as estimated.

## How it is built

No framework and no build step beyond one Python script.

| File | What it is |
|---|---|
| `data.json` | The meetings: one entry per meeting, with every deadline of its current cycle |
| `core.js` | Date logic shared by the page and the feed: time zones, the yearly roll-over, the iCalendar output |
| `ui.js`, `style.css` | The page |
| `worker.src.js` | A Cloudflare Worker that serves the page and the calendar feeds |
| `build.py` | Puts it all together and checks the data |

Calendar feeds:

- All meetings: `/abstract-deadlines.ics`
- One field: `/abstract-deadlines.ics?area=urology` (or `oncology`, `basic`)
- One meeting: `/m/<id>.ics`

To update or add a meeting, edit `data.json` and run `./deploy.sh`.

## Found a wrong date?

Please open an issue with a link to the meeting's page.

---

Made by [Sha (Sasha) Zhu](https://sashajoo.github.io). MIT License.

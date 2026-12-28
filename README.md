# ◎ FocusFlow

**Make Every Day Count.**

A multi-user dashboard for tasks, habits, goals and focus time. Each person has a private account. It runs on your own machine or server, with no paid services and no runtime packages to install.

## Features

**Dashboard**: greeting, date and clock, daily task and focus goals, streak, level, today's and overdue tasks, quick add, upcoming deadlines, today's habits, weekly chart, challenges, goals and a daily thought. Widgets can be hidden and reordered.

**Tasks**
- Board (kanban) and list views, plus completed history
- Drag and drop; add, rename, reorder, sort and delete lists
- Priority (low, medium, high, urgent), categories, custom labels
- Due dates, reminders, checklists, notes
- Repeating tasks: daily, weekdays, weekly, monthly
- Search and filters
- Per-task time tracking

**Habits**: daily, times-per-week or chosen-weekday schedules, streaks, month calendar, consistency figures and milestones.

**Focus**: Pomodoro-style countdown (15, 25, 50 or 90 minutes), breaks and session history.

**Planning and reflection**: calendar view, personal goals, journal.

**Insights**: 7 and 30 day charts, completion rate, goal days, activity heatmap, personal records and plain-language observations calculated from your own activity.

**Motivation (optional)**: XP, levels, badges, daily and weekly challenges and confetti. One switch turns it off.

**Personalisation**: light, dark or device theme, accent colour, painted backgrounds, avatar, workspace and board names.

**Accounts and data**: sign up, log in and out, change password, delete account, download a backup and restore it.

## Screenshots

Taken from the running app with a demo account.

| Dashboard | Board |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Board](docs/screenshots/board.png) |

| Habits | Insights |
|---|---|
| ![Habits](docs/screenshots/habits.png) | ![Insights](docs/screenshots/insights.png) |

| Dark theme | Phone |
|---|---|
| ![Dark dashboard](docs/screenshots/dashboard-dark.png) | <img src="docs/screenshots/mobile.png" alt="Phone layout" width="240"> |

More: [sign in](docs/screenshots/sign-in.png), [focus](docs/screenshots/focus.png), [calendar](docs/screenshots/calendar.png), [settings](docs/screenshots/settings.png).

## Technology

| Part | Choice |
|---|---|
| Frontend | HTML, CSS, JavaScript modules; no build step |
| Server | Node.js `http` module, JSON API |
| Database | SQLite through Node's built-in `node:sqlite` |
| Passwords | scrypt with a per-user salt |
| Drag and drop | [SortableJS](https://github.com/SortableJS/Sortable) (MIT), bundled |
| Font | Work Sans (OFL), bundled |

## Project structure

```
server/
  index.js     reads configuration and starts the server
  app.js       routes, security checks, static files
  auth.js      password hashing, sessions, rate limiting
  db.js        database tables
  schema.js    data models and validation
public/
  index.html
  css/app.css
  js/
    main.js      sign-in, onboarding, routing, events
    store.js     client state and saving
    actions.js   task, habit and timer changes
    logic.js     dates, streaks, XP, statistics (no DOM)
    ui.js        shared interface helpers
    views/       one file per area of the app
  vendor/        bundled library and font
scripts/backup.js
tests/
```

## Install and run

Requires **Node.js 22.13 or newer**.

```bash
git clone https://github.com/Abdul-Rehman295/focusflow.git
cd focusflow
npm start
```

Open http://127.0.0.1:3000 and create an account. There is nothing to `npm install`.

Node may print a warning that SQLite is experimental. The app works; the warning comes from Node itself.

## Configuration

Copy `.env.example` to `.env` to change settings. All are optional.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Set `0.0.0.0` on a hosting platform |
| `DATABASE_PATH` | `./data/focusflow.db` | Where data is stored |
| `NODE_ENV` | (unset) | `production` requires HTTPS for the session cookie |
| `TRUST_PROXY` | `false` | Read the visitor's IP from your reverse proxy |
| `ALLOW_SIGNUP` | `true` | `false` closes registration |

## Development

```bash
npm run dev      # restart on file changes
npm test         # API and logic tests
npm run backup   # copy the database to data/backups/
```

## Backend and database

The database file and its tables are created on first start.

| Table | Holds |
|---|---|
| `users` | email, password hash, name, avatar, preferences |
| `auth_sessions` | hashed session tokens and expiry |
| `records` | each user's data, keyed by user, collection and id |

Collections in `records`: `lists`, `tasks`, `habits`, `habitLogs`, `sessions`, `goals`, `journal`. Their fields are defined in `server/schema.js`. XP, streaks and achievements are calculated from these records, not stored.

| Route | Purpose |
|---|---|
| `POST /api/auth/register`, `login`, `logout` | Accounts |
| `GET`, `PATCH`, `DELETE /api/me` | Profile, preferences, account deletion |
| `POST /api/me/password` | Change password |
| `GET /api/data` | All of your records |
| `POST /api/batch` | Create, update and delete records in one transaction |
| `GET /api/export`, `POST /api/import` | Backup and restore |

## Deployment

FocusFlow needs a host that runs a long-lived Node process and **keeps files on disk**, such as a VPS, or a platform service with a persistent volume. Static and serverless hosting (GitHub Pages, Netlify, Vercel) will not work as it stands.

1. Install Node 22.13 or newer and clone the repository.
2. Set `NODE_ENV=production`, `HOST=0.0.0.0` (or keep `127.0.0.1` behind a proxy on the same machine) and point `DATABASE_PATH` at persistent storage.
3. Put it behind HTTPS, and set `TRUST_PROXY=true` if a reverse proxy forwards requests.
4. Keep it running with your platform's process manager.
5. Schedule `npm run backup` and copy the backups elsewhere.

Run one instance only: SQLite and the rate limiter are local to the process.

## Security

- Every query is limited to the signed-in user; the client never chooses whose data it reads.
- Passwords are salted and hashed with scrypt. Session tokens are stored hashed.
- Cookies are `HttpOnly` and `SameSite=Strict`, and `Secure` in production.
- Writes must be JSON from the same origin. Input is validated on the server and escaped in the page.
- A Content Security Policy blocks third-party and inline scripts.
- Repeated password attempts are rate limited.
- The database is **not encrypted**: whoever runs the server can read it.
- There is no email verification, and sign-up reveals whether an email is already registered. Consider `ALLOW_SIGNUP=false` for a private server.

## Known limitations

- No password reset by email. A forgotten password cannot currently be recovered.
- Reminders and timer alerts appear only while the app is open in a browser.
- Needs a connection. Changes made during a brief drop are retried, but closing the tab loses them (the browser warns first).
- If two devices edit the same item, the last save wins.
- No shared boards or teams.
- Storage is capped at 20,000 records per account.

## Roadmap

- Password reset and email verification
- Installable app with offline support and push reminders
- Shared lists
- Importing from other task apps

## License

[MIT](LICENSE). See `public/vendor/` for the licences of bundled files.

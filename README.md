# Breadcrumbs

*Follows the trail you leave as you work, so you can always find your way back.*

A planner you don't have to fill in. It watches GitHub, Google Drive, Gmail, Calendar and your PC's project folders, then:
- creates projects on its own (you tap **Keep** or **Ignore**)
- remembers **where you left off** on each one (last commit, last doc, last file)
- picks **at most 3** things to focus on today
- reminds you about projects going quiet: a 7am email, an iPhone push, and 45-minute focus blocks on your calendar

Everything lives in one Google Sheet that you own. It's free and needs no server.

![Today screen](screenshot-today.png)

**Demo:** [watch the 40-second video](demo/breadcrumbs-demo.mp4) To re-record it: `npm install && npx playwright install chromium`, put ffmpeg on your PATH, then run `node demo/record.js`.

## Setup (about 15 minutes)

### 1. Google side
1. Go to <https://script.google.com> and click **New project**. Name it "Breadcrumbs".
2. Create files with the same names and paste in their contents: `Code.gs`, `logic.js` (create it as a script file named `logic`) and `Index.html` (**+ → HTML**, named `Index`).
   Under **Project Settings**, tick *Show appsscript.json* and paste ours in. Change `timeZone` to yours, e.g. `America/Chicago`.
   *(Shortcut if you have Node: `npm i -g @google/clasp && clasp login && clasp create --type standalone && clasp push` from this folder.)*
3. Choose `setup` in the function menu and click **Run**. Approve the permissions.
   The log shows your **Sheet link**, **SECRET** and **ntfy topic**. Keep that tab open.
4. **Deploy → New deployment → Web app**. Set *Execute as: Me* and *Who has access: Anyone*, then click **Deploy** and copy the `/exec` URL.
   Your personal link is `<exec URL>?k=<SECRET>`. Anyone who has that link can see your projects, so keep it private.
   If the link ever leaks, run `rotateSecret` from the editor: the log shows the new link, and you put the new SECRET in `%LOCALAPPDATA%\breadcrumbs\config.json` on your PC.

### 2. GitHub (optional)
Create a token at <https://github.com/settings/tokens> (classic, `repo` scope, so private repos are included).
Open the app, tap the gear, and paste your username and the token under **GitHub**. (Or set `GITHUB_USER` and `GITHUB_TOKEN` in **Project Settings → Script Properties**.)

### 3. iPhone
- Open your personal link in Safari, then **Share → Add to Home Screen**.
- Install the free **ntfy** app and subscribe to your ntfy topic from step 1.3. Morning pushes will arrive there. Treat the topic name like a password.

### 4. Windows PC
Copy the `windows` folder to your PC, then right-click `install.ps1` and choose **Run with PowerShell**. It asks for:
- the `/exec` URL (without `?k=`)
- your SECRET
- the folders that hold your projects, e.g. `C:\Users\you\Projects`. **Each folder directly inside one of these counts as one project.**

It then checks your PC for changes every 30 minutes. To see what it would send right now: `powershell -File "$env:LOCALAPPDATA\breadcrumbs\track.ps1" -WhatIf`. What it sent, and any trouble, goes to `%LOCALAPPDATA%\breadcrumbs\log.txt`.
When you update Breadcrumbs, deploy a new version of the web app (**Deploy → Manage deployments → Edit → New version**) and run `install.ps1` again, so the server and the PC agent stay in step.

### 5. Done
To fill it straight away, run `hourly` once from the editor (it looks back 2 weeks). After that it updates itself every hour, and your morning nudge arrives at 7am.

## How it decides things
| | |
|---|---|
| New project | A GitHub repo, a Drive folder (or a loose file in My Drive), or a PC project folder you touched. If it has the same name as an existing project, it joins that one automatically. |
| Emails & meetings | Only count toward projects you've kept, when the project name appears in the subject or title. They never create new projects. |
| Active / Cooling / Dormant | Touched within 3 days / 3–14 days / more than 14 days. Dormant projects show up in "Going quiet". |
| Parked | You chose to put it down, so it gets no nudges. Working on it again un-parks it. |
| Today's focus | Your picks for today first, then the most recently active, then the cooling project closest to going quiet. Max 3. |

Settings: tap the gear in the app header to change focus times (default `10:00,14:00,16:00`), block length, the morning hour, which nudges you get, the active/quiet thresholds, your GitHub login and an optional body-doubling link for the focus timer (e.g. `https://www.focusmate.com`, stored as `BODY_DOUBLE_URL`), and to see when each source last worked. A focus block is skipped if that slot is already busy.

Rhythms (also in Settings): an **evening wrap-up** push (default 18:00, or Off) says what you moved today and opens a one-tap "Tomorrow, start with…" card. A **Sunday review email** at your morning hour (on by default) lists the week's wins, new projects, projects that went quiet, and ideas for next week. **Quiet days**: set the Script Property `QUIET_DAYS` (e.g. `Sat,Sun`) to skip pushes and calendar blocks on those days. Emails still come unless you also set `QUIET_EMAIL` to `yes`. A plan made the evening before a quiet day carries over to your next regular day.

Ask Claude about your work: with the Google Sheets connector, try *"Read my Breadcrumbs sheet: what's going quiet?"*

## Files
- `logic.js`: every decision (status, matching, focus picks, digest). `node logic.js` runs its self-test.
- `Code.gs`: collectors, storage, web app, morning nudges.
- `Index.html`: the app.
- `windows/`: PC folder watcher plus its Task Scheduler installer.
- `dev/`: local tooling. `npm install && npx playwright install chromium`, then:
  - `npm test`: logic self-test plus `dev/tests/*.js`, which run the real `Code.gs` on fake Apps Script services (`dev/gas.js`)
  - `npm run dev`: the app at http://localhost:8787 with sample data (`dev/seed.json`)
  - `npm run e2e`: browser tests in `dev/e2e/*.js` (screenshots go to `dev/out/`)

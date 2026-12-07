# Breadcrumbs

*Follows the trail you leave as you work, so you can always find your way back.*

Breadcrumbs is a planner you never have to fill in. It quietly notices what you work on (GitHub, Google Drive, sent emails, your calendar, and folders on your computer), turns that into a list of projects, and remembers **where you left off** on each one. Each day it suggests **at most 3** things to focus on, and gently tells you when something is going quiet, with no streaks and no guilt. It runs as your own private copy inside your Google account: free, no server, and your data stays in one Google Sheet that you own.

![Today screen](screenshot-today.png)

**Demo:** [watch the 40-second video](demo/breadcrumbs-demo.mp4) To re-record it: `npm install && npx playwright install chromium`, put ffmpeg on your PATH, then run `node demo/record.js`.

## Install in about 10 minutes

You need a Google account and a computer (not a phone) for this part. You don't need to know how to code. Each step is one thing to do.

1. **Get the files.** On this GitHub page, click the green **Code** button, then **Download ZIP**. Unzip it.
2. **Make a new script.** Go to <https://script.google.com>, sign in, and click **New project**. Click **Untitled project** at the top and rename it **Breadcrumbs**.
3. **Paste `Code.gs`.** The editor already has a file called `Code.gs`. Delete what's in it, then paste in everything from the `Code.gs` file you downloaded (open it with Notepad or TextEdit).
4. **Add `logic`.** Click the **+** next to **Files**, choose **Script**, and name it `logic` (Google adds `.gs` for you). Paste in everything from `logic.js`.
5. **Add `Index`.** Click **+** → **HTML**, name it `Index`, and paste in everything from `Index.html`.
6. **Add `Setup`.** Click **+** → **HTML**, name it `Setup`, and paste in everything from `Setup.html`.
7. **Add the settings file.** Click the gear (**Project Settings**) on the left, tick **Show "appsscript.json" manifest file in editor**, and pick your **Time zone** on the same page. Go back to the editor (**< >** on the left), open `appsscript.json`, and replace its contents with ours. Then click the **Save** (disk) icon.
8. **Deploy.** Click the blue **Deploy** button → **New deployment**. Click the gear next to **Select type** and pick **Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Click **Deploy**.
9. **Allow it.** Google asks for permission. Click **Authorize access** and pick your account. You'll see **"Google hasn't verified this app"**. That's expected: this is your own script, not an app from a company, so Google has never reviewed it. Click **Advanced**, then **Go to Breadcrumbs (unsafe)**, then **Allow**. (It needs to read your Drive, Gmail, Calendar and so on to do its job. See [what it reads](docs/privacy.md).)
10. **Open it.** Copy the **Web app** URL (it ends in `/exec`), click **Done**, and open that URL in a new tab. Do this straight away, before sharing that URL with anyone: whoever opens it first gets to set it up.
11. **Press "Set up Breadcrumbs".** It makes your Sheet and shows your **personal link**. Bookmark it, or copy it somewhere safe. That's the link you'll use from now on, and it's private: anyone with it can see your projects.

That's it. The setup page also shows how to put Breadcrumbs on your phone's home screen. Your first projects appear within the hour, and the first morning nudge comes at 7am.

**If you use Node and git:** instead of steps 3–7, copy `.clasp.json.example` to `.clasp.json`, put in your script ID (Project Settings → **Script ID**), run `npx @google/clasp@3.4.1 login` once, then `npm run deploy`. It pushes only the app files. Then carry on from step 8.

### Optional extras

**GitHub.** Make a token at <https://github.com/settings/tokens> (**Generate new token (classic)**, tick the `repo` box so private repos count too). Open Breadcrumbs, tap the **gear** at the top, and paste your username and the token under **GitHub**.

**Phone push in the morning.** Install the free **ntfy** app (App Store or Google Play), tap **+**, and subscribe to the topic shown on the setup page (it's also in Breadcrumbs under the **gear**). Treat the topic name like a password.

**Folders on your computer.** Each folder directly inside a folder you choose (for example, every folder in `Documents/Projects`) counts as one project. The installer asks for a **Web app URL** and a **Secret**: open Breadcrumbs, tap the **gear**, and copy both from the **PC agent** section.
- **Windows:** copy the `windows` folder to your PC, right-click `install.ps1` and choose **Run with PowerShell**. It checks every 30 minutes. To see what it would send right now: `powershell -File "$env:LOCALAPPDATA\breadcrumbs\track.ps1" -WhatIf`
- **Mac or Linux:** open Terminal in the `agents` folder and run `sh install.sh`. It checks every 30 minutes (launchd on a Mac, cron on Linux), and you can run it again any time to change the folders. To see what it would send right now: `sh ~/.config/breadcrumbs/track.sh --dry-run`

### Updating to a new version

Paste the new files over the old ones (or `npm run deploy`), then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. Your link stays the same.

## Troubleshooting

**"Google hasn't verified this app"**
This is normal for a personal script. Click **Advanced → Go to Breadcrumbs (unsafe) → Allow**. "Unsafe" only means Google hasn't reviewed it. The code is the files you pasted, and it runs only for you.

**The page says "Not found"**
You opened the plain `/exec` URL after setup was already done, or the link is missing its `?k=...` ending. Use your personal link. Lost it? In the script, open **Project Settings → Script Properties**, copy `SECRET`, and add `?k=` plus that to the end of your `/exec` URL.

**No projects showing yet**
Breadcrumbs looks for new work once an hour, and only at things you've touched in the last 2 weeks. To check right now: in the editor, choose `hourly` in the function menu at the top and click **Run**. Note that emails and meetings never create projects by themselves; only GitHub repos, Drive folders and computer folders do.

**No push arriving on my phone**
Pushes come once a day, around 7am. Check that the topic in the ntfy app matches the one on the setup page exactly (it's also under the **gear** in Breadcrumbs), and that notifications for ntfy are turned on in your phone's settings.

**Calendar focus blocks are missing**
They're made each morning, only for projects in today's focus, at 10:00, 14:00 and 16:00 by default. A block is skipped if you already have something in that slot. To change the times or turn blocks off, tap the **gear** in Breadcrumbs.

**Times or "today" are off by some hours**
The script's time zone is wrong. Go to **Project Settings**, pick your **Time zone**, and save. (It's the `timeZone` line in `appsscript.json` too.)

**The setup page says "already set up"**
Your copy is already running. Use your personal link (see "Not found" above). If you really want to start over, run `setup` from the editor: it keeps your Sheet and link and resets the hourly and morning runs.

**The computer agent isn't sending anything**
Run the "see what it would send" command above. If it lists nothing, the folders haven't changed since the last check, or the folder path is wrong. If sending fails with "forbidden", the secret doesn't match: copy it again from the **gear** screen and run the installer again.

## FAQ

**Is my data private?**
Yes. There's no Breadcrumbs server. Everything is in a Sheet in your own Google Drive, and it only reads names and titles, never the contents of files or emails. The one thing that leaves Google is the short morning push to ntfy.sh, if you turn that on. Details: [docs/privacy.md](docs/privacy.md).

**Does it cost anything?**
No. It runs on Google's free Apps Script, well inside the free limits. ntfy is free too.

**How do I uninstall?**
Remove the script at <https://script.google.com> (**⋮ → Remove**), delete the **Breadcrumbs** Sheet from Drive, and remove access at <https://myaccount.google.com/permissions>. Full steps, including the computer agent: [docs/privacy.md](docs/privacy.md#how-to-delete-everything).

**Can I use it on my phone?**
Yes. Open your personal link and add it to your home screen. The setup page shows how for iPhone and Android.

## How it decides things
| | |
|---|---|
| New project | A GitHub repo, a Drive folder (or a loose file in My Drive), or a PC project folder you touched. If it has the same name as an existing project, it joins that one automatically. |
| Emails & meetings | Only count toward projects you've kept, when the project name appears in the subject or title. They never create new projects. |
| Active / Cooling / Dormant | Touched within 3 days / 3–14 days / more than 14 days. Dormant projects show up in "Going quiet". |
| Parked | You chose to put it down, so it gets no nudges. Working on it again un-parks it. |
| Today's focus | Your picks for today first, then the most recently active, then the cooling project closest to going quiet. Max 3. |

Settings: tap the gear in the app header to change focus times (default `10:00,14:00,16:00`), block length, the morning hour, which nudges you get, the active/quiet thresholds and your GitHub login, and to see when each source last worked. A focus block is skipped if that slot is already busy.

Ask Claude about your work: with the Google Sheets connector, try *"Read my Breadcrumbs sheet: what's going quiet?"*

## Files
- `logic.js`: every decision (status, matching, focus picks, digest). `node logic.js` runs its self-test.
- `Code.gs`: collectors, storage, web app, first-run setup, morning nudges. `setup()` can still be run from the editor.
- `Index.html`: the app. `Setup.html`: the first-run page shown before the Sheet exists.
- `windows/`: PC folder watcher plus its Task Scheduler installer.
- `agents/`: the same watcher for macOS/Linux (`track.sh`, POSIX sh + curl + find) and its launchd/cron installer.
- `docs/privacy.md`: what is read, where it's kept, how to delete it.
- `.clasp.json.example`, `.claspignore`: for `npm run deploy` (`clasp push` of the app files only).
- `dev/`: local tooling. `npm install && npx playwright install chromium`, then:
  - `npm test`: logic self-test plus `dev/tests/*.js`, which run the real `Code.gs` on fake Apps Script services (`dev/gas.js`)
  - `npm run dev`: the app at http://localhost:8787 with sample data (`dev/seed.json`). `FRESH=1 npm run dev` serves a not-yet-set-up copy (the setup page).
  - `npm run e2e`: browser tests in `dev/e2e/*.js` (screenshots go to `dev/out/`)

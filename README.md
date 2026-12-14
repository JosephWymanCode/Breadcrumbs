# Breadcrumbs

*Follows the trail you leave as you work, so you can always find your way back.*

Breadcrumbs is a planner you never have to fill in. It quietly notices what you work on (GitHub, Google Drive, sent emails, your calendar, and folders on your computer), turns that into a list of projects, and remembers **where you left off** on each one. Each day it suggests **at most 3** things to focus on, and gently tells you when something is going quiet, with no streaks and no guilt. It runs as your own private copy inside your Google account: free, no server, and your data stays in one Google Sheet that you own.

![Today screen](screenshot-today.png)

**Demo:** [watch the 40-second video](demo/breadcrumbs-demo.mp4) To re-record it: `npm install && npx playwright install chromium`, put ffmpeg on your PATH, then run `node demo/record.js`.

## Install in about 5 minutes

You need a Google account and a computer (not a phone) for this part. You don't need to know how to code.

1. **Copy the template.** Open [the Breadcrumbs template](https://docs.google.com/spreadsheets/d/TEMPLATE_ID/copy) and click **Make a copy**. This gives you your own Sheet with Breadcrumbs inside it.
2. **Open the script.** In your copy, click **Extensions → Apps Script**.
3. **Deploy.** Click the blue **Deploy** button → **New deployment**. Click the gear next to **Select type** and pick **Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Click **Deploy**.
4. **Allow it.** Click **Authorize access** and pick your account. You'll see **"Google hasn't verified this app"**. That's expected: it's your own copy, not an app from a company. Click **Advanced**, then **Go to Breadcrumbs (unsafe)**, then **Allow**. ([What it reads](docs/privacy.md).)
5. **Open it and press "Set up Breadcrumbs".** Copy the **Web app** URL (it ends in `/exec`), open it in a new tab straight away, and press the button. It shows your **personal link**: bookmark it, and keep it private.

Your projects are stored in the Sheet you copied. The rest of this section is the same install done by hand, if you'd rather not use the template.

## Install by hand in about 10 minutes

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

That's it. The setup page also shows how to put Breadcrumbs on your phone's home screen. Your first projects appear within the hour, and the first morning nudge comes at 7 AM.

**If you use Node and git:** instead of steps 3–7, copy `.clasp.json.example` to `.clasp.json`, put in your script ID (Project Settings → **Script ID**), run `npx @google/clasp@3.4.1 login` once, then `npm run deploy`. It pushes only the app files. Then carry on from step 8.

### Optional extras

**GitHub.** Make a read-only token at <https://github.com/settings/personal-access-tokens/new> (a **fine-grained** token). Under **Repository access** pick **All repositories**, and under **Permissions** set **Contents** to **Read-only** (so it can show commit messages) and, under **Account**, **Events** to **Read-only** (so private repos count too). Breadcrumbs only reads; this token can't change or delete your code. Open Breadcrumbs, tap the **gear** at the top, and paste your username and the token under **GitHub**.

**Phone push in the morning.** Install the free **ntfy** app (App Store or Google Play), tap **+**, and subscribe to the topic shown on the setup page (it's also in Breadcrumbs under the **gear**). Treat the topic name like a password.

**Folders on your computer.** Each folder directly inside a folder you choose (for example, every folder in `Documents/Projects`) counts as one project. The installer asks for a **Web app URL** and a **Secret**: open Breadcrumbs, tap the **gear**, and copy both from the **PC agent** section.
- **Windows:** copy the `windows` folder to your PC, right-click `install.ps1` and choose **Run with PowerShell**. It checks every 30 minutes. To see what it would send right now: `powershell -File "$env:LOCALAPPDATA\breadcrumbs\track.ps1" -WhatIf`
- **Mac or Linux:** open Terminal in the `agents` folder and run `sh install.sh`. It checks every 30 minutes (launchd on a Mac, cron on Linux), and you can run it again any time to change the folders. To see what it would send right now: `sh ~/.config/breadcrumbs/track.sh --dry-run`

### Updating to a new version

When a new version is out, Breadcrumbs shows **"Breadcrumbs vX is ready"** at the top of Today (it checks GitHub once a day). Tap it for what's new and the steps. Then:

Paste the new files over the old ones (or `npm run deploy`), then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. Your link stays the same. If you use the computer agent, run its installer again too, so both sides stay in step.

## Using it

You don't have to do anything: projects appear as you work. When you want more:

- **Today** shows up to 3 projects, each with where you left off. Tap **▶ Start 5 min** for a calm focus timer (add a body-doubling link like Focusmate in Settings). Not feeling it? **Not today** swaps in something else, **Snooze** hides a project for 3 days to a month, and the **Energy: Low** switch keeps the day light.
- **Smarter focus:** today's three are picked from your pins, hard dates in the next week, what you touched recently and what hasn't had a turn in a while. Goals, low energy and the time of day nudge the order (late in the day, projects with a ready next step come first). Each card says in one line why it's there when that isn't obvious.
- **Steps:** break a project into tiny steps. The next one shows on its card; tick it when done.
- **Help me start:** on a project with no next step, tap **✨ Help me start** for 3 or 4 tiny first steps and tap one to add it. The ideas are built in and private. If you want smarter ones, turn on AI under the **gear** with your own Anthropic API key (off by default; see [privacy](docs/privacy.md)).
- **Capture:** tap **+** (or press `n`) to jot a thought. It waits in your Inbox until you make it a project, add it to one as a step, or clear it.
- **Goals:** give projects a "why" (like 🏡 Home or 💼 Career) in the Goals tab.
- **Optional hard dates:** open a project and set **Needs to happen by** for rent, school or work deadlines. In the week before, it moves up into today's focus and shows a gentle "by Fri". It never says overdue.
- **Finish:** **Mark finished ✓** celebrates a project and puts it on your Finished shelf. Each project also keeps its trail of recent activity.
- **Undo:** most actions show an **Undo** button for a few seconds. On a keyboard, `/` finds a project and `?` lists shortcuts.
- **Rhythms:** a 7 AM email and push with today's focus, 45-minute focus blocks on your calendar that **keep up with your plan** all day (they list your next steps, move to a free slot, and disappear when you set a project aside), an **evening wrap-up** push (open the app after it and Today asks what to start with tomorrow), and a **Sunday review email**.
- **Settings:** tap the **gear** to change focus times, block length, the morning and evening hours, which nudges you get, GitHub, and to see when each source last worked. It also has your ntfy topic and what the computer agent needs.

## Troubleshooting

Stuck? In Breadcrumbs, tap the **gear → Help → Report a problem**. It shows a short report (version, settings and which sources work, no project names) that you can send as an email or a GitHub issue.

**"Google hasn't verified this app"**
This is normal for a personal script. Click **Advanced → Go to Breadcrumbs (unsafe) → Allow**. "Unsafe" only means Google hasn't reviewed it. The code is the files you pasted, and it runs only for you.

**"Open Breadcrumbs from your Home Screen icon" or "Not found"**
You opened the plain `/exec` URL (tapping a push does this on purpose, so the push never carries your key), or a link with an old or wrong `?k=...`. Use your personal link or Home Screen icon. Lost it? In the script, open **Project Settings → Script Properties**, copy `SECRET`, and add `?k=` plus that to the end of your `/exec` URL.

**My personal link leaked**
In the editor, choose `rotateSecret` in the function menu and click **Run**. The log shows your new link. Your old link and Home Screen icon stop working, so add the new one, and run the computer agent's installer again with the new secret.

**No projects showing yet**
Breadcrumbs looks for new work once an hour, and only at things you've touched in the last 2 weeks. To check right now: in the editor, choose `hourly` in the function menu at the top and click **Run**. Note that emails and meetings never create projects by themselves; only GitHub repos, Drive folders and computer folders do.

**No push arriving on my phone**
Pushes come in the morning (7 AM by default) and, if it's on, in the evening; you can change both under the **gear**. Check that the topic in the ntfy app matches the one on the setup page exactly (it's also under the **gear** in Breadcrumbs), and that notifications for ntfy are turned on in your phone's settings.

**Calendar focus blocks are missing**
They're made each morning, only for projects in today's focus, at 10 AM, 2 PM and 4 PM by default. If you already have something then, the block moves to the next free time before 9 PM (all-day events don't count). After that, Breadcrumbs checks once an hour: pin a project and it gets a block, set one aside or finish it and its upcoming block goes, and a block's text follows your steps. A block you move stays where you put it, and one you delete isn't made again that day. To change the times or turn blocks off, tap the **gear** in Breadcrumbs.

**Times or "today" are off by some hours**
Breadcrumbs uses your Google Calendar's time zone, read during setup. Fix it in Google Calendar (**Settings → Time zone**), then in the script editor choose `setup` in the function menu and click **Run** once to pick it up. Also set **Project Settings → Time zone** to match.

**The setup page says "already set up"**
Your copy is already running. Use your personal link (see "Not found" above). If you really want to start over, run `setup` from the editor: it keeps your Sheet and link and resets the hourly and morning runs.

**The computer agent isn't sending anything**
Run the "see what it would send" command above, and look at its log (`%LOCALAPPDATA%\breadcrumbs\log.txt` on Windows, `~/.config/breadcrumbs/error.log` on Mac or Linux). If it lists nothing, the folders haven't changed since the last check, or the folder path is wrong. If sending fails with "forbidden", the secret doesn't match: copy it again from the **gear** screen and run the installer again.

## FAQ

**Is my data private?**
Yes. There's no Breadcrumbs server. Everything is in a Sheet in your own Google Drive, and it only reads names and titles, never the contents of files or emails. The one thing that leaves Google is the short push text (project names only, never a link to your data) sent to ntfy.sh, if you subscribe. Details: [docs/privacy.md](docs/privacy.md).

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
| Evening plan | After your evening hour (default 6 PM, set under the **gear**), Today shows "Tomorrow, start with…" until you pick something for tomorrow or tap **Not now**. |

Quiet days (advanced): add the Script Property `QUIET_DAYS` (e.g. `Sat,Sun`) to skip pushes and calendar blocks on those days. Emails still come unless you also set `QUIET_EMAIL` to `yes`. A plan made the evening before a quiet day carries over to your next regular day.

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
  - GitHub Actions (`.github/workflows/test.yml`) runs both on every pull request.

# Privacy

Breadcrumbs is not a service. There is no Breadcrumbs company, server or account. You run your own copy inside your own Google account, and nobody else (including whoever wrote it) can see your data.

## What it reads

Only titles, names and times. It never reads the inside of your files or emails.

| Source | What it looks at |
|---|---|
| GitHub (only if you add a token) | Your recent public and private activity: repo names, commit messages, pull request and issue titles |
| Google Drive | Names and last-changed times of files you own, and the name of the folder they're in |
| Gmail | Subjects of emails **you sent**. Never the body, never your inbox |
| Google Calendar | Titles and descriptions of past events on your main calendar |
| Your computer (only if you install the folder agent) | The name of each project folder inside the folders you chose, and the path (inside that project folder) of its most recently changed file, like `drafts/chapter-2.docx` |

Emails and calendar events only count toward projects you already kept, and only when the project's name is in the subject or title. They never create projects on their own.

## Where it's kept

In one Google Sheet called **Breadcrumbs** in your own Google Drive. You can open it, read every row, edit it or delete it like any other Sheet. The script's settings (your secret link key, ntfy topic, GitHub token, Anthropic key) are kept in the script's own **Script Properties**, which only you can see.

## What leaves Google

- **ntfy push (optional, only if you subscribe):** in the morning (and in the evening, if that's on), a short line like *"Focus: Taxes, Website. Going quiet: Guitar"* is sent to [ntfy.sh](https://ntfy.sh). The push text contains project names only. No link to your data is sent: tapping a push opens a page that just says to use your Home Screen icon. ntfy.sh is a free public service, and anyone who knows your topic name can read those pushes, which is why the topic is a long random name. Don't share it.
- **GitHub (optional):** if you add a GitHub token, the script asks GitHub for your recent activity. That request goes from Google to GitHub and carries your token.

- **AI step ideas (optional, off by default):** only if you turn on **Use AI for "Help me start"** in Settings and add your own Anthropic API key. Then, each time you tap **Help me start**, that one project's name, where you left off, its last 10 activity lines and its open steps are sent to [Anthropic](https://www.anthropic.com/legal/privacy) to suggest steps. Nothing is sent until you tap, and nothing about your other projects. With it off, the ideas come from Breadcrumbs itself and nothing is sent.

Nothing else leaves your Google account. The morning email goes from you to you through Gmail. The folder agent on your computer sends folder and file names only to your own copy of Breadcrumbs.

## Who can open the app

Anyone with your **personal link** (the one ending in `?k=...`). Without the right key, the app shows no data at all. Treat the link like a password. If it leaks, open the script editor, choose `rotateSecret` in the function menu, click **Run**, and use the new link from the log.

## How to delete everything

1. **Stop it:** go to <https://script.google.com>, find **Breadcrumbs**, click **⋮ → Remove**. This also stops the hourly and morning runs.
2. **Delete your data:** in Google Drive, delete the **Breadcrumbs** Sheet, then empty the Trash.
3. **Calendar:** focus blocks it made are normal events with 🎯 in the title. Delete any you don't want. Breadcrumbs only edits or removes its own blocks (they end with `#breadcrumbs`), never your other events.
4. **Revoke access:** at <https://myaccount.google.com/permissions>, find **Breadcrumbs** and click **Remove access**.
5. **Computer agent (if installed):**
   - Windows: in PowerShell, run `Unregister-ScheduledTask Breadcrumbs`, then delete `%LOCALAPPDATA%\breadcrumbs`.
   - Mac: `launchctl unload ~/Library/LaunchAgents/com.breadcrumbs.track.plist && rm ~/Library/LaunchAgents/com.breadcrumbs.track.plist`, then delete `~/.config/breadcrumbs`.
   - Linux: `crontab -l | grep -v breadcrumbs/track.sh | crontab -`, then delete `~/.config/breadcrumbs`.
6. **Phone:** unsubscribe from the topic in the ntfy app and remove the home screen icon.

# Releasing a new version (maintainer)

The app shows **"Breadcrumbs vX is ready"** on Today when a GitHub release is newer than its own `VERSION`. Each copy checks once a day, so people see it within a day.

1. In `Code.gs`, bump `VERSION` (for example `1.0.0` → `1.1.0`). Merge it.
2. Paste the new files into the template Sheet's script (docs/template.md).
3. On GitHub: **Releases → Draft a new release**. Tag `v1.1.0` (the same number with a `v`), target `main`. Paste the notes below, fill in what changed, and **Publish**.

```
## What's new
- …

## How to update (about 2 minutes)
1. Open your Breadcrumbs Sheet, then Extensions → Apps Script.
2. For each file (Code.gs, logic, Index, Setup), select everything in it and paste in the new version from the files below (Assets → Source code zip).
3. Click Save, then Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy. Your link stays the same.
4. If you use the computer agent, run its installer again.
```

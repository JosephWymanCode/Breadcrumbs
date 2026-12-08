# Making the template Sheet (maintainer, once)

The template lets people install Breadcrumbs with **Make a copy** instead of pasting four files. Copying a Google Sheet also copies the Apps Script attached to it, and `setup()` keeps its data in that copied Sheet.

1. Make a new Google Sheet called **Breadcrumbs**. Rename its first tab **Start here** and put this in A1 to A5:
   - `Welcome to Breadcrumbs.`
   - `1. Click Extensions → Apps Script.`
   - `2. Click Deploy → New deployment. Pick Web app, Execute as: Me, Who has access: Anyone. Click Deploy, then allow access.`
   - `3. Open the Web app link and press "Set up Breadcrumbs".`
   - `Your projects will live in the other tabs of this Sheet. You never need to edit them by hand.`
2. Click **Extensions → Apps Script**. Paste in `Code.gs`, and add `logic` (Script), `Index` and `Setup` (HTML) and `appsscript.json`, the same way as steps 3 to 7 of the manual install in the README.
3. **Don't deploy it and don't run anything.** The template must have no Script Properties, so every copy starts fresh with its own secret.
4. Click **Share → General access → Anyone with the link → Viewer**.
5. Copy the Sheet's link and change the end from `/edit…` to `/copy`. Put that link in the README where it says `TEMPLATE_ID`.

When you release a new version, paste the new files into the template's script too, so new copies get it. People who already copied it update the same way as everyone else (README, "Updating to a new version").

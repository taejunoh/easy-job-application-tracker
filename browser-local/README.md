# JobTracker browser edition

**[Open the public app](https://easy-job-application-tracker.pages.dev/)** to start using the tracker in your browser. No installation or sign-in is required.

JobTracker is a browser-only job application tracker. Enter applications manually, switch between list, board, and calendar views, and compare a saved resume with a pasted job description. The tracker runs from static files. Manual tracking requires no database, account, API keys, browser extension, or AI service.

![Fictional sample of the JobTracker browser edition with the application list and the Up next follow-ups](../docs/screenshots/browser-edition-applications.png)

*The screenshots in this guide use fictional applications.*

## Try the demo

Choose **Try demo** on the empty tracker or [open the demo directly](https://easy-job-application-tracker.pages.dev/?demo=1). Open a role, change its status and try a follow-up date. **Reset demo** reloads the eight fictional records. **Exit demo** opens your regular tracker.

Demo edits live in memory and disappear on reload or exit. The demo has no access to your saved tracker, résumé, backups or AI extraction. Use fictional details while exploring.

![Demo mode with eight sample applications, follow-ups and controls to reset or exit](../docs/screenshots/browser-edition-demo.png)

## Track applications

Choose **Add your first application** or **Add application**. Enter a company and job title. Choose **Save for later** to keep a posting or **Mark as applied** if you have already submitted your application.

- **List** shows company initials and status labels on desktop. Sort by newest applied, next step date, recently updated, or company name.
- **Board** groups roles by status.
- **Calendar** shows dated next steps by week.

Select a stage above the search box to filter any view. The number beside each stage shows how many roles match your search and job type. The stage, job type, and sort order stay in the page address when you reload or reopen a bookmark. Search text stays out of the address.

### Edit a role beside the list

On screens at least 1,100 pixels wide, select a company or job title in **List**. The selected row stays highlighted and its details open on the right. Update the status, **Next step**, or **Next step date**, then choose **Save changes**. Closing the editor restores the previous agenda layout. If you have unsaved edits, the app asks before discarding them.

![Northstar highlighted in the list with the Edit application panel open on the right](../docs/screenshots/browser-edition-editor.png)

On narrower screens, in **Board** or **Calendar**, and when adding a role, the editor opens over the workspace. Resizing the window while editing keeps your draft.

Change a status directly from the list or the board. Each quick change shows a message with **Undo**, which restores the previous status and applied date. Open a role to edit every field, compare its job description with your saved résumé, or delete it after confirming. A deleted role can be restored with **Undo** while the message is on screen; after that, or after you reload the page, the deletion is final.

### Manage follow-ups

**Up next** shows follow-ups that are overdue, due today, or coming up later this week. Choose **Done** when you finish a next step: it clears the step and adds a dated line to the role's notes. Choose **Snooze** to move a step to tomorrow or next week. Both actions can be undone.

When you have follow-ups due this week or earlier, **Up next** sits beside the desktop list. Choose **Hide agenda** to give the list the full width and **Show agenda** to restore the panel. In other views and on smaller screens, expand the **Up next** bar to see your tasks.

## Install on your phone or computer

You can add the tracker to your home screen so it opens like an app, without the browser's address bar:

- **iPhone or iPad:** open the app in Safari, choose **Share → Add to Home Screen**, and keep **Open as Web App** on.
- **Android:** open the app in Chrome, open the **⋮** menu, and choose **Install app** (or **Install and create shortcut**).
- **Desktop Chrome or Edge:** use the install icon in the address bar.

The installed app uses the same browser storage as the website on that device, so install it from the same address you already use.

## Optional AI extraction

You can use a personal Gemini API key to extract a company and job title from text you explicitly paste. The app sends that posting text to Google only when you request extraction; it does not send your saved résumé, notes, or other applications. Review the result before applying it, and save the application separately. The key is not stored by the app or included in backups; it is used in the browser while the request runs. Browser code or extensions could still expose a key, so use a dedicated restricted key and avoid confidential or personal information. Google's free and paid plans have different data-use terms, limits, and possible charges: check [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) and [terms](https://ai.google.dev/gemini-api/terms) before use.

You can alternatively copy the prompt to another AI service and paste its result here, including JSON inside a code block. You choose what to send when using that external service. Review and apply the result before saving.

## Run locally

Use Node.js 22.13 or later in the 22.x series, or Node.js 24 or later.

```sh
cd browser-local
npm ci
npm run dev
```

Open the loopback URL that Vite prints. Use the same address and port each time to access the same saved data.

## Build and host

```sh
cd browser-local
npm ci
npm run build
npm run preview
```

Preview the production build using the URL Vite prints. Publish the full contents of `browser-local/dist/` to any HTTPS static host. Keep the asset directories alongside `index.html`. Relative asset URLs support hosting under a path such as `/jobs/`. No API routes or server-side configuration are needed. Use a dedicated hostname to isolate this tracker's browser storage from other applications. Serve the files over HTTP or HTTPS, since browser module and worker loading require an origin.

### Cloudflare Pages

The [public app](https://easy-job-application-tracker.pages.dev/) is served by the Cloudflare Pages Direct Upload project `easy-job-application-tracker`. The [Deploy browser-local to Cloudflare Pages workflow](../.github/workflows/cloudflare-browser-local.yml) runs when a push to `main` changes a file that matches its path filters. A change to `browser-local/README.md` alone skips deployment. If the same push also changes the app, its static assets, a listed shared file, or the workflow itself, deployment still runs. Pull requests do not trigger this deployment.

The workflow installs dependencies, runs tests, builds the app, and uploads `browser-local/dist/` with Wrangler. The static app uses browser storage and has no connection to the self-hosted app's production database.

After a matching change reaches `main`, check the [Cloudflare deployment runs](https://github.com/taejunoh/easy-job-application-tracker/actions/workflows/cloudflare-browser-local.yml) and open the public address to verify the update. To republish manually, open the same workflow in **Actions**, choose **Run workflow**, and select `main`.

To configure this workflow in your own repository, create a Direct Upload project and add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as GitHub Actions repository secrets. Scope the token to the intended account with **Cloudflare Pages Edit** permission. Update the project name in the workflow if yours differs. See [Cloudflare's Direct Upload CI guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

### Optional GitHub Pages hosting

For a separate GitHub Pages installation, select **GitHub Actions** in **Settings → Pages**, then run [Browser-local Pages](../.github/workflows/browser-local-pages.yml) manually from `main`. Use the URL shown in the deployment and verify that it has a dedicated hostname for browser storage. To move applications from another address, export a JSON backup there and restore it at the new address.

## Data and backups

[Read the privacy guide](../docs/privacy.md) or [open the CSV template](../docs/templates/applications.csv). Choose **Download raw file** on GitHub. Replace the example row, keep the column headings and save as UTF-8 CSV. Review the preview before importing.

Applications and resume text are saved in IndexedDB in the current browser profile for this origin. Clearing site data or changing the browser profile, hostname, protocol, or port can make that data unavailable. After your first save, the tracker asks the browser to keep its storage persistent; browsers decide whether to grant this. Safari may remove website data that has not been used for several days, so on iPhone and iPad installing the app to your home screen helps keep your data. Export a JSON backup to move it to another browser or keep a copy. A backup contains application details and resume text, so keep it private. Restoring a backup replaces the data in the current browser after you confirm. The tracker keeps its JSON backups within 32 MiB. If a save would exceed that limit, shorten the new text or download a backup before deleting records you no longer need.

The header shows when you last downloaded a JSON backup. If your applications changed since then and the last backup is a week old or missing, the Applications page shows a reminder; choose **Back up now** or **Remind me in a week**. This date is stored only in the current browser. CSV exports do not count as backups because they leave out résumé text.

Use **Backup → Spreadsheet import and export** to open your applications in a spreadsheet or add records from a UTF-8 CSV file. Include a header and map at least the company and job title columns; common column names from other trackers and spreadsheets, such as "Applied On", "Stage", or "Where", are matched automatically. Dates such as `2026-11-28`, `11/28/2026`, or `Nov 28, 2026` are recognized; choose whether numeric dates are month/day or day/month. Common status words such as "Interviewing", "Offered", or "Wishlist" map to the tracker's statuses. A row with a status but no applied date uses the import date, and the preview says how many rows this affects. Preview the records before adding them; skipped rows show the value that could not be read. Keep the JSON backup for a full restore, including résumé text.

Resume import accepts UTF-8 TXT and unlocked PDFs with selectable text. Files can be up to 5 MB and PDFs can be up to 100 pages. PDF extraction runs in a browser worker using assets from the same host. For scanned PDFs, paste the text or use a TXT file. Only the resume text is saved. The original file remains on your device.

# JobTracker browser edition

**[Open the public app](https://easy-job-application-tracker.pages.dev/)** to start using the tracker in your browser. No installation or sign-in is required.

JobTracker is a browser-only job application tracker. Enter applications manually, switch between list, board, and calendar views, and compare a saved resume with a pasted job description. The tracker runs from static files. Manual tracking requires no database, account, API keys, browser extension, or AI service.

Save a role with a company and job title, then mark it as applied when you submit your application. On the Applications page, follow-ups show what is overdue, due today, or coming up later this week.

Use **Backup → Spreadsheet import and export** to open your applications in a spreadsheet or add records from a UTF-8 CSV file. Include a header and map at least the company and job title columns. Use `YYYY-MM-DD` dates. Preview the records before adding them. Keep the JSON backup for a full restore, including résumé text.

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

The [public app](https://easy-job-application-tracker.pages.dev/) is served by the Cloudflare Pages Direct Upload project `easy-job-application-tracker`. The [Deploy browser-local to Cloudflare Pages workflow](../.github/workflows/cloudflare-browser-local.yml) runs when a push to `main` changes a path listed in the workflow. It installs dependencies, runs tests, builds the app, and uploads `browser-local/dist/` with Wrangler. Pull requests do not trigger this deployment. The static app uses browser storage and has no connection to the self-hosted app's production database.

After a matching change reaches `main`, check the [Cloudflare deployment runs](https://github.com/taejunoh/easy-job-application-tracker/actions/workflows/cloudflare-browser-local.yml) and open the public address to verify the update. To republish manually, open the same workflow in **Actions**, choose **Run workflow**, and select `main`.

To configure this workflow in your own repository, create a Direct Upload project and add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as GitHub Actions repository secrets. Scope the token to the intended account with **Cloudflare Pages Edit** permission. Update the project name in the workflow if yours differs. See [Cloudflare's Direct Upload CI guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

### Optional GitHub Pages hosting

For a separate GitHub Pages installation, select **GitHub Actions** in **Settings → Pages**, then run [Browser-local Pages](../.github/workflows/browser-local-pages.yml) manually from `main`. Use the URL shown in the deployment and verify that it has a dedicated hostname for browser storage. To move applications from another address, export a JSON backup there and restore it at the new address.

## Data and backups

Applications and resume text are saved in IndexedDB in the current browser profile for this origin. Clearing site data or changing the browser profile, hostname, protocol, or port can make that data unavailable. Export a JSON backup to move it to another browser or keep a copy. A backup contains application details and resume text, so keep it private. Restoring a backup replaces the data in the current browser after you confirm. The tracker keeps its JSON backups within 32 MiB. If a save would exceed that limit, shorten the new text or download a backup before deleting records you no longer need.

Resume import accepts UTF-8 TXT and unlocked PDFs with selectable text. Files can be up to 5 MB and PDFs can be up to 100 pages. PDF extraction runs in a browser worker using assets from the same host. For scanned PDFs, paste the text or use a TXT file. Only the resume text is saved. The original file remains on your device.

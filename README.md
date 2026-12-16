# <img src="browser-local/static/icon.svg" width="30" alt=""> JobTracker

Track applications, interviews and follow-ups in your browser. No account or installation required.

<p>
  <a href="https://easy-job-application-tracker.pages.dev/"><img src="docs/buttons/open.svg" alt="Open JobTracker"></a>
  <a href="https://easy-job-application-tracker.pages.dev/?demo=1"><img src="docs/buttons/demo.svg" alt="Try demo"></a>
  <a href="browser-local/README.md"><img src="docs/buttons/guide.svg" alt="User guide"></a>
  <a href="https://github.com/sponsors/taejunoh"><img src="docs/buttons/sponsor.svg" alt="Sponsor"></a>
</p>

[<img src="https://github.com/taejunoh/easy-job-application-tracker/actions/workflows/ci.yml/badge.svg?branch=main" alt="Main CI status">](https://github.com/taejunoh/easy-job-application-tracker/actions/workflows/ci.yml) · [`MIT license`](LICENSE) · [`Local-first`](docs/privacy.md) · [`Self-hosting`](#server-edition)

Your records stay in this browser profile. Download a JSON backup from **Backup** before clearing site data or switching browsers.

[CSV template](docs/templates/applications.csv) · [Privacy](docs/privacy.md) · [Report a bug](https://github.com/taejunoh/easy-job-application-tracker/issues/new?template=bug.yml) · [Request a feature](https://github.com/taejunoh/easy-job-application-tracker/issues/new?template=feature.yml) · [Contribute](CONTRIBUTING.md)

## Browser edition

[Try the demo](https://easy-job-application-tracker.pages.dev/?demo=1) with eight fictional applications. Switch between **List**, **Board** and **Calendar**, then edit a role. **Reset demo** restores the examples. **Exit demo** returns to your own tracker.

Choose **Add your first application**, enter the company and job title, then select **Save for later** or **Mark as applied**. Add a **Next step** and **Next step date** to put a follow-up on your calendar.

![Browser edition showing eight fictional applications and the Up next agenda grouped by due date](docs/screenshots/browser-edition-applications.png)

- **Find a role.** In **List**, scan company initials and status labels, or select a stage above the search box to filter the results. Use the status dropdown in a row to update it.
- **Plan your day.** On wide screens, **Up next** appears beside the list when you have overdue tasks or follow-ups due this week. Choose **Hide agenda** for a full-width list or **Show agenda** to bring it back.
- **Edit beside the list.** Select a company or job title. The row stays highlighted while the editor replaces the agenda. Choose **Save changes** or close the editor to return to your previous layout.

![Browser edition with Northstar selected and its job details and next step open beside the list](docs/screenshots/browser-edition-editor.png)

*Both screenshots use fictional records.* See the [browser edition guide](browser-local/README.md) for Board and Calendar views, CSV import and export, backup and restore, and Cloudflare Pages deployment.

## Server edition

The **server edition** is a private, self-hosted web app backed by PostgreSQL. It supports resume matching and an optional Chrome extension that captures job postings.

![Fictional sample of the JobTracker Applications workspace with the list and the Up next follow-ups](docs/screenshots/02-applications-workspace.png)

*Server edition with fictional applications.*

### Track applications

The **Applications** workspace has three views. **List** shows sortable application records, including status, dates, location, and next step; you can change a status directly in the list. **Board** groups applications by status. **Calendar** shows scheduled next steps by week, with controls to move between weeks or return to today. Search by job title or company, and filter by status or job type; the same filters apply across the views.

**Up next**, beside the list on wide screens, shows next steps that are overdue, due today, or coming up later this week. It appears when the list is unfiltered.

The **Dashboard** starts with what needs your attention: applications with no update for 30 or more days after you applied, roles in the interview stage, and open offers. Below that are your totals and recent applications.

Open a record from any view to see its details, notes, source listing, and next step. Choose **Edit application** to update its status, next step, or next-step date. A dated next step appears in the Calendar view. On narrow screens, the navigation becomes a menu, workspace controls reflow, and long company names and job titles wrap to stay readable.

## Run it locally

The local setup runs the production Next.js app and PostgreSQL in Docker. It is intended for one person on their own computer, not as a public or multi-user server. Docker must be installed and its local daemon running.

Prerequisites: Git, Node.js **22.23.4 or newer in the 22.x series** (`>=22.23.4 <23`), npm (included with Node.js), and Docker with Docker Compose.

```bash
git clone https://github.com/taejunoh/easy-job-application-tracker.git
cd easy-job-application-tracker
npm run setup
```

The first setup downloads and builds the app image, so it can take several minutes. Setup creates a local PostgreSQL database, applies migrations, and starts the app. It does not require `npm ci`, a separately installed PostgreSQL server, or manual secret generation on your computer.

Open the URL printed by setup (by default, `http://127.0.0.1:3000`), then add `/connect` to that same URL and enter the access token shown by this command:

```bash
npm run local:token
```

The token is a private web sign-in credential. Paste it only into your local `/connect` page. Never put it in the extension, a URL, a chat, a screenshot, or a commit.

## Save your first application

1. On the Dashboard, use the open **Add application** card and choose **URL**.
2. Paste a job posting URL and submit it. JobTracker can use page metadata without an AI key; a page that requires login or blocks fetching may not be readable.
3. Review the confirmation. Extraction can be incomplete: edit the title and company if needed. Title, company, and job URL are required to save.
4. Choose **Save Application** and find the result under **Applications**.

If URL extraction cannot provide enough information, **Paste Text** requires both the job description and its URL, plus a saved provider API key. AI requests use your selected provider account and may incur its usage charges. Manual entry is a validation-only tab, off by default; leave it off for normal use.

The Dashboard's **Add application** card is open by default; on other pages, use **+ Add application** to open it. Drafts survive navigation within the app, but not a browser refresh.

On narrow screens (768px wide or less), navigation becomes a menu and the Applications workspace reflows its filters and record detail for the smaller viewport.

## Keep your local data

The setup stores generated configuration and credentials in the ignored `.jobtracker/local.env` file, and application data in a Docker-managed PostgreSQL volume. Neither is committed to Git. Stop and restart the app without deleting either:

```bash
npm run local:stop   # stop containers; keep database and credentials
npm run local:start  # start again with the same data
npm run local:logs   # view app and database logs
```

Keep the configuration file and Docker volume together. In particular, losing the configuration also loses the `ENCRYPTION_SECRET`; without that exact secret, stored provider API keys cannot be decrypted. Do not delete either as a generic troubleshooting step.

To update a Git checkout, pull the new version and run `npm run setup` again. Choose a non-default port on the first setup with `npm run setup -- --port 3001`; the port is saved in local configuration and cannot be changed by a later setup retry. If that saved port is occupied, stop the service using that port and retry setup with the existing configuration. Do not delete `.jobtracker/local.env` to change ports or repair a startup problem. If Docker is unavailable, start its local daemon and retry. If setup reports invalid managed configuration, preserve the file and ask for help before changing it; setup intentionally does not overwrite existing credentials.

## Optional: Chrome extension

The web app works without Chrome or the extension. To use it, install Chrome 140 or newer, then:

1. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select this repository's `extension/` folder.
2. Copy the extension **ID** shown on its details card. In the repository, run `npm run local:extension -- <32-character-extension-ID>` using that exact ID. This adds the extension origin to local CORS settings and recreates the app container; it preserves your data.
3. Sign in to JobTracker, open **Settings → Chrome extension installations**, choose the matching extension origin, then choose **Create pairing code**.
4. Open a job posting, click the extension, enter the exact local JobTracker origin shown by setup and the one-time pairing code, then click **Connect**. For example, `http://127.0.0.1:3000` and `http://localhost:3000` are different origins; the host and port must match exactly. Approve Chrome's server-origin permission prompt if shown.

There are three different credentials: the **access token** signs in to the web app; a **pairing code** expires after ten minutes, can be used once, and connects the extension; an optional **provider API key** authorizes AI extraction with OpenAI, Google Gemini, or Anthropic. Never put the access token in the extension. Do not paste any credential into a URL, chat, or commit.

## Optional: resume matching and AI

Under **Settings**, upload a PDF or TXT resume and save settings to enable keyword comparisons against saved job descriptions. A profile URL is optional. For AI-assisted extraction, select a provider and save its API key under **Settings**. Basic URL metadata extraction does not require an AI key.

## More guidance

- [Manual development setup](docs/setup/manual.md) — host-installed PostgreSQL, environment variables, migrations, and detailed extension setup.
- [Development checks](docs/setup/manual.md#development-checks) — dependency audit when resuming work and README tests before pushing.
- [Deployment and operations overview](docs/setup/deployment.md) — production boundary and links to the authoritative operator runbook.
- [Merge and deployment checklist](docs/operations/production-runbook.md#merge-and-deployment-checklist) — approvals and commit-specific checks.
- [Production operations runbook](docs/operations/production-runbook.md) — authoritative production deployment, backup, recovery, and incident procedures.

## License

MIT

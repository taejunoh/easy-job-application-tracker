# Where your job search data goes

## Browser app

The [browser app](../browser-local/README.md) stores applications and résumé text in IndexedDB in your current browser profile. The storage belongs to the site's origin (protocol, hostname and port). Other pages on that origin can access the same storage. Use a trusted host and a private browser profile.

[Demo mode](../browser-local/README.md#try-the-demo) keeps fictional applications and edits in memory. Reload or exit to discard edits. It does not open the regular tracker database or offer imports, backups or AI requests.

Before switching browsers or clearing site data, download a JSON backup. Restoring it replaces the current records and résumé after confirmation. CSV exports include application data and omit résumé text. Keep both files private. Clearing site data leaves downloaded files on disk.

**Optional Gemini extraction** sends the posting text you paste to Google when you request extraction. The app does not add your saved résumé, notes or other applications to the request. It uses your key in the browser and leaves it out of persistent storage and backups. If you copy a prompt to another service, that service receives whatever you paste there.

## Self-hosted server

The [server edition](../README.md) receives your applications and résumé data and uses PostgreSQL for storage. The paired Chrome extension sends captured posting data to your server. Protect access to the server, database and backups. Clearing browser data or stopping the containers leaves server records in place.

When you submit a posting URL, the server can contact that website to retrieve the page, even without an AI key. Avoid links containing private tokens. With AI extraction enabled, the server can send posting text to your selected provider (OpenAI, Google Gemini or Anthropic) using the provider key saved on the server. Review the provider's data terms before processing confidential postings.

## Reporting problems publicly

Reproduce the issue with [fictional applications](templates/applications.csv). Replace the sample row before importing your own spreadsheet. In the browser app, open **Backup → Spreadsheet import and export** and check the preview before adding records.

Redact names, contact details, private links and credentials from screenshots and error text. Never post real exports, résumés, settings, raw logs, cookies, access tokens, pairing codes or API keys in a public issue.

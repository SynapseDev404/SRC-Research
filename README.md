# Student Research Collective

The existing website and account pages run together on a Node.js server. Better Auth stores users, password hashes, sessions, verification records, and rate limits in SQLite. Nodemailer delivers verification and password recovery messages through SMTP.

## Local setup

1. Install Node.js 24.15 or later and run `npm ci`.
2. Copy `.env.example` to `.env`. Generate a secret with the command below and paste the result into `BETTER_AUTH_SECRET`. Keep the same secret across restarts.
3. Start a local SMTP inbox such as Mailpit on port 1025, or configure your mail provider using the variables below.
4. Run `npm run build`, then `npm run migrate`, then `npm start`. Open [the local website](http://127.0.0.1:3000). Use the same hostname configured for the public origin.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| Variable | Purpose |
| --- | --- |
| BETTER_AUTH_URL | Public origin used for cookies, allowed origins, and email callbacks. Use HTTPS outside localhost. |
| BETTER_AUTH_SECRET | Random server-side secret, at least 32 characters. |
| DATABASE_PATH | SQLite file path. The default is ./data/src.sqlite. Use a private persistent volume when hosting. |
| HOST, PORT | Listening address and port. Defaults are 127.0.0.1 and 3000. |
| SMTP_HOST, SMTP_PORT | SMTP relay host and port. The example uses a local development inbox. |
| SMTP_SECURE | Set true for implicit TLS, usually on port 465. Port 587 normally uses false with STARTTLS. |
| SMTP_USER, SMTP_PASS | Relay credentials if authentication is required. |
| MAIL_FROM | Sender identity authorized by the relay. |

The migration command applies the installed Better Auth version’s schema to the configured database. Run it before first start and after reviewing dependency upgrades. Back up existing data before migrations. Serve the site through the Node process. A static host alone cannot serve its account endpoints. The rate limiter uses the immediate TCP peer address. Behind a reverse proxy, clients sharing that proxy also share its rate limit.

## Account flows

Use **Sign up** to register. Verify the emailed link, then log in. Repeated registrations for the same address trigger an existing-account email. Signing in with a correct password before verification sends a fresh verification link. **Remember me** selects a persistent cookie. Otherwise the browser receives a session cookie.

The profile menu opens **Your account**, which displays the verified email and lets members edit their full name or change their password. Password changes require the current password and revoke other sessions. Password recovery revokes existing sessions. The server checks the session before serving the account page.

## Tests

Run `npm run build`, `npx playwright install chromium`, and `npm test`. Alternatively, set `CHROMIUM_PATH` to an installed Chromium-compatible browser. The suite starts its own HTTP server, SMTP receiver, and temporary SQLite database. Set `SCREENSHOT_DIR` to save the six account views at 320, 768, and 1440 pixels.

## Files

| Files | Purpose |
| --- | --- |
| index.html, auth.js | Shared site shell, navigation, forms, validation, account actions |
| server.mjs | HTTP routes, authentication, database migrations, SMTP |
| tailwind.config.cjs | Original site design tokens and local CSS build |
| package.json, package-lock.json | Runtime, build, and test dependencies and commands |
| .env.example, .gitignore | Configuration template and private or generated file exclusions |
| playwright.config.mjs, tests/account.spec.mjs | End-to-end browser and email tests |
| README.md | Setup and operation |

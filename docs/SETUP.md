# Setup

All settings live in `.env`, which `npm run setup` creates. `npm run keys` asks for the keys below one at a time and saves them there. Restart the server after changing it. Never commit this file.

## Google sign-in

1. Open the [Google Cloud console](https://console.cloud.google.com/), create a project, and open **Google Auth Platform**.
2. Fill in the consent screen. Choose **External** and add your own address as a test user. Only `openid`, `email` and `profile` are used, so no scope review is needed.
3. Create a client of type **Web application**.
4. Add this authorized redirect URI: `http://localhost:3000/api/auth/google/callback`
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

While the app is in testing mode, only test users can sign in. Publish it on the same screen to open it to everyone.

## GitHub sign-in

1. Go to **GitHub > Settings > Developer settings > OAuth Apps > New OAuth App**.
2. Homepage URL: `http://localhost:3000`
3. Redirect URI: `http://localhost:3000/api/auth/github/callback`. Leave the other options as they are.
4. Copy the client ID, generate a secret, and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

For the deployed site, create a second app, so a leaked development secret cannot affect it.

## Email through Gmail

1. Turn on 2-Step Verification for the Gmail account that will send messages.
2. Create an [app password](https://myaccount.google.com/apppasswords).
3. Set these values:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=you@gmail.com
SMTP_PASS=the 16 character app password
```

Personal Gmail accounts have a daily sending limit. For a large contest, use a transactional email service. Any SMTP provider works with the same four settings.

## Admins and organizers

Addresses in `ADMIN_EMAILS` become admins when they sign up. Anyone can host unrated contests. Rated ones need the organizer role:

```powershell
npm run admin -- role some_handle organizer
```

## Database

The app uses PostgreSQL. With `DATABASE_URL` empty it runs an embedded copy in `data/pg`, which needs no installation and is meant for development. One process can use that folder at a time, so stop the dev server before `npm run admin`.

For a real server, for example a free [Neon](https://neon.com) project:

1. Create a project and copy its connection string. It starts with `postgresql://` and contains a password, so treat it as a secret.
2. Put it in `.env` as `DATABASE_URL=postgresql://...` and restart. Tables are created on the first start.

Connections to other machines always use TLS, and the certificate is checked. Table changes live in `MIGRATIONS` in `server/db.js`. Each runs once. To change the schema, add an entry instead of editing an old one.

## Deploying

The app needs a long-running process, a PostgreSQL database, and Docker for grading. A small Linux virtual machine plus a managed database fits. Serverless hosts and Streamlit hosting do not.

1. Install Node 24, Python 3.11+ and Docker. Clone the repository into `/opt/ml-lab`, then run `npm ci` and `npm run setup`.
2. Build the grading image: `docker build -f docker/sandbox.Dockerfile -t ml-lab-sandbox .`
3. In `.env`, set `APP_URL=https://your-domain`, `DATABASE_URL`, `SANDBOX_DRIVER=docker`, `TRUST_PROXY=1` and the email settings.
4. Run `npm run build`, then start the app with [deploy/ml-lab.service](../deploy/ml-lab.service), which also sets `NODE_ENV=production`.
5. Put HTTPS in front with [deploy/Caddyfile](../deploy/Caddyfile). Block the app's own port in the firewall.
6. Add the live redirect URLs at Google and GitHub.
7. Turn on backups at the database provider and keep a copy of `.env` somewhere separate. Without `DATA_KEY`, the encrypted fields cannot be recovered.

Being able to start containers is close to having root on that machine, so do not run anything else sensitive there. For stronger isolation, configure Docker to use gVisor.

Run one instance. The database is safe to share, but rate limits and the judging queue live in memory.

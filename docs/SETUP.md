# Setup

All settings live in `.env`, which `npm run setup` creates. Restart the server after changing it. Never commit this file.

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
3. Callback URL: `http://localhost:3000/api/auth/github/callback`
4. Copy the client ID, generate a secret, and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

A GitHub OAuth app has one callback URL, so create a second app for your deployed site.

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

## Deploying

The app needs a long-running process, a disk for SQLite, and Docker for grading. A small Linux virtual machine fits. Serverless hosts and Streamlit hosting do not.

1. Install Node 24, Python 3.11+ and Docker, then run `npm ci` and `npm run setup`.
2. Build the grading image: `docker build -f docker/sandbox.Dockerfile -t ml-lab-sandbox .`
3. In `.env`, set `NODE_ENV=production`, `APP_URL=https://your-domain`, `SANDBOX_DRIVER=docker`, `TRUST_PROXY=1` and the email settings.
4. Run `npm run build`, then `npm start` under a process manager such as systemd.
5. Put a reverse proxy with HTTPS in front, for example Caddy. Expose only the proxy, not the app's port.
6. Update the redirect URLs at Google and GitHub.
7. Back up `data/` and `.env` separately. Without `DATA_KEY`, the encrypted fields cannot be recovered.

Being able to start containers is close to having root on that machine, so do not run anything else sensitive there. For stronger isolation, configure Docker to use gVisor.

Run a single instance. Rate limits and the judging queue live in memory.

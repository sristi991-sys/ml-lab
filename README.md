# ML Lab

Learn machine learning by writing the algorithms yourself. Solve a problem, get told which mistake you made, keep a streak, and compete in contests that anyone can host.

## Run it

You need [Node.js 24+](https://nodejs.org) and [Python 3.11+](https://www.python.org/downloads/).

```powershell
npm install
npm run setup
npm run dev
```

Open http://localhost:3000. `npm run setup` creates the Python environment and a `.env` file with fresh secrets.

It works before you configure anything. The database is an embedded PostgreSQL until you set `DATABASE_URL`. Without email settings, messages such as the sign-up link are saved in `data/outbox`. To switch on Google and GitHub sign-in, Gmail and a database server, follow [docs/SETUP.md](docs/SETUP.md).

| Command | What it does |
|---|---|
| `npm run dev` | Development server. The interface updates as you edit; restart it after changing `server/` |
| `npm test` | API, sign-in, contest, streak and rating tests |
| `npm run test:py` | Challenge, feedback and sandbox tests |
| `npm run build` then `npm start` | Serve the production build |
| `npm run admin -- role <handle> organizer` | Let someone host rated contests |

## What is in it

**Learning.** Five algorithms: linear regression, K-means, logistic regression, backpropagation and self-attention. Each has theory, derivations, starter code, a reference solution, an interactive visualizer, and a separate debugging exercise built around one realistic bug. The backpropagation visualizer steps through forward, loss, backward and update, and checks its gradients against PyTorch autograd.

**Practice.** A Python editor with saved drafts, sample runs, submissions, a problem of the day, points, a yearly activity calendar, streaks with freezes, profiles and leaderboards.

**Contests.** Anyone can host. Public or invite-only, partial or all-or-nothing scoring, live standings, penalties, announcements, CSV export and Codeforces-style ratings. Hosts can write their own problems.

**Email.** Registration confirmations with a calendar file, reminders a day and an hour before the start, schedule changes, cancellations and results. Messages are queued in the database, retried, and sent once.

## How the grader works

```
submission -> static check -> sandboxed worker (inputs only) -> trusted judge -> verdict and explanation
```

- **The learner's code never sees an expected answer.** The worker gets inputs and returns plain values. A separate process compares them, so printing "passed" or tampering with the test runner achieves nothing.
- **Wrong answers are diagnosed.** For each test the judge also knows what common bugs would output: a flipped sign, a missing mean, a softmax over the wrong axis. If the output matches one, the learner is told which.
- **Edge cases are deliberate.** One exact gradient step catches scaling errors that thousands of epochs would hide. Scores of ±1000 catch overflow. A batch size different from the sequence length catches axis mistakes. Other tests cover empty clusters, ties, invalid shapes, mutated inputs and slow Python loops.
- **References are checked independently.** Backpropagation is compared with autograd and finite differences, attention with PyTorch's own function, and linear regression with least squares.

## Security

What is protected, and how:

| Data | Protection |
|---|---|
| Traffic | HTTPS is required in production, with HSTS |
| Private notes | End-to-end encrypted in the browser. The server cannot read them |
| Emails, submitted code, hidden tests | AES-256-GCM in the database. Emails are looked up by keyed hash |
| Passwords | scrypt with a salt per user. OAuth tokens are never stored |
| Sessions | HttpOnly, SameSite cookies. Ids are hashed in the database and can be revoked |
| Sign-in | Every account confirms its email and has a password, including those that use Google or GitHub. OAuth uses state and PKCE. Rate limits per account and address |
| Pages | Strict Content Security Policy, origin checks, HTML disabled in user-written text |

**Submissions are not end-to-end encrypted, and cannot be.** The server has to read code to grade it and scores to rank them. Anyone holding `DATA_KEY` can decrypt those fields, so keep it out of the repository and away from database backups.

**The local sandbox is for your own machine only.** It has time and memory limits, no child processes, an import allowlist and an audit hook, but determined Python code can escape that kind of sandbox. The server refuses to start in production unless `SANDBOX_DRIVER=docker`.

## Layout

```
challenges/   theory, statements, starters, solutions and tests for each algorithm
grader/       judge.py (trusted), worker.py (sandboxed), sandbox.py (local and Docker)
server/       Express API: auth, problems, contests, email, ratings, streaks
web/src/      React interface and visualizers
tests/        test_*.py for the grader, *.test.js for the server
deploy/       systemd and Caddy files for a Linux server
```

To add a challenge, copy a folder in `challenges/`, then add its slug to `tests/conftest.py`. The tests confirm that the solution passes and that the planted bug is caught and named.

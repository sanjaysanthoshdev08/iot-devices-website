# Deployment checklist (do this LAST)

Deployment is the final step. Do **not** deploy before every item in section 1 is finished and checked.

## 1. Before deploying (all must be done)
- [ ] ESP32 board tested end to end (readings arrive, alerts fire, offline/online detection).
- [ ] Every system and page re-checked: login, Google sign-in, device access, dashboard, alerts, CSV report, accounts.
- [ ] Alert / password-reset email works (free Brevo account, see `docs/EMAIL_SETUP.md`).
- [ ] Test systems (`halo1200-100` … `halo1200-103`) and sample accounts deleted (ask first; cannot be undone).
- [ ] Privacy Policy and Terms pages read and approved (`/privacy`, `/terms`); "(Company Name)" in the footer replaced.

## 2. Strong secrets (on the server)
```
node scripts/make-secrets.js --origin https://your-domain
```
Creates `.env` with a random database password, login key and administrator passwords (never printed, git-ignored).
Open `.env` to read the administrator emails/passwords and keep a safe copy. It will not overwrite an existing `.env`.

## 3. Google sign-in (Google Cloud → Google Auth Platform)
- Branding: logo, app name `HYKON`, support email, Privacy / Terms links, authorized domain.
- Audience: **Publish app** (otherwise only test users can sign in).
- Clients → Web client → Authorized JavaScript origins: add `https://your-domain`.
- Google sign-in on phones only works on `localhost` or a real `https://` domain.

## 4. Start
```
docker compose up -d --build
```
(see `.env.example`; with email: add `-f docker-compose.mail.yml`). Put the website behind `https` (Nginx / hosting provider).
The backend's `/api/v1/auth/login` and `/auth/google` are rate limited per address; behind a proxy make sure the proxy
passes the real client address so one customer's mistakes do not block everyone.

## 5. After deploying
- Log in as the administrator, change nothing else, and check `/actuator/health` answers UP.
- Take a first backup (`docs/BACKUP_AND_RESTORE.md`).

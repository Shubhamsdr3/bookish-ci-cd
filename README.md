# Bookish Builds

Bookish Builds is a web page for starting the QA and Release workflows in [bookish-app](https://github.com/Shubhamsdr3/bookish-app).

Only people who already have write access on `bookish-app` can start a build.

## How it works

1. The user signs in with GitHub.
2. The login service exchanges the GitHub one-time code for a user access token.
3. The browser keeps that token in `sessionStorage` until the tab closes or the user logs out.
4. The browser calls the GitHub Actions API with that token.

The login service does not start builds. It only signs the user in.

## Folders

```text
web/                 React page on Firebase Hosting
login-service/       Node service on Cloud Run
firebase.json        Hosting settings. /api goes to the login service.
.github/workflows/   Tests on pull requests. Deploy after a push to master.
```

## Run locally

1. Copy `login-service/.env.example` to `login-service/.env`.
2. Fill in the GitHub App client ID and client secret.
3. Set `SESSION_SECRET` to a random string of at least 32 characters.
4. Start the login service:

```bash
cd login-service
npm ci
npm run dev
```

5. Start the web app in another terminal:

```bash
cd web
npm ci
npm run dev
```

6. Open http://localhost:5173.

The Vite dev server sends `/api` to the login service on port 8080.

## Tests

```bash
cd login-service && npm test
cd web && npm test
```

## GitHub App

Create a GitHub App and install it on `Shubhamsdr3/bookish-app`.

- Callback URL: `http://localhost:5173/api/auth/callback` for local use, and `https://YOUR_HOSTING_DOMAIN/api/auth/callback` for the hosted site.
- Repository permissions:
  - Actions: Read and write
  - Contents: Read-only
  - Metadata: Read-only

Actions lets the signed-in user start and read workflow runs. Contents lets the page list branches and find the QA APK.

## Login flow

1. `GET /api/auth/login` stores a `state` value and a PKCE verifier in the encrypted `__session` cookie. It then sends the user to GitHub.
2. GitHub returns to `GET /api/auth/callback`.
3. The login service checks `state` and exchanges the one-time code.
4. The login service stores the user token in `__session` for two minutes and sends the user back to `/`.
5. The page calls `POST /api/auth/token` and moves the token into `sessionStorage`.

The token is not placed in the URL. The refresh token is not kept.

## Deploy

The deploy job in `.github/workflows/deploy.yml` runs after a push to `master` only when the repository variable `GCP_PROJECT_ID` is set.

Set these repository variables:

- `GCP_PROJECT_ID`
- `GCP_WORKLOAD_IDENTITY_PROVIDER`
- `GCP_SERVICE_ACCOUNT`
- `GITHUB_CLIENT_ID`
- `APP_ORIGIN`

Create these Secret Manager secrets:

- `GITHUB_CLIENT_SECRET`
- `SESSION_SECRET`

Create an Artifact Registry repository named `bookish` in `asia-south1`.

Set the Firebase project in `.firebaserc`.

The Cloud Run service is named `bookish-login` in `asia-south1`.

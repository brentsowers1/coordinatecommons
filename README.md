# Coordinate Commons

Coordinate Commons is a React single-page application for tracking places a person has visited. It displays interactive Google Maps boundaries for US states, Canadian provinces, and countries. Visitors can explore and mark places locally; signed-in users can save their visited-place records through the Coordinate Commons API and view totals on their My Page.

This is served up at https://coordinatecommons.com/app. 

This is the second version of the app - vibe coded with a combination of Claude Code and Kiro on and off throughout 2025 and 2026. THis mostly used Claude Sonnet 5.0 in the early stages, then GPT Luna and Terra 5.6 later. The code for the original version that I built manually in 2020 and 2021 is at https://github.com/brentsowers1/coordinatecommons-frontend. The lambdas that this calls are up at https://github.com/brentsowers1/coordinatecommons-backend.

## Prerequisites

- Node.js **20.19.0 or later**, or **22.12.0 or later**
- npm (included with Node.js)
- A Google Maps JavaScript API key
- Coordinate Commons Cognito and Visit Record API settings if you need sign-in and saved-visit functionality

## Setup

1. Clone the repository and open its directory.
2. Install the locked dependency versions:

   ```sh
   npm ci
   ```

3. Copy `.env.example` to `.env` (or `.env.local`) and replace the example values:

   ```sh
   cp .env.example .env
   ```

   Configure these values:

   | Variable | Purpose |
   | --- | --- |
   | `VISIT_RECORD_API_BASE_URL` | Base URL for the Visit Record API. |
   | `GOOGLE_MAPS_API_KEY` | Google Maps JavaScript API key. |
   | `COGNITO_USER_POOL_ID` | AWS Cognito user pool ID. |
   | `COGNITO_CLIENT_ID` | AWS Cognito app client ID. |
   | `COGNITO_REGION` | AWS region for the user pool. Defaults to `us-east-1`. |

   The Maps key is client-visible by design. Restrict it by HTTP referrer in Google Cloud Console. A production-only key will not work from `localhost`; for local development, place a key that permits `localhost` in `.env.development.local`. That file overrides the Maps key for `npm run dev` and the end-to-end suite without being used by a production build.

4. Start the development server:

   ```sh
   npm run dev
   ```

   Vite prints the local URL, normally `http://localhost:5173`.

## npm commands

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Vite development server with hot module replacement. |
| `npm test` | Runs the Jest unit and component test suite. |
| `npm run lint` | Lints the project with ESLint. |
| `npm run build` | Runs ESLint, then creates an optimized production build in `dist/`. |
| `npm run preview` | Serves the existing production build locally. Run `npm run build` first. |
| `npm run test:e2e` | Builds the app in development mode, serves the built files on port 5173, and runs the Playwright end-to-end suite in Chromium. |

## End-to-end testing

The Playwright tests are real integration tests. They load the live Google Maps JavaScript API, the county boundary API and the Visit Record API, and sign in through Cognito. They mark and unmark real visited states and counties for the test account. Use a dedicated test account, not a personal account.

| Spec | Covers | Needs credentials |
| --- | --- | --- |
| `toggleVisitedStatePersists.spec.js` | Marking a US state, persistence across reloads, My Page counts | Yes |
| `toggleVisitedCountyPersists.spec.js` | Marking a US county, persistence, My Page county table, shared county view | Yes |
| `toggleVisitedCountyPersists.spec.js` (borders) | County and state borders, hover and marks while zooming, panning and crossing the minimum zoom | No |
| `myPageSharing.spec.js` | My Page Edit, View and Share Link actions, and what a signed-out visitor sees on a shared link | Yes, except the unknown-user tests |

The suite serves the app on port 5173, not Vite preview's default 4173. The county and CORS-preflight Lambdas accept only the origins in the SAM template's `AllowedOrigins` parameter (the production domains, `http://localhost:5173` and `http://127.0.0.1:5173`). Any other origin makes every county request fail. Stop `npm run dev` before running the suite, since both use that port.

The backend is behind an AWS WAF rule of about 300 requests per source IP per 5 minutes. A full run makes roughly 90 counted requests plus CORS preflights, so **three or four runs within five minutes get your IP blocked**. A blocked request gets a 403 with no CORS headers, which the browser reports only as `net::ERR_FAILED`, so tests fail with errors like "Your visited places could not be loaded". Before anything runs, `e2e/globalSetup.js` makes one request and stops with an explanation if it gets a 403. If you hit the block, wait about five minutes without running anything, since every attempt while blocked extends it.

The specs share one test account and change its data, so Playwright runs them one at a time. The run has a 6 minute ceiling (`globalTimeout` in `playwright.config.js`) and a full run normally takes about a minute.

Shared links (`/places/<username>/<category>`) first look the username up through `GET /user-attribute-public`, which reads the backend's `UserAttributes` table. The test account needs a row there, which is created only by `POST /user-attribute`. Without it the shared-link steps fail up front with a message saying so.

Before the first run, install Playwright's Chromium browser:

```sh
npx playwright install chromium
```

Create `e2e/.env.e2e-credentials.local` from its example file and provide credentials for the dedicated Cognito account:

```sh
cp e2e/.env.e2e-credentials.example e2e/.env.e2e-credentials.local
```

Then run:

```sh
npm run test:e2e
```

The test also needs the application settings described in [Setup](#setup), including a `GOOGLE_MAPS_API_KEY` that allows requests from `http://localhost:5173`. Put that local-development key in `.env.development.local`.

## Production build

Create the static production files with:

```sh
npm run build
```

Deploy the contents of `dist/` to a static host. The application reads its configuration at build time, so set the required environment values before building for each deployment environment.

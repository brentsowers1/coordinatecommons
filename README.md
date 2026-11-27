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
| `npm run test:e2e` | Builds the app in development mode, serves the built files on port 4173, and runs the Playwright end-to-end suite in Chromium. |

## End-to-end testing

The Playwright test is a real integration test. It loads the live Google Maps JavaScript API, signs in through Cognito, and creates then removes a visited-state record through the configured Visit Record API. Use a dedicated test account, not a personal account.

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

The test also needs the application settings described in [Setup](#setup), including a `GOOGLE_MAPS_API_KEY` that allows requests from `http://localhost:4173`. Put that local-development key in `.env.development.local`.

## Production build

Create the static production files with:

```sh
npm run build
```

Deploy the contents of `dist/` to a static host. The application reads its configuration at build time, so set the required environment values before building for each deployment environment.

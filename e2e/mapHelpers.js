// Shared helpers for the Playwright e2e specs in this directory. This file
// is intentionally not named `*.spec.js`, so Playwright does not treat it as
// a test file.
//
// Everything here drives the REAL running app (production bundle served by
// `vite preview`) against the REAL backend and the REAL Google Maps API, in
// the same way `toggleVisitedStatePersists.spec.js` always has.

const { expect } = require('@playwright/test');

// Duplicated from src/components/GoogleMapCanvas.jsx's INITIAL_MAP_CENTER /
// INITIAL_MAP_ZOOM: that module is a `.jsx` React component, which
// Playwright's plain-Node test runner cannot import without the app's
// JSX/Babel transform. MUST stay in sync with GoogleMapCanvas.jsx.
const INITIAL_MAP_CENTER = { lat: 44, lng: -100 };
const INITIAL_MAP_ZOOM = 3;

// Duplicated from src/components/resolveFillColor.js, for the same reason.
// MUST stay in sync with resolveFillColor.js.
const VISITED_FILL_COLOR = '#2e7d32';
const NOT_VISITED_FILL_COLOR = '#9e9e9e';

/**
 * Web Mercator "world coordinate" projection (the one Google Maps uses
 * internally): `{ lat, lng }` to an unscaled point in a 256x256 world.
 */
function projectToWorldPoint(lat, lng) {
  const sinY = Math.max(-0.9999, Math.min(0.9999, Math.sin((lat * Math.PI) / 180)));
  const x = 128 + lng * (256 / 360);
  const y = 128 - 0.5 * Math.log((1 + sinY) / (1 - sinY)) * (256 / (2 * Math.PI));
  return { x, y };
}

/**
 * Converts a `{ lat, lng }` into a pixel offset within the map container,
 * given the map's center, zoom and the container's rendered size.
 */
function latLngToContainerPixel(lat, lng, view, containerWidth, containerHeight) {
  const scale = Math.pow(2, view.zoom);
  const worldPoint = projectToWorldPoint(lat, lng);
  const centerWorldPoint = projectToWorldPoint(view.lat, view.lng);
  return {
    x: containerWidth / 2 + (worldPoint.x - centerWorldPoint.x) * scale,
    y: containerHeight / 2 + (worldPoint.y - centerWorldPoint.y) * scale,
  };
}

/**
 * Page (viewport) coordinates of `{ lat, lng }` for a map showing `view`
 * (`{ lat, lng, zoom }`, the center and zoom). Uses the map canvas's real
 * rendered bounding box rather than a hardcoded size.
 */
async function latLngToPagePosition(page, latLng, view) {
  const boundingBox = await page.getByTestId('google-map-canvas').boundingBox();
  const pixel = latLngToContainerPixel(
    latLng.lat,
    latLng.lng,
    view,
    boundingBox.width,
    boundingBox.height
  );
  return { x: boundingBox.x + pixel.x, y: boundingBox.y + pixel.y };
}

/**
 * Inverse of `latLngToPagePosition`: the `{ lat, lng }` under page
 * (viewport) coordinates `(x, y)` for a map showing `view`.
 */
async function pagePositionToLatLng(page, position, view) {
  const boundingBox = await page.getByTestId('google-map-canvas').boundingBox();
  const scale = Math.pow(2, view.zoom);
  const center = projectToWorldPoint(view.lat, view.lng);
  const worldX = center.x + (position.x - boundingBox.x - boundingBox.width / 2) / scale;
  const worldY = center.y + (position.y - boundingBox.y - boundingBox.height / 2) / scale;
  const lng = (worldX - 128) * (360 / 256);
  const sinY = Math.tanh((128 - worldY) * ((2 * Math.PI) / 256));
  const lat = (Math.asin(sinY) * 180) / Math.PI;
  return { lat, lng };
}

/**
 * Reads the map's real current center and zoom from the "Open this area in
 * Google Maps" link the Maps API renders inside the map (its `ll=lat,lng`
 * and `z=zoom` query parameters). The app exposes no map handle on
 * `window`, and this keeps the tests black-box. Returns `null` if the link
 * is not present yet.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ lat: number, lng: number, zoom: number } | null>}
 */
async function readMapView(page) {
  const href = await page
    .getByTestId('google-map-canvas')
    .locator('a[href*="maps.google.com/maps?"]')
    .first()
    .getAttribute('href', { timeout: 5_000 })
    .catch(() => null);
  if (!href) {
    return null;
  }
  const params = new URL(href).searchParams;
  const [lat, lng] = (params.get('ll') || '').split(',').map(Number);
  const zoom = Number(params.get('z'));
  return [lat, lng, zoom].every(Number.isFinite) ? { lat, lng, zoom } : null;
}

/**
 * Waits until the map's reported view satisfies `predicate`, then returns
 * it. The link updates asynchronously after a pan/zoom settles.
 */
async function waitForMapView(page, predicate, description) {
  let latest = null;
  await expect
    .poll(
      async () => {
        latest = await readMapView(page);
        return latest !== null && predicate(latest);
      },
      { timeout: 15_000, message: `map view to be: ${description}` }
    )
    .toBe(true);
  return latest;
}

/**
 * Reads the painted color at page coordinates `(x, y)` off whichever
 * visible `<canvas>` contains it, as the most common `#rrggbb` in a small
 * square neighborhood (so one anti-aliased pixel can't make a flaky read).
 * Returns `null` if no canvas contains the point.
 *
 * `google.maps.Polygon` and Data-layer overlays are painted onto the map's
 * `<canvas>` layers (not SVG), so the real rendered color is only available
 * from canvas pixels.
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} x
 * @param {number} y
 * @param {number} [sampleSize]
 * @returns {Promise<string | null>}
 */
async function getPolygonFillColorAtPoint(page, x, y, sampleSize = 5) {
  // Runs inside the browser page, where `document` is the real DOM global.
  return page.evaluate(
    ({ x, y, sampleSize }) => {
      // eslint-disable-next-line no-undef
      const canvases = Array.from(document.querySelectorAll('canvas'));
      const colorCounts = new Map();

      for (const canvas of canvases) {
        const rect = canvas.getBoundingClientRect();
        const containsPoint =
          x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
        if (!containsPoint || rect.width === 0 || rect.height === 0) {
          continue;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          continue;
        }
        const localX = Math.round(((x - rect.left) / rect.width) * canvas.width);
        const localY = Math.round(((y - rect.top) / rect.height) * canvas.height);
        const offset = Math.floor(sampleSize / 2);
        const startX = Math.max(0, localX - offset);
        const startY = Math.max(0, localY - offset);
        const data = ctx.getImageData(startX, startY, sampleSize, sampleSize).data;
        for (let i = 0; i < data.length; i += 4) {
          const hex = `#${[data[i], data[i + 1], data[i + 2]]
            .map((channel) => channel.toString(16).padStart(2, '0'))
            .join('')}`;
          colorCounts.set(hex, (colorCounts.get(hex) || 0) + 1);
        }
      }

      if (colorCounts.size === 0) {
        return null;
      }
      let mostCommonColor = null;
      let highestCount = -1;
      for (const [color, count] of colorCounts) {
        if (count > highestCount) {
          mostCommonColor = color;
          highestCount = count;
        }
      }
      return mostCommonColor;
    },
    { x, y, sampleSize }
  );
}

/**
 * Compares two `#rrggbb` colors with a small per-channel tolerance:
 * canvas/color-space rounding shifts sampled pixels by a unit or two.
 */
function isMatchingFillColor(actualHexColor, expectedHexColor) {
  if (actualHexColor == null) {
    return false;
  }
  const toChannels = (hex) => {
    const normalized = hex.toLowerCase().replace('#', '');
    return [0, 2, 4].map((start) => parseInt(normalized.slice(start, start + 2), 16));
  };
  const actualChannels = toChannels(actualHexColor);
  const expectedChannels = toChannels(expectedHexColor);
  const CHANNEL_TOLERANCE = 4;
  return actualChannels.every(
    (channel, index) => Math.abs(channel - expectedChannels[index]) <= CHANNEL_TOLERANCE
  );
}

/**
 * Asserts the rendered fill color at page position `(x, y)` matches
 * `expectedColor`. Polls: the overlay recolors from a React effect, which is
 * not synchronous with other UI updates such as the info panel text.
 */
async function expectPolygonColor(page, { x, y }, expectedColor) {
  await expect
    .poll(async () => isMatchingFillColor(await getPolygonFillColorAtPoint(page, x, y), expectedColor), {
      timeout: 10_000,
      message: `fill color at (${Math.round(x)}, ${Math.round(y)}) to be ${expectedColor}`,
    })
    .toBe(true);
}

/**
 * Waits for Map_View to reach its ready state: no map-view-error, the
 * google-map-canvas visible, and its Maps-API-injected `.gm-style` visible.
 */
async function waitForMapReady(page) {
  await expect(page.getByTestId('map-view-error')).not.toBeVisible();
  const mapCanvas = page.getByTestId('google-map-canvas');
  await expect(mapCanvas).toBeVisible({ timeout: 20_000 });
  await expect(mapCanvas.locator('.gm-style')).toBeVisible({ timeout: 20_000 });
  return mapCanvas;
}

/**
 * Logs in via the real UI. A signed-out visitor reaches the login form
 * through the login-prompt banner (the top nav only renders for signed-in
 * users). A same-tab reload may restore the Cognito session from
 * sessionStorage, in which case pass `reusePersistedSession` to assert the
 * restored session instead of submitting the form again. Waits for the map
 * to reach its ready state afterward.
 */
async function logIn(page, username, password, { reusePersistedSession = false } = {}) {
  if (reusePersistedSession) {
    await expect(page.getByTestId('nav-logout-link')).toBeVisible({ timeout: 10_000 });
    await waitForMapReady(page);
    return;
  }

  await page.getByTestId('login-prompt-login-link').click();
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();

  // Fail with the actual reason when Cognito rejects the login, instead of
  // waiting out a timeout on a logout link that will never appear.
  // The login form's own error is a `role="alert"` inside the form. Scope to
  // it: once signed in, other alerts can appear on the map page (for example
  // "visited places could not be loaded"), and an unscoped alert locator would
  // match both and fail with a strict-mode error instead of the real cause.
  const loggedIn = page.getByTestId('nav-logout-link');
  const loginError = page.locator('form').getByRole('alert');
  await expect(loggedIn.or(loginError).first()).toBeVisible({ timeout: 20_000 });
  if (!(await loggedIn.isVisible())) {
    throw new Error(
      `Login was rejected by the app: "${(await loginError.first().textContent()).trim()}" ` +
        'Check that E2E_TEST_USERNAME / E2E_TEST_PASSWORD in ' +
        'e2e/.env.e2e-credentials.local belong to an account in the Cognito ' +
        'user pool the app is built against (COGNITO_USER_POOL_ID in .env).'
    );
  }
  await waitForMapReady(page);
  // A signed-in map that cannot load the user's places means every later
  // assertion would be about missing data, not the feature under test. Say
  // so directly. The usual cause is the backend's WAF rate limit blocking
  // this IP after several runs in a short time.
  const loadError = page.getByTestId('visited-states-load-error');
  await page.waitForTimeout(500);
  if (await loadError.isVisible()) {
    throw new Error(
      'Signed in, but the map reports "Your visited places could not be loaded." The ' +
        'backend call failed. If a recent run made many requests, the backend WAF ' +
        '(about 300 requests per IP per 5 minutes) may be blocking this IP: wait about ' +
        '5 minutes without running anything, then rerun.'
    );
  }
}

/**
 * Reads a numeric visited-place count from My Page. The count starts as an
 * em dash while the category loaders are running, so wait for digits.
 *
 * @param {import('@playwright/test').Page} page
 * @param {'us-state' | 'us-county' | 'canada-state' | 'country'} placeCategory
 * @returns {Promise<number>}
 */
async function readMyPageVisitedCount(page, placeCategory) {
  const count = page.getByTestId(`my-page-visited-count-${placeCategory}`);
  await expect(count).toHaveText(/^\d+$/, { timeout: 20_000 });
  return Number((await count.textContent()).trim());
}

/** Opens My Page from the top nav and waits for it to render. */
async function openMyPage(page) {
  await page.getByTestId('nav-my-page-link').click();
  await expect(page).toHaveURL(/\/mypage\/?$/);
  await expect(page.getByTestId('my-page')).toBeVisible();
}

/** Returns to the map from the top nav and waits for it to be ready. */
async function openHome(page) {
  await page.getByTestId('nav-home-link').click();
  await expect(page).toHaveURL(/\/?$/);
  await waitForMapReady(page);
}

/** Selects a place category from the top nav's My Places dropdown. */
async function selectPlaceCategory(page, placeCategory) {
  await page.getByTestId('my-places-control').click();
  await page.getByTestId(`my-places-option-${placeCategory}`).click();
  await waitForMapReady(page);
}

/**
 * Reads one value from the env files Vite loads for `--mode development`
 * (the mode playwright.config.js builds with), later files winning.
 */
function readAppEnvValue(name) {
  const fs = require('fs');
  const path = require('path');
  let value = null;
  for (const fileName of ['.env', '.env.local', '.env.development', '.env.development.local']) {
    const filePath = path.join(__dirname, '..', fileName);
    if (!fs.existsSync(filePath)) continue;
    for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
      const match = new RegExp(`^${name}=(.*)$`).exec(line.trim());
      if (match) value = match[1].trim();
    }
  }
  return value;
}

/**
 * Fails fast, with the actual reason, unless the account's shared links can
 * work. A shared link `/places/<username>/<category>` first resolves the
 * username to a user id through the public `/user-attribute-public` lookup,
 * which reads the backend's UserAttributes table. That row is created only by
 * `POST /user-attribute` (SaveUserAttribute). Without it the lookup returns
 * 500 "No user attributes found" and the shared page shows a load error, so
 * every later step would just time out waiting for a response.
 *
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {string} username
 */
async function assertSharedLinkLookupWorks(request, username) {
  const baseUrl = readAppEnvValue('VISIT_RECORD_API_BASE_URL');
  if (!baseUrl) {
    throw new Error('VISIT_RECORD_API_BASE_URL is not set in .env, so the shared-link lookup cannot be checked.');
  }
  const response = await request.get(
    `${baseUrl}/user-attribute-public?username=${encodeURIComponent(username)}`
  );
  if (response.status() !== 200) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `Shared links cannot work for "${username}": the public username lookup returned ` +
        `${response.status()} ${body.slice(0, 120)}. The backend's UserAttributes table has no ` +
        'row for this account. That row is created only by POST /user-attribute ' +
        '(SaveUserAttribute), which the frontend does not call.'
    );
  }
}

/**
 * Client-side navigation to `path` without a full page load, used for
 * nested URLs: `vite preview` has no production-host-style SPA fallback for
 * them, so a plain `page.goto('/places/...')` would 404. This drives the
 * same `popstate` path the app's own back/forward handling uses.
 */
async function navigateWithinApp(page, path) {
  await page.evaluate((nextPath) => {
    globalThis.window.history.pushState({}, '', nextPath);
    globalThis.window.dispatchEvent(new globalThis.PopStateEvent('popstate'));
  }, path);
}

module.exports = {
  INITIAL_MAP_CENTER,
  INITIAL_MAP_ZOOM,
  VISITED_FILL_COLOR,
  NOT_VISITED_FILL_COLOR,
  projectToWorldPoint,
  latLngToContainerPixel,
  latLngToPagePosition,
  pagePositionToLatLng,
  readMapView,
  waitForMapView,
  getPolygonFillColorAtPoint,
  isMatchingFillColor,
  expectPolygonColor,
  waitForMapReady,
  logIn,
  readMyPageVisitedCount,
  openMyPage,
  openHome,
  selectPlaceCategory,
  assertSharedLinkLookupWorks,
  readAppEnvValue,
  navigateWithinApp,
};

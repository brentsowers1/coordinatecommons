// End-to-end integration test: does marking/unmarking a state as visited
// actually round-trip through the REAL Visit_Record_API and REAL Cognito
// user pool?
//
// This file covers two things, not one: the very first `page.goto('/')` +
// `waitForMapReady(page)` below also carries a `toHaveTitle` check --
// together, the same "app loads, boots Google Maps, and renders no error
// UI" smoke assertion that used to live in its own separate file/test
// (formerly `e2e/mapLoads.spec.js`, since merged into this one). It's
// folded into this test's own first navigation, rather than kept as its
// own file with its own `page.goto`, specifically to share ONE initial
// navigation across both concerns instead of paying for two separate
// navigations (and two separate real Google Maps API loads) across two
// files -- this suite makes real, non-mocked network calls, so minimizing
// how many times it boots the real Maps API matters for run time and API
// usage.
//
// Beyond that shared first navigation, this test additionally drives the
// real LoginForm against a real Cognito test account, clicks a real state
// polygon to mark it visited, reloads the page and logs in again to prove
// the mark was actually persisted server side (not just an in-memory
// optimistic update), then repeats the same proof for unmarking. None of
// this is mocked -- a mocked backend would just reintroduce the "passes
// without proving the real integration works" gap this suite exists to
// close.
//
// At each of those mark/unmark/reload points, this test checks THREE
// independent things, not just one or two: the State_Info_Panel's text,
// the actual rendered color of the real `google.maps.Polygon` overlay at
// that point on the map (via `getPolygonFillColorAtPoint`, sampling real
// canvas pixel data -- see that function's own comment for what was found
// when investigating how Google actually renders that color in the DOM),
// AND that the target state shows up in the correct column of the
// `VisitedStatesLists` component rendered below the map (via
// `expectVisitedStatesListsShow`). Checking only the info panel's text
// would miss a real bug where the panel updates correctly but the polygon
// itself never repaints; checking only the info panel and polygon would
// separately miss a real bug where the map/panel update correctly but the
// independent below-the-map lists component never syncs at all, or -- the
// specific failure mode `expectVisitedStatesListsShow` is written to catch
// -- syncs incorrectly by showing the state in both lists or in neither
// one (see `partitionRegionsByVisited.js`'s Property 22 guarantee that
// every region appears in exactly one of the two lists).
//
// Credentials: this test requires a real Cognito user pool account's
// username/password, supplied via `e2e/.env.e2e-credentials.local` (see
// `e2e/.env.e2e-credentials.example` and `e2e/loadTestCredentials.js`).
// Nobody writing this test has (or fabricated) real credentials -- if that
// file's values are still empty, `loadTestCredentials()` throws a clear,
// actionable error before any browser automation starts, rather than
// letting the test limp into a confusing generic login failure.
//
// Real-backend mutation warning: this test actually marks and unmarks a
// real Visited_State record for whichever account the supplied credentials
// belong to. Use a dedicated test account, not a personal one.

const { test, expect } = require('@playwright/test');
const { loadTestCredentials } = require('./loadTestCredentials');

// Duplicated from src/components/GoogleMapCanvas.jsx's own
// `INITIAL_MAP_CENTER`/`INITIAL_MAP_ZOOM` exports rather than imported: that
// module is JSX-free at the top (the constants themselves are plain
// objects/numbers) but the file as a whole is a `.jsx` React component
// module (imports `react`, uses `React.useRef`/`React.useEffect`, exports a
// component that returns JSX) -- pulling it into this plain-Node Playwright
// test would require the same JSX/React transform this app's own Babel
// config applies to app source, which Playwright's test runner does not
// apply by default. Duplicating just the two plain-value constants here
// avoids adding that transform pipeline to the e2e suite for two numbers.
// MUST stay in sync with GoogleMapCanvas.jsx's INITIAL_MAP_CENTER/
// INITIAL_MAP_ZOOM.
const INITIAL_MAP_CENTER = { lat: 44, lng: -100 };
const INITIAL_MAP_ZOOM = 3;

// Duplicated from src/components/resolveFillColor.js's own
// `VISITED_FILL_COLOR`/`NOT_VISITED_FILL_COLOR` exports, for the same
// plain-Node-can't-`require`-an-ES-module reason documented immediately
// above for `INITIAL_MAP_CENTER`/`INITIAL_MAP_ZOOM`. MUST stay in sync with
// resolveFillColor.js's VISITED_FILL_COLOR/NOT_VISITED_FILL_COLOR.
const VISITED_FILL_COLOR = '#2e7d32';
const NOT_VISITED_FILL_COLOR = '#9e9e9e';

// The target state for this test. Texas's centroid (roughly { lat: 31.0,
// lng: -99.0 }) was chosen over e.g. Michigan/Florida/Hawaii specifically
// because Texas is large and boxy enough that its centroid reliably falls
// inside its own polygon rather than near a border, a panhandle, or open
// water. Confirmed empirically (independent of this test's own browser
// automation, since real Cognito credentials weren't available during
// development) by running the project's actual GeoJSON boundary data
// (src/data/stateBoundaries.geojson.json, the real fetched PublicaMundi
// dataset) through the app's own `resolveRegionAtLatLng` point-in-polygon
// algorithm for this exact point: it resolves to "TX", not to a
// neighboring state or no region at all. Montana ({ lat: 47.0, lng: -110.0
// }) was checked the same way as a second candidate and also resolves
// correctly, but Texas was kept as the primary choice.
const TARGET_STATE_NAME = 'Texas';
const TARGET_STATE_ID = 'TX';
const TARGET_STATE_LAT_LNG = { lat: 31.0, lng: -99.0 };

// This test performs three full login+map-ready cycles plus two page
// reloads (each involving a real network round trip to Cognito and,
// after each click, to the real Visit_Record_API), which comfortably
// exceeds playwright.config.js's global 60s per-test default timeout.
// Raised here, surgically, for just this test file via `test.setTimeout`
// rather than raising that global default and affecting every other spec
// file in the suite too.
test.setTimeout(180_000);

/**
 * Web Mercator "world coordinate" projection -- the same one Google Maps
 * itself uses internally -- for converting a { lat, lng } into an
 * unscaled pixel offset in a 256x256 "world" tile space.
 */
function projectToWorldPoint(lat, lng) {
  const sinY = Math.max(-0.9999, Math.min(0.9999, Math.sin((lat * Math.PI) / 180)));
  const x = 128 + lng * (256 / 360);
  const y = 128 - 0.5 * Math.log((1 + sinY) / (1 - sinY)) * (256 / (2 * Math.PI));
  return { x, y };
}

/**
 * Converts a { lat, lng } into a pixel offset within the map container,
 * given the map's current center/zoom and the container's own rendered
 * width/height.
 */
function latLngToContainerPixel(lat, lng, centerLat, centerLng, zoom, containerWidth, containerHeight) {
  const scale = Math.pow(2, zoom);
  const worldPoint = projectToWorldPoint(lat, lng);
  const centerWorldPoint = projectToWorldPoint(centerLat, centerLng);
  const x = containerWidth / 2 + (worldPoint.x - centerWorldPoint.x) * scale;
  const y = containerHeight / 2 + (worldPoint.y - centerWorldPoint.y) * scale;
  return { x, y };
}

/**
 * Computes the absolute page coordinates (not container-relative) of
 * `TARGET_STATE_LAT_LNG`, using the map canvas's actual rendered bounding
 * box (not a hardcoded guess -- GoogleMapCanvas.jsx styles the container
 * `width: 100%`, so its real width depends on the viewport) and the app's
 * fixed initial center/zoom (GoogleMapCanvas.jsx never pans/zooms on its
 * own between page load and this test's first click).
 */
async function getTargetStatePagePosition(page) {
  const mapCanvas = page.getByTestId('google-map-canvas');
  const boundingBox = await mapCanvas.boundingBox();
  const pixel = latLngToContainerPixel(
    TARGET_STATE_LAT_LNG.lat,
    TARGET_STATE_LAT_LNG.lng,
    INITIAL_MAP_CENTER.lat,
    INITIAL_MAP_CENTER.lng,
    INITIAL_MAP_ZOOM,
    boundingBox.width,
    boundingBox.height
  );
  return { x: boundingBox.x + pixel.x, y: boundingBox.y + pixel.y };
}

/**
 * Reads the actual rendered fill color of the `google.maps.Polygon`
 * overlay at the given page coordinates, normalized to a lowercase
 * `#rrggbb` hex string, or `null` if no such color could be read.
 *
 * How this actually works, confirmed empirically against the real running
 * app (`google.maps.Polygon` does NOT render as an SVG `<path>` the way
 * this project originally assumed -- there is no `fill` attribute, inline
 * style, or SVG element of any kind anywhere in the DOM for it): this
 * project's map tiles render to WebGL, and custom overlays (including
 * `Polygon`) are painted onto that same per-tile `<canvas>` layer, not a
 * separate SVG layer. So this reads the real painted pixel color directly
 * off whichever visible `<canvas>` element's bounding box contains
 * `(x, y)`, via `CanvasRenderingContext2D.getImageData`. Confirmed to
 * return exactly `#9e9e9e` (NOT_VISITED_FILL_COLOR, alpha 153 ==
 * `fillOpacity: 0.6` from StateBoundaryOverlay.js) before marking Texas
 * visited, and a color matching `#2e7d32` (VISITED_FILL_COLOR) within 1
 * unit per RGB channel after -- that small a delta is ordinary
 * canvas/color-space rounding, not a different color, so channel values
 * are compared with a small tolerance rather than requiring an exact
 * string match.
 *
 * Samples a small neighborhood of pixels (not just the exact target
 * pixel) and returns the most common resulting color, so a single
 * anti-aliased or stroke-boundary pixel can't produce a flaky read.
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} x
 * @param {number} y
 * @returns {Promise<string | null>}
 */
async function getPolygonFillColorAtPoint(page, x, y) {
  // The callback below runs inside the real browser page (via
  // page.evaluate), not under Node, so `document` here is the real DOM
  // global -- unlike the rest of this file, which runs under Node via the
  // Playwright test runner (see eslint.config.mjs's `e2e/**/*.js` block).
  return page.evaluate(({ x, y }) => {
    // eslint-disable-next-line no-undef
    const canvases = Array.from(document.querySelectorAll('canvas'));
    const colorCounts = new Map();

    for (const canvas of canvases) {
      const rect = canvas.getBoundingClientRect();
      const containsPoint = x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
      if (!containsPoint || rect.width === 0 || rect.height === 0) {
        continue;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        continue;
      }
      const localX = Math.round(((x - rect.left) / rect.width) * canvas.width);
      const localY = Math.round(((y - rect.top) / rect.height) * canvas.height);
      const sampleSize = 5;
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
  }, { x, y });
}

/**
 * Compares two `#rrggbb` colors case-insensitively, allowing a small
 * per-channel tolerance -- rendering/color-space rounding can shift a
 * sampled canvas pixel by a unit or two per channel from the exact hex
 * value passed to `fillColor` (confirmed empirically: this project's real
 * rendered "visited" green sampled as `#2e7d33`, one unit off of
 * `resolveFillColor.js`'s literal `#2e7d32`, on the same pixel the
 * "not visited" gray sampled as the backend's exact `#9e9e9e`).
 *
 * @param {string} actualHexColor
 * @param {string} expectedHexColor
 * @returns {boolean}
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
 * Waits for Map_View to reach its ready state: no map-view-error,
 * google-map-canvas visible, and its real Maps-API-injected `.gm-style`
 * child visible.
 */
async function waitForMapReady(page) {
  await expect(page.getByTestId('map-view-error')).not.toBeVisible();
  const mapCanvas = page.getByTestId('google-map-canvas');
  await expect(mapCanvas).toBeVisible({ timeout: 20_000 });
  await expect(mapCanvas.locator('.gm-style')).toBeVisible({ timeout: 20_000 });
  return mapCanvas;
}

/**
 * Logs in via the real UI when the page is signed out. A same-tab reload
 * may restore the Cognito session from sessionStorage, in which case the
 * existing session is reused instead of submitting the login form again.
 * Waits for the map to reach its ready state afterward.
 */
async function logIn(page, username, password, { reusePersistedSession = false } = {}) {
  const logoutLink = page.getByTestId('nav-logout-link');
  if (reusePersistedSession) {
    await expect(logoutLink).toBeVisible({ timeout: 10_000 });
    await waitForMapReady(page);
    return;
  }

  await page.getByTestId('nav-login-link').click();
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await waitForMapReady(page);
}

/**
 * Reads a numeric visited-place count from My Page. The count starts as an
 * em dash while the category loaders are running, so wait for digits rather
 * than assuming the page is ready when its heading appears.
 *
 * @param {import('@playwright/test').Page} page
 * @param {'us-state' | 'canada-state' | 'country'} placeCategory
 * @returns {Promise<number>}
 */
async function readMyPageVisitedCount(page, placeCategory) {
  const count = page.getByTestId(`my-page-visited-count-${placeCategory}`);
  await expect(count).toHaveText(/^\d+$/, { timeout: 20_000 });
  return Number((await count.textContent()).trim());
}

/**
 * Reads the State_Info_Panel's current text content
 * (`data-testid="state-info-panel-content"`, rendered as
 * `` `${name} — ${visited ? 'Visited' : 'Not visited'}` `` per
 * StateInfoPanel.jsx -- note the em dash, `&mdash;`, not a hyphen).
 * Returns `null` if the panel is currently showing the neutral
 * placeholder instead (nothing targeted yet).
 */
async function readInfoPanelText(page) {
  const content = page.getByTestId('state-info-panel-content');
  if (!(await content.isVisible())) {
    return null;
  }
  return content.textContent();
}

function expectedInfoPanelText(visited) {
  return `${TARGET_STATE_NAME} \u2014 ${visited ? 'Visited' : 'Not visited'}`;
}

/**
 * Asserts that `stateId` shows up in the correct column of the
 * `VisitedStatesLists` component (`src/components/VisitedStatesLists.jsx`)
 * -- and, just as importantly, that it does NOT also show up in the other
 * column. `partitionRegionsByVisited.js`'s Property 22 guarantees every
 * loaded region appears in EXACTLY ONE of the two lists at all times
 * (never both, never neither), so a bug that put Texas in both lists, or
 * in neither, would slip past an assertion that only checked for presence
 * of the expected item without also checking absence of the other.
 *
 * Unlike the polygon-fill-color checks above (which need `expect.poll`
 * because `StateBoundaryOverlay.js` repaints the real `google.maps.Polygon`
 * imperatively from a `useEffect`, on a timing not guaranteed to line up
 * with other updates), `VisitedStatesLists` needs no such polling here: it
 * is a plain, synchronous re-render off the same shared `useVisitedStateIds`
 * state that `StateInfoPanel` itself reads directly during render (no
 * intervening effect of its own) -- the same reasoning that lets the
 * existing info-panel-text assertions above use a direct `toHaveText`
 * with a timeout rather than `expect.poll`. A direct `toBeVisible` /
 * `not.toBeVisible` locator assertion (each with its own generous timeout
 * to absorb the real network round trip to the Visit_Record_API after a
 * reload) is therefore sufficient and consistent with that existing
 * convention.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} stateId
 * @param {boolean} visited
 */
async function expectVisitedStatesListsShow(page, stateId, visited) {
  if (visited) {
    await expect(page.getByTestId(`visited-state-item-${stateId}`)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId(`not-visited-state-item-${stateId}`)).not.toBeVisible();
  } else {
    await expect(page.getByTestId(`not-visited-state-item-${stateId}`)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId(`visited-state-item-${stateId}`)).not.toBeVisible();
  }
}

test.describe('toggling a visited state persists through the real Visit_Record_API', () => {
  let username;
  let password;

  test.beforeAll(() => {
    // Fails fast, with a clear and actionable message, if
    // e2e/.env.e2e-credentials.local doesn't exist or isn't filled in --
    // see loadTestCredentials.js. This is the expected state until a real
    // Cognito test account's credentials are supplied.
    ({ username, password } = loadTestCredentials());
  });

  test('mark, reload+verify, unmark, reload+verify', async ({ page }) => {
    await page.goto('/');
    await waitForMapReady(page);

    // Merged from the former e2e/mapLoads.spec.js: this is the very first
    // page load in this test, so folding this assertion in here (rather
    // than giving it its own separate test/navigation) verifies the same
    // "app loads and Google Maps actually boots" behavior without any
    // additional page load or Maps API call -- minimizing real Google API
    // usage and total e2e run time, per explicit project goal.
    await expect(page).toHaveTitle('Coordinate Commons');

    await logIn(page, username, password);

    const { x: targetX, y: targetY } = await getTargetStatePagePosition(page);

    // --- Idempotency / test-hygiene safety step -----------------------
    // A prior run of this same test could have died partway through
    // (e.g. after marking but before unmarking), leaving the target
    // state's real persisted status as "visited" going into this run.
    // Hover (not click) to check the CURRENT status without mutating it,
    // and normalize to "not visited" first if needed, so this test always
    // starts from -- and always ends at -- a known clean state.
    await page.mouse.move(targetX, targetY);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      new RegExp(`^${TARGET_STATE_NAME}`),
      { timeout: 10_000 }
    );
    const initialText = await readInfoPanelText(page);
    if (initialText === expectedInfoPanelText(true)) {
      await page.mouse.click(targetX, targetY);
      await expect(page.getByTestId('state-info-panel-content')).toHaveText(
        expectedInfoPanelText(false)
      );
      await expectVisitedStatesListsShow(page, TARGET_STATE_ID, false);
      // This normalization click's own background save (settle()) must
      // finish before proceeding, for the same reason Step 1's wait below
      // is needed: without it, this click's in-flight POST /visit could
      // still be pending when Step 1's click fires immediately after,
      // leaving the state's pending/optimistic bookkeeping (and the real
      // backend record) in a race between two overlapping saves rather
      // than one clean settle-then-save sequence. There's no reload
      // immediately after this click today, but waiting here is what
      // keeps this step's own persistence claim ("normalized to not
      // visited") actually true on the backend before Step 1 builds on
      // top of it, not just true in the optimistic UI.
      await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });
      await expect
        .poll(
          async () => isMatchingFillColor(await getPolygonFillColorAtPoint(page, targetX, targetY), NOT_VISITED_FILL_COLOR),
          { timeout: 10_000 }
        )
        .toBe(true);
    }

    // Capture the account's current US-state count after normalization.
    // This account may already have other visited states, so the assertion
    // compares against a baseline rather than assuming the count is zero.
    await page.getByTestId('nav-my-page-link').click();
    await expect(page).toHaveURL(/\/mypage\/?$/);
    const baselineUsStateCount = await readMyPageVisitedCount(page, 'us-state');
    await page.getByTestId('nav-home-link').click();
    await expect(page).toHaveURL(/\/?$/);
    await waitForMapReady(page);

    // --- Step 1: mark the state as visited -----------------------------
    await page.mouse.click(targetX, targetY);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(true)
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, true);
    // Also verify the real rendered polygon color, not just the info
    // panel's text -- the color update happens via a React effect
    // (StateBoundaryOverlay.js's `polygon.setOptions({ fillColor: ... })`)
    // that isn't guaranteed to be synchronous with the info panel's own
    // update, hence polling rather than a single immediate read.
    await expect
      .poll(
        async () => isMatchingFillColor(await getPolygonFillColorAtPoint(page, targetX, targetY), VISITED_FILL_COLOR),
        { timeout: 10_000 }
      )
      .toBe(true);
    // Wait for the background save (POST /visit) to actually settle
    // before reloading -- the optimistic UI update above happens
    // synchronously and well before the save even starts, so reloading
    // immediately after it can abort the in-flight request and make the
    // very next check (Step 2) fail even though the app behaved
    // correctly. `state-info-panel-saving` (StateInfoPanel.jsx) reflects
    // `usePendingStateIds`'s real save-in-flight lifecycle for the
    // currently targeted state, so waiting for it to disappear here is
    // waiting for the real save to have resolved (success or reverted),
    // not an arbitrary sleep.
    await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });

    // --- Step 2: reload, log in again, verify WITHOUT clicking ---------
    // Proves the mark round-tripped through the real Visit_Record_API and
    // was reloaded from it via listVisitedStates, not just an in-memory
    // optimistic value -- a fresh page load has no in-memory state at all.
    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password, { reusePersistedSession: true });

    const { x: targetXAfterReload1, y: targetYAfterReload1 } = await getTargetStatePagePosition(page);
    // Hover only (no click) -- a click here would toggle the state again
    // and invalidate this exact assertion's proof. StateBoundaryOverlay.js
    // updates the info panel from a plain mousemove on hover-capable
    // devices (Playwright's default chromium `Desktop Chrome` device
    // profile is hover-capable/fine-pointer, so useIsHoverCapable()'s
    // matchMedia('(hover: hover) and (pointer: fine)') check resolves to
    // true here), without invoking the click/toggle handler.
    await page.mouse.move(targetXAfterReload1, targetYAfterReload1);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(true),
      { timeout: 10_000 }
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, true);
    // This is the more important of the two polygon-color checks in this
    // test: it proves the polygon re-renders with the correct color on a
    // FRESH page load, driven by the real listVisitedStates response, not
    // just immediately after an optimistic click (Step 1's check above
    // could in principle pass even if the color only ever updated
    // optimistically and never survived a reload).
    await expect
      .poll(
        async () =>
          isMatchingFillColor(
            await getPolygonFillColorAtPoint(page, targetXAfterReload1, targetYAfterReload1),
            VISITED_FILL_COLOR
          ),
        { timeout: 10_000 }
      )
      .toBe(true);

    // The mark persisted through the reload, so My Page should now report
    // exactly one more visited US state than the post-normalization baseline.
    await page.getByTestId('nav-my-page-link').click();
    await expect(page).toHaveURL(/\/mypage\/?$/);
    await expect(page.getByTestId('my-page')).toBeVisible();
    expect(await readMyPageVisitedCount(page, 'us-state')).toBe(baselineUsStateCount + 1);
    await page.getByTestId('nav-home-link').click();
    await expect(page).toHaveURL(/\/?$/);
    await waitForMapReady(page);

    // --- Step 3: unmark the state ---------------------------------------
    const { x: targetXAfterMyPage, y: targetYAfterMyPage } = await getTargetStatePagePosition(page);
    await page.mouse.click(targetXAfterMyPage, targetYAfterMyPage);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(false)
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, false);
    await expect
      .poll(
        async () =>
          isMatchingFillColor(
            await getPolygonFillColorAtPoint(page, targetXAfterMyPage, targetYAfterMyPage),
            NOT_VISITED_FILL_COLOR
          ),
        { timeout: 10_000 }
      )
      .toBe(true);
    // Same reasoning as Step 1's wait above: let the real background save
    // settle before reloading, so Step 4's verification isn't racing an
    // in-flight (and about-to-be-aborted-by-navigation) POST /visit.
    await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });

    // --- Step 4: reload, log in again, verify the unmark persisted -----
    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password, { reusePersistedSession: true });

    const { x: targetXAfterReload2, y: targetYAfterReload2 } = await getTargetStatePagePosition(page);
    await page.mouse.move(targetXAfterReload2, targetYAfterReload2);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(false),
      { timeout: 10_000 }
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, false);
    await expect
      .poll(
        async () =>
          isMatchingFillColor(
            await getPolygonFillColorAtPoint(page, targetXAfterReload2, targetYAfterReload2),
            NOT_VISITED_FILL_COLOR
          ),
        { timeout: 10_000 }
      )
      .toBe(true);

    // My Page should return to the original count after the unmark is
    // persisted, proving the count follows the place that was clicked in
    // both directions.
    await page.getByTestId('nav-my-page-link').click();
    await expect(page).toHaveURL(/\/mypage\/?$/);
    await expect(page.getByTestId('my-page')).toBeVisible();
    expect(await readMyPageVisitedCount(page, 'us-state')).toBe(baselineUsStateCount);

    // The share URL uses the public username route. Verify it in a genuinely
    // signed-out browser state and wait for both unauthenticated backend calls
    // (`username -> UserId`, then public visits) before comparing the list.
    const shareLink = page.getByTestId('my-page-share-us-state');
    const sharePath = await shareLink.getAttribute('href');
    expect(sharePath).toBe(`/places/${encodeURIComponent(username)}/us-state`);

    await page.getByTestId('nav-logout-link').click();
    await expect(page.getByTestId('nav-login-link')).toBeVisible();

    const userLookupResponsePromise = page.waitForResponse((response) =>
      response.url().includes('/user-attribute-public?')
    );
    const publicVisitsResponsePromise = page.waitForResponse((response) =>
      response.url().includes('/visit-public?')
    );

    // Vite preview does not provide a production-host-style SPA fallback for
    // nested URLs, so drive the same browser navigation through history and
    // popstate while remaining fully signed out.
    await page.evaluate((path) => {
      globalThis.window.history.pushState({}, '', path);
      globalThis.window.dispatchEvent(new globalThis.PopStateEvent('popstate'));
    }, sharePath);
    await waitForMapReady(page);

    const [userLookupResponse, publicVisitsResponse] = await Promise.all([
      userLookupResponsePromise,
      publicVisitsResponsePromise,
    ]);
    expect(userLookupResponse.status()).toBe(200);
    expect(publicVisitsResponse.status()).toBe(200);
    expect((await userLookupResponse.request().allHeaders()).authorization).toBeUndefined();
    expect((await publicVisitsResponse.request().allHeaders()).authorization).toBeUndefined();

    await expect(page.getByTestId('public-places-page')).toBeVisible();
    await expect(page.getByTestId('nav-login-link')).toBeVisible();
    await expect(page.locator('[data-testid^="visited-state-item-"]')).toHaveCount(
      baselineUsStateCount
    );
  });
});

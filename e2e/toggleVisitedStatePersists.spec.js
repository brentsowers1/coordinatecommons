// End-to-end integration test: does marking/unmarking a state as visited
// actually round-trip through the REAL Visit_Record_API and REAL Cognito
// user pool?
//
// The very first `page.goto('/')` + `waitForMapReady(page)` below also
// carries a `toHaveTitle` check: together, the same "app loads, boots Google
// Maps, and renders no error UI" smoke assertion. It shares ONE initial
// navigation with the rest of the test, rather than paying for a second
// real Google Maps API load in its own file.
//
// The test drives the real LoginForm against a real Cognito test account,
// clicks a real state polygon to mark it visited, reloads the page to prove
// the mark was persisted server side (not just an optimistic in-memory
// update), then repeats the same proof for unmarking. Nothing is mocked: a
// mocked backend would reintroduce the "passes without proving the real
// integration works" gap this suite exists to close.
//
// At each mark/unmark/reload point three independent things are checked:
// the info panel's text, the real rendered color of the `google.maps.Polygon`
// at that point (via `getPolygonFillColorAtPoint`), and that the state shows
// up in the correct column of the `PlaceVisitStatusLists` below the map
// (`expectVisitedStatesListsShow`). Each catches a failure the others miss.
//
// Credentials: see `e2e/.env.e2e-credentials.example` and
// `e2e/loadTestCredentials.js`.
//
// Real-backend mutation warning: this test marks and unmarks a real
// visited-state record for the supplied account. Use a dedicated test
// account, not a personal one.

const { test, expect } = require('@playwright/test');
const { loadTestCredentials } = require('./loadTestCredentials');
const {
  INITIAL_MAP_CENTER,
  INITIAL_MAP_ZOOM,
  VISITED_FILL_COLOR,
  NOT_VISITED_FILL_COLOR,
  latLngToPagePosition,
  expectPolygonColor,
  waitForMapReady,
  logIn,
  readMyPageVisitedCount,
  openMyPage,
  openHome,
  assertSharedLinkLookupWorks,
  navigateWithinApp,
} = require('./mapHelpers');

// Texas's centroid reliably falls inside its own polygon (it is large and
// boxy), unlike states with panhandles, borders or coastline near their
// centroid. Verified against the project's GeoJSON with the app's own
// point-in-polygon algorithm.
const TARGET_STATE_NAME = 'Texas';
const TARGET_STATE_ID = 'TX';
const TARGET_STATE_LAT_LNG = { lat: 31.0, lng: -99.0 };

// Three login+map-ready cycles plus two reloads, each with real network
// round trips, comfortably exceed playwright.config.js's 60s default.
test.setTimeout(90_000);

/**
 * Page coordinates of `TARGET_STATE_LAT_LNG` on the initial map view. The
 * app never pans or zooms on its own between page load and the first click.
 */
async function getTargetStatePagePosition(page) {
  return latLngToPagePosition(page, TARGET_STATE_LAT_LNG, {
    ...INITIAL_MAP_CENTER,
    zoom: INITIAL_MAP_ZOOM,
  });
}

/**
 * Reads the info panel's current text (`state-info-panel-content`, rendered
 * as `${name} — ${visited ? 'Visited' : 'Not visited'}`, with an em dash),
 * or `null` if the panel shows the neutral placeholder.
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
 * Asserts that `stateId` shows up in the correct column of
 * `PlaceVisitStatusLists` and NOT in the other one. Every loaded region
 * appears in exactly one of the two lists, so a bug that listed Texas in
 * both or neither would slip past a presence-only check.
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
    // Fails fast, with an actionable message, if the credentials file is
    // missing or unfilled (see loadTestCredentials.js).
    ({ username, password } = loadTestCredentials());
  });

  test('mark, reload+verify, unmark, reload+verify', async ({ page, request }) => {
    // The final signed-out share step needs the account's public lookup row.
    // Check now, but still run everything else, then fail at the end.
    let sharedLinkProblem = null;
    try {
      await assertSharedLinkLookupWorks(request, username);
    } catch (error) {
      sharedLinkProblem = error;
    }

    await page.goto('/');
    await waitForMapReady(page);
    await expect(page).toHaveTitle('Coordinate Commons');

    await logIn(page, username, password);

    const target = await getTargetStatePagePosition(page);

    // --- Idempotency / test-hygiene step ------------------------------
    // A prior run may have died after marking but before unmarking. Hover
    // (not click) to read the CURRENT status, and normalize to "not
    // visited" first so the test always starts from, and ends at, a clean
    // state.
    await page.mouse.move(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      new RegExp(`^${TARGET_STATE_NAME}`),
      { timeout: 10_000 }
    );
    if ((await readInfoPanelText(page)) === expectedInfoPanelText(true)) {
      await page.mouse.click(target.x, target.y);
      await expect(page.getByTestId('state-info-panel-content')).toHaveText(
        expectedInfoPanelText(false)
      );
      await expectVisitedStatesListsShow(page, TARGET_STATE_ID, false);
      // Let this click's background save finish, or Step 1's click would
      // race it with two overlapping saves for the same state.
      await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });
      await expectPolygonColor(page, target, NOT_VISITED_FILL_COLOR);
    }

    // The account may already have other visited states, so compare
    // against a baseline rather than assuming the count is zero.
    await openMyPage(page);
    const baselineUsStateCount = await readMyPageVisitedCount(page, 'us-state');
    await openHome(page);

    // --- Step 1: mark the state as visited ----------------------------
    await page.mouse.click(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(true)
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, true);
    // The polygon color updates from a React effect, not synchronously
    // with the info panel, hence polling.
    await expectPolygonColor(page, target, VISITED_FILL_COLOR);
    // Wait for the real POST /visit to settle before reloading, or the
    // navigation can abort it and fail Step 2 although the app behaved.
    await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });

    // --- Step 2: reload and verify WITHOUT clicking --------------------
    // Proves the mark round-tripped through the Visit_Record_API: a fresh
    // page load has no in-memory state at all.
    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password, { reusePersistedSession: true });

    const targetAfterReload1 = await getTargetStatePagePosition(page);
    // Hover only; a click would toggle the state and invalidate the proof.
    await page.mouse.move(targetAfterReload1.x, targetAfterReload1.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(true),
      { timeout: 10_000 }
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, true);
    await expectPolygonColor(page, targetAfterReload1, VISITED_FILL_COLOR);

    // My Page should report exactly one more visited US state.
    await openMyPage(page);
    expect(await readMyPageVisitedCount(page, 'us-state')).toBe(baselineUsStateCount + 1);
    await openHome(page);

    // --- Step 3: unmark the state --------------------------------------
    const targetAfterMyPage = await getTargetStatePagePosition(page);
    await page.mouse.click(targetAfterMyPage.x, targetAfterMyPage.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(false)
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, false);
    await expectPolygonColor(page, targetAfterMyPage, NOT_VISITED_FILL_COLOR);
    await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });

    // --- Step 4: reload and verify the unmark persisted ----------------
    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password, { reusePersistedSession: true });

    const targetAfterReload2 = await getTargetStatePagePosition(page);
    await page.mouse.move(targetAfterReload2.x, targetAfterReload2.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      expectedInfoPanelText(false),
      { timeout: 10_000 }
    );
    await expectVisitedStatesListsShow(page, TARGET_STATE_ID, false);
    await expectPolygonColor(page, targetAfterReload2, NOT_VISITED_FILL_COLOR);

    // My Page returns to the original count.
    await openMyPage(page);
    expect(await readMyPageVisitedCount(page, 'us-state')).toBe(baselineUsStateCount);

    // Everything above has cleaned up after itself; if the shared-link lookup
    // cannot work for this account, report that instead of waiting on
    // responses that will never come.
    if (sharedLinkProblem) {
      throw sharedLinkProblem;
    }

    // The share URL uses the public username route. Verify it while
    // genuinely signed out, waiting for both unauthenticated backend calls
    // (`username -> UserId`, then public visits) before comparing the list.
    // Detailed share/view coverage lives in myPageSharing.spec.js.
    const sharePath = await page.getByTestId('my-page-share-us-state').getAttribute('href');
    expect(sharePath).toBe(`/places/${encodeURIComponent(username)}/us-state`);

    await page.getByTestId('nav-logout-link').click();
    // Signed-in chrome is gone. My Page has no login prompt of its own, so
    // the top nav disappearing is the signed-out signal here.
    await expect(page.getByTestId('top-nav')).toHaveCount(0);

    const userLookupResponsePromise = page.waitForResponse((response) =>
      response.url().includes('/user-attribute-public?')
    );
    const publicVisitsResponsePromise = page.waitForResponse((response) =>
      response.url().includes('/visit-public?')
    );

    await navigateWithinApp(page, sharePath);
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
    await expect(page.getByTestId('public-places-login-link')).toBeVisible();
    await expect(page.locator('[data-testid^="visited-state-item-"]')).toHaveCount(
      baselineUsStateCount
    );
  });
});

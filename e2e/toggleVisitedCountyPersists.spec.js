// End-to-end tests for the US county map, against the REAL county-boundary
// API, REAL Google Maps and (for the second describe block) the REAL
// Visit_Record_API and Cognito user pool. The county counterpart of
// toggleVisitedStatePersists.spec.js.
//
// Two independent describe blocks:
//
// 1. "county borders while zooming and panning" needs NO credentials. A
//    signed-out visitor can open the county editor (`/places/my/us-county`)
//    and mark counties locally, so this block runs the whole map-behavior
//    surface: it zooms through several quality buckets, pans beyond the
//    API's buffered coverage, crosses the zoom-5 minimum, and after each
//    step compares what is painted on the real map against the API's own
//    geometry (see countyMapHelpers.js): the thin county borders and the
//    thick state outline must lie where the API says they do, hovering must
//    name the county the API says is under the cursor, and a marked county
//    must stay colored across refetches.
//
// 2. "toggling a visited county persists" signs in as the real Cognito test
//    account (see e2e/.env.e2e-credentials.example), marks and unmarks a
//    real county, and proves each change through a reload, My Page, and a
//    signed-out view of the shared link. It mutates real data for that
//    account, so use a dedicated test account.
//
// The county API only accepts the origins in the backend's AllowedOrigins
// parameter, which is why playwright.config.js serves the app on
// http://localhost:5173.

const { test, expect } = require('@playwright/test');
const { loadTestCredentials } = require('./loadTestCredentials');
const {
  VISITED_FILL_COLOR,
  NOT_VISITED_FILL_COLOR,
  latLngToPagePosition,
  pagePositionToLatLng,
  expectPolygonColor,
  readMapView,
  waitForMapView,
  waitForMapReady,
  logIn,
  readMyPageVisitedCount,
  openMyPage,
  openHome,
  selectPlaceCategory,
  assertSharedLinkLookupWorks,
  navigateWithinApp,
} = require('./mapHelpers');
const {
  countyQualityBucketForZoom,
  trackCountyResponses,
  loadedResponsesForBucket,
  waitForCountyResponse,
  countOpaqueDarkPixels,
  findCountyAt,
  dragMap,
  zoomMapTo,
  expectCountyBordersPainted,
} = require('./countyMapHelpers');

// Smith County, Kansas (GEOID 20183). It is the county under the center of
// the county map's initial view (src/components/MapView.jsx's
// COUNTY_INITIAL_CENTER, 39.8283, -98.5795), so zooming in at the map
// center keeps it on screen. It is large and rectangular, and the
// Kansas/Nebraska state line runs along its northern edge, so the thick
// state outline is in view at every zoom used here.
const TARGET_COUNTY = {
  placeId: '20183',
  displayName: 'Smith County, KS',
  stateId: 'KS',
  latLng: { lat: 39.78, lng: -98.78 },
};
const WORKING_ZOOM = 9;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function expectedInfoPanelText(visited) {
  return `${TARGET_COUNTY.displayName} \u2014 ${visited ? 'Visited' : 'Not visited'}`;
}

/** Page coordinates of the center of the map canvas. */
async function mapCenter(page) {
  const box = await page.getByTestId('google-map-canvas').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Page coordinates of the target county for the map's CURRENT view. */
async function targetCountyPosition(page) {
  const view = await readMapView(page);
  return latLngToPagePosition(page, TARGET_COUNTY.latLng, view);
}

/**
 * Zooms the current county map to `zoom` around its center, then waits for
 * the county data of that zoom's quality bucket.
 */
async function zoomCountyMapTo(page, entries, zoom) {
  await zoomMapTo(page, zoom, await mapCenter(page));
  await waitForCountyResponse(entries, countyQualityBucketForZoom(zoom));
}

/**
 * After a county map is (re)created the app moves it to zoom 5 over the
 * United States; waits for that, then zooms to `WORKING_ZOOM`.
 */
async function settleCountyMapAtWorkingZoom(page, entries) {
  await waitForMapView(page, (view) => view.zoom >= 5, 'at least the county minimum zoom');
  await waitForCountyResponse(entries, 'quality-5');
  await zoomCountyMapTo(page, entries, WORKING_ZOOM);
  await expect(page.getByTestId('county-boundaries-loading')).not.toBeVisible({ timeout: 20_000 });
}

/**
 * Hovers the point `(dx, dy)` pixels from the map center and asserts the
 * info panel names the county the API's own geometry puts under that point.
 * This ties what Google hit-tests on the Data layer to what the API returned
 * for the current view, so a stale or misplaced layer fails here.
 */
async function expectHoverMatchesApi(page, entries, { dx = 0, dy = 0 } = {}) {
  const view = await readMapView(page);
  const center = await mapCenter(page);
  const position = { x: center.x + dx, y: center.y + dy };
  const latLng = await pagePositionToLatLng(page, position, view);
  const bucket = countyQualityBucketForZoom(view.zoom);

  let feature;
  await expect
    .poll(
      async () => {
        feature = findCountyAt(await loadedResponsesForBucket(entries, bucket), latLng);
        return feature !== undefined;
      },
      {
        timeout: 20_000,
        message: `API geometry for ${bucket} to cover ${latLng.lat.toFixed(4)},${latLng.lng.toFixed(4)}`,
      }
    )
    .toBe(true);

  await page.mouse.move(position.x - 4, position.y - 4);
  await page.mouse.move(position.x, position.y);
  await expect(page.getByTestId('state-info-panel-content')).toHaveText(
    new RegExp(`^${escapeRegExp(feature.properties.name)}, [A-Z]{2} \u2014 (Visited|Not visited)$`),
    { timeout: 10_000 }
  );
}

/**
 * Asserts where the target county appears in the visited/not-visited lists
 * below the map. Each county list is capped at 50 entries and a county map
 * area holds thousands of unvisited counties, so the not-visited list may
 * legitimately omit the target. The reliable signals are: a visited county
 * is in the (short) visited list, and an unvisited county never is.
 */
async function expectCountyListsShow(page, visited) {
  const visitedItem = page.getByTestId(`visited-state-item-${TARGET_COUNTY.placeId}`);
  if (visited) {
    await expect(visitedItem).toBeVisible({ timeout: 10_000 });
  } else {
    await expect(visitedItem).not.toBeVisible({ timeout: 10_000 });
  }
}

test.describe('county borders while zooming and panning', () => {
  test('borders, hover and marks stay correct across zoom, pan and the minimum zoom', async ({ page }) => {
    test.setTimeout(90_000);
    const entries = trackCountyResponses(page);

    await page.goto('/');
    await waitForMapReady(page);
    // Signed out, the county map is reached through its editor URL.
    await navigateWithinApp(page, '/places/my/us-county');
    await waitForMapReady(page);

    // --- Initial view: zoom 5 over the contiguous United States ---------
    await waitForMapView(page, (view) => view.zoom === 5, 'the initial county zoom of 5');
    await waitForCountyResponse(entries, 'quality-5');
    await expect(page.getByTestId('county-zoom-prompt')).not.toBeVisible();
    await expectCountyBordersPainted(page, entries, { label: 'at zoom 5' });
    await expectHoverMatchesApi(page, entries);

    // --- Zoom in through three quality buckets --------------------------
    // 6 stays in quality-5 (the existing data still covers the smaller
    // view); 7 and 9 need new, more detailed data from the API.
    for (const zoom of [6, 7]) {
      await zoomCountyMapTo(page, entries, zoom);
      await expectCountyBordersPainted(page, entries, { label: `at zoom ${zoom}` });
      await expectHoverMatchesApi(page, entries);
    }
    await expectHoverMatchesApi(page, entries, { dx: 250, dy: 120 });

    // --- Mark a county locally, then make sure the mark survives -------
    // the map refetching more detailed geometry for it.
    const targetAtZoom7 = await targetCountyPosition(page);
    await page.mouse.click(targetAtZoom7.x, targetAtZoom7.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(true));
    await expectCountyListsShow(page, true);
    await expectPolygonColor(page, targetAtZoom7, VISITED_FILL_COLOR);

    await zoomCountyMapTo(page, entries, WORKING_ZOOM);
    await expectCountyBordersPainted(page, entries, { label: `at zoom ${WORKING_ZOOM}` });
    await expectPolygonColor(page, await targetCountyPosition(page), VISITED_FILL_COLOR);

    // --- Pan far beyond the API's buffered coverage ----------------------
    // Back out to zoom 7 so that three long drags (about 16 degrees of
    // longitude) end over the eastern United States, well past what the
    // first response covered, which forces new requests.
    await zoomCountyMapTo(page, entries, 7);
    const viewBeforePan = await readMapView(page);
    const responsesBeforePan = entries.filter((entry) => entry.status === 200).length;
    for (let drag = 0; drag < 3; drag += 1) {
      await dragMap(page, -500, 0);
      await page.waitForTimeout(500);
    }
    const viewAfterPan = await waitForMapView(
      page,
      (view) => view.lng > viewBeforePan.lng + 10,
      'panned at least 10 degrees east'
    );
    expect(viewAfterPan.zoom).toBe(7);
    await expect
      .poll(() => entries.filter((entry) => entry.status === 200).length, {
        timeout: 20_000,
        message: 'panning beyond the cached coverage to request new county data',
      })
      .toBeGreaterThan(responsesBeforePan);
    await expectCountyBordersPainted(page, entries, { label: 'after panning east' });
    await expectHoverMatchesApi(page, entries);
    await expectHoverMatchesApi(page, entries, { dx: -300, dy: 100 });

    // --- Pan back: the marked county is drawn again, still marked --------
    for (let drag = 0; drag < 3; drag += 1) {
      await dragMap(page, 500, 0);
      await page.waitForTimeout(500);
    }
    await waitForMapView(
      page,
      (view) => Math.abs(view.lng - viewBeforePan.lng) < 0.5,
      'panned back to the start'
    );
    await expectCountyBordersPainted(page, entries, { label: 'after panning back' });
    await expectPolygonColor(page, await targetCountyPosition(page), VISITED_FILL_COLOR);

    // --- Unmark; the fill returns to the unvisited color ------------------
    const targetAfterPanBack = await targetCountyPosition(page);
    await page.mouse.click(targetAfterPanBack.x, targetAfterPanBack.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(false));
    await expectCountyListsShow(page, false);
    await expectPolygonColor(page, targetAfterPanBack, NOT_VISITED_FILL_COLOR);

    // --- Below the county minimum zoom: no borders at all ----------------
    await zoomMapTo(page, 4, await mapCenter(page));
    await expect(page.getByTestId('county-zoom-prompt')).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => countOpaqueDarkPixels(page), {
      timeout: 15_000,
      message: 'all county and state borders to be cleared below zoom 5',
    }).toBe(0);

    // --- Back to zoom 5: prompt gone, every border drawn again ------------
    await zoomMapTo(page, 5, await mapCenter(page));
    await expect(page.getByTestId('county-zoom-prompt')).not.toBeVisible({ timeout: 10_000 });
    await expectCountyBordersPainted(page, entries, { label: 'after returning to zoom 5' });

    // --- Every request the app made was answered successfully -------------
    const statuses = entries.map((entry) => entry.status);
    expect(statuses.length).toBeGreaterThan(4);
    expect(statuses.filter((status) => status !== 200)).toEqual([]);
    await expect(page.getByTestId('county-boundaries-load-error')).not.toBeVisible();
  });
});

test.describe('toggling a visited county persists through the real Visit_Record_API', () => {
  let username;
  let password;

  test.beforeAll(() => {
    // Fails fast, with an actionable message, if the credentials file is
    // missing or unfilled (see loadTestCredentials.js).
    ({ username, password } = loadTestCredentials());
  });

  /** Reads the Visited cell of a state's row in My Page's county table. */
  async function readMyPageCountyStateVisited(page, stateId) {
    const cell = page.getByTestId(`my-page-county-state-row-${stateId}`).locator('td').first();
    await expect(cell).toHaveText(/^\d+$/, { timeout: 20_000 });
    return Number((await cell.textContent()).trim());
  }

  /** Selects the county category and brings the map to the working zoom. */
  async function openCountyMapAtWorkingZoom(page, entries) {
    await selectPlaceCategory(page, 'us-county');
    await settleCountyMapAtWorkingZoom(page, entries);
  }

  test('mark, reload+verify, shared view, unmark, reload+verify', async ({ page, browser, baseURL, request }) => {
    test.setTimeout(120_000);
    const entries = trackCountyResponses(page);

    // The shared-view step needs the account's public lookup row. Check now,
    // but still run (and clean up after) the rest, then fail at the end, so
    // a missing row cannot leave the county marked.
    let sharedLinkProblem = null;
    try {
      await assertSharedLinkLookupWorks(request, username);
    } catch (error) {
      sharedLinkProblem = error;
    }

    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password);
    await openCountyMapAtWorkingZoom(page, entries);

    let target = await targetCountyPosition(page);

    // --- Idempotency / test-hygiene step ------------------------------
    // A previous run may have died while the county was marked. Hover (not
    // click) to read its CURRENT status and normalize to "not visited".
    await page.mouse.move(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(
      new RegExp(`^${escapeRegExp(TARGET_COUNTY.displayName)}`),
      { timeout: 10_000 }
    );
    if ((await page.getByTestId('state-info-panel-content').textContent()) === expectedInfoPanelText(true)) {
      await page.mouse.click(target.x, target.y);
      await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(false));
      await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });
      await expectPolygonColor(page, target, NOT_VISITED_FILL_COLOR);
    }

    // The account may already have other visited counties, so compare
    // against baselines taken after normalization.
    await openMyPage(page);
    const baselineCountyCount = await readMyPageVisitedCount(page, 'us-county');
    const baselineStateRowCount = await readMyPageCountyStateVisited(page, TARGET_COUNTY.stateId);
    await openHome(page);
    await settleCountyMapAtWorkingZoom(page, entries);

    // --- Step 1: mark the county -----------------------------------------
    target = await targetCountyPosition(page);
    await page.mouse.click(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(true));
    await expectCountyListsShow(page, true);
    await expectPolygonColor(page, target, VISITED_FILL_COLOR);
    // The real POST /visit must settle before reloading, or the navigation
    // can abort it.
    await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });
    // Marking must not disturb the borders.
    await expectCountyBordersPainted(page, entries, { label: 'after marking' });

    // --- Step 2: reload and verify WITHOUT clicking -----------------------
    // A fresh page load has no in-memory state, so this proves the mark
    // round-tripped through the Visit_Record_API.
    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password, { reusePersistedSession: true });
    await openCountyMapAtWorkingZoom(page, entries);

    target = await targetCountyPosition(page);
    await page.mouse.move(target.x - 4, target.y - 4);
    await page.mouse.move(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(true), {
      timeout: 10_000,
    });
    await expect(page.getByTestId(`visited-state-item-${TARGET_COUNTY.placeId}`)).toBeVisible();
    await expectPolygonColor(page, target, VISITED_FILL_COLOR);

    // My Page: one more visited county, in total and in the state's row.
    await openMyPage(page);
    expect(await readMyPageVisitedCount(page, 'us-county')).toBe(baselineCountyCount + 1);
    expect(await readMyPageCountyStateVisited(page, TARGET_COUNTY.stateId)).toBe(baselineStateRowCount + 1);
    await expect(page.getByTestId('my-page-share-us-county')).toHaveAttribute(
      'href',
      `/places/${encodeURIComponent(username)}/us-county`
    );

    // --- Step 3: the shared link shows the mark to a signed-out visitor ---
    const guestContext = await browser.newContext({ baseURL });
    try {
      // Skipped (and reported at the end) when the lookup row is missing.
      if (!sharedLinkProblem) {
        const guestPage = await guestContext.newPage();
        const guestEntries = trackCountyResponses(guestPage);
        const guestWrites = [];
        guestPage.on('request', (request) => {
          if (request.method() !== 'GET' && request.url().includes('/visit')) {
            guestWrites.push(`${request.method()} ${request.url()}`);
          }
        });

        await guestPage.goto('/');
        await waitForMapReady(guestPage);
        const publicVisitsResponse = guestPage.waitForResponse(
          (response) => response.url().includes('/visit-public?') && response.url().includes('us-county')
        );
        await navigateWithinApp(guestPage, `/places/${encodeURIComponent(username)}/us-county`);
        await waitForMapReady(guestPage);
        expect((await publicVisitsResponse).status()).toBe(200);
        await expect(guestPage.getByTestId('public-places-page')).toBeVisible();
        await settleCountyMapAtWorkingZoom(guestPage, guestEntries);

        const guestTarget = await targetCountyPosition(guestPage);
        await guestPage.mouse.move(guestTarget.x - 4, guestTarget.y - 4);
        await guestPage.mouse.move(guestTarget.x, guestTarget.y);
        await expect(guestPage.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(true), {
          timeout: 10_000,
        });
        await expectPolygonColor(guestPage, guestTarget, VISITED_FILL_COLOR);
        await expect(guestPage.getByTestId(`visited-state-item-${TARGET_COUNTY.placeId}`)).toBeVisible();
        await expectCountyBordersPainted(guestPage, guestEntries, { label: 'on the shared map' });

        // The shared map is read-only: a click changes nothing and saves nothing.
        await guestPage.mouse.click(guestTarget.x, guestTarget.y);
        await guestPage.waitForTimeout(1000);
        await expect(guestPage.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(true));
        await expectPolygonColor(guestPage, guestTarget, VISITED_FILL_COLOR);
        expect(guestWrites).toEqual([]);
      }
    } finally {
      await guestContext.close();
    }

    // --- Step 4: unmark the county ----------------------------------------
    await openHome(page);
    await settleCountyMapAtWorkingZoom(page, entries);
    target = await targetCountyPosition(page);
    await page.mouse.click(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(false));
    await expectCountyListsShow(page, false);
    await expectPolygonColor(page, target, NOT_VISITED_FILL_COLOR);
    await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });

    // --- Step 5: reload and verify the unmark persisted --------------------
    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password, { reusePersistedSession: true });
    await openCountyMapAtWorkingZoom(page, entries);

    target = await targetCountyPosition(page);
    await page.mouse.move(target.x - 4, target.y - 4);
    await page.mouse.move(target.x, target.y);
    await expect(page.getByTestId('state-info-panel-content')).toHaveText(expectedInfoPanelText(false), {
      timeout: 10_000,
    });
    await expectCountyListsShow(page, false);
    await expectPolygonColor(page, target, NOT_VISITED_FILL_COLOR);

    await openMyPage(page);
    expect(await readMyPageVisitedCount(page, 'us-county')).toBe(baselineCountyCount);
    expect(await readMyPageCountyStateVisited(page, TARGET_COUNTY.stateId)).toBe(baselineStateRowCount);

    // Cleanup is done; now report that the shared-view step could not run.
    if (sharedLinkProblem) {
      throw sharedLinkProblem;
    }
  });
});

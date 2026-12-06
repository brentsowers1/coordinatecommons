// End-to-end tests for sharing from My Page: the Edit / View / Share Link
// actions of each place category, and what a signed-out visitor sees when
// they open a shared link (`/places/<username>/<place-category>`).
//
// Everything runs against the REAL Visit_Record_API, Cognito user pool and
// Google Maps. The first two tests sign in as the real Cognito test account
// (see e2e/.env.e2e-credentials.example); the second one briefly marks Texas
// visited for that account if it is not already, and puts it back afterward.
// The last block needs no credentials.
//
// `vite preview` has no SPA fallback for nested URLs, so a plain
// `page.goto('/places/...')` (and clicking My Page's View link, which is an
// ordinary anchor) cannot be exercised here the way it works on the
// production host. The shared route is therefore opened with
// `navigateWithinApp`, which drives the same history/popstate path the app's
// own routing uses, and the View link's `href` is asserted instead of
// clicked.

const { test, expect } = require('@playwright/test');
const { loadTestCredentials } = require('./loadTestCredentials');
const {
  INITIAL_MAP_CENTER,
  INITIAL_MAP_ZOOM,
  VISITED_FILL_COLOR,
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
const { trackCountyResponses, waitForCountyResponse } = require('./countyMapHelpers');

// Labels as shown in the shared page's heading (PublicPlacesPage.jsx).
const CATEGORIES = [
  { placeCategory: 'us-state', label: 'US States' },
  { placeCategory: 'us-county', label: 'US Counties' },
  { placeCategory: 'canada-state', label: 'Canadian Provinces' },
  { placeCategory: 'country', label: 'Countries' },
];

// See toggleVisitedStatePersists.spec.js for why Texas: its centroid sits
// well inside its own polygon.
const TEXAS = { name: 'Texas', id: 'TX', latLng: { lat: 31.0, lng: -99.0 } };

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sharedPath(username, placeCategory) {
  return `/places/${encodeURIComponent(username)}/${placeCategory}`;
}

async function texasPosition(page) {
  return latLngToPagePosition(page, TEXAS.latLng, { ...INITIAL_MAP_CENTER, zoom: INITIAL_MAP_ZOOM });
}

/**
 * Makes Texas visited/not visited on the signed-in US-state map, doing
 * nothing if it already is. Returns whether it had to change anything, so
 * the caller can restore the original state.
 */
async function setTexasVisited(page, visited) {
  const position = await texasPosition(page);
  const panel = page.getByTestId('state-info-panel-content');
  await page.mouse.move(position.x, position.y);
  await expect(panel).toHaveText(new RegExp(`^${TEXAS.name}`), { timeout: 10_000 });
  const expectedText = (isVisited) => `${TEXAS.name} \u2014 ${isVisited ? 'Visited' : 'Not visited'}`;
  if ((await panel.textContent()) === expectedText(visited)) {
    return false;
  }
  await page.mouse.click(position.x, position.y);
  await expect(panel).toHaveText(expectedText(visited));
  // Let the real save finish so later steps do not race it.
  await expect(page.getByTestId('state-info-panel-saving')).not.toBeVisible({ timeout: 10_000 });
  return true;
}

test.describe('My Page sharing, signed in', () => {
  let username;
  let password;

  test.beforeAll(() => {
    // Fails fast, with an actionable message, if the credentials file is
    // missing or unfilled (see loadTestCredentials.js).
    ({ username, password } = loadTestCredentials());
  });

  test('Edit, View and Share Link are offered for every category and Share Link copies the full URL', async ({
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });

    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password);
    await openMyPage(page);

    for (const { placeCategory } of CATEGORIES) {
      const expectedPath = sharedPath(username, placeCategory);
      await expect(page.getByTestId(`my-page-row-${placeCategory}`)).toBeVisible();

      await expect(page.getByTestId(`my-page-edit-${placeCategory}`)).toHaveAttribute(
        'href',
        `/places/my/${placeCategory}`
      );
      await expect(page.getByTestId(`my-page-view-${placeCategory}`)).toHaveAttribute('href', expectedPath);
      const share = page.getByTestId(`my-page-share-${placeCategory}`);
      await expect(share).toHaveAttribute('href', expectedPath);

      // Nothing has been copied for this category yet.
      await expect(page.getByTestId(`my-page-share-copied-${placeCategory}`)).not.toBeVisible();
      await share.click();

      const copied = page.getByTestId(`my-page-share-copied-${placeCategory}`);
      await expect(copied).toBeVisible();
      await expect(copied).toContainText('Copied to clipboard');
      // The clipboard holds the absolute, shareable URL, not just the path.
      const clipboardText = await page.evaluate(() => globalThis.navigator.clipboard.readText());
      expect(clipboardText).toBe(new URL(expectedPath, baseURL).href);
      // Share Link copies; it must not navigate away from My Page.
      await expect(page).toHaveURL(/\/mypage\/?$/);
      await expect(page.getByTestId('my-page')).toBeVisible();
    }
  });

  test('a signed-out visitor following a shared link sees the same places, read-only', async ({
    page,
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(90_000);
    // Nothing here works without the account's shared-link lookup row, so
    // say so up front instead of timing out later.
    await assertSharedLinkLookupWorks(request, username);

    await page.goto('/');
    await waitForMapReady(page);
    await logIn(page, username, password);

    // Guarantee at least one known visited place, so the shared list cannot
    // match by both being empty.
    const changedTexas = await setTexasVisited(page, true);
    try {
      await openMyPage(page);
      const counts = {};
      for (const { placeCategory } of CATEGORIES) {
        counts[placeCategory] = await readMyPageVisitedCount(page, placeCategory);
      }
      expect(counts['us-state']).toBeGreaterThan(0);

      // A genuinely separate, signed-out browser.
      const guestContext = await browser.newContext({ baseURL });
      try {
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

        for (const { placeCategory, label } of CATEGORIES) {
          const path = sharedPath(username, placeCategory);
          const userLookup = guestPage.waitForResponse((response) =>
            response.url().includes('/user-attribute-public?')
          );
          const publicVisits = guestPage.waitForResponse(
            (response) =>
              response.url().includes('/visit-public?') &&
              response.url().includes(`placeType=${placeCategory}`)
          );

          await navigateWithinApp(guestPage, path);
          await waitForMapReady(guestPage);

          // Both public calls succeed and carry no credentials.
          const [lookupResponse, visitsResponse] = await Promise.all([userLookup, publicVisits]);
          expect(lookupResponse.status()).toBe(200);
          expect(visitsResponse.status()).toBe(200);
          expect((await lookupResponse.request().allHeaders()).authorization).toBeUndefined();
          expect((await visitsResponse.request().allHeaders()).authorization).toBeUndefined();

          // The page names the owner and the category, offers sign-in and
          // sign-up, and has none of the signed-in chrome.
          await expect(guestPage.getByTestId('public-places-page')).toBeVisible();
          await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(
            new RegExp(`^${escapeRegExp(username)}.s visited ${escapeRegExp(label)}$`)
          );
          await expect(guestPage.getByTestId('public-places-login-link')).toBeVisible();
          await expect(guestPage.getByTestId('public-places-signup-link')).toBeVisible();
          await expect(guestPage.getByTestId('top-nav')).toHaveCount(0);
          await expect(guestPage.getByTestId('nav-logout-link')).toHaveCount(0);
          await expect(guestPage.getByTestId('login-prompt-banner')).toHaveCount(0);
          await expect(guestPage.getByTestId('visited-states-load-error')).not.toBeVisible();

          if (placeCategory === 'us-county') {
            // County lists only show the counties in the current map area
            // (at most 50 per list), so compare against My Page's count
            // only for the static categories. Here, confirm the county map
            // itself loaded for the shared view.
            await waitForCountyResponse(guestEntries, 'quality-5');
            await expect(guestPage.getByTestId('county-boundaries-load-error')).not.toBeVisible();
          } else {
            await expect(guestPage.locator('[data-testid^="visited-state-item-"]')).toHaveCount(
              counts[placeCategory],
              { timeout: 10_000 }
            );
          }
        }

        // --- US states in detail: the specific, known place ---------------
        await navigateWithinApp(guestPage, sharedPath(username, 'us-state'));
        await waitForMapReady(guestPage);
        await expect(guestPage.getByTestId(`visited-state-item-${TEXAS.id}`)).toBeVisible({ timeout: 10_000 });
        await expect(guestPage.getByTestId(`not-visited-state-item-${TEXAS.id}`)).not.toBeVisible();

        const guestTexas = await texasPosition(guestPage);
        await guestPage.mouse.move(guestTexas.x, guestTexas.y);
        await expect(guestPage.getByTestId('state-info-panel-content')).toHaveText(
          `${TEXAS.name} \u2014 Visited`,
          { timeout: 10_000 }
        );
        await expectPolygonColor(guestPage, guestTexas, VISITED_FILL_COLOR);

        // Read-only: clicking changes nothing on screen and saves nothing.
        await guestPage.mouse.click(guestTexas.x, guestTexas.y);
        await guestPage.waitForTimeout(1000);
        await expect(guestPage.getByTestId('state-info-panel-content')).toHaveText(
          `${TEXAS.name} \u2014 Visited`
        );
        await expectPolygonColor(guestPage, guestTexas, VISITED_FILL_COLOR);
        await expect(guestPage.getByTestId(`visited-state-item-${TEXAS.id}`)).toBeVisible();
        expect(guestWrites).toEqual([]);

        // The visitor's way into the app from a shared page.
        await guestPage.getByTestId('public-places-login-link').click();
        await expect(guestPage.locator('#login-username')).toBeVisible();
      } finally {
        await guestContext.close();
      }
    } finally {
      // Put the account back the way it was found.
      if (changedTexas) {
        await openHome(page);
        await setTexasVisited(page, false);
      }
    }
  });
});

test.describe('shared link for an account that does not exist (no credentials needed)', () => {
  async function openUnknownSharedPage(page) {
    await page.goto('/');
    await waitForMapReady(page);
    // Unique per run, so it can never collide with a real account.
    const unknownUsername = `e2e-no-such-user-${Date.now()}`;
    await navigateWithinApp(page, sharedPath(unknownUsername, 'us-state'));
    await waitForMapReady(page);
    return unknownUsername;
  }

  test('shows a load error with a working retry, and no way to edit', async ({ page }) => {
    const unknownUsername = await openUnknownSharedPage(page);

    await expect(page.getByTestId('public-places-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      new RegExp(`^${escapeRegExp(unknownUsername)}.s visited US States$`)
    );

    const error = page.getByTestId('visited-states-load-error');
    await expect(error).toBeVisible({ timeout: 20_000 });
    await expect(error).toContainText('The shared visited places could not be loaded.');

    // Retry makes a fresh public lookup.
    const retryRequest = page.waitForRequest((request) => request.url().includes('/user-attribute-public?'));
    await page.getByRole('button', { name: 'Retry loading shared places' }).click();
    await retryRequest;
    await expect(error).toBeVisible({ timeout: 20_000 });
  });

  test('offers log in and sign up links that open those forms', async ({ page }) => {
    await openUnknownSharedPage(page);

    await page.getByTestId('public-places-login-link').click();
    await expect(page.locator('#login-username')).toBeVisible();

    await page.goto('/');
    await waitForMapReady(page);
    await navigateWithinApp(page, sharedPath('e2e-no-such-user', 'country'));
    await waitForMapReady(page);
    await page.getByTestId('public-places-signup-link').click();
    await expect(page.locator('#signup-username')).toBeVisible();
  });
});

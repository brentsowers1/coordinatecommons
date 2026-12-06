// Visit_Record_API client.
//
// Small fetch-based client for the existing Visit_Record_API (see
// design.md's "Visit_Record_API Contract"). Authenticated list/save calls:
//   1. Return immediately without a network call if `session` is `null`.
//   2. Attach `Authorization: <session.accessToken>` to the request.
// Public shared-list calls first resolve the URL username through
// `/user-attribute-public`, then send the returned UserId as `sub` to
// `/visit-public`; neither public request carries Authorization. All network
// requests:
//   1. Classify any 401/403 response as `{ kind: 'AUTH_ERROR' }`.
//   2. Abort and reject with `{ kind: 'TIMEOUT' }` after 10 seconds.
//   3. Classify other non-2xx responses, network errors, and malformed JSON
//      as `{ kind: 'FAILURE' }`.
//
// The GET (list) request additionally requires a `placeType=<placeCategory>`
// query parameter on the real backend; the POST (save/toggle) request does
// not need it since it already sends `placeType` in its JSON body.
//
// Task 21.10: both functions now accept a `placeCategory` parameter
// (`'us-state' | 'canada-state' | 'country'`, per design.md/Requirement
// 15.2) instead of hardcoding `'us-state'`, so every existing call site
// must pass `'us-state'` explicitly to keep current behavior unchanged.

import { config } from '../config.js';

const REQUEST_TIMEOUT_MS = 10000;

function buildVisitUrl() {
  return `${config.visitRecordApiBaseUrl}/visit`;
}

// The real backend requires `placeType=<placeCategory>` as a query
// parameter on the GET (list) request specifically; the POST (save/toggle)
// request already conveys `placeType` in its JSON body, so it keeps using
// the bare URL from `buildVisitUrl()`.
function buildVisitListUrl(placeCategory) {
  return `${buildVisitUrl()}?placeType=${encodeURIComponent(placeCategory)}`;
}

function buildUserAttributesUrl() {
  return `${config.visitRecordApiBaseUrl}/user-attribute`;
}

function buildPublicUserAttributesUrl(username) {
  return `${config.visitRecordApiBaseUrl}/user-attribute-public?username=${encodeURIComponent(
    username
  )}`;
}

function buildPublicVisitListUrl(placeCategory, userId) {
  return `${config.visitRecordApiBaseUrl}/visit-public?placeType=${encodeURIComponent(
    placeCategory
  )}&sub=${encodeURIComponent(userId)}`;
}

/**
 * Performs a fetch against the Visit_Record_API with the shared
 * timeout/error-classification behavior. `authorizationToken` is omitted
 * for requests to the two API Gateway public routes.
 *
 * @param {object} init - fetch init options (method, body, etc.), without
 *   `headers.Authorization` or `signal` (those are added here).
 * @param {string} url - the full request URL.
 * @param {string} [authorizationToken] - included as Authorization when set.
 * @returns {Promise<any>} the parsed JSON response body.
 * @throws {{ kind: 'AUTH_ERROR' | 'TIMEOUT' | 'FAILURE' }}
 */
async function performRequest(init, url, authorizationToken) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers = { ...(init && init.headers) };
  if (authorizationToken !== undefined) {
    headers.Authorization = authorizationToken;
  }

  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw { kind: 'TIMEOUT' };
    }
    throw { kind: 'FAILURE' };
  } finally {
    clearTimeout(timeoutId);
  }

  if (response.status === 401 || response.status === 403) {
    throw { kind: 'AUTH_ERROR' };
  }

  if (!response.ok) {
    throw { kind: 'FAILURE' };
  }

  try {
    return await response.json();
  } catch {
    throw { kind: 'FAILURE' };
  }
}

/**
 * Fetches the signed-in user's visited-place records for the given
 * Place_Category via `GET /visit?placeType=<placeCategory>`.
 *
 * Resolves with an array of placeId strings (e.g. `['AZ', 'CA']`), mapped
 * from the API's `placesVisited[].Id` field. Resolves with an empty array
 * (and issues no network call) when `session` is `null`.
 *
 * @param {object|null} session
 * @param {'us-state'|'canada-state'|'country'} placeCategory
 * @returns {Promise<string[]>}
 * @throws {{ kind: 'AUTH_ERROR' | 'TIMEOUT' | 'FAILURE' }}
 */
export async function listVisitedPlaces(session, placeCategory) {
  if (!session) {
    return [];
  }

  const body = await performRequest(
    { method: 'GET' },
    buildVisitListUrl(placeCategory),
    session.accessToken
  );
  const placesVisited = (body && body.placesVisited) || [];
  return placesVisited.map((entry) => entry.Id);
}

/**
 * Fetches another user's publicly shared visited places. The public URL
 * identifies the owner by username, while PlacesVisited is keyed by Cognito
 * subject. Resolve the username through `/user-attribute-public`, then use
 * its `UserId` in the `/visit-public` request. Both calls omit Authorization
 * so the flow works for signed-out viewers as well as signed-in viewers.
 *
 * @param {string|null} username - the shared-list owner's username.
 * @param {'us-state'|'canada-state'|'country'} placeCategory
 * @returns {Promise<string[]>}
 * @throws {{ kind: 'AUTH_ERROR' | 'TIMEOUT' | 'FAILURE' }}
 */
export async function listPublicVisitedPlaces(username, placeCategory) {
  if (!username) {
    return [];
  }

  const userAttributes = await performRequest(
    { method: 'GET' },
    buildPublicUserAttributesUrl(username)
  );
  const userId = userAttributes && userAttributes.UserId;
  if (!userId) {
    throw { kind: 'FAILURE' };
  }

  const body = await performRequest(
    { method: 'GET' },
    buildPublicVisitListUrl(placeCategory, userId)
  );
  const placesVisited = (body && body.placesVisited) || [];
  return placesVisited.map((entry) => entry.Id);
}

/**
 * Creates or updates the visited status of a single place, within the
 * given Place_Category, for the signed-in user. Unmarking a place reuses
 * this same operation with `visited: false` rather than a separate delete
 * call.
 *
 * Resolves immediately (and issues no network call) when `session` is
 * `null`.
 *
 * @param {object|null} session
 * @param {'us-state'|'canada-state'|'country'} placeCategory
 * @param {string} placeId
 * @param {boolean} visited
 * @returns {Promise<{ username: string, placeId: string, visited: boolean }|void>}
 * @throws {{ kind: 'AUTH_ERROR' | 'TIMEOUT' | 'FAILURE' }}
 */
export async function saveVisitedPlace(session, placeCategory, placeId, visited) {
  if (!session) {
    return;
  }

  return performRequest(
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        placeId,
        placeType: placeCategory,
        visited,
      }),
    },
    buildVisitUrl(),
    session.accessToken
  );
}

/**
 * Creates or updates the signed-in user's record in the backend's
 * UserAttributes table via `POST /user-attribute`. The backend takes the
 * username and user id from the verified token and stores only the
 * attributes it allows (`AllowPublicAccess`, `LastLogin`). The row it
 * creates is what lets a shared link (`/places/<username>/<category>`)
 * resolve the username to a user id, see `listPublicVisitedPlaces`.
 *
 * Resolves immediately (and issues no network call) when `session` is
 * `null`.
 *
 * @param {object|null} session
 * @param {{ AllowPublicAccess?: boolean, LastLogin?: string }} attributes
 * @returns {Promise<object|void>}
 * @throws {{ kind: 'AUTH_ERROR' | 'TIMEOUT' | 'FAILURE' }}
 */
export async function saveUserAttributes(session, attributes) {
  if (!session) {
    return;
  }

  return performRequest(
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attributes),
    },
    buildUserAttributesUrl(),
    session.accessToken
  );
}
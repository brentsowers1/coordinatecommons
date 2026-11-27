import React from 'react';
import { listPublicVisitedPlaces } from '../services/visitRecordApiClient';
import { toVisitedStateIdsMap } from './useVisitedPlacesLoader';

/**
 * Loads one public shared-place list. This state is intentionally separate
 * from the signed-in user's shared store and authenticated loader cache, so
 * viewing another user's link cannot overwrite or reuse the viewer's data.
 *
 * @param {string|null} username - the public list owner's username.
 * @param {'us-state'|'canada-state'|'country'} placeCategory
 * @returns {{
 *   status: 'loading'|'ready'|'error',
 *   visitedPlaceIds: { [placeId: string]: true },
 *   retry: () => void,
 * }}
 */
export function usePublicVisitedPlacesLoader(username, placeCategory) {
  const [state, setState] = React.useState(() => ({
    status: username ? 'loading' : 'ready',
    visitedPlaceIds: {},
  }));
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!username) {
      setState({ status: 'ready', visitedPlaceIds: {} });
      return undefined;
    }

    let cancelled = false;
    setState({ status: 'loading', visitedPlaceIds: {} });

    listPublicVisitedPlaces(username, placeCategory)
      .then((placeIds) => {
        if (!cancelled) {
          setState({
            status: 'ready',
            visitedPlaceIds: toVisitedStateIdsMap(placeIds),
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: 'error', visitedPlaceIds: {} });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [username, placeCategory, attempt]);

  const retry = React.useCallback(() => {
    setAttempt((previous) => previous + 1);
  }, []);

  return { ...state, retry };
}

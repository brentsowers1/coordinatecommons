import React from 'react';
import { useSession, useVisitedPlaceIdsByCategory } from '../state/sharedState';
import { useVisitedPlacesLoader } from '../state/useVisitedPlacesLoader';
import { usePlaceBoundariesLoader } from '../data/placeBoundaries';
import { PLACE_CATEGORY_OPTIONS } from './MyPlacesControl';
import { computeMyPlaceCounts } from './computeMyPlaceCounts';
import { pathForRoute } from '../routing/routes';

function CategorySummary({
  definition,
  summary,
  boundariesStatus,
  visitedStatus,
  username,
  onNavigateToEditor,
}) {
  const [copied, setCopied] = React.useState(false);
  const isLoading = boundariesStatus === 'loading' || visitedStatus === 'loading';
  const hasError = boundariesStatus === 'error' || visitedStatus === 'error';

  let visitedCount = '—';
  if (!isLoading && !hasError) {
    visitedCount = summary.visitedCount;
  }

  function handleEditClick(event) {
    event.preventDefault();
    onNavigateToEditor(definition.placeCategory);
  }

  const publicPlacePath = username
    ? pathForRoute({
        page: 'shared',
        username,
        placeCategory: definition.placeCategory,
      })
    : null;

  async function handleShareLinkClick(event) {
    event.preventDefault();

    try {
      const shareUrl = new URL(publicPlacePath, window.location.origin).href;
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <tr data-testid={`my-page-row-${definition.placeCategory}`}>
      <th scope="row">{definition.label}</th>
      <td data-testid={`my-page-visited-count-${definition.placeCategory}`}>
        {hasError ? 'Unavailable' : visitedCount}
      </td>
      <td>{!isLoading && !hasError ? summary.totalCount : '—'}</td>
      <td>
        <a
          href={pathForRoute({ page: 'editor', placeCategory: definition.placeCategory })}
          onClick={handleEditClick}
          data-testid={`my-page-edit-${definition.placeCategory}`}
        >
          Edit
        </a>
        {publicPlacePath ? (
          <>
            {' · '}
            <a
              href={publicPlacePath}
              data-testid={`my-page-view-${definition.placeCategory}`}
            >
              View
            </a>
            {' · '}
            <a
              href={publicPlacePath}
              onClick={handleShareLinkClick}
              data-testid={`my-page-share-${definition.placeCategory}`}
            >
              {copied ? (
                <span
                  data-testid={`my-page-share-copied-${definition.placeCategory}`}
                  role="status"
                  style={{ color: 'green' }}
                >
                  <span aria-hidden="true">✓ </span>
                  Copied to clipboard
                </span>
              ) : (
                'Share Link'
              )}
            </a>
          </>
        ) : null}
      </td>
    </tr>
  );
}

/**
 * Shows the signed-in user's visited-place totals for all supported place
 * categories. Guests can also see local marks made in the current session.
 *
 * @param {Object} props
 * @param {(placeCategory: string) => void} [props.onNavigateToEditor]
 */
export function MyPage({ onNavigateToEditor = () => {} }) {
  const [session] = useSession();
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();

  const usBoundaries = usePlaceBoundariesLoader('us-state');
  const canadaBoundaries = usePlaceBoundariesLoader('canada-state');
  const countryBoundaries = usePlaceBoundariesLoader('country');

  const usVisited = useVisitedPlacesLoader(session, 'us-state');
  const countyVisited = useVisitedPlacesLoader(session, 'us-county');
  const canadaVisited = useVisitedPlacesLoader(session, 'canada-state');
  const countryVisited = useVisitedPlacesLoader(session, 'country');

  const loaderData = [
    {
      definition: PLACE_CATEGORY_OPTIONS.find(({ placeCategory }) => placeCategory === 'us-state'),
      boundaries: usBoundaries,
      visited: usVisited,
    },
    {
      definition: PLACE_CATEGORY_OPTIONS.find(({ placeCategory }) => placeCategory === 'us-county'),
      // County geometry is intentionally viewport-scoped and must never be
      // fetched just to calculate this national total.
      boundaries: { status: 'ready', placeBoundaries: [] },
      visited: countyVisited,
      totalCount: 3144,
    },
    {
      definition: PLACE_CATEGORY_OPTIONS.find(({ placeCategory }) => placeCategory === 'canada-state'),
      boundaries: canadaBoundaries,
      visited: canadaVisited,
    },
    {
      definition: PLACE_CATEGORY_OPTIONS.find(({ placeCategory }) => placeCategory === 'country'),
      boundaries: countryBoundaries,
      visited: countryVisited,
    },
  ];

  const summaries = computeMyPlaceCounts(
    loaderData.map(({ definition, boundaries, visited, totalCount }) => ({
      placeCategory: definition.placeCategory,
      regions: boundaries.placeBoundaries,
      totalCount,
      // The loader deliberately preserves its private empty guest state, so
      // guests must use the shared store where local marks are recorded.
      visitedPlaceIds:
        session && visited.status === 'ready'
          ? visited.visitedPlaceIds
          : visitedPlaceIdsByCategory[definition.placeCategory],
    }))
  );

  return (
    <section data-testid="my-page">
      <h1>My Page</h1>
      <table>
        <caption>Visited places</caption>
        <thead>
          <tr>
            <th scope="col">Place category</th>
            <th scope="col">Visited</th>
            <th scope="col">Total places</th>
            <th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {loaderData.map(({ definition, boundaries, visited }, index) => (
            <CategorySummary
              key={definition.placeCategory}
              definition={definition}
              summary={summaries[index]}
              boundariesStatus={boundaries.status}
              visitedStatus={visited.status}
              username={session && session.username}
              onNavigateToEditor={onNavigateToEditor}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

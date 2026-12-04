import React from 'react';
import { useSession, useVisitedPlaceIdsByCategory } from '../state/sharedState';
import { useVisitedPlacesLoader } from '../state/useVisitedPlacesLoader';
import { usePlaceBoundariesLoader } from '../data/placeBoundaries';
import { PLACE_CATEGORY_OPTIONS } from './MyPlacesControl';
import { computeMyPlaceCounts } from './computeMyPlaceCounts';
import { computeCountyStateBreakdown, formatPercentVisited } from './computeCountyStateBreakdown';
import { US_COUNTY_TOTAL } from '../data/usStateCounties';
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
      <td data-testid={`my-page-percent-visited-${definition.placeCategory}`}>
        {!isLoading && !hasError
          ? formatPercentVisited(summary.visitedCount, summary.totalCount)
          : '—'}
      </td>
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
 * Breakdown of visited counties by state, with a United States total row.
 * Needs only the visited county IDs: each ID's first two digits identify its
 * state, and per-state totals are static, so no county geometry is loaded.
 */
function CountyStateBreakdown({ visitedCountyIds, status }) {
  if (status === 'loading') {
    return <p role="status" data-testid="my-page-county-states-loading">Loading counties by state&hellip;</p>;
  }
  if (status === 'error') {
    return <p role="alert" data-testid="my-page-county-states-error">Counties by state are unavailable.</p>;
  }

  const { rows, total } = computeCountyStateBreakdown(visitedCountyIds);

  return (
    <table data-testid="my-page-county-states">
      <caption>US counties visited by state</caption>
      <thead>
        <tr>
          <th scope="col">State</th>
          <th scope="col">Visited</th>
          <th scope="col">Total counties</th>
          <th scope="col">Percent visited</th>
        </tr>
      </thead>
      <tbody>
        <tr data-testid="my-page-county-state-row-total">
          <th scope="row">United States</th>
          <td>{total.visitedCount}</td>
          <td>{total.totalCount}</td>
          <td>{formatPercentVisited(total.visitedCount, total.totalCount)}</td>
        </tr>
        {rows.map((row) => (
          <tr key={row.stateId} data-testid={`my-page-county-state-row-${row.stateId}`}>
            <th scope="row">{row.name}</th>
            <td>{row.visitedCount}</td>
            <td>{row.totalCount}</td>
            <td>{formatPercentVisited(row.visitedCount, row.totalCount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
      totalCount: US_COUNTY_TOTAL,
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

  // The loader deliberately preserves its private empty guest state, so
  // guests must use the shared store where local marks are recorded.
  const visitedPlaceIdsFor = (placeCategory, visited) =>
    session && visited.status === 'ready'
      ? visited.visitedPlaceIds
      : visitedPlaceIdsByCategory[placeCategory];
  const countyVisitedPlaceIds = visitedPlaceIdsFor('us-county', countyVisited);

  const summaries = computeMyPlaceCounts(
    loaderData.map(({ definition, boundaries, visited, totalCount }) => ({
      placeCategory: definition.placeCategory,
      regions: boundaries.placeBoundaries,
      totalCount,
      visitedPlaceIds: visitedPlaceIdsFor(definition.placeCategory, visited),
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
            <th scope="col">Percent visited</th>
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
      <CountyStateBreakdown
        visitedCountyIds={countyVisitedPlaceIds}
        status={countyVisited.status}
      />
    </section>
  );
}

import {
  US_COUNTY_TOTAL,
  US_STATE_COUNTY_TOTALS,
  stateForCountyPlaceId,
} from '../data/usStateCounties';

/**
 * Formats a visited share as a percentage with one decimal place
 * (e.g. "12.5%"). Returns "—" when there is nothing to measure against.
 *
 * @param {number} visitedCount
 * @param {number} totalCount
 * @returns {string}
 */
export function formatPercentVisited(visitedCount, totalCount) {
  if (!totalCount) {
    return '—';
  }
  const percent = (visitedCount / totalCount) * 100;
  // Avoid showing "0.0%" when something has been visited.
  if (visitedCount > 0 && percent < 0.05) {
    return '<0.1%';
  }
  return `${((visitedCount / totalCount) * 100).toFixed(1)}%`;
}

/**
 * Groups visited counties by state. Visited IDs that are not a GEOID in one
 * of the 50 states or DC are ignored, since they do not represent a county
 * the map can display.
 *
 * @param {{ [countyPlaceId: string]: true }} [visitedCountyIds]
 * @returns {{
 *   rows: Array<{ stateId: string, name: string, visitedCount: number, totalCount: number }>,
 *   total: { visitedCount: number, totalCount: number }
 * }} rows are ordered by state name.
 */
export function computeCountyStateBreakdown(visitedCountyIds = {}) {
  const visitedByFips = new Map();
  Object.keys(visitedCountyIds).forEach((countyPlaceId) => {
    const state = stateForCountyPlaceId(countyPlaceId);
    if (state) {
      visitedByFips.set(state.fips, (visitedByFips.get(state.fips) ?? 0) + 1);
    }
  });

  const rows = US_STATE_COUNTY_TOTALS.map((state) => ({
    stateId: state.stateId,
    name: state.name,
    visitedCount: visitedByFips.get(state.fips) ?? 0,
    totalCount: state.countyCount,
  })).sort((left, right) => left.name.localeCompare(right.name));

  const visitedTotal = rows.reduce((sum, row) => sum + row.visitedCount, 0);
  return { rows, total: { visitedCount: visitedTotal, totalCount: US_COUNTY_TOTAL } };
}

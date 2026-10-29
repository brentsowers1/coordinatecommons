import { partitionPlaceBoundariesByVisited } from './partitionPlaceBoundariesByVisited';

/**
 * Computes the visited count for each category from known boundary records.
 * Unknown IDs returned by an API or left in shared state are intentionally
 * excluded from the count because they do not represent displayed places.
 *
 * @param {Array<{ placeCategory: string, regions: Array<{ placeId: string }>, visitedPlaceIds: Object }>} categoryData
 * @returns {Array<{ placeCategory: string, visitedCount: number, totalCount: number }>}
 */
export function computeMyPlaceCounts(categoryData) {
  return categoryData.map(({ placeCategory, regions = [], visitedPlaceIds = {} }) => ({
    placeCategory,
    visitedCount: partitionPlaceBoundariesByVisited(regions, visitedPlaceIds).visited.length,
    totalCount: regions.length,
  }));
}

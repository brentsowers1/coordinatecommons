import { config } from '../config.js';

/**
 * Requests the public, viewport-scoped county GeoJSON. This endpoint is
 * deliberately unauthenticated because public shared maps use it too.
 *
 * @param {{west: number, south: number, east: number, north: number, zoom: number}} viewport
 * @param {AbortSignal} [signal]
 * @returns {Promise<{type: 'FeatureCollection', features: Array, metadata: Object}>}
 */
export async function fetchCountyBoundaries(viewport, signal) {
  const query = new URLSearchParams({
    west: String(viewport.west),
    south: String(viewport.south),
    east: String(viewport.east),
    north: String(viewport.north),
    zoom: String(viewport.zoom),
  });
  const response = await fetch(`${config.countyBoundariesApiUrl}?${query.toString()}`, { signal });

  if (!response.ok) {
    let message = 'County boundaries could not be loaded.';
    try {
      const body = await response.json();
      if (body && typeof body.Error === 'string') {
        message = body.Error;
      }
    } catch {
      // Keep the safe generic message when the error body is not JSON.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  const geojson = await response.json();
  if (geojson?.type !== 'FeatureCollection' || !Array.isArray(geojson.features)) {
    throw new Error('County boundary data is invalid. Please try again.');
  }
  return geojson;
}

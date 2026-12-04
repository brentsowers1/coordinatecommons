import React from 'react';
import { fetchCountyBoundaries } from '../services/countyBoundariesApiClient';

export const COUNTY_MINIMUM_ZOOM = 5;
const REQUEST_DEBOUNCE_MS = 200;
const MAXIMUM_SUBDIVISION_DEPTH = 7;

export function countyQualityBucketForZoom(zoom) {
  if (zoom < 5 || zoom > 18) {
    return null;
  }
  if (zoom <= 6) return 'quality-5';
  if (zoom <= 8) return 'quality-7';
  if (zoom <= 10) return 'quality-9';
  if (zoom <= 12) return 'quality-11';
  if (zoom <= 14) return 'quality-13';
  return 'quality-15';
}

function longitudeSegments(west, east) {
  return east >= west ? [{ west, east }] : [{ west, east: 180 }, { west: -180, east }];
}

function longitudeSpan(viewport) {
  return viewport.east >= viewport.west
    ? viewport.east - viewport.west
    : viewport.east + 360 - viewport.west;
}

function normalizeLongitude(longitude) {
  let normalized = longitude;
  while (normalized >= 180) normalized -= 360;
  while (normalized < -180) normalized += 360;
  return normalized;
}

/** Splits a viewport along its longer geographic dimension. */
export function splitCountyViewport(viewport) {
  const width = longitudeSpan(viewport);
  const height = viewport.north - viewport.south;

  if (width >= height) {
    const midpoint = normalizeLongitude(viewport.west + width / 2);
    return [
      { ...viewport, east: midpoint },
      { ...viewport, west: midpoint },
    ];
  }

  const midpoint = viewport.south + height / 2;
  return [
    { ...viewport, north: midpoint },
    { ...viewport, south: midpoint },
  ];
}

function requestedCoverage(viewport) {
  return {
    south: viewport.south,
    north: viewport.north,
    longitudeSegments: longitudeSegments(viewport.west, viewport.east),
  };
}

/**
 * Merges successful subrequests. API tiles intentionally overlap, so county
 * GEOIDs provide the stable key used to eliminate duplicate features.
 */
export function mergeCountyBoundaryResponses(responses, viewport) {
  const featuresByPlaceId = new Map();
  for (const response of responses) {
    for (const feature of response.features || []) {
      const placeId = feature?.properties?.placeId;
      if (typeof placeId === 'string' && !featuresByPlaceId.has(placeId)) {
        featuresByPlaceId.set(placeId, feature);
      }
    }
  }

  // State border pieces overlap between tiles in the same way, and are keyed
  // by their own id.
  const stateBoundariesById = new Map();
  for (const response of responses) {
    for (const feature of response.stateBoundaries?.features || []) {
      const id = feature?.properties?.id;
      if (typeof id === 'string' && !stateBoundariesById.has(id)) {
        stateBoundariesById.set(id, feature);
      }
    }
  }

  const firstMetadata = responses[0]?.metadata || {};
  return {
    type: 'FeatureCollection',
    features: [...featuresByPlaceId.values()].sort((left, right) =>
      left.properties.placeId.localeCompare(right.properties.placeId)
    ),
    stateBoundaries: {
      type: 'FeatureCollection',
      features: [...stateBoundariesById.values()].sort((left, right) =>
        left.properties.id.localeCompare(right.properties.id)
      ),
    },
    metadata: {
      ...firstMetadata,
      // A split response can only safely cache the requested viewport itself.
      // Each subrequest has its own buffer, whose overlap differs at every
      // split edge. Treating their outer envelope as complete would create
      // gaps after a pan.
      coverage: requestedCoverage(viewport),
    },
  };
}

/**
 * Retries a response-size rejection as smaller viewport requests. This keeps
 * the API's byte limit intact while still showing counties for wide map
 * canvases at zoom 5. Any non-422 response is surfaced unchanged.
 */
export async function fetchCountyViewportWithSubdivision(
  viewport,
  signal,
  fetcher = fetchCountyBoundaries,
  depth = 0
) {
  try {
    return await fetcher(viewport, signal);
  } catch (error) {
    if (error?.status !== 422 || depth >= MAXIMUM_SUBDIVISION_DEPTH || signal?.aborted) {
      throw error;
    }

    const [firstViewport, secondViewport] = splitCountyViewport(viewport);
    // Keep the recursive requests sequential. A maximum-sized subdivision
    // should not create a burst that exceeds API Gateway's 10 req/s limit.
    const firstResponse = await fetchCountyViewportWithSubdivision(
      firstViewport,
      signal,
      fetcher,
      depth + 1
    );
    const secondResponse = await fetchCountyViewportWithSubdivision(
      secondViewport,
      signal,
      fetcher,
      depth + 1
    );
    return mergeCountyBoundaryResponses([firstResponse, secondResponse], viewport);
  }
}

/** Returns true when the visible map bounds fit within the API's buffered coverage. */
export function coverageContainsViewport(coverage, viewport) {
  if (!coverage || viewport.south < coverage.south || viewport.north > coverage.north) {
    return false;
  }
  const cachedSegments = coverage.longitudeSegments || [];
  return longitudeSegments(viewport.west, viewport.east).every((visibleSegment) =>
    cachedSegments.some(
      (cachedSegment) =>
        visibleSegment.west >= cachedSegment.west && visibleSegment.east <= cachedSegment.east
    )
  );
}

export function viewportFromMap(map) {
  const bounds = map.getBounds();
  const zoom = Math.floor(map.getZoom());
  if (!bounds || !Number.isInteger(zoom)) {
    return null;
  }
  const northEast = bounds.getNorthEast();
  const southWest = bounds.getSouthWest();
  if (!northEast || !southWest) {
    return null;
  }

  const value = (point, key) => (typeof point[key] === 'function' ? point[key]() : point[key]);
  const viewport = {
    west: value(southWest, 'lng'),
    south: value(southWest, 'lat'),
    east: value(northEast, 'lng'),
    north: value(northEast, 'lat'),
    zoom,
  };
  return Object.values(viewport).every(Number.isFinite) ? viewport : null;
}

/**
 * Loads county GeoJSON only for the current map viewport. The backend returns
 * buffered coverage metadata, which lets this hook avoid duplicate requests
 * while the visible map remains within the response's buffer.
 */
export function useViewportCountyBoundaries(map, enabled) {
  const [status, setStatus] = React.useState('idle');
  const [featureCollection, setFeatureCollection] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [retryGeneration, setRetryGeneration] = React.useState(0);
  const responseRef = React.useRef(null);
  const requestRef = React.useRef({ generation: 0, controller: null });

  const retry = React.useCallback(() => {
    responseRef.current = null;
    setError(null);
    setRetryGeneration((value) => value + 1);
  }, []);

  React.useEffect(() => {
    if (!map || !enabled) {
      requestRef.current.controller?.abort();
      requestRef.current.controller = null;
      setStatus('idle');
      setError(null);
      setFeatureCollection(null);
      return undefined;
    }

    let timeoutId = null;
    let disposed = false;
    const activeRequest = {
      generation: requestRef.current.generation,
      controller: null,
    };
    requestRef.current = activeRequest;

    const requestForCurrentViewport = async () => {
      const viewport = viewportFromMap(map);
      if (!viewport) {
        return;
      }
      if (viewport.zoom < COUNTY_MINIMUM_ZOOM) {
        responseRef.current = null;
        setFeatureCollection(null);
        setError(null);
        setStatus('below-zoom');
        return;
      }

      const requestedQuality = countyQualityBucketForZoom(viewport.zoom);
      const cached = responseRef.current;
      if (
        cached &&
        cached.metadata?.qualityBucket === requestedQuality &&
        coverageContainsViewport(cached.metadata.coverage, viewport)
      ) {
        setError(null);
        setStatus('ready');
        return;
      }

      const generation = activeRequest.generation;
      const controller = new AbortController();
      activeRequest.controller = controller;
      setError(null);
      setStatus('loading');

      try {
        const response = await fetchCountyViewportWithSubdivision(viewport, controller.signal);
        if (
          disposed ||
          controller.signal.aborted ||
          requestRef.current !== activeRequest ||
          generation !== activeRequest.generation
        ) {
          return;
        }
        responseRef.current = response;
        setFeatureCollection(response);
        setStatus('ready');
      } catch (requestError) {
        if (
          disposed ||
          controller.signal.aborted ||
          requestRef.current !== activeRequest ||
          generation !== activeRequest.generation
        ) {
          return;
        }
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'County boundaries could not be loaded.'
        );
        setStatus('error');
      }
    };

    const scheduleRequest = () => {
      activeRequest.generation += 1;
      activeRequest.controller?.abort();
      activeRequest.controller = null;
      requestRef.current = activeRequest;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      timeoutId = setTimeout(requestForCurrentViewport, REQUEST_DEBOUNCE_MS);
    };

    const idleListener = map.addListener('idle', scheduleRequest);
    scheduleRequest();

    return () => {
      disposed = true;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      idleListener.remove();
      activeRequest.generation += 1;
      activeRequest.controller?.abort();
      activeRequest.controller = null;
      if (requestRef.current === activeRequest) {
        requestRef.current = { generation: activeRequest.generation, controller: null };
      }
    };
  }, [map, enabled, retryGeneration]);

  return { status, featureCollection, error, retry };
}

import React from 'react';
import { fetchCountyBoundaries } from '../services/countyBoundariesApiClient';

export const COUNTY_MINIMUM_ZOOM = 5;
const REQUEST_DEBOUNCE_MS = 200;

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
        const response = await fetchCountyBoundaries(viewport, controller.signal);
        if (disposed || controller.signal.aborted || requestRef.current !== activeRequest || generation !== activeRequest.generation) {
          return;
        }
        responseRef.current = response;
        setFeatureCollection(response);
        setStatus('ready');
      } catch (requestError) {
        if (disposed || controller.signal.aborted || requestRef.current !== activeRequest || generation !== activeRequest.generation) {
          return;
        }
        setError(requestError instanceof Error ? requestError.message : 'County boundaries could not be loaded.');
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

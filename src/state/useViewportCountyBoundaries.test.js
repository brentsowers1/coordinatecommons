import { act, render, screen, waitFor } from '@testing-library/react';

jest.mock('../services/countyBoundariesApiClient', () => ({
  fetchCountyBoundaries: jest.fn(),
}));

import { fetchCountyBoundaries } from '../services/countyBoundariesApiClient';
import {
  COUNTY_MINIMUM_ZOOM,
  coverageContainsViewport,
  fetchCountyViewportWithSubdivision,
  mergeCountyBoundaryResponses,
  splitCountyViewport,
  useViewportCountyBoundaries,
} from './useViewportCountyBoundaries';

function createMap(viewport) {
  const listeners = {};
  return {
    viewport,
    addListener: jest.fn((event, callback) => {
      listeners[event] = callback;
      return { remove: jest.fn() };
    }),
    getBounds() {
      return {
        getSouthWest: () => ({ lat: () => this.viewport.south, lng: () => this.viewport.west }),
        getNorthEast: () => ({ lat: () => this.viewport.north, lng: () => this.viewport.east }),
      };
    },
    getZoom() {
      return this.viewport.zoom;
    },
    idle() {
      listeners.idle();
    },
  };
}

function Harness({ map }) {
  const result = useViewportCountyBoundaries(map, true);
  return <output data-testid="result">{JSON.stringify({ status: result.status, error: result.error })}</output>;
}

const VIEWPORT = { west: -123, south: 37, east: -122, north: 38, zoom: 5 };
const RESPONSE = {
  type: 'FeatureCollection',
  features: [],
  metadata: {
    qualityBucket: 'quality-5',
    coverage: {
      west: -124,
      south: 36,
      east: -121,
      north: 39,
      longitudeSegments: [{ west: -124, east: -121 }],
    },
  },
};

describe('useViewportCountyBoundaries', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    fetchCountyBoundaries.mockResolvedValue(RESPONSE);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('does not request county geometry below zoom 5', async () => {
    const map = createMap({ ...VIEWPORT, zoom: COUNTY_MINIMUM_ZOOM - 1 });
    render(<Harness map={map} />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });

    expect(fetchCountyBoundaries).not.toHaveBeenCalled();
    expect(screen.getByTestId('result')).toHaveTextContent('below-zoom');
  });

  it('debounces idle movement and reuses buffered county coverage at the same quality', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);

    act(() => {
      map.idle();
      map.idle();
      map.idle();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1));
    expect(fetchCountyBoundaries).toHaveBeenCalledWith(VIEWPORT, expect.any(AbortSignal));

    act(() => map.idle());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1);

    map.viewport = { ...VIEWPORT, zoom: 7 };
    act(() => map.idle());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(2));
  });

  it('splits an oversized response until each request fits, then de-duplicates its county features', async () => {
    const tooLarge = new Error('The requested map area returns too much data. Zoom in and try again.');
    tooLarge.status = 422;
    const fetcher = jest.fn((viewport) => {
      if (viewport.east - viewport.west > 15) {
        return Promise.reject(tooLarge);
      }
      return Promise.resolve({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { placeId: '06075', name: 'San Francisco County' } },
          {
            type: 'Feature',
            properties: { placeId: `county-${viewport.west}`, name: `County ${viewport.west}` },
          },
        ],
        metadata: { qualityBucket: 'quality-5', vintage: '2026-01-01' },
      });
    });
    const viewport = { west: -125, south: 31, east: -73, north: 47, zoom: 5 };

    const result = await fetchCountyViewportWithSubdivision(viewport, new AbortController().signal, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(7);
    expect(result.features.filter((feature) => feature.properties.placeId === '06075')).toHaveLength(1);
    expect(result.metadata.coverage).toEqual({
      south: 31,
      north: 47,
      longitudeSegments: [{ west: -125, east: -73 }],
    });
  });

  it('splits viewports across the anti-meridian without creating a world-spanning request', () => {
    const [westernHalf, easternHalf] = splitCountyViewport({
      west: 170,
      south: 10,
      east: -170,
      north: 20,
      zoom: 5,
    });

    expect(westernHalf).toMatchObject({ west: 170, east: -180 });
    expect(easternHalf).toMatchObject({ west: -180, east: -170 });
  });

  it('merges tile-overlap duplicates by county GEOID', () => {
    const result = mergeCountyBoundaryResponses(
      [
        {
          features: [{ properties: { placeId: '06075', name: 'San Francisco County' } }],
          metadata: { qualityBucket: 'quality-5' },
        },
        {
          features: [
            { properties: { placeId: '06075', name: 'San Francisco County' } },
            { properties: { placeId: '06081', name: 'San Mateo County' } },
          ],
        },
      ],
      { west: -123, south: 37, east: -122, north: 38, zoom: 5 }
    );

    expect(result.features.map((feature) => feature.properties.placeId)).toEqual(['06075', '06081']);
  });

  it('merges state border pieces by id and tolerates responses without them', () => {
    const border = (id) => ({ properties: { id }, geometry: { type: 'LineString', coordinates: [] } });
    const result = mergeCountyBoundaryResponses(
      [
        {
          features: [],
          stateBoundaries: { type: 'FeatureCollection', features: [border('06-41/0/1'), border('06-41/0/0')] },
        },
        { features: [], stateBoundaries: { type: 'FeatureCollection', features: [border('06-41/0/1')] } },
        { features: [] },
      ],
      { west: -123, south: 37, east: -122, north: 38, zoom: 5 }
    );

    expect(result.stateBoundaries.type).toBe('FeatureCollection');
    expect(result.stateBoundaries.features.map((feature) => feature.properties.id)).toEqual([
      '06-41/0/0',
      '06-41/0/1',
    ]);
  });

  it('recognizes wrapped and ordinary buffered longitude coverage', () => {
    expect(
      coverageContainsViewport(
        { south: 0, north: 10, longitudeSegments: [{ west: 170, east: 180 }, { west: -180, east: -170 }] },
        { west: 175, east: -175, south: 2, north: 8 }
      )
    ).toBe(true);
    expect(
      coverageContainsViewport(
        { south: 0, north: 10, longitudeSegments: [{ west: -10, east: 10 }] },
        { west: -11, east: 5, south: 2, north: 8 }
      )
    ).toBe(false);
  });
});

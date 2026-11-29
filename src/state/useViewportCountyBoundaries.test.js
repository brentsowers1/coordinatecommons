import { act, render, screen, waitFor } from '@testing-library/react';

jest.mock('../services/countyBoundariesApiClient', () => ({
  fetchCountyBoundaries: jest.fn(),
}));

import { fetchCountyBoundaries } from '../services/countyBoundariesApiClient';
import {
  COUNTY_MINIMUM_ZOOM,
  coverageContainsViewport,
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

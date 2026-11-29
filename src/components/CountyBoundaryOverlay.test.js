import { act, render } from '@testing-library/react';

import { CountyBoundaryOverlay } from './CountyBoundaryOverlay';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';

const COUNTY_FEATURE_COLLECTION = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { placeId: '06075', name: 'San Francisco County' },
      geometry: { type: 'Polygon', coordinates: [[[-123, 37], [-122, 37], [-122, 38], [-123, 37]]] },
    },
  ],
};

function createMap() {
  const listeners = {};
  const feature = { getProperty: (name) => (name === 'placeId' ? '06075' : undefined) };
  const data = {
    addGeoJson: jest.fn(() => [feature]),
    addListener: jest.fn((event, callback) => {
      listeners[event] = callback;
      return { remove: jest.fn() };
    }),
    remove: jest.fn(),
    setStyle: jest.fn(),
  };
  return {
    data,
    trigger(event) {
      listeners[event]({ feature });
    },
    feature,
  };
}

describe('CountyBoundaryOverlay', () => {
  it('uses Data-layer GeoJSON, styles visited counties, and prevents mutations on a public map', () => {
    const map = createMap();
    const onCountyBoundaryClick = jest.fn();
    const { rerender } = render(
      <CountyBoundaryOverlay
        map={map}
        featureCollection={COUNTY_FEATURE_COLLECTION}
        onCountyBoundaryClick={onCountyBoundaryClick}
        visitedPlaceIdsOverride={{ '06075': true }}
      />
    );

    expect(map.data.addGeoJson).toHaveBeenCalledWith(COUNTY_FEATURE_COLLECTION);
    expect(map.data.addListener.mock.calls.map(([name]) => name)).toEqual(
      expect.arrayContaining(['click', 'mouseover', 'mouseout'])
    );
    const style = map.data.setStyle.mock.calls.at(-1)[0];
    expect(style(map.feature).fillColor).toBe(VISITED_FILL_COLOR);

    act(() => map.trigger('click'));
    expect(onCountyBoundaryClick).toHaveBeenCalledWith('06075');

    rerender(
      <CountyBoundaryOverlay
        map={map}
        featureCollection={COUNTY_FEATURE_COLLECTION}
        onCountyBoundaryClick={onCountyBoundaryClick}
        readOnly
        visitedPlaceIdsOverride={{}}
      />
    );
    const publicStyle = map.data.setStyle.mock.calls.at(-1)[0];
    expect(publicStyle(map.feature).fillColor).toBe(NOT_VISITED_FILL_COLOR);

    act(() => map.trigger('click'));
    expect(onCountyBoundaryClick).toHaveBeenCalledTimes(1);
  });
});

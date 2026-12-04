import { render } from '@testing-library/react';

import { StateOutlineOverlay, STATE_OUTLINE_STROKE_WEIGHT } from './StateOutlineOverlay';

const REGIONS = [
  {
    placeId: 'CO',
    name: 'Colorado',
    polygons: [[[-109, 37], [-102, 37], [-102, 41], [-109, 37]]],
  },
  {
    placeId: 'HI',
    name: 'Hawaii',
    polygons: [
      [[-156, 20], [-155, 20], [-155, 21], [-156, 20]],
      [[-158, 21], [-157, 21], [-157, 22], [-158, 21]],
    ],
  },
];

describe('StateOutlineOverlay', () => {
  let polylines;

  beforeEach(() => {
    polylines = [];
    window.google = {
      maps: {
        Polyline: jest.fn(function Polyline(options) {
          this.options = options;
          this.setMap = jest.fn();
          polylines.push(this);
        }),
      },
    };
  });

  afterEach(() => {
    delete window.google;
  });

  it('draws one thick, non-clickable, unfilled outline per boundary ring', () => {
    const map = {};
    render(<StateOutlineOverlay map={map} regions={REGIONS} />);

    expect(polylines).toHaveLength(3);
    polylines.forEach(({ options }) => {
      expect(options.map).toBe(map);
      expect(options.clickable).toBe(false);
      expect(options.strokeWeight).toBe(STATE_OUTLINE_STROKE_WEIGHT);
    });
    expect(polylines[0].options.path[0]).toEqual({ lat: 37, lng: -109 });
  });

  it('is thicker than the county border weight', () => {
    expect(STATE_OUTLINE_STROKE_WEIGHT).toBeGreaterThan(1);
  });

  it('removes every outline from the map on unmount', () => {
    const { unmount } = render(<StateOutlineOverlay map={{}} regions={REGIONS} />);
    unmount();

    polylines.forEach((polyline) => expect(polyline.setMap).toHaveBeenCalledWith(null));
  });

  it('draws nothing until the map and regions are available', () => {
    const { rerender } = render(<StateOutlineOverlay map={null} regions={REGIONS} />);
    rerender(<StateOutlineOverlay map={{}} regions={[]} />);

    expect(polylines).toHaveLength(0);
  });
});

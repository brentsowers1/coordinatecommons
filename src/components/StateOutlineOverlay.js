// Draws unfilled US state outlines over the county map so state borders stand
// out from the thinner county borders. The outlines are non-interactive: the
// county Data layer underneath keeps handling hover and click.

import React from 'react';

// County borders are drawn at weight 1 (see CountyBoundaryOverlay).
export const STATE_OUTLINE_STROKE_WEIGHT = 3;

// Keeps the outlines above county fills and borders.
const STATE_OUTLINE_Z_INDEX = 1000;

function isGoogleMapsAvailable() {
  return typeof window !== 'undefined' && window.google != null && window.google.maps != null;
}

/**
 * @param {Object} props
 * @param {google.maps.Map | null} props.map
 * @param {import('../data/placeBoundaries').PlaceBoundary[]} props.regions - the
 *   `'us-state'` boundaries. Nothing is drawn until this is non-empty.
 */
export function StateOutlineOverlay({ map, regions }) {
  React.useEffect(() => {
    if (!map || !regions || regions.length === 0 || !isGoogleMapsAvailable()) {
      return undefined;
    }

    const { Polyline } = window.google.maps;
    const outlines = [];
    regions.forEach((region) => {
      region.polygons.forEach((ring) => {
        outlines.push(
          new Polyline({
            path: ring.map(([lng, lat]) => ({ lat, lng })),
            map,
            strokeColor: '#000000',
            strokeOpacity: 1,
            strokeWeight: STATE_OUTLINE_STROKE_WEIGHT,
            zIndex: STATE_OUTLINE_Z_INDEX,
            clickable: false,
          })
        );
      });
    });

    return () => {
      outlines.forEach((outline) => outline.setMap(null));
    };
  }, [map, regions]);

  return null;
}

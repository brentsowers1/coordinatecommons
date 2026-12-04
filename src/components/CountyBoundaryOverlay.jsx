import React from 'react';
import {
  useInfoPanelPlaceId,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
} from '../state/sharedState';
import { resolveFillColor } from './resolveFillColor';
import { useIsHoverCapable } from './PlaceInfoPanel';

export const DEFAULT_COUNTY_FILL_OPACITY = 0.6;
// The hovered county is less transparent than the others so it stands out.
export const HOVERED_COUNTY_FILL_OPACITY = 0.9;

const COUNTY_STYLE = {
  fillOpacity: DEFAULT_COUNTY_FILL_OPACITY,
  strokeColor: '#000000',
  strokeOpacity: 0.8,
  strokeWeight: 1,
  clickable: true,
};

function isGoogleMapsDataLayerAvailable(map) {
  return Boolean(map && map.data && typeof map.data.addGeoJson === 'function');
}

/** Renders viewport county GeoJSON through the Google Maps Data layer. */
export function CountyBoundaryOverlay({
  map,
  featureCollection,
  onCountyBoundaryClick = () => {},
  readOnly = false,
  visitedPlaceIdsOverride,
}) {
  const [selectedPlaceCategory] = useSelectedPlaceCategory();
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setInfoPanelPlaceId] = useInfoPanelPlaceId();
  const isHoverCapable = useIsHoverCapable();
  const visitedPlaceIds = visitedPlaceIdsOverride ?? visitedPlaceIdsByCategory[selectedPlaceCategory];

  const featureByPlaceIdRef = React.useRef(new Map());
  const visitedPlaceIdsRef = React.useRef(visitedPlaceIds);
  const onCountyBoundaryClickRef = React.useRef(onCountyBoundaryClick);
  const readOnlyRef = React.useRef(readOnly);
  const isHoverCapableRef = React.useRef(isHoverCapable);
  const setInfoPanelPlaceIdRef = React.useRef(setInfoPanelPlaceId);
  visitedPlaceIdsRef.current = visitedPlaceIds;
  onCountyBoundaryClickRef.current = onCountyBoundaryClick;
  readOnlyRef.current = readOnly;
  isHoverCapableRef.current = isHoverCapable;
  setInfoPanelPlaceIdRef.current = setInfoPanelPlaceId;

  React.useEffect(() => {
    if (!isGoogleMapsDataLayerAvailable(map)) {
      return undefined;
    }

    const styleFeature = (feature) => ({
      ...COUNTY_STYLE,
      fillColor: resolveFillColor(feature.getProperty('placeId'), visitedPlaceIdsRef.current),
    });
    map.data.setStyle(styleFeature);

    const mouseOverListener = map.data.addListener('mouseover', (event) => {
      if (isHoverCapableRef.current) {
        // overrideStyle layers on top of the style function, so it survives
        // the setStyle call that recolors counties when visited places change.
        map.data.overrideStyle(event.feature, { fillOpacity: HOVERED_COUNTY_FILL_OPACITY });
        setInfoPanelPlaceIdRef.current(event.feature.getProperty('placeId'));
      }
    });
    const mouseOutListener = map.data.addListener('mouseout', (event) => {
      if (isHoverCapableRef.current) {
        if (event?.feature) {
          map.data.revertStyle(event.feature);
        }
        setInfoPanelPlaceIdRef.current(null);
      }
    });
    const clickListener = map.data.addListener('click', (event) => {
      const placeId = event.feature.getProperty('placeId');
      if (!placeId) {
        return;
      }
      if (!isHoverCapableRef.current) {
        setInfoPanelPlaceIdRef.current(placeId);
      }
      if (!readOnlyRef.current) {
        onCountyBoundaryClickRef.current(placeId);
      }
    });

    return () => {
      mouseOverListener.remove();
      mouseOutListener.remove();
      clickListener.remove();
      map.data.revertStyle();
      map.data.setStyle(null);
    };
  }, [map]);

  React.useEffect(() => {
    if (!isGoogleMapsDataLayerAvailable(map)) {
      return undefined;
    }

    const dataFeatures = featureCollection ? map.data.addGeoJson(featureCollection) : [];
    featureByPlaceIdRef.current = new Map(
      dataFeatures
        .map((feature) => [feature.getProperty('placeId'), feature])
        .filter(([placeId]) => typeof placeId === 'string')
    );

    return () => {
      dataFeatures.forEach((feature) => map.data.remove(feature));
      featureByPlaceIdRef.current = new Map();
    };
  }, [map, featureCollection]);

  React.useEffect(() => {
    if (isGoogleMapsDataLayerAvailable(map)) {
      map.data.setStyle((feature) => ({
        ...COUNTY_STYLE,
        fillColor: resolveFillColor(feature.getProperty('placeId'), visitedPlaceIds),
      }));
    }
  }, [map, visitedPlaceIds]);

  return null;
}

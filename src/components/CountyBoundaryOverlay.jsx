import React from 'react';
import {
  useInfoPanelPlaceId,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
} from '../state/sharedState';
import { resolveFillColor } from './resolveFillColor';
import { useIsHoverCapable } from './PlaceInfoPanel';

const COUNTY_STYLE = {
  fillOpacity: 0.6,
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
        setInfoPanelPlaceIdRef.current(event.feature.getProperty('placeId'));
      }
    });
    const mouseOutListener = map.data.addListener('mouseout', () => {
      if (isHoverCapableRef.current) {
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

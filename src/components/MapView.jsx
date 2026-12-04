import React from 'react';
import { useGoogleMapsLoader } from './useGoogleMapsLoader';
import { usePlaceBoundariesLoader } from '../data/placeBoundaries';
import { GoogleMapCanvas } from './GoogleMapCanvas';
import { StateBoundaryOverlay } from './StateBoundaryOverlay';
import { CountyBoundaryOverlay } from './CountyBoundaryOverlay';
import { StateOutlineOverlay } from './StateOutlineOverlay';
import { PlaceInfoPanel } from './PlaceInfoPanel';
import { PlaceVisitStatusLists } from './PlaceVisitStatusLists';
import { LoginPromptBanner } from './LoginPromptBanner';
import { useStateBoundaryClickHandler } from '../state/useStateBoundaryClickHandler';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  useSelectedPlaceCategory,
  useInfoPanelPlaceId,
} from '../state/sharedState';
import { useVisitedPlacesLoader } from '../state/useVisitedPlacesLoader';
import { usePublicVisitedPlacesLoader } from '../state/usePublicVisitedPlacesLoader';
import {
  COUNTY_MINIMUM_ZOOM,
  useViewportCountyBoundaries,
} from '../state/useViewportCountyBoundaries';

// Geographic center of the contiguous United States. This is only used when
// entering the county map from a viewport too wide for county detail.
export const COUNTY_INITIAL_CENTER = { lat: 39.8283, lng: -98.5795 };

export function focusCountyMapAtMinimumZoom(map) {
  if (!map || typeof map.getZoom !== 'function' || map.getZoom() >= COUNTY_MINIMUM_ZOOM) {
    return;
  }
  map.setCenter(COUNTY_INITIAL_CENTER);
  map.setZoom(COUNTY_MINIMUM_ZOOM);
}

function countyRegionsFromFeatureCollection(featureCollection) {
  if (!featureCollection || !Array.isArray(featureCollection.features)) {
    return [];
  }
  return featureCollection.features
    .map((feature) => ({
      placeId: feature?.properties?.placeId,
      name: feature?.properties?.name,
      polygons: [],
    }))
    .filter((region) => typeof region.placeId === 'string' && typeof region.name === 'string');
}

function StaticMapFailure({ mapScriptLoader, regionsLoader, onRequestLogin, onRequestSignUp, isReadOnly }) {
  const failedSources = [];
  if (mapScriptLoader.status === 'error') failedSources.push('map script');
  if (regionsLoader.status === 'error') failedSources.push('boundary data');
  const failureDescription =
    failedSources.length === 2
      ? 'The map failed to load and the region data failed to load.'
      : failedSources[0] === 'map script'
      ? 'The map failed to load.'
      : 'The region data failed to load.';

  return (
    <>
      <div role="alert" data-testid="map-view-error">
        <p>{failureDescription}</p>
        {mapScriptLoader.status === 'error' ? (
          <button type="button" onClick={mapScriptLoader.retry}>
            Retry loading map
          </button>
        ) : null}
        {regionsLoader.status === 'error' ? (
          <button type="button" onClick={regionsLoader.retry}>
            Retry loading region data
          </button>
        ) : null}
      </div>
      {!isReadOnly ? (
        <LoginPromptBanner onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />
      ) : null}
    </>
  );
}

/**
 * Renders the static place maps and the viewport-scoped county map. County
 * geometry is intentionally not loaded through the static asset loader.
 */
export function MapView({ onRequestLogin, onRequestSignUp, publicUsername } = {}) {
  const mapScriptLoader = useGoogleMapsLoader();
  const [selectedPlaceCategory] = useSelectedPlaceCategory();
  const isCounty = selectedPlaceCategory === 'us-county';
  const isReadOnly = Boolean(publicUsername);
  const regionsLoader = usePlaceBoundariesLoader(selectedPlaceCategory, !isCounty);
  // State outlines are decoration on the county map. If they fail to load,
  // counties still work, so this loader's status is deliberately ignored.
  const stateOutlineLoader = usePlaceBoundariesLoader('us-state', isCounty);
  const [mapInstance, setMapInstance] = React.useState(null);
  const countyBoundaries = useViewportCountyBoundaries(mapInstance, isCounty);
  const [session] = useSession();
  const authenticatedVisitedPlaces = useVisitedPlacesLoader(
    isReadOnly ? null : session,
    selectedPlaceCategory
  );
  const publicVisitedPlaces = usePublicVisitedPlacesLoader(
    isReadOnly ? publicUsername : null,
    selectedPlaceCategory
  );
  const {
    status: visitedPlacesStatus,
    visitedPlaceIds: loadedVisitedPlaceIds,
    retry: retryVisitedPlacesLoad,
  } = isReadOnly ? publicVisitedPlaces : authenticatedVisitedPlaces;
  const [visitedPlaceIdsByCategory, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const displayedVisitedPlaceIds = isReadOnly
    ? loadedVisitedPlaceIds
    : visitedPlaceIdsByCategory[selectedPlaceCategory];
  const [, setInfoPanelPlaceId] = useInfoPanelPlaceId();
  const onPlaceBoundaryClick = useStateBoundaryClickHandler();
  const overlayDataSource = publicUsername ? `public:${publicUsername}` : 'viewer';

  React.useEffect(() => {
    if (!isReadOnly && session && visitedPlacesStatus === 'ready') {
      setVisitedPlaceIdsByCategory((previous) => ({
        ...previous,
        [selectedPlaceCategory]: loadedVisitedPlaceIds,
      }));
    }
  }, [
    isReadOnly,
    loadedVisitedPlaceIds,
    selectedPlaceCategory,
    session,
    setVisitedPlaceIdsByCategory,
    visitedPlacesStatus,
  ]);

  React.useEffect(() => {
    setInfoPanelPlaceId(null);
  }, [selectedPlaceCategory, setInfoPanelPlaceId]);

  // County geometry starts at zoom 5. Preserve an already detailed viewport,
  // but bring a broad state/country view into the usable county range when
  // the category changes.
  React.useEffect(() => {
    if (isCounty) {
      focusCountyMapAtMinimumZoom(mapInstance);
    }
  }, [isCounty, mapInstance]);

  const staticMapLoading =
    !isCounty && (mapScriptLoader.status === 'loading' || regionsLoader.status === 'loading');
  const staticMapFailed =
    !isCounty && (mapScriptLoader.status === 'error' || regionsLoader.status === 'error');
  const countyMapFailed = isCounty && mapScriptLoader.status === 'error';

  if (staticMapFailed) {
    return (
      <StaticMapFailure
        mapScriptLoader={mapScriptLoader}
        regionsLoader={regionsLoader}
        onRequestLogin={onRequestLogin}
        onRequestSignUp={onRequestSignUp}
        isReadOnly={isReadOnly}
      />
    );
  }

  if (countyMapFailed) {
    return (
      <StaticMapFailure
        mapScriptLoader={mapScriptLoader}
        regionsLoader={{ status: 'ready', retry: () => {} }}
        onRequestLogin={onRequestLogin}
        onRequestSignUp={onRequestSignUp}
        isReadOnly={isReadOnly}
      />
    );
  }

  if (staticMapLoading || (isCounty && mapScriptLoader.status !== 'ready')) {
    return (
      <>
        <div role="status" data-testid="map-view-loading">Loading map&hellip;</div>
        {!isReadOnly ? (
          <LoginPromptBanner onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />
        ) : null}
      </>
    );
  }

  const regions = isCounty
    ? countyRegionsFromFeatureCollection(countyBoundaries.featureCollection)
    : regionsLoader.placeBoundaries;

  return (
    <div data-testid="map-view">
      <GoogleMapCanvas onMapReady={setMapInstance} />
      {mapInstance && isCounty ? (
        <CountyBoundaryOverlay
          key={`county:${overlayDataSource}`}
          map={mapInstance}
          featureCollection={countyBoundaries.featureCollection}
          onCountyBoundaryClick={onPlaceBoundaryClick}
          readOnly={isReadOnly}
          visitedPlaceIdsOverride={isReadOnly ? displayedVisitedPlaceIds : undefined}
        />
      ) : null}
      {mapInstance && isCounty ? (
        <StateOutlineOverlay
          key="state-outline"
          map={mapInstance}
          regions={stateOutlineLoader.placeBoundaries}
        />
      ) : null}
      {mapInstance && !isCounty ? (
        <StateBoundaryOverlay
          key={`${selectedPlaceCategory}:${overlayDataSource}`}
          map={mapInstance}
          regions={regions}
          onStateBoundaryClick={onPlaceBoundaryClick}
          readOnly={isReadOnly}
          visitedPlaceIdsOverride={isReadOnly ? displayedVisitedPlaceIds : undefined}
        />
      ) : null}
      {isCounty && countyBoundaries.status === 'below-zoom' ? (
        <p data-testid="county-zoom-prompt">
          Zoom in to level {COUNTY_MINIMUM_ZOOM} to view county boundaries.
        </p>
      ) : null}
      {isCounty && countyBoundaries.status === 'loading' ? (
        <p role="status" data-testid="county-boundaries-loading">Loading county boundaries&hellip;</p>
      ) : null}
      {isCounty && countyBoundaries.status === 'error' ? (
        <div role="alert" data-testid="county-boundaries-load-error">
          <p>{countyBoundaries.error}</p>
          <button type="button" onClick={countyBoundaries.retry}>Retry loading county boundaries</button>
        </div>
      ) : null}
      <PlaceInfoPanel
        regions={regions}
        readOnly={isReadOnly}
        visitedPlaceIdsOverride={isReadOnly ? displayedVisitedPlaceIds : undefined}
      />
      {!isReadOnly ? (
        <LoginPromptBanner onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />
      ) : null}
      <PlaceVisitStatusLists
        regions={regions}
        isCounty={isCounty}
        visitedPlaceIdsOverride={isReadOnly ? displayedVisitedPlaceIds : undefined}
      />
      {(isReadOnly || session) && visitedPlacesStatus === 'error' ? (
        <div role="alert" data-testid="visited-states-load-error">
          <p>{isReadOnly ? 'The shared visited places could not be loaded.' : 'Your visited places could not be loaded.'}</p>
          <button type="button" onClick={retryVisitedPlacesLoad}>
            {isReadOnly ? 'Retry loading shared places' : 'Retry loading visited places'}
          </button>
        </div>
      ) : null}
    </div>
  );
}

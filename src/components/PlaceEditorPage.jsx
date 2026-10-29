import React from 'react';
import { useSelectedPlaceCategory } from '../state/sharedState';
import { MapPage } from './MapPage';

/**
 * The category-specific editor route. It keeps the URL and the shared
 * Selected_Place_Category in sync, then reuses the existing map editor.
 *
 * @param {Object} props
 * @param {'us-state' | 'canada-state' | 'country'} props.placeCategory
 * @param {() => void} [props.onRequestLogin]
 * @param {() => void} [props.onRequestSignUp]
 */
export function PlaceEditorPage({ placeCategory, onRequestLogin, onRequestSignUp }) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();

  React.useLayoutEffect(() => {
    setSelectedPlaceCategory(placeCategory);
  }, [placeCategory, setSelectedPlaceCategory]);

  return <MapPage onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />;
}

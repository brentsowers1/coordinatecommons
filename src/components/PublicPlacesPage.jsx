import React from 'react';
import { useSelectedPlaceCategory } from '../state/sharedState';
import { MapPage } from './MapPage';

/**
 * Displays a URL-selected user's places without exposing map editing.
 *
 * @param {Object} props
 * @param {string} props.username - the public list owner's username.
 * @param {'us-state'|'canada-state'|'country'} props.placeCategory
 */
export function PublicPlacesPage({ username, placeCategory }) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();

  React.useLayoutEffect(() => {
    setSelectedPlaceCategory(placeCategory);
  }, [placeCategory, setSelectedPlaceCategory]);

  return (
    <section data-testid="public-places-page">
      <h1>Shared Places</h1>
      <MapPage publicUsername={username} />
    </section>
  );
}

import React from 'react';
import { useSelectedPlaceCategory } from '../state/sharedState';
import { MapPage } from './MapPage';

const PLACE_CATEGORY_LABELS = {
  'us-state': 'US States',
  'canada-state': 'Canadian Provinces',
  country: 'Countries',
};

/**
 * Displays a URL-selected user's places without exposing map editing.
 *
 * @param {Object} props
 * @param {string} props.username - the public list owner's username.
 * @param {'us-state'|'canada-state'|'country'} props.placeCategory
 * @param {boolean} [props.showSignUpPrompt] - displays the guest-only
 *   account sign-up invitation.
 * @param {() => void} [props.onRequestSignUp] - called when the sign-up
 *   invitation is selected.
 */
export function PublicPlacesPage({
  username,
  placeCategory,
  showSignUpPrompt = false,
  onRequestSignUp = () => {},
}) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  const placeCategoryLabel = PLACE_CATEGORY_LABELS[placeCategory];

  React.useLayoutEffect(() => {
    setSelectedPlaceCategory(placeCategory);
  }, [placeCategory, setSelectedPlaceCategory]);

  function handleSignUpClick(event) {
    event.preventDefault();
    onRequestSignUp();
  }

  return (
    <section data-testid="public-places-page">
      <h1>{username}&apos;s visited {placeCategoryLabel}</h1>
      {showSignUpPrompt ? (
        <p>
          <a href="/signup" onClick={handleSignUpClick} data-testid="public-places-signup-link">
            Sign up for your own account to track places you&apos;ve visited!
          </a>
        </p>
      ) : null}
      <MapPage publicUsername={username} />
    </section>
  );
}

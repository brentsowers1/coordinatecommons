import React from 'react';
import { useSelectedPlaceCategory } from '../state/sharedState';
import { MapPage } from './MapPage';

const PLACE_CATEGORY_LABELS = {
  'us-state': 'US States',
  'us-county': 'US Counties',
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
 *   account prompt with login and sign-up links.
 * @param {() => void} [props.onRequestLogin] - called when the login link
 *   is selected.
 * @param {() => void} [props.onRequestSignUp] - called when the sign-up
 *   invitation is selected.
 */
export function PublicPlacesPage({
  username,
  placeCategory,
  showSignUpPrompt = false,
  onRequestLogin = () => {},
  onRequestSignUp = () => {},
}) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  const placeCategoryLabel = PLACE_CATEGORY_LABELS[placeCategory];

  React.useLayoutEffect(() => {
    setSelectedPlaceCategory(placeCategory);
  }, [placeCategory, setSelectedPlaceCategory]);

  function handleLoginClick(event) {
    event.preventDefault();
    onRequestLogin();
  }

  function handleSignUpClick(event) {
    event.preventDefault();
    onRequestSignUp();
  }

  return (
    <section data-testid="public-places-page">
      <h1>{username}&apos;s visited {placeCategoryLabel}</h1>
      {showSignUpPrompt ? (
        <p>
          <a href="/login" onClick={handleLoginClick} data-testid="public-places-login-link">
            Log in
          </a>
          , or{' '}
          <a href="/signup" onClick={handleSignUpClick} data-testid="public-places-signup-link">
            sign up for your own account
          </a>
          , to track places you&apos;ve visited!
        </p>
      ) : null}
      <MapPage publicUsername={username} />
    </section>
  );
}

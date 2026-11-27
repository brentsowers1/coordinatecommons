// TopNav (design.md Component Tree: "AuthGate --> TopNav"; new top-level
// navigation, always visible on every page).
//
// Renders the home and login/logout controls on every page. "My Page" and
// `MyPlacesControl` are hidden only for a signed-out visitor viewing a
// public user's places, where they do not lead to that visitor's own data.

import {
  useSession,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useSignOutReason,
} from '../state/sharedState';
import { handleLogout } from '../services/sessionHandlers';
import { clearVisitedPlacesCache } from '../state/useVisitedPlacesLoader';
import { signOutCurrentUser } from '../services/authenticationService';
import { MyPlacesControl } from './MyPlacesControl';

/**
 * @param {Object} props
 * @param {() => void} props.onNavigateHome - called when the "Coordinate
 *   Commons" control is clicked.
 * @param {() => void} [props.onNavigateToMyPage] - called when the
 *   "My Page" control is clicked.
 * @param {() => void} [props.onNavigateToMapPage] - passed straight
 *   through to `MyPlacesControl`'s identically-named prop; called after
 *   selecting any My_Places_Control option.
 * @param {boolean} [props.hidePersonalLinks] - omits "My Page" and "My
 *   Places" for a signed-out visitor viewing public places.
 * @param {() => void} props.onRequestLogin - called when the "Log in"
 *   control is clicked (only rendered when there is no session).
 */
export function TopNav({
  onNavigateHome,
  onNavigateToMyPage,
  onNavigateToMapPage,
  onRequestLogin,
  hidePersonalLinks = false,
}) {
  const [session, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setPendingPlaceIds] = usePendingPlaceIds();
  const [, setSignOutReason] = useSignOutReason();

  function handleHomeClick(event) {
    event.preventDefault();
    onNavigateHome();
  }

  function handleLoginClick(event) {
    event.preventDefault();
    onRequestLogin();
  }

  function handleMyPageClick(event) {
    event.preventDefault();
    if (onNavigateToMyPage) {
      onNavigateToMyPage();
    }
  }

  function handleLogoutClick(event) {
    event.preventDefault();
    const result = handleLogout();
    signOutCurrentUser();
    setSession(result.session);
    // Logout is a complete session boundary: clear every category rather
    // than only the currently historical US-state slice. This immediately
    // updates both the map overlay and the visit-status lists.
    setVisitedPlaceIdsByCategory({
      'us-state': {},
      'canada-state': {},
      country: {},
    });
    setPendingPlaceIds({
      'us-state': {},
      'canada-state': {},
      country: {},
    });
    clearVisitedPlacesCache();
    setSignOutReason(result.signOutReason);
  }

  // Spacing fix: measured via getComputedStyle() against the real running
  // page, `nav li` (picocss.com/docs/css-variables) uses
  // `padding: var(--pico-nav-element-spacing-vertical) var(--pico-nav-
  // element-spacing-horizontal)`, and Pico's default
  // `--pico-nav-element-spacing-vertical` is `1rem` -- confirmed 20px
  // top+bottom padding on each `<li>` at this project's base 20px root
  // font size, producing a measured 70px-tall `<nav>`/`<header>` (vs.
  // `<main class="container">`'s own 0px top/bottom padding, so the extra
  // height here is entirely nav-internal, not from the shared `container`
  // class). Overriding just this one variable, scoped to this `<nav>`
  // alone via an inline custom-property style (rather than at `:root`, per
  // Pico's own documented customization approach), drops that `<li>`
  // padding to 5px top+bottom, which measured as a 40px-tall nav after the
  // change -- a visible reduction while keeping the link's own click
  // target padding (`--pico-nav-link-spacing-vertical`, unrelated/
  // untouched) intact.
  return (
    <nav
      aria-label="Main"
      data-testid="top-nav"
      style={{ '--pico-nav-element-spacing-vertical': '0.25rem' }}
    >
      <ul>
        <li>
          <a href="#" onClick={handleHomeClick} data-testid="nav-home-link">
            Coordinate Commons
          </a>
        </li>
      </ul>
      <ul>
        {!hidePersonalLinks ? (
          <li>
            <a href="/mypage" onClick={handleMyPageClick} data-testid="nav-my-page-link">
              My Page
            </a>
          </li>
        ) : null}
        {!hidePersonalLinks ? (
          <li>
            <MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />
          </li>
        ) : null}
        <li>
          {session ? (
            <a href="#" onClick={handleLogoutClick} data-testid="nav-logout-link">
              Log out
            </a>
          ) : (
            <a href="#" onClick={handleLoginClick} data-testid="nav-login-link">
              Log in
            </a>
          )}
        </li>
      </ul>
    </nav>
  );
}

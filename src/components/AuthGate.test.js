// Smoke tests for AuthGate (task 19.1).
//
// MapPage, LoginPage, and TopNav are mocked so this test only exercises
// AuthGate's own navigation-state logic (see AuthGate.js's module comment
// for the design rationale): default-to-MapPage (Requirement 1.1),
// switching to LoginPage when TopNav's "Log in" control is used
// (Requirement 1.2), and automatically returning to MapPage once
// useSession becomes non-null (Requirements 1.6/1.7). Mocking TopNav here
// (rather than using the real component) is consistent with this file's
// existing style of mocking MapPage/LoginPage -- TopNav's own behavior
// (which control it shows, logout wiring) is covered by TopNav.test.js.
//
// Shared-state note: `useSession` holds its value at module scope, so it
// persists across tests within this file. A `beforeEach` resets it via a
// small harness component before every test (matching LoginPage.test.js's
// convention).

import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';

import { useSession, useSelectedPlaceCategory } from '../state/sharedState';

// The MapPage mock renders the REAL `LoginPromptBanner` with whatever
// navigation callbacks AuthGate passes it, standing in for the
// MapPage -> MapView -> banner nesting (whose own forwarding is covered by
// MapPage.test.js/MapView.test.js). That keeps the heavy Maps
// loader/region-fetch out of this file while still exercising the real
// user-facing navigation added by Requirement 9.2: clicking the banner's
// links from the map page shows Login_Page / Sign_Up_Page.
jest.mock('./MapPage', () => {
  const { LoginPromptBanner } = require('./LoginPromptBanner');
  return {
    MapPage: ({ onRequestLogin, onRequestSignUp }) => (
      <div data-testid="mock-map-page">
        <LoginPromptBanner
          onRequestLogin={onRequestLogin}
          onRequestSignUp={onRequestSignUp}
        />
      </div>
    ),
  };
});
jest.mock('./LoginPage', () => ({
  LoginPage: ({ onRequestSignUp, successMessage }) => (
    <div data-testid="mock-login-page">
      {successMessage ? (
        <div data-testid="mock-login-success-message">{successMessage}</div>
      ) : null}
      <button type="button" onClick={onRequestSignUp} data-testid="mock-signup-link">
        Sign up
      </button>
    </div>
  ),
}));
jest.mock('./SignUpPage', () => ({
  SignUpPage: ({ onSignUpComplete }) => (
    <div data-testid="mock-signup-page">
      <button
        type="button"
        onClick={() => onSignUpComplete('some test message')}
        data-testid="mock-signup-complete"
      >
        Complete sign up
      </button>
    </div>
  ),
}));
jest.mock('./PublicPlacesPage', () => ({
  PublicPlacesPage: ({
    username,
    placeCategory,
    showSignUpPrompt,
    onRequestLogin,
    onRequestSignUp,
  }) => (
    <div data-testid="mock-public-places-page">
      {username}:{placeCategory}
      {showSignUpPrompt ? (
        <>
          <button type="button" onClick={onRequestLogin} data-testid="mock-public-places-login-link">
            Log in
          </button>
          <button type="button" onClick={onRequestSignUp} data-testid="mock-public-places-signup-link">
            Sign up
          </button>
        </>
      ) : null}
    </div>
  ),
}));
jest.mock('./TopNav', () => ({
  TopNav: ({ onRequestLogin, onNavigateToMapPage, hidePersonalLinks }) => (
    <div data-testid="mock-top-nav">
      {hidePersonalLinks ? (
        <div data-testid="mock-personal-navigation-hidden">Personal navigation hidden</div>
      ) : (
        <button
          type="button"
          onClick={onNavigateToMapPage}
          data-testid="mock-my-places-control"
        >
          My Places
        </button>
      )}
      <button type="button" onClick={onRequestLogin} data-testid="mock-login-control">
        Log in
      </button>
    </div>
  ),
}));

import { AuthGate } from './AuthGate';

function ResetSession() {
  const [, setSession] = useSession();
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  React.useEffect(() => {
    setSession(null);
    setSelectedPlaceCategory('us-state');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SessionProbeForSignUp() {
  const [session] = useSession();
  return (
    <div data-testid="session-probe-signup">{session ? 'has-session' : 'no-session'}</div>
  );
}

function SessionSetter() {
  const [, setSession] = useSession();
  return (
    <button
      type="button"
      data-testid="set-session"
      onClick={() =>
        setSession({ username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 })
      }
    >
      Sign in
    </button>
  );
}

function SessionClearer() {
  const [, setSession] = useSession();
  return (
    <button type="button" data-testid="clear-session" onClick={() => setSession(null)}>
      Sign out
    </button>
  );
}

function SelectedPlaceCategoryControl() {
  const [selectedPlaceCategory, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  return (
    <>
      <button
        type="button"
        data-testid="set-country-category"
        onClick={() => setSelectedPlaceCategory('country')}
      >
        Select countries
      </button>
      <div data-testid="selected-place-category">{selectedPlaceCategory}</div>
    </>
  );
}

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  render(<ResetSession />);
});

describe('AuthGate', () => {
  it('renders MapPage by default (Requirement 1.1)', () => {
    render(<AuthGate />);

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('loads a public shared-places URL without requiring a session', () => {
    window.history.replaceState(
      {},
      '',
      '/places/alice/canada-state'
    );

    render(<AuthGate />);

    expect(screen.getByTestId('mock-public-places-page')).toHaveTextContent(
      'alice:canada-state'
    );
    expect(screen.queryByTestId('mock-top-nav')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-public-places-signup-link'));
    expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
  });

  it('opens LoginPage from a guest public places page', () => {
    window.history.replaceState({}, '', '/places/alice/country');

    render(<AuthGate />);

    fireEvent.click(screen.getByTestId('mock-public-places-login-link'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-public-places-page')).not.toBeInTheDocument();
  });

  it('hides the top header while signed out, then renders it after login', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    expect(screen.queryByTestId('mock-top-nav')).not.toBeInTheDocument();
    expect(document.querySelector('header')).toBeNull();

    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    expect(screen.getByTestId('mock-top-nav')).toBeInTheDocument();
    expect(document.querySelector('header')).not.toBeNull();
  });

  it('returns the map to US states when a user signs out after choosing another category', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
        <SessionClearer />
        <SelectedPlaceCategoryControl />
      </>
    );

    fireEvent.click(screen.getByTestId('set-session'));
    fireEvent.click(screen.getByTestId('set-country-category'));
    expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');

    fireEvent.click(screen.getByTestId('clear-session'));

    expect(screen.getByTestId('selected-place-category')).toHaveTextContent('us-state');
    expect(screen.queryByTestId('mock-top-nav')).not.toBeInTheDocument();
  });

  it('renders LoginPage after the login-prompt link is used', () => {
    render(<AuthGate />);

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();
  });

  it('returns to MapPage automatically once the session becomes non-null (Requirements 1.6/1.7)', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('passes onNavigateToMapPage through to TopNav, navigating an authenticated user from LoginPage to MapPage (Requirement 13.5)', () => {
    window.history.replaceState({}, '', '/login');
    render(<SessionSetter />);
    fireEvent.click(screen.getByTestId('set-session'));
    render(<AuthGate />);

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.getByTestId('mock-top-nav')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-my-places-control'));

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('navigates Login_Page -> Sign_Up_Page -> back to Login_Page on onSignUpComplete, without ever setting useSession (Requirement 12.1, 12.2, 12.7)', () => {
    render(
      <>
        <AuthGate />
        <SessionProbeForSignUp />
      </>
    );

    // Login_Page -> Sign_Up_Page, via LoginPage's sign-up link.
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('mock-signup-link'));

    expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

    // Sign_Up_Page -> Login_Page, via onSignUpComplete.
    fireEvent.click(screen.getByTestId('mock-signup-complete'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-signup-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

    // Requirement 12.7: sign-up + confirmation never creates a Session.
    expect(screen.getByTestId('session-probe-signup')).toHaveTextContent('no-session');

    // The message passed to onSignUpComplete reaches LoginPage.
    expect(screen.getByTestId('mock-login-success-message')).toHaveTextContent(
      'some test message'
    );
  });

  it('navigates from the unauthenticated map page to Login_Page via the login-prompt banner\'s "Log in" link (Requirement 9.2)', () => {
    render(<AuthGate />);

    // Starting point: unauthenticated, on the map page, banner showing.
    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.getByTestId('login-prompt-banner')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-signup-page')).not.toBeInTheDocument();
  });

  it('navigates from the unauthenticated map page to Sign_Up_Page via the login-prompt banner\'s "sign up for an account" link (Requirement 9.2)', () => {
    render(<AuthGate />);

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('login-prompt-signup-link'));

    expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('clears the sign-up success message once a subsequent login succeeds', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    // Login_Page -> Sign_Up_Page -> back to Login_Page, with a message.
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('mock-signup-link'));
    fireEvent.click(screen.getByTestId('mock-signup-complete'));

    expect(screen.getByTestId('mock-login-success-message')).toHaveTextContent(
      'some test message'
    );

    // A successful login clears the message and returns to MapPage.
    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();

    // Log back in to inspect LoginPage's props again -- the message
    // should no longer be present since a successful login already
    // cleared it.
    act(() => {
      fireEvent.click(screen.getByTestId('mock-login-control'));
    });
    expect(screen.queryByTestId('mock-login-success-message')).not.toBeInTheDocument();
  });
});

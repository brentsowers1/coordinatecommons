export const PLACE_CATEGORIES = ['us-state', 'us-county', 'canada-state', 'country'];

const PLACE_CATEGORY_PATHS = new Map(
  PLACE_CATEGORIES.map((placeCategory) => [placeCategory, `/places/my/${placeCategory}`])
);

const PUBLIC_PLACES_PATH_PREFIX = '/places/';

function normalizePath(pathname) {
  if (!pathname || pathname === '/') {
    return '/';
  }

  const withLeadingSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return withLeadingSlash.replace(/\/+$/, '') || '/';
}

export function isPlaceCategory(value) {
  return PLACE_CATEGORIES.includes(value);
}

export function parsePath(pathname) {
  const normalizedPath = normalizePath(pathname);

  if (normalizedPath === '/mypage') {
    return { page: 'mypage', pathname: normalizedPath };
  }

  for (const [placeCategory, categoryPath] of PLACE_CATEGORY_PATHS) {
    if (normalizedPath === categoryPath) {
      return { page: 'editor', placeCategory, pathname: normalizedPath };
    }
  }

  if (normalizedPath.startsWith(PUBLIC_PLACES_PATH_PREFIX)) {
    const pathParts = normalizedPath.slice(PUBLIC_PLACES_PATH_PREFIX.length).split('/');
    const [encodedUsername, placeCategory] = pathParts;

    if (pathParts.length === 2 && encodedUsername && isPlaceCategory(placeCategory)) {
      try {
        const username = decodeURIComponent(encodedUsername);
        if (username && username !== 'my') {
          return { page: 'shared', username, placeCategory, pathname: normalizedPath };
        }
      } catch {
        // A malformed encoded username is treated like any other unknown URL.
      }
    }
  }

  if (normalizedPath === '/login') {
    return { page: 'login', pathname: normalizedPath };
  }

  if (normalizedPath === '/signup') {
    return { page: 'signup', pathname: normalizedPath };
  }

  return { page: 'map', pathname: '/' };
}

export function pathForRoute(route) {
  if (route.page === 'mypage') {
    return '/mypage';
  }

  if (route.page === 'editor' && isPlaceCategory(route.placeCategory)) {
    return PLACE_CATEGORY_PATHS.get(route.placeCategory);
  }

  if (
    route.page === 'shared' &&
    typeof route.username === 'string' &&
    route.username.length > 0 &&
    route.username !== 'my' &&
    isPlaceCategory(route.placeCategory)
  ) {
    return `${PUBLIC_PLACES_PATH_PREFIX}${encodeURIComponent(route.username)}/${route.placeCategory}`;
  }

  if (route.page === 'login') {
    return '/login';
  }

  if (route.page === 'signup') {
    return '/signup';
  }

  return '/';
}

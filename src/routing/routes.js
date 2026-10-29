export const PLACE_CATEGORIES = ['us-state', 'canada-state', 'country'];

const PLACE_CATEGORY_PATHS = new Map(
  PLACE_CATEGORIES.map((placeCategory) => [placeCategory, `/places/my/${placeCategory}`])
);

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

  if (route.page === 'login') {
    return '/login';
  }

  if (route.page === 'signup') {
    return '/signup';
  }

  return '/';
}

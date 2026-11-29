import { parsePath, pathForRoute } from './routes';

describe('shared places routes', () => {
  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'round-trips a public username and %s category',
    (placeCategory) => {
      const route = {
        page: 'shared',
        username: 'user/name with spaces',
        placeCategory,
      };
      const path = pathForRoute(route);

      expect(path).toBe(
        `/places/${encodeURIComponent(route.username)}/${placeCategory}`
      );
      expect(parsePath(path)).toEqual({ ...route, pathname: path });
    }
  );

  it('keeps /places/my routes reserved for the authenticated editor', () => {
    expect(parsePath('/places/my/us-state')).toEqual({
      page: 'editor',
      placeCategory: 'us-state',
      pathname: '/places/my/us-state',
    });
  });

  it('treats malformed, missing, and unsupported public routes as the map route', () => {
    expect(parsePath('/places/%E0%A4%A/us-state').page).toBe('map');
    expect(parsePath('/places/username').page).toBe('map');
    expect(parsePath('/places/username/city').page).toBe('map');
  });
});

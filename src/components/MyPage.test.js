import { render, screen } from '@testing-library/react';

jest.mock('../state/sharedState', () => ({
  useSession: () => [
    {
      username: 'alice',
      accessToken: 'token',
      expiresAt: Date.now() + 100000,
    },
  ],
  useVisitedPlaceIdsByCategory: () => [
    { 'us-state': {}, 'canada-state': {}, country: {} },
  ],
}));

jest.mock('../data/placeBoundaries', () => ({
  usePlaceBoundariesLoader: (placeCategory) => ({
    status: 'ready',
    placeBoundaries: [{ placeId: `${placeCategory}-1`, name: placeCategory, polygons: [] }],
  }),
}));

jest.mock('../state/useVisitedPlacesLoader', () => ({
  useVisitedPlacesLoader: () => ({
    status: 'ready',
    visitedPlaceIds: {},
    retry: jest.fn(),
  }),
}));

import { MyPage } from './MyPage';

describe('MyPage public share links', () => {
  it.each(['us-state', 'canada-state', 'country'])(
    'shows the signed-in user a public link for the %s row',
    (placeCategory) => {
      render(<MyPage />);

      const link = screen.getByTestId(`my-page-share-${placeCategory}`);
      expect(link).toHaveTextContent('View/share');
      expect(link).toHaveAttribute(
        'href',
        `/places/alice/${placeCategory}`
      );
    }
  );
});

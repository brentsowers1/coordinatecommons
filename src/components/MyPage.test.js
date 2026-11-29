import { render, screen, fireEvent, waitFor } from '@testing-library/react';

jest.mock('../state/sharedState', () => ({
  useSession: () => [
    {
      username: 'alice',
      accessToken: 'token',
      expiresAt: Date.now() + 100000,
    },
  ],
  useVisitedPlaceIdsByCategory: () => [
    { 'us-state': {}, 'us-county': { '06075': true }, 'canada-state': {}, country: {} },
  ],
}));

jest.mock('../data/placeBoundaries', () => ({
  usePlaceBoundariesLoader: (placeCategory) => ({
    status: 'ready',
    placeBoundaries: [{ placeId: `${placeCategory}-1`, name: placeCategory, polygons: [] }],
  }),
}));

jest.mock('../state/useVisitedPlacesLoader', () => ({
  useVisitedPlacesLoader: (_session, placeCategory) => ({
    status: 'ready',
    visitedPlaceIds: placeCategory === 'us-county' ? { '06075': true } : {},
    retry: jest.fn(),
  }),
}));

import { MyPage } from './MyPage';

describe('MyPage public place links', () => {
  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'shows separate View and Share Link controls for the %s row',
    (placeCategory) => {
      render(<MyPage />);

      const expectedPath = `/places/alice/${placeCategory}`;
      const viewLink = screen.getByTestId(`my-page-view-${placeCategory}`);
      const shareLink = screen.getByTestId(`my-page-share-${placeCategory}`);

      expect(viewLink).toHaveTextContent('View');
      expect(viewLink).toHaveAttribute('href', expectedPath);
      expect(shareLink).toHaveTextContent('Share Link');
      expect(shareLink).toHaveAttribute('href', expectedPath);
    }
  );

  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'copies the public %s URL and confirms the copy',
    async (placeCategory) => {
      const writeText = jest.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });
      render(<MyPage />);

      const shareLink = screen.getByTestId(`my-page-share-${placeCategory}`);
      expect(fireEvent.click(shareLink)).toBe(false);

      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          `${window.location.origin}/places/alice/${placeCategory}`
        )
      );

      const confirmation = await screen.findByTestId(
        `my-page-share-copied-${placeCategory}`
      );
      expect(confirmation).toHaveTextContent('✓ Copied to clipboard');
      expect(confirmation).toHaveStyle('color: rgb(0, 128, 0)');
    }
  );

  it('uses the county catalog total without loading county geometry', () => {
    render(<MyPage />);

    expect(screen.getByTestId('my-page-visited-count-us-county')).toHaveTextContent('1');
    const countyRow = screen.getByTestId('my-page-row-us-county');
    expect(countyRow).toHaveTextContent('3144');
  });
});

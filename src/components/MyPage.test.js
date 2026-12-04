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

  it.each([
    // placeBoundaries mock yields 1 region per category and visited ids are
    // only set for counties, so percentages are deterministic.
    ['us-state', '0.0%'],
    ['canada-state', '0.0%'],
    ['country', '0.0%'],
    ['us-county', '<0.1%'],
  ])('shows a percent visited for the %s row', (placeCategory, expected) => {
    render(<MyPage />);

    expect(screen.getByTestId(`my-page-percent-visited-${placeCategory}`)).toHaveTextContent(
      expected
    );
  });

  it('breaks county totals down by state with a United States total', () => {
    render(<MyPage />);

    const california = screen.getByTestId('my-page-county-state-row-CA');
    expect(california).toHaveTextContent('California');
    expect(california).toHaveTextContent('1');
    expect(california).toHaveTextContent('58');
    expect(california).toHaveTextContent('1.7%');

    const texas = screen.getByTestId('my-page-county-state-row-TX');
    expect(texas).toHaveTextContent('254');
    expect(texas).toHaveTextContent('0.0%');

    const total = screen.getByTestId('my-page-county-state-row-total');
    expect(total.parentElement.firstElementChild).toBe(total);
    expect(total).toHaveTextContent('United States');
    expect(total).toHaveTextContent('3144');
    expect(total).toHaveTextContent('<0.1%');
  });
});

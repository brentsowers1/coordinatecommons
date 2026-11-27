import { render, screen } from '@testing-library/react';

const mockSetSelectedPlaceCategory = jest.fn();

jest.mock('../state/sharedState', () => ({
  useSelectedPlaceCategory: () => ['us-state', mockSetSelectedPlaceCategory],
}));

jest.mock('./MapPage', () => ({
  MapPage: ({ publicUsername }) => (
    <div data-testid="mock-public-map-page">{publicUsername}</div>
  ),
}));

import { PublicPlacesPage } from './PublicPlacesPage';

describe('PublicPlacesPage', () => {
  beforeEach(() => {
    mockSetSelectedPlaceCategory.mockClear();
  });

  it('selects the URL category and renders a public read-only map for its owner', () => {
    render(<PublicPlacesPage username="alice" placeCategory="canada-state" />);

    expect(mockSetSelectedPlaceCategory).toHaveBeenCalledWith('canada-state');
    expect(screen.getByRole('heading', { name: 'Shared Places' })).toBeInTheDocument();
    expect(screen.getByTestId('mock-public-map-page')).toHaveTextContent('alice');
  });
});

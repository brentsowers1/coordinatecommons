import { act, renderHook, waitFor } from '@testing-library/react';

jest.mock('../services/visitRecordApiClient', () => ({
  listPublicVisitedPlaces: jest.fn(),
}));

import { listPublicVisitedPlaces } from '../services/visitRecordApiClient';
import { usePublicVisitedPlacesLoader } from './usePublicVisitedPlacesLoader';

describe('usePublicVisitedPlacesLoader', () => {
  beforeEach(() => {
    listPublicVisitedPlaces.mockReset();
  });

  it('loads and shapes the link owner places', async () => {
    listPublicVisitedPlaces.mockResolvedValue(['CA', 'NV']);

    const { result } = renderHook(() =>
      usePublicVisitedPlacesLoader('alice', 'us-state')
    );

    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({ CA: true, NV: true });
    expect(listPublicVisitedPlaces).toHaveBeenCalledWith(
      'alice',
      'us-state'
    );
  });

  it('does not request data without a public owner id', () => {
    const { result } = renderHook(() =>
      usePublicVisitedPlacesLoader(null, 'country')
    );

    expect(result.current.status).toBe('ready');
    expect(result.current.visitedPlaceIds).toEqual({});
    expect(listPublicVisitedPlaces).not.toHaveBeenCalled();
  });

  it('reports errors and retries the same public request', async () => {
    listPublicVisitedPlaces
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(['FR']);

    const { result } = renderHook(() =>
      usePublicVisitedPlacesLoader('alice', 'country')
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.visitedPlaceIds).toEqual({ FR: true });
    expect(listPublicVisitedPlaces).toHaveBeenCalledTimes(2);
  });
});

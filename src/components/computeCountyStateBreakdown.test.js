import { computeCountyStateBreakdown, formatPercentVisited } from './computeCountyStateBreakdown';
import {
  US_COUNTY_TOTAL,
  US_STATE_COUNTY_TOTALS,
  stateForCountyPlaceId,
} from '../data/usStateCounties';

describe('state and county association data', () => {
  it('covers the 50 states and DC and matches the published 3,144 counties', () => {
    expect(US_STATE_COUNTY_TOTALS).toHaveLength(51);
    expect(US_COUNTY_TOTAL).toBe(3144);
  });

  it('maps a county GEOID to its state', () => {
    expect(stateForCountyPlaceId('06075')).toMatchObject({ stateId: 'CA', name: 'California' });
    expect(stateForCountyPlaceId('11001')).toMatchObject({ stateId: 'DC' });
  });

  it.each(['72001', '6075', 'abcde', '', undefined, null])(
    'returns no state for %p',
    (countyPlaceId) => {
      expect(stateForCountyPlaceId(countyPlaceId)).toBeUndefined();
    }
  );
});

describe('computeCountyStateBreakdown', () => {
  it('lists every state ordered by name, with zero for unvisited states', () => {
    const { rows } = computeCountyStateBreakdown({});

    expect(rows).toHaveLength(51);
    expect(rows.map((row) => row.name)).toEqual(rows.map((row) => row.name).slice().sort());
    expect(rows.every((row) => row.visitedCount === 0)).toBe(true);
  });

  it('counts visited counties in the state their GEOID belongs to', () => {
    const { rows, total } = computeCountyStateBreakdown({
      '06075': true,
      '06037': true,
      '48453': true,
    });

    expect(rows.find((row) => row.stateId === 'CA')).toEqual({
      stateId: 'CA',
      name: 'California',
      visitedCount: 2,
      totalCount: 58,
    });
    expect(rows.find((row) => row.stateId === 'TX')).toMatchObject({
      visitedCount: 1,
      totalCount: 254,
    });
    expect(total).toEqual({ visitedCount: 3, totalCount: 3144 });
  });

  it('ignores IDs that are not counties in a known state', () => {
    const { total } = computeCountyStateBreakdown({ '72001': true, bogus: true, '06075': true });

    expect(total.visitedCount).toBe(1);
  });

  it('sums state rows to the national total', () => {
    const { rows, total } = computeCountyStateBreakdown({ '01001': true });

    expect(rows.reduce((sum, row) => sum + row.totalCount, 0)).toBe(total.totalCount);
  });
});

describe('formatPercentVisited', () => {
  it.each([
    [0, 58, '0.0%'],
    [1, 8, '12.5%'],
    [1, 3, '33.3%'],
    [58, 58, '100.0%'],
  ])('formats %p of %p as %s', (visited, total, expected) => {
    expect(formatPercentVisited(visited, total)).toBe(expected);
  });

  it('does not round a nonzero share down to 0.0%', () => {
    expect(formatPercentVisited(1, 3144)).toBe('<0.1%');
  });

  it('shows a dash when there is no total to compare against', () => {
    expect(formatPercentVisited(0, 0)).toBe('—');
  });
});

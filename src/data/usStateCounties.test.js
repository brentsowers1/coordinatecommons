import { formatCountyNameWithState } from './usStateCounties';

describe('formatCountyNameWithState', () => {
  it('appends the state abbreviation derived from the county place ID', () => {
    expect(formatCountyNameWithState('51059', 'Fairfax County')).toBe('Fairfax County, VA');
    expect(formatCountyNameWithState('06075', 'San Francisco County')).toBe(
      'San Francisco County, CA'
    );
    expect(formatCountyNameWithState('11001', 'District of Columbia')).toBe(
      'District of Columbia, DC'
    );
  });

  it('returns the name unchanged when the state cannot be determined', () => {
    expect(formatCountyNameWithState('99999', 'Nowhere County')).toBe('Nowhere County');
    expect(formatCountyNameWithState('abc', 'Nowhere County')).toBe('Nowhere County');
  });
});

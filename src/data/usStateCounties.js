/**
 * Association between US states and their counties.
 *
 * County place IDs are five-digit Census GEOIDs whose first two digits are the
 * state's FIPS code, so a county's state is derived from its ID without any
 * county geometry. `countyCount` is the number of county-equivalents per state
 * in the published county dataset (backend `us-county/2026-01-01/catalog.json.gz`;
 * 3,144 in total, with Connecticut's nine planning regions standing in for its
 * former eight counties). Update this table whenever a new county dataset
 * vintage is published.
 *
 * `stateId` matches the `placeId` of the same state in the `'us-state'`
 * boundary dataset.
 */
export const US_STATE_COUNTY_TOTALS = [
  { fips: '01', stateId: 'AL', name: 'Alabama', countyCount: 67 },
  { fips: '02', stateId: 'AK', name: 'Alaska', countyCount: 30 },
  { fips: '04', stateId: 'AZ', name: 'Arizona', countyCount: 15 },
  { fips: '05', stateId: 'AR', name: 'Arkansas', countyCount: 75 },
  { fips: '06', stateId: 'CA', name: 'California', countyCount: 58 },
  { fips: '08', stateId: 'CO', name: 'Colorado', countyCount: 64 },
  { fips: '09', stateId: 'CT', name: 'Connecticut', countyCount: 9 },
  { fips: '10', stateId: 'DE', name: 'Delaware', countyCount: 3 },
  { fips: '11', stateId: 'DC', name: 'District of Columbia', countyCount: 1 },
  { fips: '12', stateId: 'FL', name: 'Florida', countyCount: 67 },
  { fips: '13', stateId: 'GA', name: 'Georgia', countyCount: 159 },
  { fips: '15', stateId: 'HI', name: 'Hawaii', countyCount: 5 },
  { fips: '16', stateId: 'ID', name: 'Idaho', countyCount: 44 },
  { fips: '17', stateId: 'IL', name: 'Illinois', countyCount: 102 },
  { fips: '18', stateId: 'IN', name: 'Indiana', countyCount: 92 },
  { fips: '19', stateId: 'IA', name: 'Iowa', countyCount: 99 },
  { fips: '20', stateId: 'KS', name: 'Kansas', countyCount: 105 },
  { fips: '21', stateId: 'KY', name: 'Kentucky', countyCount: 120 },
  { fips: '22', stateId: 'LA', name: 'Louisiana', countyCount: 64 },
  { fips: '23', stateId: 'ME', name: 'Maine', countyCount: 16 },
  { fips: '24', stateId: 'MD', name: 'Maryland', countyCount: 24 },
  { fips: '25', stateId: 'MA', name: 'Massachusetts', countyCount: 14 },
  { fips: '26', stateId: 'MI', name: 'Michigan', countyCount: 83 },
  { fips: '27', stateId: 'MN', name: 'Minnesota', countyCount: 87 },
  { fips: '28', stateId: 'MS', name: 'Mississippi', countyCount: 82 },
  { fips: '29', stateId: 'MO', name: 'Missouri', countyCount: 115 },
  { fips: '30', stateId: 'MT', name: 'Montana', countyCount: 56 },
  { fips: '31', stateId: 'NE', name: 'Nebraska', countyCount: 93 },
  { fips: '32', stateId: 'NV', name: 'Nevada', countyCount: 17 },
  { fips: '33', stateId: 'NH', name: 'New Hampshire', countyCount: 10 },
  { fips: '34', stateId: 'NJ', name: 'New Jersey', countyCount: 21 },
  { fips: '35', stateId: 'NM', name: 'New Mexico', countyCount: 33 },
  { fips: '36', stateId: 'NY', name: 'New York', countyCount: 62 },
  { fips: '37', stateId: 'NC', name: 'North Carolina', countyCount: 100 },
  { fips: '38', stateId: 'ND', name: 'North Dakota', countyCount: 53 },
  { fips: '39', stateId: 'OH', name: 'Ohio', countyCount: 88 },
  { fips: '40', stateId: 'OK', name: 'Oklahoma', countyCount: 77 },
  { fips: '41', stateId: 'OR', name: 'Oregon', countyCount: 36 },
  { fips: '42', stateId: 'PA', name: 'Pennsylvania', countyCount: 67 },
  { fips: '44', stateId: 'RI', name: 'Rhode Island', countyCount: 5 },
  { fips: '45', stateId: 'SC', name: 'South Carolina', countyCount: 46 },
  { fips: '46', stateId: 'SD', name: 'South Dakota', countyCount: 66 },
  { fips: '47', stateId: 'TN', name: 'Tennessee', countyCount: 95 },
  { fips: '48', stateId: 'TX', name: 'Texas', countyCount: 254 },
  { fips: '49', stateId: 'UT', name: 'Utah', countyCount: 29 },
  { fips: '50', stateId: 'VT', name: 'Vermont', countyCount: 14 },
  { fips: '51', stateId: 'VA', name: 'Virginia', countyCount: 133 },
  { fips: '53', stateId: 'WA', name: 'Washington', countyCount: 39 },
  { fips: '54', stateId: 'WV', name: 'West Virginia', countyCount: 55 },
  { fips: '55', stateId: 'WI', name: 'Wisconsin', countyCount: 72 },
  { fips: '56', stateId: 'WY', name: 'Wyoming', countyCount: 23 },
];

/** Total county-equivalents across the 50 states and DC. */
export const US_COUNTY_TOTAL = US_STATE_COUNTY_TOTALS.reduce(
  (sum, state) => sum + state.countyCount,
  0
);

const STATE_BY_FIPS = new Map(US_STATE_COUNTY_TOTALS.map((state) => [state.fips, state]));

/**
 * Returns the state a county belongs to, derived from its GEOID, or
 * `undefined` when the ID is not a five-digit GEOID in a known state.
 *
 * @param {string} countyPlaceId - e.g. "06075"
 * @returns {{ fips: string, stateId: string, name: string, countyCount: number } | undefined}
 */
export function stateForCountyPlaceId(countyPlaceId) {
  if (typeof countyPlaceId !== 'string' || !/^\d{5}$/.test(countyPlaceId)) {
    return undefined;
  }
  return STATE_BY_FIPS.get(countyPlaceId.slice(0, 2));
}

/**
 * Appends the county's state abbreviation to its name, e.g.
 * "Fairfax County" with place ID "51059" becomes "Fairfax County, VA".
 * Returns the name unchanged when the state cannot be derived from the ID.
 *
 * @param {string} countyPlaceId - e.g. "51059"
 * @param {string} name - e.g. "Fairfax County"
 * @returns {string}
 */
export function formatCountyNameWithState(countyPlaceId, name) {
  const state = stateForCountyPlaceId(countyPlaceId);
  return state ? `${name}, ${state.stateId}` : name;
}

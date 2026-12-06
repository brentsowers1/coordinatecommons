// Helpers for driving and verifying the real county map in e2e specs:
// panning/zooming the real Google map, tracking the real county-boundary API
// responses, and checking the painted county/state borders against that API
// geometry by reading canvas pixels.

const { expect } = require('@playwright/test');
const { latLngToContainerPixel, readMapView, waitForMapView } = require('./mapHelpers');

// Duplicated from src/state/useViewportCountyBoundaries.js
// (`countyQualityBucketForZoom`), which this plain-Node runner can't import
// as an ES module. MUST stay in sync with it.
function countyQualityBucketForZoom(zoom) {
  if (zoom < 5 || zoom > 18) return null;
  if (zoom <= 6) return 'quality-5';
  if (zoom <= 8) return 'quality-7';
  if (zoom <= 10) return 'quality-9';
  if (zoom <= 12) return 'quality-11';
  if (zoom <= 14) return 'quality-13';
  return 'quality-15';
}

// Duplicated from src/components/StateOutlineOverlay.js and
// src/components/CountyBoundaryOverlay.jsx: state outlines are drawn 3px
// wide, county borders 1px wide. MUST stay in sync with those files.
const STATE_OUTLINE_STROKE_WEIGHT = 3;
const COUNTY_STROKE_WEIGHT = 1;

/**
 * Starts recording every response from the real county-boundary API.
 * Each entry is `{ query, status, body }`, where `body` is a promise of the
 * parsed GeoJSON (or `null` for a non-JSON/failed response). The app may
 * split one wide viewport into several requests, so several entries can
 * belong to one map update.
 *
 * @param {import('@playwright/test').Page} page
 */
function trackCountyResponses(page) {
  const entries = [];
  page.on('response', (response) => {
    if (!response.url().includes('/county-boundaries?')) {
      return;
    }
    entries.push({
      query: Object.fromEntries(new URL(response.url()).searchParams),
      status: response.status(),
      body: response.json().catch(() => null),
    });
  });
  return entries;
}

/**
 * All successful county responses recorded for `qualityBucket`, parsed.
 * Geometry for a given bucket is identical across responses, so the union of
 * same-bucket responses is a sound reference for what must be painted
 * wherever the map currently shows.
 */
async function loadedResponsesForBucket(entries, qualityBucket) {
  const bodies = await Promise.all(
    entries.filter((entry) => entry.status === 200).map((entry) => entry.body)
  );
  return bodies.filter((body) => body?.metadata?.qualityBucket === qualityBucket);
}

/** Ray-casting point-in-ring test in `[lng, lat]` coordinates. */
function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** True if `[lng, lat]` is inside the (Multi)Polygon `geometry`. */
function geometryContains(geometry, lng, lat) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some(
    ([outer, ...holes]) =>
      pointInRing(lng, lat, outer) && !holes.some((hole) => pointInRing(lng, lat, hole))
  );
}

/** The county feature (from `responses`) containing `latLng`, or `undefined`. */
function findCountyAt(responses, latLng) {
  for (const response of responses) {
    const feature = response.features.find((candidate) =>
      geometryContains(candidate.geometry, latLng.lng, latLng.lat)
    );
    if (feature) {
      return feature;
    }
  }
  return undefined;
}

/**
 * Drags the map by `(dx, dy)` page pixels, starting from the map's center.
 * Dragging moves the map content with the pointer, so dragging left shows
 * territory further east.
 *
 * The pointer rests briefly before release: Google Maps throws the map with
 * inertia when a drag ends while the pointer is still moving, which would
 * make the distance travelled unpredictable.
 */
async function dragMap(page, dx, dy) {
  const box = await page.getByTestId('google-map-canvas').boundingBox();
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
}

/**
 * Zooms the real map with Ctrl+wheel (without Ctrl the page scrolls instead,
 * since the Maps API uses cooperative gesture handling on a scrollable
 * page), one notch at a time with the cursor held at `(x, y)`, until the map
 * reports `targetZoom`. Zoom is toward the cursor, so a feature under it
 * stays under it.
 */
async function zoomMapTo(page, targetZoom, { x, y }) {
  await page.mouse.move(x, y);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const view = await readMapView(page);
    if (view && view.zoom === targetZoom) {
      return view;
    }
    const zoomIn = !view || view.zoom < targetZoom;
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, zoomIn ? -120 : 120);
    await page.keyboard.up('Control');
    await page.waitForTimeout(700);
  }
  return waitForMapView(page, (view) => view.zoom === targetZoom, `zoom ${targetZoom}`);
}

/**
 * Projects `[lng, lat]` to page coordinates for the map's current `view`.
 * Reads the map canvas's bounding box once; call again after layout changes.
 */
async function makePageProjector(page, view) {
  const box = await page.getByTestId('google-map-canvas').boundingBox();
  const project = (lng, lat) => {
    const pixel = latLngToContainerPixel(lat, lng, view, box.width, box.height);
    return { x: box.x + pixel.x, y: box.y + pixel.y };
  };
  return { box, project };
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

const SAMPLE_EDGE_MARGIN_PX = 14;
const SAMPLE_MIN_SEGMENT_PX = 16;
const SAMPLE_MAX_SEGMENT_PX = 600;

/**
 * Picks straight stretches of the API's state lines and county polygon
 * edges that are fully on screen, as page-pixel sample points with the unit
 * normal to the line. Samples are spread evenly rather than clustered.
 *
 * County edges that lie on, or very near, a state line are excluded: the
 * state line is drawn over them, so they cannot show a county-only width.
 */
function pickBorderSamples(responses, projectionContext, { maxPerKind = 40 } = {}) {
  const { box, project } = projectionContext;
  const isOnScreen = (p) =>
    p.x >= box.x + SAMPLE_EDGE_MARGIN_PX &&
    p.x <= box.x + box.width - SAMPLE_EDGE_MARGIN_PX &&
    p.y >= box.y + SAMPLE_EDGE_MARGIN_PX &&
    p.y <= box.y + box.height - SAMPLE_EDGE_MARGIN_PX;

  const toSample = (a, b) => {
    const pa = project(a[0], a[1]);
    const pb = project(b[0], b[1]);
    const length = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (length < SAMPLE_MIN_SEGMENT_PX || length > SAMPLE_MAX_SEGMENT_PX) {
      return null;
    }
    const midpoint = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    if (!isOnScreen(midpoint)) {
      return null;
    }
    return {
      x: midpoint.x,
      y: midpoint.y,
      nx: -(pb.y - pa.y) / length,
      ny: (pb.x - pa.x) / length,
      segment: [pa, pb],
    };
  };

  const stateSegments = [];
  const seenStateIds = new Set();
  for (const response of responses) {
    for (const feature of response.stateBoundaries?.features || []) {
      const id = feature.properties?.id;
      if (seenStateIds.has(id)) continue;
      seenStateIds.add(id);
      const coordinates = feature.geometry.coordinates;
      for (let i = 0; i + 1 < coordinates.length; i += 1) {
        const sample = toSample(coordinates[i], coordinates[i + 1]);
        if (sample) stateSegments.push(sample);
      }
    }
  }

  // Every state-line stretch, on screen or not, for the exclusion test.
  const allStateSegments = [];
  for (const response of responses) {
    for (const feature of response.stateBoundaries?.features || []) {
      const coordinates = feature.geometry.coordinates;
      for (let i = 0; i + 1 < coordinates.length; i += 1) {
        allStateSegments.push([
          project(coordinates[i][0], coordinates[i][1]),
          project(coordinates[i + 1][0], coordinates[i + 1][1]),
        ]);
      }
    }
  }

  const countySegments = [];
  const seenCountyIds = new Set();
  for (const response of responses) {
    for (const feature of response.features) {
      const id = feature.properties.placeId;
      if (seenCountyIds.has(id)) continue;
      seenCountyIds.add(id);
      const polygons =
        feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      for (const [outer] of polygons) {
        for (let i = 0; i + 1 < outer.length; i += 1) {
          const sample = toSample(outer[i], outer[i + 1]);
          if (!sample) continue;
          const nearStateLine = allStateSegments.some(
            ([a, b]) => distanceToSegment(sample, a, b) < 8
          );
          if (!nearStateLine) countySegments.push(sample);
        }
      }
    }
  }

  const spread = (items) => {
    if (items.length <= maxPerKind) return items;
    const step = items.length / maxPerKind;
    return Array.from({ length: maxPerKind }, (_, index) => items[Math.floor(index * step)]);
  };
  return { state: spread(stateSegments), county: spread(countySegments) };
}

/**
 * For each sample, counts the dark, opaque canvas pixels along the 11 pixels
 * centered on the sample, perpendicular to its line: the painted width of
 * the border there. A 3px state outline reads 3 or more; a 1px county line
 * reads 1 or 2 (antialiasing can add a partial pixel).
 *
 * @returns {Promise<number[]>}
 */
async function measureBorderWidths(page, samples) {
  return page.evaluate((points) => {
    // eslint-disable-next-line no-undef
    const canvases = Array.from(document.querySelectorAll('canvas')).map((canvas) => ({
      canvas,
      rect: canvas.getBoundingClientRect(),
      ctx: canvas.getContext('2d', { willReadFrequently: true }),
    }));
    const isDark = (px, py) => {
      for (const { canvas, rect, ctx } of canvases) {
        if (!ctx || px < rect.left || px >= rect.right || py < rect.top || py >= rect.bottom) {
          continue;
        }
        const lx = Math.floor(((px - rect.left) / rect.width) * canvas.width);
        const ly = Math.floor(((py - rect.top) / rect.height) * canvas.height);
        const data = ctx.getImageData(lx, ly, 1, 1).data;
        if (data[3] > 128 && (data[0] + data[1] + data[2]) / 3 < 110) {
          return true;
        }
      }
      return false;
    };
    return points.map((point) => {
      let width = 0;
      for (let offset = -5; offset <= 5; offset += 1) {
        if (isDark(Math.round(point.x + point.nx * offset), Math.round(point.y + point.ny * offset))) {
          width += 1;
        }
      }
      return width;
    });
  }, samples.map(({ x, y, nx, ny }) => ({ x, y, nx, ny })));
}

/**
 * Counts dark, opaque pixels across every map canvas. County and state
 * borders are the only things painted dark on these canvases, so this is
 * near zero when no county layer is displayed.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<number>}
 */
async function countOpaqueDarkPixels(page) {
  return page.evaluate(() => {
    let count = 0;
    // eslint-disable-next-line no-undef
    for (const canvas of document.querySelectorAll('canvas')) {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx || canvas.width === 0 || canvas.height === 0) continue;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 128 && (data[i] + data[i + 1] + data[i + 2]) / 3 < 110) count += 1;
      }
    }
    return count;
  });
}

/**
 * Waits until the real county API has answered a request that the app made
 * for `qualityBucket` (the app picks the bucket from the map's zoom).
 */
async function waitForCountyResponse(entries, qualityBucket) {
  await expect
    .poll(async () => (await loadedResponsesForBucket(entries, qualityBucket)).length, {
      timeout: 20_000,
      message: `a ${qualityBucket} county response`,
    })
    .toBeGreaterThan(0);
}

function fractionMatching(values, predicate) {
  return values.length === 0 ? 0 : values.filter(predicate).length / values.length;
}

/**
 * Asserts the borders painted on the real map match the API geometry for
 * the map's current view: the thick state outline lies along the API's state
 * lines, and the thin county border lies along county polygon edges. Polls,
 * because the Data layer repaints shortly after a response arrives.
 *
 * Requires enough samples of each kind that the check cannot pass
 * vacuously; pass `expectStateLines: false` for views that contain no state
 * border at all.
 *
 * @param {import('@playwright/test').Page} page
 * @param {Array} entries - from `trackCountyResponses`
 * @param {{ expectStateLines?: boolean, label?: string }} [options]
 * @returns {Promise<{ zoom: number, qualityBucket: string, stateSamples: number, countySamples: number }>}
 */
async function expectCountyBordersPainted(
  page,
  entries,
  { expectStateLines = true, minStateSamples = 5, label = '' } = {}
) {
  const result = {};
  await expect
    .poll(
      async () => {
        const view = await readMapView(page);
        if (!view) return 'map view unavailable';
        const qualityBucket = countyQualityBucketForZoom(view.zoom);
        const responses = await loadedResponsesForBucket(entries, qualityBucket);
        if (responses.length === 0) return `no ${qualityBucket} county response yet`;

        const projection = await makePageProjector(page, view);
        const samples = pickBorderSamples(responses, projection);
        const stateWidths = await measureBorderWidths(page, samples.state);
        const countyWidths = await measureBorderWidths(page, samples.county);

        Object.assign(result, {
          zoom: view.zoom,
          qualityBucket,
          stateSamples: samples.state.length,
          countySamples: samples.county.length,
        });

        if (samples.county.length < 10) return `only ${samples.county.length} county samples`;
        if (expectStateLines && samples.state.length < minStateSamples) {
          return `only ${samples.state.length} state samples`;
        }

        const countyPainted = fractionMatching(
          countyWidths,
          (width) => width >= COUNTY_STROKE_WEIGHT && width < STATE_OUTLINE_STROKE_WEIGHT
        );
        if (countyPainted < 0.85) {
          return `county borders thin-and-painted at ${(countyPainted * 100).toFixed(0)}% of ${countyWidths.length} samples`;
        }
        if (expectStateLines) {
          const statePainted = fractionMatching(stateWidths, (width) => width >= STATE_OUTLINE_STROKE_WEIGHT);
          if (statePainted < 0.85) {
            return `state outline thick-and-painted at ${(statePainted * 100).toFixed(0)}% of ${stateWidths.length} samples`;
          }
        }
        return 'ok';
      },
      { timeout: 20_000, intervals: [500, 1000, 1500], message: `county borders painted correctly ${label}` }
    )
    .toBe('ok');
  return result;
}

module.exports = {
  countyQualityBucketForZoom,
  trackCountyResponses,
  loadedResponsesForBucket,
  waitForCountyResponse,
  countOpaqueDarkPixels,
  findCountyAt,
  dragMap,
  zoomMapTo,
  makePageProjector,
  pickBorderSamples,
  measureBorderWidths,
  expectCountyBordersPainted,
};

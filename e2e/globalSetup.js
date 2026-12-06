// Runs once before the suite: makes ONE request to the real backend and stops
// the run with an explanation if the backend is already rejecting this
// machine.
//
// Why: the backend sits behind an AWS WAF rate rule (about 300 requests per
// source IP per 5 minutes across the whole API, see the SAM template's
// `RateLimitBySourceIp`). One full run makes roughly 90 counted requests plus
// CORS preflights, so a few runs inside five minutes get this IP blocked. A
// blocked request gets a 403 with no CORS headers, which the browser reports
// only as `net::ERR_FAILED`, so without this check the tests fail one by one
// with unrelated-looking errors (a "visited places could not be loaded"
// banner, a missing county layer) while every further attempt extends the
// block.
//
// The probed route is public and normally answers 200 or 500, never 403.

const { readAppEnvValue } = require('./mapHelpers');

const PREVIEW_ORIGIN = 'http://localhost:5173';

module.exports = async function globalSetup() {
  const baseUrl = readAppEnvValue('VISIT_RECORD_API_BASE_URL');
  if (!baseUrl) {
    throw new Error('VISIT_RECORD_API_BASE_URL is not set in .env, so the e2e suite cannot reach the backend.');
  }

  let response;
  try {
    response = await fetch(`${baseUrl}/user-attribute-public?username=e2e-preflight-check`, {
      headers: { Origin: PREVIEW_ORIGIN },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new Error(`The e2e suite could not reach the backend at ${baseUrl}: ${error.message}`);
  }

  if (response.status === 403) {
    throw new Error(
      'The backend rejected a request from this machine with 403 Forbidden. The API is ' +
        'protected by a WAF rule of about 300 requests per source IP per 5 minutes, and a ' +
        'full e2e run makes roughly 90 counted requests plus CORS preflights, so several ' +
        'runs in quick succession get this IP blocked. Wait about 5 minutes without ' +
        'running anything against the backend, then rerun. Do not keep retrying: every ' +
        'attempt while blocked extends the block.'
    );
  }
};

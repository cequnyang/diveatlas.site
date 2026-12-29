'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { R2_REQUEST_HEADERS } = require('../../tools/r2_request_headers.js');
const { reader } = require('../../tools/precompute_site_scores.js');

// The data host answers a runner's request with no User-Agent of its own with HTTP 403.
function hostThatRefusesAnonymousRequests() {
  const seen = [];
  const server = http.createServer((request, response) => {
    seen.push({ userAgent: request.headers['user-agent'], origin: request.headers.origin });
    const accepted = request.headers['user-agent'] === 'DiveAtlas-release-check/1' && request.headers.origin === 'https://diveatlas.site';
    response.writeHead(accepted ? 200 : 403, { 'content-type': 'application/json' });
    response.end(accepted ? '{"ok":true}' : 'blocked');
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}/` })));
}

test('the headers are those that tools/verify_r2_data_release.py sends and the host accepted from a runner', () => {
  assert.deepEqual({ ...R2_REQUEST_HEADERS }, { 'User-Agent': 'DiveAtlas-release-check/1', Origin: 'https://diveatlas.site' });
  const python = fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'verify_r2_data_release.py'), 'utf8');
  assert.ok(python.includes('"User-Agent": "DiveAtlas-release-check/1"'));
});

test('the score build asks the data host with those headers, and a refusal is an error, not older scores', async () => {
  const { server, seen, base } = await hostThatRefusesAnonymousRequests();
  try {
    const bytes = await reader(base)('manifest.json');
    assert.equal(bytes.toString(), '{"ok":true}');
    assert.deepEqual(seen, [{ userAgent: 'DiveAtlas-release-check/1', origin: 'https://diveatlas.site' }]);
    // The same host refuses a request without them: that is what the build reports.
    await assert.rejects(async () => { const response = await fetch(`${base}manifest.json`, { headers: { 'User-Agent': 'node' } }); if (!response.ok) throw new Error(`HTTP ${response.status}`); }, /HTTP 403/);
  } finally { server.close(); }
});

test('a refused request fails the score build', async () => {
  const server = http.createServer((request, response) => { response.writeHead(403); response.end('blocked'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await assert.rejects(reader(`http://127.0.0.1:${server.address().port}/`)('manifest.json'), /HTTP 403/); }
  finally { server.close(); }
});

test('every request to the data host from the Node tools of the build and CI carries the headers', () => {
  const root = path.join(__dirname, '..', '..', 'tools');
  const precompute = fs.readFileSync(path.join(root, 'precompute_site_scores.js'), 'utf8');
  assert.match(precompute, /fetch\(`\$\{base\}\$\{file\}`, \{ headers: R2_REQUEST_HEADERS \}\)/);
  const parity = fs.readFileSync(path.join(root, 'check_precomputed_score_parity.js'), 'utf8');
  assert.match(parity, /route\.fetch\(\{ headers: \{ \.\.\.route\.request\(\)\.headers\(\), \.\.\.R2_REQUEST_HEADERS \} \}\)/);
});

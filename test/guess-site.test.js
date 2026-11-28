import test from 'node:test';
import assert from 'node:assert/strict';
import { domainCandidates, pageMatches, guessSite } from '../src/lib/guess-site.js';
import { monthWindows } from '../src/crawlers/registri/index.js';

test('domini candidati dal nome della società', () => {
  const d = domainCandidates('ORBITAL FORGE ROBOTICS LTD', 'UK');
  assert.equal(d[0], 'orbitalforgerobotics.co.uk');
  assert.ok(d.includes('orbital-forge-robotics.com'));
  assert.ok(d.includes('orbitalforge.ai'));
  assert.deepEqual(domainCandidates('LTD', 'UK'), []);
});

test('la home deve nominare la società e non essere parcheggiata', () => {
  assert.ok(pageMatches('Orbital Forge Ltd', '<title>Orbital Forge | in-space manufacturing</title>'));
  assert.ok(pageMatches('Orbital Forge Ltd', '<h1>OrbitalForge</h1>'));
  assert.ok(!pageMatches('Orbital Forge Ltd', '<title>Orbital Systems</title>'));
  assert.ok(!pageMatches('Orbital Forge Ltd', '<p>orbitalforge.com - This domain is for sale</p>'));
});

test('guessSite prende il primo dominio che risponde con la home giusta', async () => {
  const pages = { 'https://qubitworks.com/': '<title>Qubit Works</title>' };
  const get = async url => pages[url] ? { status: 200, text: pages[url] } : { status: 0, text: '' };
  assert.equal(await guessSite('Qubit Works Ltd', 'UK', { get }), 'qubitworks.com');
  assert.equal(await guessSite('Nothing Here Ltd', 'UK', { get }), '');
});

test('finestre mensili dalla più recente', () => {
  const w = monthWindows('2025-11-15', new Date(Date.UTC(2026, 1, 10)));
  assert.deepEqual(w, [['2026-02-01', '2026-02-28'], ['2026-01-01', '2026-01-31'], ['2025-12-01', '2025-12-31'], ['2025-11-15', '2025-11-30']]);
});

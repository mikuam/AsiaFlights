import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyResults, emptyData, shouldAlert } from '../src/history.js';

const trip = (out, ret, pp) => ({ key: `bkk:${out}:${ret}`, destination: 'bkk', out, ret, days: 15, pricePerPerson: pp, total: pp * 5 });
const types = (events) => events.map((e) => `${e.type}:${e.key}`).sort();

test('first check records a baseline without alerts', () => {
  const data = emptyData();
  const events = applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3699), trip('2027-01-22', '2027-02-06', 3999)], '2026-12-13T10:00:00Z');
  assert.deepEqual(events, []);
  assert.equal(data.destinations.bkk.cheapestKey, 'bkk:2027-01-08:2027-01-23');
});

test('alerts on a new low and a new cheapest trip, but not on a price rise', () => {
  const data = emptyData();
  applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3699), trip('2027-01-22', '2027-02-06', 3999)], '2026-12-13T10:00:00Z');

  const rise = applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3800), trip('2027-01-22', '2027-02-06', 3999)], '2026-12-13T11:00:00Z');
  assert.equal(shouldAlert(rise), false);

  const drop = applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3800), trip('2027-01-22', '2027-02-06', 3500)], '2026-12-13T12:00:00Z');
  assert.deepEqual(types(drop), ['cheapestChanged:bkk:2027-01-22:2027-02-06', 'newLow:bkk:2027-01-22:2027-02-06']);
  assert.equal(drop.find((e) => e.type === 'newLow').previousLow, 3999);

  const unchanged = applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3800), trip('2027-01-22', '2027-02-06', 3500)], '2026-12-13T13:00:00Z');
  assert.deepEqual(unchanged, []);
  assert.equal(data.trips['bkk:2027-01-22:2027-02-06'].history.length, 2);
  assert.equal(data.trips['bkk:2027-01-22:2027-02-06'].lastSeen, '2026-12-13T13:00:00Z');
});

test('alerts when trips first appear on a route that had none', () => {
  const data = emptyData();
  assert.deepEqual(applyResults(data, 'bkk', [], '2026-12-13T10:00:00Z'), []);
  data.destinations.bkk.lastSuccess = '2026-12-13T10:00:00Z';

  const appeared = applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3699)], '2026-12-13T11:00:00Z');
  assert.deepEqual(types(appeared), ['newTrip:bkk:2027-01-08:2027-01-23']);
  assert.equal(shouldAlert(appeared), true);
});

test('marks disappeared trips as sold out and alerts when they return', () => {
  const data = emptyData();
  applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3699), trip('2027-01-22', '2027-02-06', 3999)], '2026-12-13T10:00:00Z');

  const gone = applyResults(data, 'bkk', [trip('2027-01-22', '2027-02-06', 3999)], '2026-12-13T11:00:00Z');
  assert.deepEqual(types(gone), ['cheapestChanged:bkk:2027-01-22:2027-02-06', 'soldOut:bkk:2027-01-08:2027-01-23']);
  assert.equal(data.trips['bkk:2027-01-08:2027-01-23'].available, false);

  const back = applyResults(data, 'bkk', [trip('2027-01-08', '2027-01-23', 3699), trip('2027-01-22', '2027-02-06', 3999)], '2026-12-13T12:00:00Z');
  assert.deepEqual(types(back), ['backAvailable:bkk:2027-01-08:2027-01-23', 'cheapestChanged:bkk:2027-01-08:2027-01-23']);
});

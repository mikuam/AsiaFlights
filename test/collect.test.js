import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stringify } from 'devalue';
import { collectTrips } from '../src/collect.js';
import { parseFlightsPage } from '../src/rpl.js';

const destination = { id: 'bkk', name: 'Bangkok', from: 'POZ', path: '/bilety-czarterowe/tajlandia/bangkok' };

const outbound = (date, price, packages) => ({
  Data: date,
  Cena: price,
  Bilety: [{ Id: `t-${date}`, Cena: price, Pakiety: packages, NazwaPrzewoznika: 'World2Fly', Wylot: { Godzina: '16:45' }, Przylot: { Godzina: '09:35', Przesuniecie: 1 } }],
});
const inbound = (date, price, total, bindId) => ({
  Data: date,
  Bilety: [{ Id: `${bindId}-r`, BindId: bindId, Cena: price, CenaRazem: total, Wylot: { Godzina: '11:35' }, Przylot: { Godzina: '20:10' } }],
});

// Mirrors the r.pl page: a devalue payload where Nuxt wraps state in custom "Reactive" entries.
function page(wyloty, przyloty) {
  const marker = { reactive: true };
  const payload = stringify(
    { data: { wyloty, przyloty }, pinia: marker },
    { Reactive: (value) => value === marker && { reactive: true } },
  );
  return `<html><script type="application/json" id="__NUXT_DATA__" data-ssr="true">${payload}</script></html>`;
}

const allDepartures = [
  outbound('2026-12-18', 1100, ['p0_a']),
  outbound('2027-01-08', 1240, ['p1_b', 'p2_b']),
  outbound('2027-01-15', 2480, ['p3_c']),
];
const pages = {
  '': page(allDepartures, []),
  '2027-01-08': page(allDepartures, [inbound('2027-01-16', 1859, 15495, 'p1_b'), inbound('2027-01-23', 2459, 18495, 'p2_b')]),
  '2027-01-15': page(allDepartures, [inbound('2027-01-30', 3719, 30995, 'p3_c')]),
};

test('collects two-week trips in the departure window and pairs each return with its outbound price', async () => {
  const requested = [];
  const { trips, departuresChecked } = await collectTrips(destination, {
    departureFrom: '2027-01-01',
    departureTo: '2027-02-28',
    tripDays: { min: 12, max: 17 },
    birthDates: ['2015-05-05'],
    getPage: async (url) => {
      requested.push(url);
      return pages[new URL(url).searchParams.get('data') ?? ''];
    },
  });

  assert.equal(departuresChecked, 2);
  assert.deepEqual(
    trips.map((t) => [t.key, t.days, t.pricePerPerson, t.total]),
    [
      ['bkk:2027-01-08:2027-01-23', 15, 1240 + 2459, 18495],
      ['bkk:2027-01-15:2027-01-30', 15, 2480 + 3719, 30995],
    ],
  );
  assert.ok(requested.every((url) => url.includes('wiek=2015-05-05')));
  assert.ok(!trips[0].bookingUrl.includes('wiek'), 'booking links must not contain traveller birth dates');
  assert.match(trips[0].bookingUrl, /idWylot=p2_b&idPrzylot=p2_b-r/);
});

test('fails clearly when the page no longer contains the flight payload', () => {
  assert.throws(() => parseFlightsPage('<html></html>'), /Flight data \(__NUXT_DATA__\) not found/);
});

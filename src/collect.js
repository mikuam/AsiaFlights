import { buildUrl, fetchPage, parseFlightsPage, sleep } from './rpl.js';

const DAY_MS = 86_400_000;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/**
 * Returns every round trip for a destination whose departure is in the window
 * and whose length is within tripDays. One page request per departure date.
 */
export async function collectTrips(destination, options) {
  const { departureFrom, departureTo, tripDays, birthDates, delayMs = 0, getPage = fetchPage } = options;
  const load = async (params) => {
    const html = await getPage(buildUrl(destination, { birthDates, ...params }));
    if (delayMs) await sleep(delayMs);
    return parseFlightsPage(html);
  };

  const overview = await load({});
  const departureDates = overview.departures
    .map((d) => d.date)
    .filter((date) => date >= departureFrom && date <= departureTo);

  const trips = new Map();
  let returnFlightsSeen = 0;
  for (const date of departureDates) {
    let page = await load({ date });
    const day = page.departures.find((d) => d.date === date);
    if (!day) throw new Error(`${destination.name}: departure ${date} disappeared while checking.`);

    returnFlightsSeen += page.returns.length;
    addTrips(trips, destination, day, page.returns, tripDays);

    // The page lists returns for one outbound flight; when a day has several, load the others explicitly.
    for (const ticket of day.tickets.slice(1)) {
      if (!ticket.packages.length) continue;
      page = await load({ date, outboundPackageId: ticket.packages[0] });
      const sameDay = page.departures.find((d) => d.date === date);
      if (sameDay) addTrips(trips, destination, sameDay, page.returns, tripDays);
    }
  }

  return { trips: [...trips.values()], departuresChecked: departureDates.length, returnFlightsSeen };
}

function addTrips(trips, destination, day, returns, tripDays) {
  for (const returnDay of returns) {
    const days = daysBetween(day.date, returnDay.date);
    if (days < tripDays.min || days > tripDays.max) continue;

    for (const ret of returnDay.tickets) {
      const outbound =
        day.tickets.find((t) => t.packages.includes(ret.bindId)) ?? (day.tickets.length === 1 ? day.tickets[0] : null);
      if (!outbound) continue;

      const trip = {
        key: `${destination.id}:${day.date}:${returnDay.date}`,
        destination: destination.id,
        out: day.date,
        ret: returnDay.date,
        days,
        pricePerPerson: outbound.price + ret.price,
        total: ret.total,
        outboundPrice: outbound.price,
        returnPrice: ret.price,
        bookingUrl: buildUrl(destination, { date: day.date, outboundPackageId: ret.bindId, returnId: ret.id }),
        outbound: pickFlight(outbound),
        inbound: pickFlight(ret),
      };
      const existing = trips.get(trip.key);
      if (!existing || trip.pricePerPerson < existing.pricePerPerson) trips.set(trip.key, trip);
    }
  }
}

const pickFlight = ({ carrier, flightNumber, departureTime, arrivalTime, arrivalDayOffset }) => ({
  carrier,
  flightNumber,
  departureTime,
  arrivalTime,
  arrivalDayOffset,
});

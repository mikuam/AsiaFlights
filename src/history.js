export const ALERT_EVENT_TYPES = new Set(['newLow', 'cheapestChanged', 'newTrip', 'backAvailable']);

export function emptyData() {
  return { version: 1, meta: {}, lastRun: null, destinations: {}, trips: {} };
}

/**
 * Merges one successful check of a destination into the stored data and
 * returns the events worth reporting. History only grows when something changes.
 */
export function applyResults(data, destinationId, trips, now) {
  const events = [];
  const today = now.slice(0, 10);
  const known = Object.values(data.trips).filter((t) => t.destination === destinationId);
  // A route checked before with no trips is not a first check, so trips appearing later still alert.
  const isFirstCheck = known.length === 0 && !data.destinations[destinationId]?.lastSuccess;
  const seen = new Set();

  for (const trip of trips) {
    seen.add(trip.key);
    const point = { t: now, pp: trip.pricePerPerson, total: trip.total };
    const details = {
      bookingUrl: trip.bookingUrl,
      outbound: trip.outbound,
      inbound: trip.inbound,
      outboundPrice: trip.outboundPrice,
      returnPrice: trip.returnPrice,
    };
    const record = data.trips[trip.key];

    if (!record) {
      data.trips[trip.key] = {
        destination: destinationId,
        out: trip.out,
        ret: trip.ret,
        days: trip.days,
        firstSeen: now,
        lastSeen: now,
        available: true,
        current: { pp: trip.pricePerPerson, total: trip.total },
        min: { pp: trip.pricePerPerson, total: trip.total, at: now },
        ...details,
        history: [point],
      };
      if (!isFirstCheck) events.push({ type: 'newTrip', destination: destinationId, key: trip.key, pp: trip.pricePerPerson });
      continue;
    }

    const last = record.history.at(-1);
    const wasAvailable = record.available !== false;
    if (!wasAvailable || last.pp !== point.pp || last.total !== point.total) record.history.push(point);

    if (!wasAvailable) {
      events.push({ type: 'backAvailable', destination: destinationId, key: trip.key, pp: point.pp });
    }
    if (point.pp < record.min.pp) {
      events.push({ type: 'newLow', destination: destinationId, key: trip.key, pp: point.pp, previousLow: record.min.pp });
      record.min = { pp: point.pp, total: point.total, at: now };
    }

    Object.assign(record, details, {
      lastSeen: now,
      available: true,
      current: { pp: point.pp, total: point.total },
    });
  }

  for (const record of known) {
    const key = tripKey(record);
    if (seen.has(key) || record.available === false) continue;
    record.available = false;
    record.history.push({ t: now, available: false });
    if (record.out >= today) events.push({ type: 'soldOut', destination: destinationId, key, pp: record.current.pp });
  }

  const state = (data.destinations[destinationId] ??= {});
  const cheapest = cheapestTrip(data, destinationId);
  const cheapestKey = cheapest ? tripKey(cheapest) : null;
  if (state.cheapestKey && cheapestKey && state.cheapestKey !== cheapestKey) {
    events.push({
      type: 'cheapestChanged',
      destination: destinationId,
      key: cheapestKey,
      pp: cheapest.current.pp,
      previousKey: state.cheapestKey,
    });
  }
  state.cheapestKey = cheapestKey;

  return events;
}

export function cheapestTrip(data, destinationId) {
  return Object.values(data.trips)
    .filter((t) => t.destination === destinationId && t.available !== false)
    .sort((a, b) => a.current.pp - b.current.pp || a.out.localeCompare(b.out))[0];
}

export const tripKey = (record) => `${record.destination}:${record.out}:${record.ret}`;

export const shouldAlert = (events) => events.some((e) => ALERT_EVENT_TYPES.has(e.type));

import { unflatten } from 'devalue';

export const BASE_URL = 'https://r.pl';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// devalue's own tagged types; every other tag in the payload is an app-specific type (Nuxt refs, LocalDate, ...).
const DEVALUE_BUILTIN_TYPES = new Set([
  'Date', 'Set', 'Map', 'RegExp', 'Object', 'BigInt', 'null', 'URL', 'URLSearchParams', 'ArrayBuffer',
  'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Float16Array',
  'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
]);

// Keeps app-specific values as their plain serialized form; the flight fields are validated afterwards.
function passThroughRevivers(flat) {
  const revivers = {};
  for (const entry of flat) {
    const type = Array.isArray(entry) && typeof entry[0] === 'string' ? entry[0] : null;
    if (type && !DEVALUE_BUILTIN_TYPES.has(type)) revivers[type] = (value) => value;
  }
  return revivers;
}

export function buildUrl(destination, { birthDates, date, outboundPackageId, returnId } = {}) {
  const params = new URLSearchParams();
  params.append('skad', destination.from);
  for (const birthDate of birthDates ?? []) params.append('wiek', birthDate);
  params.append('oneWay', 'false');
  if (date) params.append('data', date);
  if (outboundPackageId) params.append('idWylot', outboundPackageId);
  if (returnId) params.append('idPrzylot', returnId);
  return `${BASE_URL}${destination.path}?${params}`;
}

export function parseFlightsPage(html) {
  const match = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Flight data (__NUXT_DATA__) not found on the page; the site layout may have changed.');

  const flat = JSON.parse(match[1]);
  const payload = unflatten(flat, passThroughRevivers(flat));
  const data = payload?.data;
  if (!Array.isArray(data?.wyloty) || !Array.isArray(data?.przyloty)) {
    throw new Error('Flight lists (wyloty/przyloty) missing from the page data; the site format may have changed.');
  }

  return {
    departures: data.wyloty.map((day) => ({
      date: day.Data,
      selected: Boolean(day.Wybrana),
      tickets: (day.Bilety ?? []).map((t) => ({
        id: String(t.Id),
        price: requireNumber(t.Cena, `outbound ${day.Data} price`),
        packages: (t.Pakiety ?? []).map(String),
        ...flightInfo(t),
      })),
    })),
    returns: data.przyloty.map((day) => ({
      date: day.Data,
      tickets: (day.Bilety ?? []).map((t) => ({
        id: String(t.Id),
        bindId: String(t.BindId),
        price: requireNumber(t.Cena, `return ${day.Data} price`),
        total: requireNumber(t.CenaRazem, `return ${day.Data} total`),
        ...flightInfo(t),
      })),
    })),
  };
}

function flightInfo(t) {
  return {
    carrier: t.NazwaPrzewoznika ?? null,
    flightNumber: t.NumerLotu ?? null,
    departureTime: t.Wylot?.Godzina ?? null,
    arrivalTime: t.Przylot?.Godzina ?? null,
    arrivalDayOffset: t.Przylot?.Przesuniecie ?? 0,
  };
}

function requireNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Unexpected ${label}: ${JSON.stringify(value)}`);
  }
  return value;
}

export async function fetchPage(url, { retries = 3, timeoutMs = 30_000 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, 'accept-language': 'pl-PL,pl;q=0.9' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(2_000 * attempt);
    }
  }
  throw lastError;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

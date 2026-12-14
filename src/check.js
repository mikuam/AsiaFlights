import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectTrips } from './collect.js';
import { applyResults, emptyData, shouldAlert } from './history.js';
import { buildEmail, describeEvent, routeLabel, sendEmail, smtpSettings } from './notify.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = resolve(root, 'docs', 'data', 'data.json');
const DEFAULT_BIRTH_DATES = ['1990-01-01', '1990-01-01'];

function travellerBirthDates(env) {
  const raw = env.TRAVELLER_BIRTH_DATES?.trim();
  if (!raw) return DEFAULT_BIRTH_DATES;
  const dates = raw.split(/[\s,;]+/).filter(Boolean);
  const invalid = dates.filter((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
  if (invalid.length) throw new Error(`TRAVELLER_BIRTH_DATES must be YYYY-MM-DD values; invalid: ${invalid.length} value(s).`);
  return dates;
}

function dashboardUrl(env) {
  if (env.DASHBOARD_URL) return env.DASHBOARD_URL;
  const [owner, repo] = (env.GITHUB_REPOSITORY ?? '').split('/');
  return owner && repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : null;
}

async function loadData() {
  try {
    return JSON.parse(await readFile(dataFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return emptyData();
    throw error;
  }
}

async function main() {
  const env = process.env;
  const config = JSON.parse(await readFile(resolve(root, 'config.json'), 'utf8'));
  const birthDates = travellerBirthDates(env);
  const sendTestEmail = process.argv.includes('--test-email') || env.SEND_TEST_EMAIL === 'true';
  const data = await loadData();
  const now = new Date().toISOString();
  const events = [];
  const failures = [];

  data.meta = {
    departureFrom: config.departureFrom,
    departureTo: config.departureTo,
    tripDays: config.tripDays,
    staleAfterHours: config.staleAfterHours,
    travellers: birthDates.length,
    destinations: config.destinations.map(({ id, name, country, from, fromName, path }) => ({ id, name, country, from, fromName, path })),
  };

  for (const destination of config.destinations) {
    const state = (data.destinations[destination.id] ??= {});
    try {
      const result = await collectTrips(destination, {
        departureFrom: config.departureFrom,
        departureTo: config.departureTo,
        tripDays: config.tripDays,
        birthDates,
        delayMs: config.requestDelayMs,
      });
      // Departures with no return flights at all suggest the page format changed, not that trips sold out.
      if (result.departuresChecked > 0 && result.returnFlightsSeen === 0) {
        throw new Error(`No return flights found for ${result.departuresChecked} departures; the site format may have changed.`);
      }
      events.push(...applyResults(data, destination.id, result.trips, now));
      Object.assign(state, {
        lastSuccess: now,
        lastError: null,
        tripsFound: result.trips.length,
        departuresChecked: result.departuresChecked,
      });
      console.log(`${routeLabel(destination)}: ${result.trips.length} trips from ${result.departuresChecked} departures.`);
    } catch (error) {
      Object.assign(state, { lastError: error.message, lastErrorAt: now });
      failures.push(`${routeLabel(destination)}: ${error.message}`);
      console.error(`${routeLabel(destination)}: check failed - ${error.stack ?? error.message}`);
    }
  }

  data.lastRun = now;
  await mkdir(dirname(dataFile), { recursive: true });
  await writeFile(dataFile, `${JSON.stringify(data, null, 1)}\n`);

  const nameOf = (id) => routeLabel(config.destinations.find((d) => d.id === id) ?? { name: id });
  for (const event of events) console.log(`Event: ${describeEvent(event, data, nameOf(event.destination))}`);

  if (shouldAlert(events) || sendTestEmail) {
    const settings = smtpSettings(env);
    if (!settings) {
      console.log('Email not sent: SMTP_HOST, SMTP_USER, SMTP_PASS and ALERT_EMAIL_TO must be set.');
      if (sendTestEmail) failures.push('Test email requested but SMTP settings are missing.');
    } else {
      try {
        await sendEmail(settings, buildEmail(data, events, dashboardUrl(env)));
        console.log(`Email sent to ${settings.to}.`);
      } catch (error) {
        failures.push(`Email: ${error.message}`);
        console.error(`Email failed: ${error.message}`);
      }
    }
  }

  if (failures.length) {
    console.error(`\nCheck finished with ${failures.length} problem(s):\n- ${failures.join('\n- ')}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

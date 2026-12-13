import nodemailer from 'nodemailer';
import { cheapestTrip } from './history.js';

const zl = (value) => `${new Intl.NumberFormat('pl-PL').format(value)} zł`;
const day = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const routeLabel = (destination) =>
  destination.fromName ? `${destination.fromName} → ${destination.name}` : destination.name;

const EMAIL_TRIPS_PER_ROUTE = 3;

export function describeEvent(event, data, destinationName) {
  const trip = data.trips[event.key];
  const dates = `${day(trip.out)} → ${day(trip.ret)}`;
  switch (event.type) {
    case 'newLow':
      return `${destinationName} ${dates}: new lowest price ${zl(event.pp)}/person (was ${zl(event.previousLow)})`;
    case 'cheapestChanged':
      return `${destinationName}: cheapest trip is now ${dates} at ${zl(event.pp)}/person`;
    case 'newTrip':
      return `${destinationName} ${dates}: new trip available at ${zl(event.pp)}/person`;
    case 'backAvailable':
      return `${destinationName} ${dates}: available again at ${zl(event.pp)}/person`;
    case 'soldOut':
      return `${destinationName} ${dates}: no longer offered (last price ${zl(event.pp)}/person)`;
    default:
      return `${destinationName}: ${event.type}`;
  }
}

export function buildEmail(data, events, dashboardUrl) {
  const destinations = data.meta.destinations ?? [];
  const nameOf = (id) => {
    const destination = destinations.find((d) => d.id === id);
    return destination ? routeLabel(destination) : id;
  };
  const travellers = data.meta.travellers;

  const SUBJECT_PRIORITY = ['newLow', 'cheapestChanged', 'newTrip', 'backAvailable'];
  const lead = [...events]
    .filter((e) => SUBJECT_PRIORITY.includes(e.type))
    .sort((a, b) => SUBJECT_PRIORITY.indexOf(a.type) - SUBJECT_PRIORITY.indexOf(b.type) || a.pp - b.pp)[0];
  const overall = destinations
    .map((d) => ({ d, trip: cheapestTrip(data, d.id) }))
    .filter((x) => x.trip)
    .sort((a, b) => a.trip.current.pp - b.trip.current.pp)[0];
  const subject = lead
    ? `Flight price alert: ${describeEvent(lead, data, nameOf(lead.destination))}` +
      (events.length > 1 ? ` (+${events.length - 1} more)` : '')
    : `Flight prices: cheapest ${overall ? `${routeLabel(overall.d)} ${zl(overall.trip.current.pp)}/person` : 'none available'}`;

  const changes = events.map((e) => describeEvent(e, data, nameOf(e.destination)));

  const sections = destinations.map((d) => {
    const available = Object.values(data.trips)
      .filter((t) => t.destination === d.id && t.available !== false)
      .sort((a, b) => a.current.pp - b.current.pp);
    return { name: routeLabel(d), trips: available.slice(0, EMAIL_TRIPS_PER_ROUTE), more: Math.max(0, available.length - EMAIL_TRIPS_PER_ROUTE) };
  });
  const moreNote = (s) => (s.more ? `${s.more} more on the dashboard` : '');

  const text = [
    changes.length ? `What changed:\n${changes.map((c) => `- ${c}`).join('\n')}` : 'Current prices:',
    ...sections.map(
      (s) =>
        `\n${s.name}\n` +
        (s.trips.length
          ? s.trips
              .map((t) => `  ${day(t.out)} → ${day(t.ret)} (${t.days} days): ${zl(t.current.pp)}/person, ${zl(t.current.total)} total`)
              .concat(moreNote(s) ? [`  ${moreNote(s)}`] : [])
              .join('\n')
          : '  No trips available'),
    ),
    `\nTotals are for ${travellers} travellers.`,
    dashboardUrl ? `Dashboard: ${dashboardUrl}` : '',
  ].join('\n');

  const html = `
<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2933">
  ${
    changes.length
      ? `<h3 style="margin:0 0 8px">What changed</h3><ul>${changes.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>`
      : ''
  }
  ${sections
    .map(
      (s) => `
  <h3 style="margin:16px 0 6px">${escapeHtml(s.name)}</h3>
  ${
    s.trips.length
      ? `<table cellpadding="6" style="border-collapse:collapse">
    <tr style="text-align:left;background:#f1f5f9"><th>Departure</th><th>Return</th><th>Days</th><th>Per person</th><th>Total</th><th></th></tr>
    ${s.trips
      .map(
        (t, i) => `<tr style="border-top:1px solid #e2e8f0${i === 0 ? ';font-weight:600' : ''}">
      <td>${day(t.out)}</td><td>${day(t.ret)}</td><td>${t.days}</td><td>${zl(t.current.pp)}</td><td>${zl(t.current.total)}</td>
      <td><a href="${escapeHtml(t.bookingUrl)}">r.pl</a></td></tr>`,
      )
      .join('')}
  </table>${moreNote(s) ? `<p style="margin:4px 0;color:#64748b">${moreNote(s)}</p>` : ''}`
      : '<p>No trips available.</p>'
  }`,
    )
    .join('')}
  <p style="color:#64748b">Totals are for ${travellers} travellers.${
    dashboardUrl ? ` <a href="${escapeHtml(dashboardUrl)}">Open the dashboard</a>` : ''
  }</p>
</div>`;

  return { subject, text, html };
}

export function smtpSettings(env) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, ALERT_EMAIL_TO, SMTP_FROM } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !ALERT_EMAIL_TO) return null;
  const port = Number(SMTP_PORT || 465);
  return {
    transport: { host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } },
    from: SMTP_FROM || SMTP_USER,
    to: ALERT_EMAIL_TO,
  };
}

export async function sendEmail(settings, message) {
  const transporter = nodemailer.createTransport(settings.transport);
  await transporter.sendMail({ from: settings.from, to: settings.to, ...message });
}

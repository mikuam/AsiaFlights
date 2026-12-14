const zl = (value) => `${new Intl.NumberFormat('pl-PL').format(value)} zł`;
const day = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateTime = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function ago(iso) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

// On GitHub Pages, read prices straight from the repository so new prices don't require a redeploy.
function dataUrl() {
  const { hostname, pathname } = window.location;
  const repo = pathname.split('/').filter(Boolean)[0];
  if (!hostname.endsWith('.github.io') || !repo) return 'data/data.json';
  const owner = hostname.slice(0, -'.github.io'.length);
  return `https://raw.githubusercontent.com/${owner}/${repo}/main/docs/data/data.json`;
}

async function load() {
  const response = await fetch(`${dataUrl()}?t=${Date.now()}`, { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not load price data (HTTP ${response.status}).`);
  return response.json();
}

const routeLabel = (d) => (d.fromName ? `${d.fromName} → ${d.name}` : `Poznań → ${d.name}`);

function renderHeader(data) {
  const { meta } = data;
  document.getElementById('summary').textContent =
    `${meta.destinations.length} routes · departures ${shortDay(meta.departureFrom)} – ${shortDay(meta.departureTo)} · ` +
    `${meta.tripDays.min}–${meta.tripDays.max} day trips · totals for ${meta.travellers} travellers`;

  const problems = [];
  const staleMs = (meta.staleAfterHours ?? 3) * 3_600_000;
  for (const d of meta.destinations) {
    const state = data.destinations[d.id] ?? {};
    const label = routeLabel(d);
    if (!state.lastSuccess) problems.push(`${label} has not been checked successfully yet.`);
    else if (Date.now() - Date.parse(state.lastSuccess) > staleMs) {
      problems.push(`${label} prices are out of date: last successful check ${ago(state.lastSuccess)}.`);
    }
    if (state.lastError && (!state.lastSuccess || state.lastErrorAt > state.lastSuccess)) {
      problems.push(`${label} last check failed: ${state.lastError}`);
    }
  }

  const status = document.getElementById('status');
  status.innerHTML =
    `Last checked <strong title="${escapeHtml(dateTime(data.lastRun))}">${ago(data.lastRun)}</strong>` +
    (problems.length ? `<div class="warning">${problems.map(escapeHtml).join('<br>')}</div>` : '');
}

function routeTrips(data, destinationId) {
  return Object.values(data.trips)
    .filter((t) => t.destination === destinationId && t.out >= data.meta.departureFrom && t.out <= data.meta.departureTo)
    .sort((a, b) => (a.available === false) - (b.available === false) || a.current.pp - b.current.pp || a.out.localeCompare(b.out));
}

function renderOverview(container, data) {
  const rows = data.meta.destinations
    .map((d) => ({ d, cheapest: routeTrips(data, d.id).find((t) => t.available !== false) }))
    .sort((a, b) => (a.cheapest?.current.pp ?? Infinity) - (b.cheapest?.current.pp ?? Infinity));

  const section = document.createElement('section');
  section.className = 'destination';
  section.innerHTML = `
    <h2>Cheapest per route</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Route</th><th>Dates</th><th class="num">Days</th><th class="num">Per person</th><th class="num">Total</th></tr></thead>
        <tbody>
          ${rows
            .map(
              ({ d, cheapest }, i) => `<tr class="${i === 0 && cheapest ? 'cheapest' : ''}">
                <td><a href="#route-${escapeHtml(d.id)}">${escapeHtml(routeLabel(d))}</a></td>
                ${
                  cheapest
                    ? `<td>${day(cheapest.out)} → ${day(cheapest.ret)}</td><td class="num">${cheapest.days}</td>
                       <td class="num">${zl(cheapest.current.pp)}</td><td class="num">${zl(cheapest.current.total)}</td>`
                    : '<td colspan="4" class="muted">No trips available</td>'
                }
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
  container.appendChild(section);
}

function trend(record) {
  const prices = record.history.filter((p) => p.pp != null);
  if (prices.length < 2 || record.available === false) return '';
  const diff = prices.at(-1).pp - prices.at(-2).pp;
  if (diff === 0) return '';
  const cls = diff < 0 ? 'down' : 'up';
  return `<span class="${cls}">${diff < 0 ? '▼' : '▲'} ${zl(Math.abs(diff))}</span>`;
}

function renderDestination(container, data, destination) {
  const trips = routeTrips(data, destination.id);
  const available = trips.filter((t) => t.available !== false);
  const cheapest = available[0];

  const section = document.createElement('section');
  section.className = 'destination';
  section.id = `route-${destination.id}`;
  section.innerHTML = `
    <h2>${escapeHtml(routeLabel(destination))}</h2>
    ${
      cheapest
        ? `<div class="best">
            <div><div class="muted">Cheapest now</div><div class="price">${zl(cheapest.current.pp)}<span class="muted" style="font-size:15px"> / person</span></div></div>
            <div><div class="muted">Dates</div><strong>${day(cheapest.out)} → ${day(cheapest.ret)}</strong> (${cheapest.days} days)</div>
            <div><div class="muted">Total for ${data.meta.travellers}</div><strong>${zl(cheapest.current.total)}</strong></div>
            <div><div class="muted">Lowest seen for these dates</div>${zl(cheapest.min.pp)} · ${escapeHtml(dateTime(cheapest.min.at))}</div>
            <div><a href="${escapeHtml(cheapest.bookingUrl)}" target="_blank" rel="noopener">Open on r.pl ↗</a></div>
          </div>`
        : '<p class="warning">No trips are currently available for these dates.</p>'
    }
    <div class="table-wrap">
      <table>
        <thead><tr>
          <th>Departure</th><th>Return</th><th class="num">Days</th><th class="num">Per person</th>
          <th class="num">Total</th><th class="num">Last change</th><th class="num">Lowest seen</th><th>Flights</th><th></th>
        </tr></thead>
        <tbody>
          ${trips
            .map(
              (t) => `<tr class="${t === cheapest ? 'cheapest' : ''} ${t.available === false ? 'unavailable' : ''}">
                <td>${day(t.out)}</td>
                <td>${day(t.ret)}</td>
                <td class="num">${t.days}</td>
                <td class="num">${zl(t.current.pp)}</td>
                <td class="num">${zl(t.current.total)}</td>
                <td class="num">${trend(t)}</td>
                <td class="num">${zl(t.min.pp)}</td>
                <td class="muted">${
                  t.available === false
                    ? 'Not offered any more'
                    : `${escapeHtml(t.outbound?.departureTime)} out · ${escapeHtml(t.inbound?.departureTime)} back`
                }</td>
                <td><a href="${escapeHtml(t.bookingUrl)}" target="_blank" rel="noopener">r.pl ↗</a></td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <div class="chart"><canvas></canvas></div>`;
  container.appendChild(section);
  renderChart(section.querySelector('canvas'), trips, data.lastRun);
}

const COLORS = ['#0f766e', '#2563eb', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d', '#dc2626', '#475569', '#9333ea'];

function renderChart(canvas, trips, lastRun) {
  if (!window.Chart) return;
  const datasets = [...trips]
    .sort((a, b) => a.out.localeCompare(b.out))
    .map((t, i) => {
      const points = t.history.map((p) => ({ x: Date.parse(p.t), y: p.available === false ? null : p.pp }));
      if (t.available !== false) points.push({ x: Date.parse(t.lastSeen ?? lastRun), y: t.current.pp });
      return {
        label: `${shortDay(t.out)} → ${shortDay(t.ret)}`,
        data: points,
        borderColor: COLORS[i % COLORS.length],
        backgroundColor: COLORS[i % COLORS.length],
        stepped: 'before',
        pointRadius: 2,
        borderWidth: 2,
        spanGaps: false,
      };
    });

  new window.Chart(canvas, {
    type: 'line',
    data: { datasets },
    options: {
      maintainAspectRatio: false,
      parsing: false,
      interaction: { mode: 'nearest', intersect: false },
      scales: {
        x: {
          type: 'linear',
          ticks: {
            maxTicksLimit: 8,
            callback: (v) => new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          },
        },
        y: { title: { display: true, text: 'zł per person' }, ticks: { callback: (v) => zl(v) } },
      },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12 } },
        tooltip: {
          callbacks: {
            title: (items) => dateTime(new Date(items[0].parsed.x).toISOString()),
            label: (item) => `${item.dataset.label}: ${zl(item.parsed.y)}`,
          },
        },
      },
    },
  });
}

async function main() {
  try {
    const data = await load();
    if (!data) {
      document.getElementById('summary').textContent = 'No prices yet. The first check has not run.';
      return;
    }
    renderHeader(data);
    const container = document.getElementById('destinations');
    renderOverview(container, data);
    for (const destination of data.meta.destinations) renderDestination(container, data, destination);
  } catch (error) {
    document.getElementById('status').innerHTML = `<div class="warning">${escapeHtml(error.message)}</div>`;
  }
}

main();

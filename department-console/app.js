let state = { guests: {} };
let view = 'guests';
let selectedGuestId = '';
let selectedRequestId = '';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
const department = location.pathname.includes('beachbar') ? 'beachbar' : 'restaurant';

const departmentConfig = {
  restaurant: {
    title: 'Restaurant',
    subtitle: 'Dining preference console',
    requestWords: /dining|restaurant|olive|barten|dinner|lunch|breakfast|food|meal|menu|chef|table|reservation|diet|allergy|seafood|mediterranean|asian|dessert|coffee|sugar|drink|tea/i,
    momentWords: /dining|restaurant|olive|barten|dinner|lunch|breakfast|food|meal|chef|table|coffee|tbs/i
  },
  beachbar: {
    title: 'Beach Bar',
    subtitle: 'Beach service console',
    requestWords: /beach\s*bar|beach|cabana|pool bar|drink|sunset|snack|bites|cocktail|mocktail|coffee|sugar|water|towel|shade|sea/i,
    momentWords: /beach\s*bar|beach|cabana|pool bar|sunset|sea|drink|bites|snack|water/i
  }
};

function config() {
  return departmentConfig[department];
}

async function api(path, options) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  return response.json();
}

async function load() {
  state = await api('/api/state');
  render();
}

function guestName(guest) {
  return guest.profile?.name || guest.guest?.name || 'Guest';
}

function cabanaFor(guest) {
  return guest.profile?.roomNumber || guest.guest?.cabanaNumber || guest.guest?.villa || 'Not assigned';
}

function allMoments(guest) {
  return (guest.programme || []).flatMap(day => (day.moments || []).map(moment => ({ ...moment, day: day.day })));
}

function momentText(moment) {
  return [moment.day, moment.category, moment.time, moment.title, moment.place, moment.prediction].join(' ');
}

function relevantMoments(guest) {
  return allMoments(guest).filter(moment => config().momentWords.test(momentText(moment))).slice(0, 6);
}

function requestText(request) {
  return [request.type, request.section, request.title, request.text].join(' ');
}

function relevantRequests(guest) {
  return (guest.requests || [])
    .filter(request => !['Cancelled', 'Completed'].includes(request.status))
    .filter(request => !/do not disturb/i.test(requestText(request)))
    .filter(request => String(request.department || '').toLowerCase().replace(/\s+/g, '') === department || config().requestWords.test(requestText(request)));
}

function foodFacts(guest) {
  const profile = guest.profile || {};
  const details = guest.momentDetails || {};
  const facts = [
    ['Taste', profile.taste],
    ['Dining', profile.evening || profile.groupDining || profile.familyDining || profile.soloEvening],
    ['Diet', profile.wellness || profile.familyPriority],
    ['Coffee', /coffee|sugar|tea/i.test(profile.comfort || '') ? profile.comfort : 'Ask preference'],
    ['Service', profile.service]
  ];
  Object.values(details).forEach(detail => {
    if (detail?.note) facts.push(['Moment note', detail.note]);
    if (detail?.related?.length) facts.push(['Options', detail.related.join(', ')]);
  });
  const unique = [];
  facts.forEach(([label, value]) => {
    const clean = String(value || '').trim();
    if (clean && !unique.some(item => item.label === label && item.value === clean)) unique.push({ label, value: clean });
  });
  return unique.length ? unique.slice(0, 5) : [{ label: 'Profile', value: 'No dining notes yet' }];
}

function primaryDiningLine(guest) {
  const facts = foodFacts(guest).filter(item => item.value && item.value !== 'Ask preference');
  return facts.length ? facts.slice(0, 3).map(item => `${item.label}: ${item.value}`).join(' / ') : 'No dining notes yet';
}

function requestSummary(guest) {
  const requests = relevantRequests(guest);
  if (!requests.length) return '<div class="request-strip empty-strip">No department requests</div>';
  return `<div class="request-strip">${requests.slice(0, 3).map(request => `<span><b>${esc(request.status || 'New')}</b>${esc(request.title || request.text || 'Request')}</span>`).join('')}${requests.length > 3 ? `<em>+${requests.length - 3}</em>` : ''}</div>`;
}

function nextMoment(guest) {
  return relevantMoments(guest)[0] || null;
}

function guests() {
  return Object.values(state.guests || {})
    .filter(guest => guest.profile || guest.guest)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function render() {
  const cfg = config();
  const allGuests = guests();
  const requests = allGuests.flatMap(guest => relevantRequests(guest).map(request => ({ guest, request })));
  $('department-name').textContent = cfg.subtitle;
  $('request-count').textContent = requests.length;
  $('hint').textContent = view === 'guests'
    ? 'Simple notes for service before the guest arrives at the table.'
    : 'Only requests relevant to this department appear here.';
  const content = view === 'guests'
    ? allGuests.map(guestCard).join('')
    : requests.map(({ guest, request }) => requestCard(guest, request)).join('');
  $('cards').className = view === 'guests' ? 'cards' : 'cards request-list';
  $('cards').innerHTML = content;
  $('empty').classList.toggle('hidden', Boolean(content));
  $('detail')?.classList.add('hidden');
}

function guestCard(guest) {
  const facts = foodFacts(guest).slice(0, 4);
  const moment = nextMoment(guest);
  const requests = relevantRequests(guest);
  const expanded = selectedGuestId === guest.id && !selectedRequestId;
  return `<article class="guest-card ${expanded ? 'selected expanded-card' : ''}" onclick="openGuest('${esc(guest.id)}')">
    <div class="card-head">
      <div>
        <div class="guest-name">${esc(guestName(guest))}</div>
        <div class="meta">Cabana ${esc(cabanaFor(guest))}</div>
      </div>
      <div class="badge">${requests.length} request${requests.length === 1 ? '' : 's'}</div>
    </div>
    <div class="service-note">${esc(primaryDiningLine(guest))}</div>
    ${requestSummary(guest)}
    <div class="facts simple">${facts.map(item => `<span><b>${esc(item.label)}</b>${esc(item.value)}</span>`).join('')}</div>
    <div class="next-moment">${moment ? `<b>${esc(moment.time || '')}</b><span>${esc(moment.title || moment.place || 'Next dining moment')}</span><em>${esc(moment.place || '')}</em>` : '<span>No dining moment yet</span>'}</div>
    ${expanded ? guestExpansion(guest) : ''}
  </article>`;
}

function requestCard(guest, request) {
  const expanded = selectedGuestId === guest.id && selectedRequestId === request.id;
  return `<article class="guest-card request-card ${expanded ? 'selected expanded-card' : ''}" onclick="openRequest('${esc(guest.id)}','${esc(request.id)}')">
    <div class="card-head">
      <div>
        <div class="request-title">${esc(request.title || request.text)}</div>
        <div class="meta">${esc(guestName(guest))} / Cabana ${esc(cabanaFor(guest))} / ${esc(request.department || request.section || 'Department')} / ${esc(request.priority || 'Normal')}</div>
      </div>
      <div class="badge">${esc(request.status || 'New')}</div>
    </div>
    <p>${esc(request.text || request.title || '')}</p>
    ${request.supervisorNote ? `<p class="supervisor-note">${esc(request.supervisorNote)}</p>` : ''}
    ${requestStatuses(guest.id, request)}
    ${expanded ? requestExpansion(guest, request) : ''}
  </article>`;
}

function requestStatuses(guestId, request) {
  return `<div class="statuses">${['New','Accepted','In progress','Completed','Cancelled'].map(status => `<button class="${request.status === status ? 'selected' : ''}" onclick="event.stopPropagation(); setStatus('${esc(guestId)}','${esc(request.id)}','${status}', event.currentTarget)">${status}</button>`).join('')}</div>`;
}

window.openGuest = id => {
  const same = selectedGuestId === id && !selectedRequestId;
  selectedGuestId = same ? '' : id;
  selectedRequestId = '';
  render();
};

window.openRequest = (guestId, requestId) => {
  const same = selectedGuestId === guestId && selectedRequestId === requestId;
  selectedGuestId = same ? '' : guestId;
  selectedRequestId = same ? '' : requestId;
  render();
};

window.closeDetail = () => {
  selectedGuestId = '';
  selectedRequestId = '';
  render();
};

function animateAway(button) {
  const target = button?.closest('.request-card, .request-row');
  if (!target) return Promise.resolve();
  target.classList.add('vanishing-request');
  return new Promise(resolve => setTimeout(resolve, 340));
}

window.setStatus = async (guestId, requestId, status, button) => {
  await api(`/api/requests/${encodeURIComponent(guestId)}/${encodeURIComponent(requestId)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
  if (['Completed', 'Cancelled'].includes(status)) {
    await animateAway(button);
    selectedRequestId = '';
  }
  await load();
};

function guestExpansion(guest) {
  const facts = foodFacts(guest);
  const moments = relevantMoments(guest);
  const requests = relevantRequests(guest);
  return `<div class="inline-detail" onclick="event.stopPropagation()">
    <section><h3>Service notes</h3><div class="detail-facts">${facts.map(item => `<div><span>${esc(item.label)}</span><strong>${esc(item.value)}</strong></div>`).join('')}</div></section>
    <section><h3>Related moments</h3>${moments.length ? moments.slice(0, 4).map(moment => `<div class="moment"><strong>${esc(moment.time || '')} / ${esc(moment.title || moment.place)}</strong><span>${esc(moment.day || '')} / ${esc(moment.place || '')}</span></div>`).join('') : '<p class="meta">No related moments yet.</p>'}</section>
    <section><h3>Department requests</h3>${requests.length ? requests.map(request => `<div class="request-row"><strong>${esc(request.title || request.text)}</strong><span>${esc(request.status || 'New')} / ${esc(request.section || '')}</span></div>`).join('') : '<p class="meta">No department requests yet.</p>'}</section>
  </div>`;
}

function requestExpansion(guest, request) {
  return `<div class="inline-detail" onclick="event.stopPropagation()">
    <section><h3>Status</h3>${requestStatuses(guest.id, request)}</section>
    <section><h3>Guest food profile</h3><div class="detail-facts">${foodFacts(guest).map(item => `<div><span>${esc(item.label)}</span><strong>${esc(item.value)}</strong></div>`).join('')}</div></section>
  </div>`;
}

function setView(nextView) {
  view = nextView;
  document.querySelectorAll('.nav').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  render();
}

document.querySelectorAll('.nav').forEach(button => button.onclick = () => setView(button.dataset.view));
setInterval(() => $('clock').textContent = new Date().toLocaleString(), 1000);
new EventSource('/api/events').onmessage = event => { if (JSON.parse(event.data).type === 'state') load(); };
load();

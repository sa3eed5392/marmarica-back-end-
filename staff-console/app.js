let state = { guests: {} };
let selectedGuestId = '';
let selectedRequestId = '';
let expandedMode = 'view';
let view = 'new';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));

async function api(path, options) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Server did not return JSON.' };
  }
  if (!response.ok) return { ...data, error: data.error || `Server error ${response.status}` };
  return data;
}

async function load() {
  state = await api('/api/state');
  render();
}

async function loadGptStatus() {
  const health = await api('/api/health');
  $('gpt-status').textContent = health.gptConfigured ? 'Connected' : 'Not configured';
  $('gpt-setup').classList.toggle('configured', health.gptConfigured);
}

function isStatusRequest(request) {
  return /do not disturb/i.test([request.title, request.text, request.section, request.type].join(' '));
}

function guestRequests(guest) {
  return (guest.requests || []).filter(request => !['Cancelled', 'Completed'].includes(request.status) && !isStatusRequest(request));
}

function requestWeight(request) {
  if (request.priority === 'High') return 0;
  if (request.priority === 'Dining') return 1;
  if (request.highlight) return 2;
  return 3;
}

function cabanaFor(guest) {
  return guest.profile?.roomNumber || guest.guest?.cabanaNumber || guest.guest?.villa || 'Not assigned';
}

function guestName(guest) {
  return guest.guest?.name || guest.profile?.name || 'Guest';
}

function requestSummary(guest) {
  const requests = guestRequests(guest);
  if (!requests.length) return '<div class="request-strip empty-strip">No active requests</div>';
  return `<div class="request-strip">${requests.slice(0, 3).map(request => `<span><b>${esc(request.status || 'New')}</b>${esc(request.title || request.text || 'Request')}</span>`).join('')}${requests.length > 3 ? `<em>+${requests.length - 3}</em>` : ''}</div>`;
}

function cabanaGroups(guests) {
  const groups = new Map();
  guests.forEach(guest => {
    const cabana = cabanaFor(guest);
    if (!groups.has(cabana)) groups.set(cabana, []);
    groups.get(cabana).push(guest);
  });
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

function guestGroups(guests) {
  return cabanaGroups(guests).map(([cabana, cabanaGuests]) => {
    const requests = cabanaGuests.reduce((sum, guest) => sum + guestRequests(guest).length, 0);
    return `<section class="cabana-group">
      <div class="cabana-head">
        <div>
          <span>Cabana</span>
          <strong>${esc(cabana)}</strong>
        </div>
        <em>${cabanaGuests.length} guest${cabanaGuests.length === 1 ? '' : 's'} / ${requests} active request${requests === 1 ? '' : 's'}</em>
      </div>
      <div class="cabana-guests">${cabanaGuests.map(guestCard).join('')}</div>
    </section>`;
  }).join('');
}

function render() {
  const guests = Object.values(state.guests || {}).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const activeRequests = guests.reduce((sum, guest) => sum + guestRequests(guest).length, 0);
  $('guest-count').textContent = guests.length;
  $('request-count').textContent = activeRequests;
  document.body.dataset.view = view;

  if (view === 'new') {
    $('guest-list').className = 'arrival-guide';
    $('guest-list').innerHTML = `<article class="guest-card arrival-guide-card"><div><div class="guest-name">Prepare the guest before arrival</div><div class="meta">Use the form on the right to create the guest profile and access key.</div><div class="card-facts"><span>Name</span><span>Cabana / room</span><span>Stay rhythm</span><span>Group type</span></div></div></article>`;
    $('empty').classList.add('hidden');
    return;
  }

  $('empty').classList.toggle('hidden', guests.length > 0);
  $('guest-list').className = view === 'guests' ? 'guest-list' : 'request-board';
  $('guest-list').innerHTML = view === 'guests'
    ? guestGroups(guests)
    : guests.flatMap(requestCards).sort((a, b) => a.weight - b.weight || String(b.createdAt).localeCompare(String(a.createdAt))).map(item => item.html).join('');
}

function guestCard(guest) {
  const open = guestRequests(guest).length;
  const profile = guest.profile || {};
  const expanded = selectedGuestId === guest.id && !selectedRequestId;
  return `<article class="guest-card ${expanded ? 'selected-card expanded-card' : ''}" onclick="selectGuest('${esc(guest.id)}')">
    <div class="card-main">
      <div>
        <div class="guest-name">${esc(guestName(guest))}</div>
        <div class="meta">${esc(cabanaFor(guest))} / ${esc(profile.partyType || 'Private guest')} / ${esc(profile.days || '-')} nights</div>
        <div class="card-facts">
          ${profile.doNotDisturb ? '<span class="status-danger">Do not disturb</span>' : ''}
          <span>${esc(profile.ageRange || 'Age not set')}</span>
          <span>${esc(profile.arrivalDate || 'Arrival open')}</span>
          <span>${esc(guest.guest?.butler || 'Reception')}</span>
        </div>
        ${requestSummary(guest)}
      </div>
      <div class="card-side"><span class="badge">${open} active</span>${guest.accessKey ? `<div class="key-chip">${esc(guest.accessKey)}</div>` : ''}</div>
    </div>
    ${expanded ? guestExpansion(guest) : ''}
  </article>`;
}

function requestCards(guest) {
  return guestRequests(guest).map(request => {
    const expanded = selectedGuestId === guest.id && selectedRequestId === request.id;
    return { weight: requestWeight(request), createdAt: request.createdAt || '', html: `<article class="guest-card request-card ${request.highlight ? 'highlight-card' : ''} ${expanded ? 'selected-card expanded-card' : ''}" onclick="selectRequest('${esc(guest.id)}','${esc(request.id)}')">
      <div class="card-main">
        <div>
          <div class="request-title">${esc(request.title || request.text)}</div>
          <div class="meta">${esc(guestName(guest))} / Cabana: ${esc(cabanaFor(guest))} / ${esc(request.department || request.section)} / ${esc(request.priority || 'Normal')}</div>
          <div class="request-preview">${esc(request.text || request.title || '')}</div>
          ${request.supervisorNote ? `<div class="supervisor-note">${esc(request.supervisorNote)}</div>` : ''}
        </div>
        <div class="card-side"><span class="badge">${esc(request.status)}</span><span class="type-chip">${esc(request.department || request.type)}</span></div>
      </div>
      ${expanded ? requestExpansion(guest, request) : ''}
    </article>` };
  });
}

function requestStatuses(guestId, request) {
  return `<div class="statuses">${['New','Accepted','In progress','Completed','Cancelled'].map(status => `<button class="${request.status === status ? 'selected' : ''}" onclick="event.stopPropagation(); setStatus('${esc(guestId)}','${esc(request.id)}','${status}', event.currentTarget)">${status}</button>`).join('')}</div>`;
}

function requestExpansion(guest, request) {
  const profile = guest.profile || {};
  const requestFacts = [
    ['Guest', guestName(guest)],
    ['Cabana number', cabanaFor(guest)],
    ['Butler', guest.guest?.butler || 'Not assigned'],
    ['Department', request.department || request.section || 'Reception'],
    ['Supervisor priority', request.priority || 'Normal'],
    ['Request type', request.type || 'General'],
    ['Created', request.createdAt ? new Date(request.createdAt).toLocaleString() : 'From guest app']
  ].map(([label, value]) => `<div class="request-fact"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
  const preferences = Object.entries(profile).filter(([, value]) => String(value ?? '').trim()).slice(0, 12).map(([key, value]) => `<span class="fact">${esc(key)} / ${esc(value)}</span>`).join('');
  return `<div class="inline-detail" onclick="event.stopPropagation()">
    <div class="request-description">${esc(request.text || request.title)}</div>
    <div class="section"><h3>Status</h3>${requestStatuses(guest.id, request)}</div>
    <div class="section"><h3>Full information</h3><div class="request-facts">${requestFacts}</div></div>
    <div class="section"><h3>Guest preferences</h3><div class="facts">${preferences || '<span class="meta">No preferences recorded.</span>'}</div></div>
  </div>`;
}

function guestExpansion(guest) {
  if (expandedMode === 'edit') return editGuestForm(guest);
  if (expandedMode === 'checkout') return checkoutGuestForm(guest);

  const facts = Object.entries(guest.profile || {}).filter(([, value]) => String(value ?? '').trim()).slice(0, 14).map(([key, value]) => `<span class="fact">${esc(key)} / ${esc(value)}</span>`).join('');
  const moments = Object.entries(guest.momentDetails || {}).map(([id, detail]) => {
    const moment = (guest.programme || []).flatMap(day => day.moments || []).find(item => item.id === id);
    return `<div class="moment"><strong>${esc(moment?.title || id)}</strong>${detail.clockTime ? `<div class="moment-time">Guest time / ${esc(detail.clockTime)}</div>` : ''}<div>${esc((detail.related || []).join(', '))} ${esc(detail.note || '')}</div></div>`;
  }).join('') || '<div class="meta">No customizations yet.</div>';
  const requests = guestRequests(guest).slice(0, 4).map(request => `<div class="request"><div class="request-title">${esc(request.title || request.text)}</div><div class="request-text">${esc(request.section)} / ${esc(request.text)}</div>${requestStatuses(guest.id, request)}</div>`).join('') || '<div class="meta">No active requests.</div>';
  const notes = (guest.staffNotes || []).map(note => `<div class="message">${esc(note.text)}</div>`).join('');

  return `<div class="inline-detail" onclick="event.stopPropagation()">
    <div class="inline-actions">
      <button class="edit-link" onclick="editGuest('${esc(guest.id)}')">Edit</button>
      <button class="checkout-link" onclick="confirmCheckout('${esc(guest.id)}')">Check out</button>
    </div>
    <div class="section"><h3>Preferences</h3><div class="facts">${facts}</div></div>
    <div class="section"><h3>Programme customizations</h3>${moments}</div>
    <div class="section"><h3>Requests</h3>${requests}</div>
    <div class="section"><h3>Internal notes</h3><div>${notes}</div><form class="note-form compose" onsubmit="addNote(event,'${esc(guest.id)}')"><input name="text" placeholder="Private staff note"><button>Add</button></form></div>
  </div>`;
}

function editGuestForm(guest) {
  const profile = guest.profile || {};
  return `<div class="inline-detail" onclick="event.stopPropagation()">
    <form class="edit-guest-form" onsubmit="saveGuestEdit(event,'${esc(guest.id)}')">
      <label>Guest name<input name="name" value="${esc(profile.name || guest.guest?.name || '')}" required></label>
      <label>Cabana / room<input name="roomNumber" value="${esc(profile.roomNumber || cabanaFor(guest) || '')}" required></label>
      <div class="edit-actions">
        <button type="button" class="secondary-button" onclick="cancelInlineAction()">Cancel</button>
        <button class="create-button">Save changes</button>
      </div>
    </form>
  </div>`;
}

function checkoutGuestForm(guest) {
  return `<div class="inline-detail" onclick="event.stopPropagation()">
    <div class="checkout-warning">This will back up the full guest file, deactivate the key, and remove it from all live console screens.</div>
    <form class="edit-guest-form" onsubmit="checkoutGuest(event,'${esc(guest.id)}')">
      <label>Checkout note<textarea name="note" placeholder="Optional note for archive"></textarea></label>
      <div class="edit-actions">
        <button type="button" class="secondary-button" onclick="cancelInlineAction()">Cancel</button>
        <button class="checkout-button">Confirm checkout</button>
      </div>
    </form>
  </div>`;
}

window.selectGuest = id => {
  const same = selectedGuestId === id && !selectedRequestId;
  selectedGuestId = same ? '' : id;
  selectedRequestId = '';
  expandedMode = 'view';
  render();
};

window.selectRequest = (guestId, requestId) => {
  const same = selectedGuestId === guestId && selectedRequestId === requestId;
  selectedGuestId = same ? '' : guestId;
  selectedRequestId = same ? '' : requestId;
  expandedMode = 'view';
  render();
};

window.cancelInlineAction = () => {
  expandedMode = 'view';
  render();
};

window.editGuest = id => {
  selectedGuestId = id;
  selectedRequestId = '';
  expandedMode = 'edit';
  render();
};

window.confirmCheckout = id => {
  selectedGuestId = id;
  selectedRequestId = '';
  expandedMode = 'checkout';
  render();
};

window.checkoutGuest = async (event, id) => {
  event.preventDefault();
  const note = event.target.note.value.trim();
  const button = event.target.querySelector('.checkout-button');
  button.disabled = true;
  button.textContent = 'Checking out...';
  const result = await api(`/api/checkout/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ note, checkedOutBy: 'Reception' }) });
  if (result.error) {
    alert(`${result.error}\n\nRestart the staff console server if this still says Not found.`);
    button.disabled = false;
    button.textContent = 'Confirm checkout';
    return;
  }
  selectedGuestId = '';
  selectedRequestId = '';
  expandedMode = 'view';
  await load();
};

window.saveGuestEdit = async (event, id) => {
  event.preventDefault();
  const guest = state.guests[id];
  if (!guest) return;
  const form = event.target;
  const name = form.name.value.trim();
  const roomNumber = form.roomNumber.value.trim();
  if (!name || !roomNumber) return;
  const updated = {
    profile: { ...(guest.profile || {}), name, roomNumber },
    guest: { ...(guest.guest || {}), name, villa: roomNumber, cabanaNumber: roomNumber }
  };
  await api(`/api/guests/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(updated) });
  expandedMode = 'view';
  await load();
};

function animateAway(button) {
  const target = button?.closest('.request-card, .request');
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

window.addNote = async (event, guestId) => {
  event.preventDefault();
  const text = event.target.text.value.trim();
  if (!text) return;
  await api(`/api/notes/${encodeURIComponent(guestId)}`, { method: 'POST', body: JSON.stringify({ text }) });
  event.target.reset();
  await load();
};

function setView(nextView) {
  view = nextView;
  selectedGuestId = '';
  selectedRequestId = '';
  expandedMode = 'view';
  document.querySelectorAll('.nav').forEach(item => item.classList.toggle('active', item.dataset.view === view));
  render();
}

document.querySelectorAll('.nav').forEach(button => button.onclick = () => setView(button.dataset.view));
setInterval(() => $('clock').textContent = new Date().toLocaleString(), 1000);
new EventSource('/api/events').onmessage = event => { if (JSON.parse(event.data).type === 'state') load(); };

$('save-gpt').onclick = async () => {
  const key = $('gpt-key').value.trim();
  $('gpt-message').textContent = 'Saving...';
  const result = await api('/api/config/openai', { method: 'POST', body: JSON.stringify({ key }) });
  $('gpt-message').textContent = result.ok ? 'GPT connected.' : result.error;
  $('gpt-key').value = '';
  await loadGptStatus();
};

$('supervise-requests').onclick = async () => {
  const button = $('supervise-requests');
  button.disabled = true;
  button.textContent = 'Supervising...';
  const result = await api('/api/supervise-requests', { method: 'POST', body: JSON.stringify({}) });
  if (result.state) state = result.state;
  button.textContent = result.error
    ? result.error.includes('404') ? 'Restart operations server' : result.error.slice(0, 28)
    : result.fallback ? 'Local supervisor applied' : `GPT reviewed ${result.reviews?.length || 0}`;
  render();
  setTimeout(() => {
    button.disabled = false;
    button.textContent = 'GPT supervise requests';
  }, 1600);
};

$('guest-file-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('.create-button');
  const keyBox = $('created-key');
  const input = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  button.textContent = 'Creating...';
  keyBox.classList.add('hidden');
  const result = await api('/api/guest-files', { method: 'POST', body: JSON.stringify(input) });
  button.disabled = false;
  button.textContent = 'Create guest key';
  if (result.error) {
    keyBox.classList.remove('hidden');
    keyBox.innerHTML = `<span>${esc(result.error)}</span>`;
    return;
  }
  keyBox.classList.remove('hidden');
  keyBox.innerHTML = `<span>Give this 3-number key to the guest</span><strong>${esc(result.accessKey)}</strong><span>${esc(result.profile?.name || 'Guest')} / ${esc(result.profile?.roomNumber || 'Marmarica')}</span>`;
  form.reset();
  selectedGuestId = result.id;
  selectedRequestId = '';
  expandedMode = 'view';
  await load();
  setView('guests');
  selectedGuestId = result.id;
  render();
};

loadGptStatus();
load();

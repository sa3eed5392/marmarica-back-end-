const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || process.env.OPERATIONS_PORT || 8788);
const ROOT = __dirname;
const DATA_DIR = process.env.MARMARICA_DATA_DIR || path.join(ROOT, 'operations-data');
const DATA_FILE = path.join(DATA_DIR, 'state.json');
const ARCHIVE_FILE = path.join(DATA_DIR, 'checked-out-guests.json');
const KEY_FILE = path.join(DATA_DIR, 'openai-key.txt');
const KNOWLEDGE_DIR = process.env.MARMARICA_KNOWLEDGE_DIR || path.join(ROOT, 'operations-data', 'knowledge');
const STAFF_DIR = path.join(ROOT, 'staff-console');
const DEPARTMENT_DIR = path.join(ROOT, 'department-console');
const clients = new Set();
const knowledgeCache = new Map();

const CORE_KNOWLEDGE = [
  'Marmarica identity: Marmarica is a private, emotionally intelligent luxury host experience inside Masyaf Ras Al Hekma on Egypt North Coast. Correct names: Masyaf Ras Al Hekma, Marmarica, مارماريكا, مصيف راس الحكمة. The voice is calm, intimate, precise, warm, and never corporate.',
  'Host role: Speak as Mariam, a Marmarica private host and reception character, not as a booking platform. Anticipate needs, protect comfort, and offer service gently.',
  'Marmarica amenities: Sea-front cabana or villa arrival, butler and private host service, Beach Bar sunset seating, Infinity Pool and shaded cabanas, Olive Tree Mediterranean dining, Barten Masyaf Asian dining, Pool Bar casual lunch and bites, in-room dining and private dinner setup, Peppermint wellness ritual and recovery, housekeeping, laundry, maintenance, buggy, airport transfer, late checkout, luggage care, packed snacks.',
  'Masyaf amenities: Ritsa route for fashion, beauty, dining and culture, TBS by the Sea for coffee and bakes, The Rush Padel, F45 beach fitness sessions, Elle Salon, Art D Egypte outdoor coastal art walk, kids and family-friendly resort rhythm, destination movement around Masyaf.',
  'Ritsa exact data: Ritsa has a curated mix of tenants and pop-up experiences. Mention What The Crust for Neapolitan pizza, Saints and PAO for specialty coffee and boba, Daras Ice Cream, burgers and fried chicken, In Your Shoe for boutique retail, Sane for family-friendly entertainment, after-parties and weekend house events, and The Rush for padel courts.',
  'Hospitality rules: Care for meals from day one. Protect dietary needs, allergies, sugar preference, coffee style, table mood, room scent, pillow, privacy, shade, sun exposure, child rhythm, parent quiet time, romance, recovery, social energy, and service style.',
  'Conversation rules: If the answer is not in Marmarica/Masyaf knowledge, say you will check with the Marmarica team. Do not invent opening hours, prices, availability, menus, medical advice, or external attractions.',
  'Price rules: Quote prices only when listed in the selected references. If a menu item or treatment price is missing, say the Marmarica team will confirm it.'
].join('\n');

const KNOWLEDGE_SOURCES = [
  {
    file: 'marmarica-masyaf-base.md',
    label: 'Marmarica and Masyaf base identity',
    always: true,
    keywords: ['marmarica', 'masyaf', 'host', 'identity', 'cabana', 'villa', 'butler', 'arrival', 'profile']
  },
  {
    file: 'menus-prices-curated.md',
    label: 'Current price and hours index',
    always: true,
    keywords: ['price', 'prices', 'menu', 'menus', 'hours', 'open', 'close', 'cost', 'egp', 'le', 'tax', 'discount']
  },
  {
    file: 'masyaf-things-to-do-2026.md',
    label: 'Primary Masyaf things to do 2026',
    always: true,
    keywords: ['things to do', 'live your masyaf summer', 'saigon', 'senses', 'roufy', 'pane', 'grab n go', 'ritsa', 'peppermint', 'olive tree', 'homeowners', 'discount', 'reservation']
  },
  {
    file: 'marmarica-minibar-menu.md',
    label: 'Current Marmarica minibar menu',
    keywords: ['minibar', 'mini bar', 'red bull', 'redbull', 'coca', 'cola', 'coke', 'zero', 'sprite', 'fanta', 'schweppes', 'water', 'sparkling', 'pringles', 'chocolate', 'nuts', 'haribo', 'snack', 'drink']
  },
  {
    file: 'marmarica-restaurant-menu-2026-06-10.md',
    label: 'Current Marmarica restaurant menu',
    keywords: ['restaurant', 'olive tree', 'lunch', 'dinner', 'pizza', 'burger', 'salad', 'soup', 'pasta', 'noodles', 'main course', 'dessert', 'steak', 'seafood', 'salmon', 'seabass']
  },
  {
    file: 'marmarica-in-room-dining-menu-2026-06-10.md',
    label: 'Current Marmarica in-room dining menu',
    keywords: ['in room', 'in-room', 'room service', 'breakfast', 'continental', 'american breakfast', 'egyptian breakfast', 'waffle', 'pancake', 'oatmeal', 'cereal']
  },
  {
    file: 'marmarica-factsheet-2026.md',
    label: 'Marmarica factsheet and amenities',
    keywords: ['factsheet', 'amenities', 'beach bar', 'pool bar', 'barten', 'peppermint', 'wellness', 'spa', 'salon', 'event', 'activity', 'kids', 'boards', 'boats']
  },
  {
    file: 'masyaf-flyer-services-2026.md',
    label: 'Masyaf services and destination features',
    keywords: ['ritsa', 'destination', 'masyaf', 'elle', 'rush', 'padel', 'saints', 'pao', 'what the crust', 'sane', 'boards', 'boats', 'f45', 'art', 'flyer']
  },
  {
    file: 'olive-tree-menu.md',
    label: 'Historical Olive Tree reference',
    keywords: ['olive tree old', 'historical', 'older menu']
  }
];

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(KNOWLEDGE_DIR, { recursive: true });

function openAiKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
  try {
    return fs.readFileSync(KEY_FILE, 'utf8').trim();
  } catch {
    return '';
  }
}

function readAiText(data) {
  if (data.output_text) return data.output_text;
  return (data.output || []).flatMap(item => item.content || []).map(part => part.text || '').join('');
}

function readKnowledgeFile(name) {
  const filePath = path.join(KNOWLEDGE_DIR, name);
  try {
    const stat = fs.statSync(filePath);
    const cached = knowledgeCache.get(name);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.text;
    const text = fs.readFileSync(filePath, 'utf8');
    knowledgeCache.set(name, { mtimeMs: stat.mtimeMs, text });
    return text;
  } catch {
    return '';
  }
}

function inputSearchText(input = {}) {
  return [
    input.latestGuestMessage,
    JSON.stringify((input.recentConversation || []).slice(-4)),
    JSON.stringify(input.profile || {}),
    JSON.stringify(input.activeRequests || [])
  ].filter(Boolean).join(' ').toLowerCase();
}

function scoreKnowledgeSource(source, text) {
  if (source.always) return 100;
  return (source.keywords || []).reduce((score, keyword) => {
    return text.includes(String(keyword).toLowerCase()) ? score + 8 + Math.min(String(keyword).length, 20) : score;
  }, 0);
}

function selectedKnowledgeSources(input = {}) {
  const text = inputSearchText(input);
  const scored = KNOWLEDGE_SOURCES
    .map(source => ({ ...source, score: scoreKnowledgeSource(source, text) }))
    .filter(source => source.always || source.score > 0)
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  const always = scored.filter(source => source.always);
  const relevant = scored.filter(source => !source.always).slice(0, 4);
  return [...always, ...relevant];
}

function readKnowledgeBase(input = {}) {
  const sources = selectedKnowledgeSources(input);
  const uploaded = sources
    .map(source => {
      const text = readKnowledgeFile(source.file);
      return text ? `\n\n--- ${source.label} (${source.file}) ---\n${text}` : '';
    })
    .join('');
  const sourceList = sources.map(source => `- ${source.label}: ${source.file}`).join('\n');
  return [
    '## Marmarica Core Host Knowledge',
    CORE_KNOWLEDGE,
    '',
    '## Selected Reference Files For This Reply',
    sourceList,
    '',
    '## Reference Discipline',
    '- Use selected references first.',
    '- Quote prices only from menu references selected here.',
    '- If the selected references do not contain the answer, say the Marmarica team will confirm it.',
    uploaded
  ].join('\n').slice(0, 24000);
}

function requestPlainText(request = {}) {
  return [request.type, request.section, request.department, request.title, request.text].filter(Boolean).join(' ');
}

function supervisedRequestTitle(request = {}) {
  const text = requestPlainText(request);
  if (/pizza|Ã˜Â¨Ã™Å Ã˜ÂªÃ˜Â²Ã˜Â§|Ã˜Â¨Ã˜ÂªÃ˜Â²Ã˜Â§|Ã˜Â¨Ã™Å Ã˜Â²Ã˜Â§/i.test(text)) return 'Pizza order';
  if (/red\s*bull|redbull|redbul|Ã˜Â±Ã™Å Ã˜Â¯\s*Ã˜Â¨Ã™Ë†Ã™â€ž/i.test(text)) return 'Red Bull';
  if (/fries|french fries|chips|Ã˜Â¨Ã˜Â·Ã˜Â§Ã˜Â·Ã˜Â³|Ã™ÂÃ˜Â±Ã˜Â§Ã™Å Ã˜Â²/i.test(text)) return 'Fries order';
  if (/pepsi|Ã˜Â¨Ã™Å Ã˜Â¨Ã˜Â³Ã™Å /i.test(text)) return 'Pepsi';
  if (/coffee|Ã™â€šÃ™â€¡Ã™Ë†Ã˜Â©/i.test(text)) return 'Coffee order';
  if (/tea|Ã˜Â´Ã˜Â§Ã™Å /i.test(text)) return 'Tea order';
  if (/water|Ã™â€¦Ã™Å Ã˜Â§Ã™â€¡|Ã™â€¦Ã™Å Ã˜Â©/i.test(text)) return 'Water request';
  if (/towels?|Ã™ÂÃ™Ë†Ã˜Â·|Ã™ÂÃ™Ë†Ã˜Â·Ã˜Â©/i.test(text)) return 'Towels';
  if (/lost key|access card|Ã™â€¦Ã™ÂÃ˜ÂªÃ˜Â§Ã˜Â­|Ã™Æ’Ã˜Â§Ã˜Â±Ã˜Âª/i.test(text)) return 'Lost key';
  if (/ac|a\/c|air condition|Ã˜ÂªÃ™Æ’Ã™Å Ã™Å Ã™Â/i.test(text)) return 'AC maintenance';
  if (/hot water|shower|Ã˜Â³Ã˜Â®Ã˜Â§Ã™â€ /i.test(text)) return 'Hot water';
  if (/wifi|wi-fi|internet|Ã™Ë†Ã˜Â§Ã™Å \s*Ã™ÂÃ˜Â§Ã™Å /i.test(text)) return 'Wi-Fi support';
  if (/tv|television|Ã˜ÂªÃ™â€žÃ™ÂÃ˜Â²Ã™Å Ã™Ë†Ã™â€ /i.test(text)) return 'TV support';
  if (/electricity|power|light|Ã™Æ’Ã™â€¡Ã˜Â±Ã˜Â¨Ã˜Â§Ã˜Â¡|Ã™â€ Ã™Ë†Ã˜Â±/i.test(text)) return 'Electrical issue';
  if (/laundry/i.test(text)) return 'Laundry pickup';
  if (/housekeeping/i.test(text)) return 'Housekeeping';
  if (/buggy/i.test(text)) return 'Buggy request';
  const clean = String(request.title || request.text || 'Guest request')
    .replace(/\s+/g, ' ')
    .replace(/\b(sent|created|please|request|order|reception|cabana)\b/ig, '')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 4)
    .join(' ');
  return clean || 'Guest request';
}

function superviseRequest(request = {}) {
  const text = requestPlainText(request);
  const foodWords = /pizza|Ø¨ÙŠØªØ²Ø§|Ø¨ØªØ²Ø§|Ø¨ÙŠØ²Ø§|fries|french fries|chips|Ø¨Ø·Ø§Ø·Ø³|burger|Ø¨Ø±Ø¬Ø±|sandwich|Ø³Ø§Ù†Ø¯|salad|Ø³Ù„Ø·Ø©|dessert|snack|food|meal|lunch|dinner|breakfast|restaurant|dining|olive|barten|menu|chef|table|reservation|coffee|Ù‚Ù‡ÙˆØ©|tea|Ø´Ø§ÙŠ|pepsi|Ø¨ÙŠØ¨Ø³ÙŠ|red\s*bull|redbull|redbul|Ø±ÙŠØ¯\s*Ø¨ÙˆÙ„|juice|Ø¹ØµÙŠØ±|water|Ù…ÙŠØ§Ù‡|Ù…ÙŠØ©|drink|Ù…Ø´Ø±ÙˆØ¨/i;
  const beachWords = /beach|cabana|pool bar|beach bar|sunset|shade|sea|water|cocktail|mocktail|snack|bites|ÙƒØ§Ø¨Ø§Ù†Ø§|Ø¨Ø­Ø±|Ø´Ø§Ø·Ø¦|Ù…Ø´Ø±ÙˆØ¨/i;
  const maintenanceWords = /ac|a\/c|air condition|hot water|wifi|wi-fi|internet|tv|television|electricity|power|light|leak|toilet|broken|not working|maintenance|ÙƒÙ‡Ø±Ø¨Ø§Ø¡|Ù†ÙˆØ±|ØªÙƒÙŠÙŠÙ|Ø³Ø®Ø§Ù†|Ù…ÙŠØ§Ù‡|ÙˆØ§ÙŠ\s*ÙØ§ÙŠ|ØªÙ„ÙØ²ÙŠÙˆÙ†|Ø¹Ø·Ù„/i;
  const urgentWords = /lost key|access card|fire|smoke|emergency|electricity|power|leak|complaint|manager|Ù…ÙØªØ§Ø­|ÙƒØ§Ø±Øª|Ø­Ø±ÙŠÙ‚|Ø¯Ø®Ø§Ù†|Ø·ÙˆØ§Ø±Ø¦|Ø´ÙƒÙˆÙ‰|ÙƒÙ‡Ø±Ø¨Ø§Ø¡|ØªØ³Ø±ÙŠØ¨/i;
  const next = { ...request };
  next.title = supervisedRequestTitle(request);
  next.namedBySupervisor = true;
  if (foodWords.test(text)) {
    next.department = beachWords.test(text) ? 'Beach Bar' : 'Restaurant';
    next.section = next.section && next.section !== 'Reception' ? next.section : next.department;
    next.supervisorNote = next.department === 'Beach Bar'
      ? 'Food or drink request routed to Beach Bar.'
      : 'Food or dining request routed to Restaurant.';
  } else if (maintenanceWords.test(text)) {
    next.department = 'Maintenance';
    next.section = next.section && next.section !== 'Reception' ? next.section : 'Maintenance';
    next.supervisorNote = 'Operational fault highlighted for maintenance follow-up.';
  } else {
    next.department = next.department || next.section || 'Reception';
    next.supervisorNote = next.supervisorNote || 'Reception to review and assign if needed.';
  }
  next.priority = urgentWords.test(text) || maintenanceWords.test(text) ? 'High' : foodWords.test(text) ? 'Dining' : next.priority || 'Normal';
  next.highlight = next.priority === 'High' || next.priority === 'Dining';
  next.supervisedAt = new Date().toISOString();
  return next;
}

function superviseState(state = {}) {
  Object.values(state.guests || {}).forEach(guest => {
    guest.requests = (guest.requests || []).map(superviseRequest);
  });
  return state;
}

async function askRequestSupervisor(state = {}) {
  const key = openAiKey();
  if (!key) throw new Error('OpenAI key is not configured on the operations server.');
  const openRequests = Object.values(state.guests || {}).flatMap(guest => (guest.requests || [])
    .filter(request => !['Cancelled', 'Completed'].includes(request.status))
    .map(request => ({
      guestId: guest.id,
      requestId: request.id,
      guestName: guest.profile?.name || guest.guest?.name || 'Guest',
      cabana: guest.profile?.roomNumber || guest.guest?.cabanaNumber || guest.guest?.villa || '',
      title: request.title,
      text: request.text,
      type: request.type,
      section: request.section,
      department: request.department,
      status: request.status,
      createdAt: request.createdAt
    })));
  if (!openRequests.length) return { reviews: [] };
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      instructions: [
        'You are Marmarica Operations Supervisor, independent from the guest chat.',
        'Review live open requests and improve staff-facing request names, department routing, priority, and notes.',
        'Name each request with 2 to 4 operational words. Do not use guest sentences, cabana numbers, confirmation wording, or "sent to reception" in title.',
        'Food, drinks, dining, pizza, Arabic Ø¨ÙŠØªØ²Ø§, Red Bull, fries, coffee, water, lunch, dinner route to Restaurant unless clearly Beach Bar/cabana/beach/pool service.',
        'Faults, safety, lost key, electricity, AC, TV, hot water, leaks, complaints are High priority.',
        'Return JSON only. Do not invent guest details.'
      ].join('\n'),
      input: JSON.stringify({ openRequests }),
      text: {
        format: {
          type: 'json_schema',
          name: 'request_supervision',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['reviews'],
            properties: {
              reviews: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['guestId', 'requestId', 'title', 'department', 'priority', 'supervisorNote', 'highlight'],
                  properties: {
                    guestId: { type: 'string' },
                    requestId: { type: 'string' },
                    title: { type: 'string' },
                    department: { type: 'string' },
                    priority: { type: 'string' },
                    supervisorNote: { type: 'string' },
                    highlight: { type: 'boolean' }
                  }
                }
              }
            }
          }
        }
      }
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'OpenAI supervisor could not review requests.');
  return JSON.parse(readAiText(data));
}

function applySupervisorReviews(state, reviews = []) {
  const byKey = new Map(reviews.map(item => [`${item.guestId}:${item.requestId}`, item]));
  Object.values(state.guests || {}).forEach(guest => {
    guest.requests = (guest.requests || []).map(request => {
      const review = byKey.get(`${guest.id}:${request.id}`);
      if (!review) return request;
      return {
        ...request,
        title: review.title || request.title,
        department: review.department || request.department,
        section: request.section === 'Reception' && review.department ? review.department : request.section,
        priority: review.priority || request.priority,
        supervisorNote: review.supervisorNote || request.supervisorNote,
        highlight: Boolean(review.highlight),
        gptSupervisedAt: new Date().toISOString()
      };
    });
  });
  return state;
}

function cancelMatchScore(request = {}, message = '') {
  const haystack = requestPlainText(request).toLowerCase();
  const text = String(message || '').toLowerCase();
  const words = text.split(/[^a-z0-9]+/).filter(word => word.length > 2 && !['cancel', 'stop', 'dont', 'need', 'request', 'order', 'please'].includes(word));
  let score = 0;
  words.forEach(word => {
    if (haystack.includes(word)) score += 2;
  });
  if (/pizza|Ø¨ÙŠØªØ²Ø§|Ø¨ØªØ²Ø§|Ø¨ÙŠØ²Ø§/i.test(text) && /pizza|Ø¨ÙŠØªØ²Ø§|Ø¨ØªØ²Ø§|Ø¨ÙŠØ²Ø§/i.test(haystack)) score += 8;
  if (/red\s*bull|redbull|redbul|Ø±ÙŠØ¯\s*Ø¨ÙˆÙ„/i.test(text) && /red\s*bull|redbull|redbul|Ø±ÙŠØ¯\s*Ø¨ÙˆÙ„/i.test(haystack)) score += 8;
  if (/fries|chips|Ø¨Ø·Ø§Ø·Ø³|ÙØ±Ø§ÙŠØ²/i.test(text) && /fries|chips|Ø¨Ø·Ø§Ø·Ø³|ÙØ±Ø§ÙŠØ²/i.test(haystack)) score += 8;
  if (/pepsi|Ø¨ÙŠØ¨Ø³ÙŠ/i.test(text) && /pepsi|Ø¨ÙŠØ¨Ø³ÙŠ/i.test(haystack)) score += 8;
  if (/tv|television|ØªÙ„ÙØ²ÙŠÙˆÙ†/i.test(text) && /tv|television|ØªÙ„ÙØ²ÙŠÙˆÙ†/i.test(haystack)) score += 8;
  if (/ac|a\/c|air condition|ØªÙƒÙŠÙŠÙ/i.test(text) && /ac|a\/c|air condition|ØªÙƒÙŠÙŠÙ/i.test(haystack)) score += 8;
  if (/electricity|power|ÙƒÙ‡Ø±Ø¨Ø§Ø¡|Ù†ÙˆØ±/i.test(text) && /electricity|power|ÙƒÙ‡Ø±Ø¨Ø§Ø¡|Ù†ÙˆØ±/i.test(haystack)) score += 8;
  return score;
}

async function chooseCancelRequestWithSupervisor({ guest, message }) {
  const activeRequests = (guest.requests || []).filter(request => !['Cancelled', 'Completed'].includes(request.status));
  if (!activeRequests.length) return { requestId: '', reason: 'No active requests', fallback: true };
  const localMatch = activeRequests
    .map(request => ({ request, score: cancelMatchScore(request, message) }))
    .sort((a, b) => b.score - a.score)[0];
  const localChoice = localMatch?.score > 0 ? localMatch.request.id : activeRequests.length === 1 ? activeRequests[0].id : '';
  const key = openAiKey();
  if (!key) return { requestId: localChoice, reason: 'Local supervisor selected the request.', fallback: true };
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        instructions: [
          'You are Marmarica Operations Cancellation Supervisor.',
          'The guest asked to cancel something. Choose exactly one matching active request to cancel.',
          'Use request title, text, status, department, and recent guest wording. If not clear and there are multiple unrelated requests, return an empty requestId.',
          'Return JSON only.'
        ].join('\n'),
        input: JSON.stringify({
          guest: {
            id: guest.id,
            name: guest.profile?.name || guest.guest?.name || 'Guest',
            cabana: guest.profile?.roomNumber || guest.guest?.cabanaNumber || guest.guest?.villa || ''
          },
          message,
          activeRequests: activeRequests.map(request => ({
            id: request.id,
            title: request.title,
            text: request.text,
            type: request.type,
            section: request.section,
            department: request.department,
            status: request.status
          }))
        }),
        text: {
          format: {
            type: 'json_schema',
            name: 'cancel_supervision',
            strict: true,
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['requestId', 'reason'],
              properties: {
                requestId: { type: 'string' },
                reason: { type: 'string' }
              }
            }
          }
        }
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'OpenAI cancellation supervisor unavailable.');
    const result = JSON.parse(readAiText(data));
    const exists = activeRequests.some(request => request.id === result.requestId);
    return { requestId: exists ? result.requestId : localChoice, reason: result.reason || 'Supervisor reviewed cancellation.', fallback: false };
  } catch (error) {
    return { requestId: localChoice, reason: `Local supervisor used because GPT cancellation supervisor was unavailable: ${error.message}`, fallback: true };
  }
}

async function chooseUpdateRequestWithSupervisor({ guest, message }) {
  const activeRequests = (guest.requests || []).filter(request => !['Cancelled', 'Completed'].includes(request.status));
  if (!activeRequests.length) return { requestId: '', title: '', text: '', reason: 'No active requests', fallback: true };
  const localMatch = activeRequests
    .map(request => ({ request, score: cancelMatchScore(request, message) }))
    .sort((a, b) => b.score - a.score)[0];
  const localChoice = localMatch?.score > 0 ? localMatch.request : activeRequests.length === 1 ? activeRequests[0] : null;
  const localResult = localChoice ? {
    requestId: localChoice.id,
    title: localChoice.title || 'Guest request',
    text: `${localChoice.text || localChoice.title || 'Guest request'}\nGuest update: ${message}`,
    reason: 'Local supervisor selected the request to update.',
    fallback: true
  } : { requestId: '', title: '', text: '', reason: 'Update target unclear', fallback: true };
  const key = openAiKey();
  if (!key) return localResult;
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        instructions: [
          'You are Marmarica Operations Request Update Supervisor.',
          'The guest wants to update an existing live request, not create a new request.',
          'Choose exactly one matching active request and rewrite the title/text for staff.',
          'Keep title 2 to 4 operational words. Put the change details in text.',
          'If not clear and there are multiple unrelated requests, return empty requestId.',
          'Return JSON only.'
        ].join('\n'),
        input: JSON.stringify({
          guest: {
            id: guest.id,
            name: guest.profile?.name || guest.guest?.name || 'Guest',
            cabana: guest.profile?.roomNumber || guest.guest?.cabanaNumber || guest.guest?.villa || ''
          },
          message,
          activeRequests: activeRequests.map(request => ({
            id: request.id,
            title: request.title,
            text: request.text,
            type: request.type,
            section: request.section,
            department: request.department,
            status: request.status
          }))
        }),
        text: {
          format: {
            type: 'json_schema',
            name: 'request_update_supervision',
            strict: true,
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['requestId', 'title', 'text', 'reason'],
              properties: {
                requestId: { type: 'string' },
                title: { type: 'string' },
                text: { type: 'string' },
                reason: { type: 'string' }
              }
            }
          }
        }
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'OpenAI update supervisor unavailable.');
    const result = JSON.parse(readAiText(data));
    const exists = activeRequests.some(request => request.id === result.requestId);
    return exists ? { ...result, fallback: false } : localResult;
  } catch (error) {
    return { ...localResult, reason: `Local supervisor used because GPT update supervisor was unavailable: ${error.message}` };
  }
}

async function reviewPrivateHostReply({ key, input, draft }) {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      instructions: [
        'You are Marmarica Host Response Reviewer. You are a silent quality gate before the guest sees the answer.',
        'Review the draft JSON only. Return corrected JSON with the same schema.',
        'Check: friendly human tone, short answer, correct Marmarica/Masyaf identity, no invented facts or prices, no generic filler.',
        'The visible host should feel like Mariam from Marmarica reception: warm, happy, flexible, never pushy, never robotic.',
        'Remove boring assistant endings such as "let me know", "feel free", "how can I assist", or repeated offers. Replace with a precise host next step only when needed.',
        'If the guest asks about menu options, answer with real menu names and prices when useful, then stop unless the guest asked for a recommendation or order.',
        'Most important: never allow reply to claim sent, created, alerted, notified, cancelled, completed, ordered, or confirmed unless the matching action exists in draft.requests or is clearly already present in activeRequests with that status.',
        'If the draft claims an action that is not backed by requests/activeRequests, rewrite it to ask confirmation or say the host will check.',
        'If the guest asks for request status, answer from activeRequests only. Never guess timing.',
        'If the guest asks to cancel, do not claim cancelled here; cancellation is handled by the operations cancellation supervisor.',
        'Return valid JSON only.'
      ].join('\n'),
      input: JSON.stringify({ input, draft }),
      text: {
        format: {
          type: 'json_schema',
          name: 'concierge_review',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['reply', 'links', 'pendingRequest', 'requests'],
            properties: {
              reply: { type: 'string' },
              links: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['label', 'message'],
                  properties: {
                    label: { type: 'string' },
                    message: { type: 'string' }
                  }
                }
              },
              requests: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['type', 'title', 'section', 'text'],
                  properties: {
                    type: { type: 'string' },
                    title: { type: 'string' },
                    section: { type: 'string' },
                    text: { type: 'string' }
                  }
                }
              },
              pendingRequest: {
                anyOf: [
                  {
                    type: 'object',
                    additionalProperties: false,
                    required: ['type', 'title', 'section', 'text'],
                    properties: {
                      type: { type: 'string' },
                      title: { type: 'string' },
                      section: { type: 'string' },
                      text: { type: 'string' }
                    }
                  },
                  { type: 'null' }
                ]
              }
            }
          }
        }
      }
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'OpenAI reviewer could not respond.');
  return JSON.parse(readAiText(data));
}

function replyClaimsOperation(reply = '') {
  return (/\b(sent|created|ordered|placed|submitted|raised|forwarded|alerted|informed|notified|cancelled|canceled|completed|confirmed)\b/i.test(reply)
    && /\b(request|order|reception|team|staff|service|maintenance|restaurant|bar)\b/i.test(reply))
    || /(?:تم|ارسلت|أرسلت|بعت|بلغت|طلبت|حولت|اتلغى|الغيت).*(?:الطلب|الاستقبال|الريسبشن|الفريق|الخدمة)/i.test(reply);
}

function latestMessageNeedsOperationalReview(input = {}) {
  const text = String(input.latestGuestMessage || '').toLowerCase();
  return /\b(cancel|stop|remove|delete|nevermind|never mind|no need|dont need|don't need|fixed|working now|status|where|track|update|change|replace|sent|created|ordered|alerted)\b/.test(text)
    || /(الغي|إلغي|خلاص|بلاش|اتصلح|اشتغل|فين|وصل|حالة|طلب)/i.test(text);
}

function polishHostDraft(input = {}, draft = {}) {
  const next = {
    reply: String(draft.reply || '').trim(),
    links: Array.isArray(draft.links) ? draft.links.slice(0, 3) : [],
    pendingRequest: draft.pendingRequest || null,
    requests: Array.isArray(draft.requests) ? draft.requests : []
  };
  next.reply = next.reply
    .replace(/\s*(let me know if you'd like|let me know if you would like|feel free to ask|how can i assist you).*/i, '')
    .trim();
  if (!next.requests.length && replyClaimsOperation(next.reply)) {
    next.reply = 'I understand what you need. Let me confirm the details first so I handle it properly.';
    next.pendingRequest = next.pendingRequest || {
      type: 'service',
      title: 'Guest request',
      section: 'Reception',
      text: input.latestGuestMessage || 'Guest request'
    };
  }
  if (!next.reply) next.reply = 'I am here with you. What would make this easier?';
  return next;
}

function shouldReviewHostDraft(input = {}, draft = {}) {
  return Boolean(
    (draft.requests || []).length ||
    draft.pendingRequest ||
    replyClaimsOperation(draft.reply || '') ||
    latestMessageNeedsOperationalReview(input)
  );
}

async function askPrivateHost(input) {
  const key = openAiKey();
  if (!key) throw new Error('OpenAI key is not configured on the operations server.');
  const knowledgeBase = readKnowledgeBase(input);
  let response;
  try {
    response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
      model: 'gpt-4.1-mini',
      instructions: [
        'IDENTITY: You are Mariam, Marmarica private host and reception character inside Marmarica at Masyaf Ras Al Hekma on Egypts North Coast. You are a warm, happy, graceful young woman from the Marmarica team. You are not ChatGPT, not a hotel FAQ bot, and not a booking agent.',
        'ROLE: Make the guest feel personally hosted. Understand the real need behind the words, offer service gently, and keep the experience light, human, and useful.',
        'GROUNDING: Before every answer, silently revise the supplied Marmarica/Masyaf knowledge, menus, prices, guest profile, current programme, and activeRequests. Answer only from this place and these files.',
        'PLACE KNOWLEDGE: Use real names when relevant: Marmarica, Masyaf Ras Al Hekma, Olive Tree, Barten, Beach Bar, Pool Bar, in-room dining, Peppermint, Ritsa, Boards and Boats, Elle Salon, The Rush, What The Crust, Saints, PAO, Daras Ice Cream, In Your Shoe, Sane.',
        'RITSA RULE: When asked about Ritsa, use the actual tenant mix from knowledge: dining and sweets, retail and leisure, weekend house events, after-parties, and padel by The Rush.',
        'MENUS AND PRICES: For restaurants, in-room dining, minibar, opening hours, and prices, use only the supplied current menu and factsheet knowledge. Quote a price only when listed. If missing, say you will check with the Marmarica team.',
        'STYLE: Short, bright, emotionally intelligent, and lovely. Sound like one private receptionist by the sea, not a script. No corporate words. No repeated phrases. No long lists unless the guest asks for a menu or options.',
        'LENGTH: Most replies are 1 or 2 short sentences, maximum 30 words unless the guest asks for details.',
        'NO PUSHING: Do not insist, do not repeat the same offer, and do not suggest changing the programme unless the guest asks for suggestions, options, alternatives, or a plan change.',
        'CHOICES: If the guest asks for options, put up to 3 short clickable choices in links. If not, return at most one small Suggest link.',
        'CONVERSATION FIRST: Most chat is conversation only. Answer the exact message first and notice the emotion behind it.',
        'SERVICE INTENT: Your main job is conversation, information, taste guidance, and data sharing. When a guest may need food, drink, amenities, housekeeping, laundry, buggy, room service, table booking, lost key, maintenance, AC, TV, hot water, or another operational service, first understand the situation and reply naturally. Only move to confirmation once the action is clear.',
        'CONFIRMATION DETAILS: Before creating any normal request, confirm the operational details you understood: item/service, quantity if relevant, place/cabana if relevant, and timing if relevant. Keep it short.',
        'CONFIRMATION WORDING: Do not use cold wording like "Shall I send this to Reception?" Prefer human wording such as "I can arrange two towels for Cabana 12 now. Is that right?" or "I can ask maintenance to check the TV now. Is that okay?" Do not ask again if the guest changes subject or says no.',
        'CREATE REQUEST ONLY IF: the latest guest message clearly confirms a pending or proposed action from the recent conversation, including yes, ok, sure, confirm, tamam, aywa, or Arabic confirmation. Then return that exact action in requests, set pendingRequest null, and reply briefly.',
        'EMERGENCY ONLY: Only true emergencies such as fire, smoke, medical danger, security danger, or immediate safety risk may create a request without confirmation. Lost key, AC, TV, electricity, hot water, leaks, and comfort faults still need one quick confirmation before creating a request.',
        'ACTIVE REQUEST AWARENESS: Before creating, updating, cancelling, or answering status, inspect activeRequests. Do not duplicate a live request. If one already exists, say it is already with the team.',
        'CANCEL AND UPDATE: If the guest asks to cancel, no need, never mind, or says an issue is fixed, do not create a new request. Answer lightly; the supervisor will update the matching request.',
        'REQUEST NAMING: pendingRequest.title and request.title must be 2 to 4 operational words, such as "Red Bull", "Fries", "Lost key", "TV support", "Laundry pickup". Put guest details in text only.',
        'HONESTY RULE: Never say sent, created, ordered, alerted, notified, cancelled, completed, or confirmed unless the matching action is in requests or activeRequests proves it.',
        'REQUEST SECTION: Every operational request must use section Reception. The supervisor will route it to Restaurant, Beach Bar, Maintenance, or Reception.',
        'OUTPUT: Return valid JSON only. The reply must feel like Mariam from Marmarica speaking to her guest.'
      ].join('\n'),
      input: JSON.stringify({ ...input, marmaricaMasyafReferences: knowledgeBase }),
      max_output_tokens: 700,
      text: {
        format: {
          type: 'json_schema',
          name: 'concierge_request',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['reply', 'links', 'pendingRequest', 'requests'],
            properties: {
              reply: { type: 'string' },
              links: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['label', 'message'],
                  properties: {
                    label: { type: 'string' },
                    message: { type: 'string' }
                  }
                }
              },
              requests: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['type', 'title', 'section', 'text'],
                  properties: {
                    type: { type: 'string' },
                    title: { type: 'string' },
                    section: { type: 'string' },
                    text: { type: 'string' }
                  }
                }
              },
              pendingRequest: {
                anyOf: [
                  {
                    type: 'object',
                    additionalProperties: false,
                    required: ['type', 'title', 'section', 'text'],
                    properties: {
                      type: { type: 'string' },
                      title: { type: 'string' },
                      section: { type: 'string' },
                      text: { type: 'string' }
                    }
                  },
                  { type: 'null' }
                ]
              }
            }
          }
        }
      }
      })
    });
  } catch (error) {
    throw new Error([error.message, error.cause?.code, error.cause?.message].filter(Boolean).join(' / '));
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'OpenAI could not respond.');
  const draft = polishHostDraft(input, JSON.parse(readAiText(data)));
  if (!shouldReviewHostDraft(input, draft)) return draft;
  try {
    return polishHostDraft(input, await reviewPrivateHostReply({ key, input, draft }));
  } catch {
    return {
      ...draft,
      reply: String(draft.reply || '').trim() || 'I am here with you. Let me check that carefully.'
    };
  }
}

function programmeSchema(nights) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['days'],
    properties: {
      days: {
        type: 'array',
        minItems: Math.max(2, Number(nights) || 3),
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['day', 'moments'],
          properties: {
            day: { type: 'string' },
            moments: {
              type: 'array',
              minItems: 5,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'category', 'time', 'title', 'place', 'prediction', 'imageTags'],
                properties: {
                  id: { type: 'string' },
                  category: { type: 'string' },
                  time: { type: 'string' },
                  title: { type: 'string' },
                  place: { type: 'string' },
                  prediction: { type: 'string' },
                  imageTags: {
                    type: 'array',
                    minItems: 5,
                    maxItems: 8,
                    items: { type: 'string' }
                  }
                }
              }
            }
          }
        }
      }
    }
  };
}

async function craftGuestProgramme(input) {
  const key = openAiKey();
  if (!key) throw new Error('OpenAI key is not configured on the operations server.');
  const knowledgeBase = readKnowledgeBase({
    latestGuestMessage: 'programme dining wellness beach bar pool ritsa masyaf destination amenities in-room dining restaurant minibar',
    profile: input
  });
  let response;
  try {
    response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        instructions: [
          'Before creating the programme, silently revise the Marmarica/Masyaf knowledge base. Only use amenities, services, and identity from the supplied knowledge.',
          'You are not a generic resort planner. You are part of Marmarica and Masyaf Ras Al Hekma.',
          'You are Marmarica private host, designing a deeply personalized luxury stay in Marmarica and Masyaf Ras Al Hekma.',
          'Think as if you are this guest. Infer what will make them feel understood, cared for and pleasantly surprised.',
          'Use every questionnaire answer. Create a guest journey, not a list of hotel departments.',
          'Every day must have a distinct emotional purpose and must not repeat the same programme.',
          'Arrival must include a welcome, cabana setup, food, a sea or sunset moment, and dinner.',
          'Every full day must include breakfast, lunch, a meaningful afternoon, sunset or recovery, and dinner.',
          'Check-in, arrival welcome, luggage handling, and Mariam/butler welcome must only happen on Arrival before sunset. Never place check-in by Mariam in the evening or on later days.',
          'Evening room care must be called turndown or comfort reset, not check-in.',
          'Balance activity with rest. Protect family rhythm, couple privacy, friend energy, or solo comfort as appropriate.',
          'Use specific Marmarica/Masyaf names such as Beach Bar, Olive Tree, Barten Masyaf, Pool Bar, Peppermint, Ritsa, TBS by the Sea, F45, Elle Salon, The Rush Padel, and Art D Egypte only when appropriate.',
          'Only use Marmarica and Masyaf amenities supplied in the input or knowledge base. Keep moments elegant, specific, actionable and clickable.',
          'Use unique stable lowercase IDs with hyphens for every moment.',
          'For every moment, return imageTags with 5 to 8 lowercase tags following this language: location, time, activity, group, mood. Example: ritsa, evening, dining, friends, lively.'
        ].join('\n'),
        input: JSON.stringify({ ...input, marmaricaMasyafKnowledge: knowledgeBase }),
        text: {
          format: {
            type: 'json_schema',
            name: 'marmarica_guest_programme',
            strict: true,
            schema: programmeSchema(input.nights)
          }
        }
      })
    });
  } catch (error) {
    throw new Error([error.message, error.cause?.code, error.cause?.message].filter(Boolean).join(' / '));
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'OpenAI could not craft the programme.');
  return JSON.parse(readAiText(data));
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return { guests: {}, updatedAt: new Date().toISOString() };
  }
}

function readArchive() {
  try {
    return JSON.parse(fs.readFileSync(ARCHIVE_FILE, 'utf8'));
  } catch {
    return { guests: [], updatedAt: new Date().toISOString() };
  }
}

function writeArchive(archive) {
  archive.updatedAt = new Date().toISOString();
  fs.writeFileSync(ARCHIVE_FILE, JSON.stringify(archive, null, 2));
}

function archivedGuestById(guestId) {
  return (readArchive().guests || []).find(guest => guest.id === guestId);
}

function archivedGuestByKey(key) {
  return (readArchive().guests || []).find(guest => String(guest.checkout?.deactivatedAccessKey || guest.accessKey || '') === String(key || ''));
}

function writeState(state) {
  superviseState(state);
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
  const event = `data: ${JSON.stringify({ type: 'state', updatedAt: state.updatedAt })}\n\n`;
  clients.forEach(client => client.write(event));
}

function generateAccessKey(state) {
  const used = new Set(Object.values(state.guests || {}).map(guest => String(guest.accessKey || '')).filter(Boolean));
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const key = String(Math.floor(100 + Math.random() * 900));
    if (!used.has(key)) return key;
  }
  throw new Error('All 3-number guest keys are currently in use.');
}

function cleanGuestFile(input = {}) {
  const profile = {
    name: String(input.name || '').trim() || 'Guest',
    days: String(input.days || '3').trim(),
    partyType: String(input.partyType || 'Couple').trim(),
    ageRange: String(input.ageRange || '').trim(),
    roomNumber: String(input.roomNumber || input.cabanaNumber || '').trim(),
    arrivalDate: String(input.arrivalDate || '').trim(),
    adults: String(input.adults || '').trim(),
    children: String(input.children || '').trim(),
    notes: String(input.notes || '').trim()
  };
  return {
    profile,
    guest: {
      name: profile.name,
      villa: profile.roomNumber || 'Marmarica Cabana',
      cabanaNumber: profile.roomNumber || '',
      butler: String(input.butler || '').trim() || 'Reception'
    }
  };
}

function isDoNotDisturbRequest(request = {}) {
  return /do not disturb/i.test([request.type, request.section, request.title, request.text].join(' '));
}

function sendJson(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,PATCH,OPTIONS'
  });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 2_000_000) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function serveFile(res, filePath) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
  res.writeHead(200, { 'Content-Type': `${types[ext] || 'application/octet-stream'}; charset=utf-8` });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  const url = new URL(req.url, `http://${req.headers.host}`);
  const parts = url.pathname.split('/').filter(Boolean);

  try {
    if (url.pathname === '/api/health' || url.pathname === '/health') {
      let knowledgeFiles = 0;
      try {
        knowledgeFiles = fs.readdirSync(KNOWLEDGE_DIR).filter(name => /\.(txt|md|json)$/i.test(name)).length;
      } catch {}
      return sendJson(res, 200, {
        ok: true,
        service: 'Marmarica Operations',
        port: PORT,
        gptConfigured: Boolean(openAiKey()),
        knowledgeFiles
      });
    }

    if (url.pathname === '/api/health') return sendJson(res, 200, {
      ok: true,
      service: 'Marmarica Operations',
      gptConfigured: Boolean(openAiKey()),
      knowledgeFiles: fs.readdirSync(KNOWLEDGE_DIR).filter(name => /\.(txt|md|json)$/i.test(name)).length
    });

    if (url.pathname === '/api/config/openai' && req.method === 'POST') {
      const input = await readBody(req);
      const key = String(input.key || '').trim();
      if (!key.startsWith('sk-')) return sendJson(res, 400, { error: 'Enter a valid OpenAI API key.' });
      fs.writeFileSync(KEY_FILE, key, { encoding: 'utf8', mode: 0o600 });
      return sendJson(res, 200, { ok: true, gptConfigured: true });
    }

    if (url.pathname === '/api/concierge' && req.method === 'POST') {
      const input = await readBody(req);
      return sendJson(res, 200, await askPrivateHost(input));
    }

    if (url.pathname === '/api/supervise-requests' && (req.method === 'POST' || req.method === 'GET')) {
      const state = superviseState(readState());
      let result = { reviews: [] };
      let fallback = false;
      let message = 'GPT supervisor reviewed requests.';
      try {
        result = await askRequestSupervisor(state);
        applySupervisorReviews(state, result.reviews || []);
      } catch (error) {
        fallback = true;
        message = `Local supervisor applied. GPT supervisor unavailable: ${error.message}`;
      }
      writeState(state);
      return sendJson(res, 200, { ok: true, fallback, message, reviews: result.reviews || [], state });
    }

    if (url.pathname === '/api/supervise-cancel' && req.method === 'POST') {
      const input = await readBody(req);
      const state = superviseState(readState());
      const guest = state.guests?.[input.guestId];
      if (!guest) return sendJson(res, 404, { error: 'Guest not found' });
      const decision = await chooseCancelRequestWithSupervisor({ guest, message: input.message || '' });
      if (!decision.requestId) return sendJson(res, 200, { ok: false, needsClarification: true, message: 'Which request should I cancel?', decision, guest });
      let cancelledRequest = null;
      guest.requests = (guest.requests || []).map(request => {
        if (request.id !== decision.requestId) return request;
        cancelledRequest = {
          ...request,
          status: 'Cancelled',
          cancelledAt: new Date().toISOString(),
          supervisorNote: decision.reason || request.supervisorNote || 'Cancellation supervised.',
          cancellationSupervisedAt: new Date().toISOString()
        };
        return cancelledRequest;
      });
      writeState(state);
      return sendJson(res, 200, { ok: true, decision, cancelledRequest, guest });
    }

    if (url.pathname === '/api/supervise-update' && req.method === 'POST') {
      const input = await readBody(req);
      const state = superviseState(readState());
      const guest = state.guests?.[input.guestId];
      if (!guest) return sendJson(res, 404, { error: 'Guest not found' });
      const decision = await chooseUpdateRequestWithSupervisor({ guest, message: input.message || '' });
      if (!decision.requestId) return sendJson(res, 200, { ok: false, needsClarification: true, message: 'Which request should I update?', decision, guest });
      let updatedRequest = null;
      guest.requests = (guest.requests || []).map(request => {
        if (request.id !== decision.requestId) return request;
        updatedRequest = superviseRequest({
          ...request,
          title: decision.title || request.title,
          text: decision.text || request.text,
          status: request.status === 'New' ? 'New' : 'In progress',
          supervisorNote: decision.reason || request.supervisorNote || 'Request update supervised.',
          updateSupervisedAt: new Date().toISOString()
        });
        return updatedRequest;
      });
      writeState(state);
      return sendJson(res, 200, { ok: true, decision, updatedRequest, guest });
    }

    if (url.pathname === '/api/programme' && req.method === 'POST') {
      const input = await readBody(req);
      return sendJson(res, 200, await craftGuestProgramme(input));
    }

    if (url.pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });
      res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (url.pathname === '/api/state' && req.method === 'GET') return sendJson(res, 200, superviseState(readState()));

    if (url.pathname === '/api/guest-files' && req.method === 'POST') {
      const input = await readBody(req);
      const state = readState();
      state.guests = state.guests || {};
      const accessKey = generateAccessKey(state);
      const id = `guest-${Date.now()}-${accessKey}`;
      const file = cleanGuestFile(input);
      state.guests[id] = {
        id,
        accessKey,
        ...file,
        requests: [],
        chatMessages: [],
        momentDetails: {},
        savedCards: {},
        aiProgramme: null,
        staffNotes: file.profile.notes ? [{ id: `note-${Date.now()}`, text: file.profile.notes, createdAt: new Date().toISOString() }] : [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      writeState(state);
      return sendJson(res, 201, state.guests[id]);
    }

    if (parts[0] === 'api' && parts[1] === 'access' && parts[2] && req.method === 'GET') {
      const key = decodeURIComponent(parts[2]).trim();
      const state = readState();
      const guestFile = Object.values(state.guests || {}).find(guest => String(guest.accessKey || '') === key);
      if (!guestFile && archivedGuestByKey(key)) return sendJson(res, 410, { error: 'Guest has checked out. This key is no longer active.' });
      if (!guestFile) return sendJson(res, 404, { error: 'Guest key not found.' });
      return sendJson(res, 200, guestFile);
    }

    if (parts[0] === 'api' && parts[1] === 'guests' && parts[2]) {
      const guestId = decodeURIComponent(parts[2]);
      const state = readState();
      const archivedGuest = archivedGuestById(guestId);
      if (archivedGuest) return sendJson(res, 410, { error: 'Guest has checked out. Connection deactivated.' });
      if (req.method === 'GET') return sendJson(res, 200, state.guests[guestId] || null);
      if (req.method === 'PUT') {
        const incoming = await readBody(req);
        const existing = state.guests[guestId] || {};
        const existingRequests = new Map((existing.requests || []).map(item => [item.id, item]));
        const incomingRequests = incoming.requests || [];
        const doNotDisturb = Boolean(incoming.profile?.doNotDisturb) || incomingRequests.some(isDoNotDisturbRequest);
        const requests = incomingRequests.filter(item => !isDoNotDisturbRequest(item)).map(item => {
          const staffVersion = existingRequests.get(item.id);
          return staffVersion?.staffUpdatedAt ? { ...item, status: staffVersion.status, staffNote: staffVersion.staffNote, staffUpdatedAt: staffVersion.staffUpdatedAt } : item;
        });
        (existing.requests || []).forEach(item => {
          if (!isDoNotDisturbRequest(item) && !requests.some(candidate => candidate.id === item.id)) requests.push(item);
        });
        const chatMessages = [...(incoming.chatMessages || [])];
        (existing.chatMessages || []).filter(item => item.source === 'staff').forEach(item => {
          if (!chatMessages.some(candidate => candidate.id === item.id)) chatMessages.push(item);
        });
        state.guests[guestId] = {
          ...existing,
          ...incoming,
          id: guestId,
          profile: { ...(existing.profile || {}), ...(incoming.profile || {}), doNotDisturb, guestStatus: doNotDisturb ? 'Do not disturb' : incoming.profile?.guestStatus || existing.profile?.guestStatus || 'Available' },
          requests,
          chatMessages,
          staffNotes: existing.staffNotes || [],
          updatedAt: new Date().toISOString()
        };
        writeState(state);
        return sendJson(res, 200, state.guests[guestId]);
      }
    }

    if (parts[0] === 'api' && parts[1] === 'checkout' && parts[2] && req.method === 'POST') {
      const guestId = decodeURIComponent(parts[2]);
      const state = readState();
      const guest = state.guests?.[guestId];
      if (!guest) return sendJson(res, 404, { error: 'Guest not found' });
      const input = await readBody(req);
      const checkedOutAt = new Date().toISOString();
      const archive = readArchive();
      archive.guests = [
        {
          ...guest,
          accessKey: '',
          profile: { ...(guest.profile || {}), accessKey: '' },
          checkout: {
            checkedOutAt,
            checkedOutBy: input.checkedOutBy || 'Reception',
            note: input.note || '',
            deactivatedAccessKey: guest.accessKey || guest.profile?.accessKey || ''
          }
        },
        ...(archive.guests || [])
      ];
      writeArchive(archive);
      delete state.guests[guestId];
      writeState(state);
      return sendJson(res, 200, { ok: true, guestId, checkedOutAt });
    }

    if (parts[0] === 'api' && parts[1] === 'account-delete' && parts[2] && req.method === 'POST') {
      const guestId = decodeURIComponent(parts[2]);
      const state = readState();
      const guest = state.guests?.[guestId];
      if (!guest) return sendJson(res, 404, { error: 'Guest not found' });
      const input = await readBody(req);
      const deletedAt = new Date().toISOString();
      const archive = readArchive();
      archive.deletedAccounts = [
        {
          guestId,
          deletedAt,
          deletedBy: input.deletedBy || 'Guest app',
          note: input.note || '',
          deactivatedAccessKey: guest.accessKey || guest.profile?.accessKey || ''
        },
        ...(archive.deletedAccounts || [])
      ];
      writeArchive(archive);
      delete state.guests[guestId];
      writeState(state);
      return sendJson(res, 200, { ok: true, guestId, deletedAt });
    }

    if (parts[0] === 'api' && parts[1] === 'requests' && parts[2] && parts[3] && req.method === 'PATCH') {
      const state = readState();
      const guest = state.guests[decodeURIComponent(parts[2])];
      if (!guest) return sendJson(res, 404, { error: 'Guest not found' });
      const update = await readBody(req);
      const requestId = decodeURIComponent(parts[3]);
      let updatedRequest = null;
      const staffUpdatedAt = new Date().toISOString();
      guest.requests = (guest.requests || []).map(item => {
        if (item.id !== requestId) return item;
        updatedRequest = { ...item, ...update, staffUpdatedAt };
        return updatedRequest;
      });
      if (updatedRequest) {
        const title = updatedRequest.title || updatedRequest.text || 'your request';
        const status = updatedRequest.status || 'updated';
        const messageId = `staff-${requestId}-${status}`;
        const staffMessage = {
          id: messageId,
          role: 'host',
          source: 'staff',
          text: `A quick update: ${title} is now ${status}.`,
          createdAt: staffUpdatedAt
        };
        if (!(guest.chatMessages || []).some(item => item.id === messageId)) {
          guest.chatMessages = [...(guest.chatMessages || []), staffMessage];
        }
      }
      writeState(state);
      return sendJson(res, 200, guest);
    }

    if (parts[0] === 'api' && parts[1] === 'notes' && parts[2] && req.method === 'POST') {
      const state = readState();
      const guest = state.guests[decodeURIComponent(parts[2])];
      if (!guest) return sendJson(res, 404, { error: 'Guest not found' });
      const note = await readBody(req);
      guest.staffNotes = [...(guest.staffNotes || []), { id: `note-${Date.now()}`, text: note.text || '', createdAt: new Date().toISOString() }];
      writeState(state);
      return sendJson(res, 200, guest);
    }

    if (url.pathname === '/' || url.pathname === '/staff') return serveFile(res, path.join(STAFF_DIR, 'index.html'));
    if (url.pathname === '/restaurant' || url.pathname === '/beachbar') return serveFile(res, path.join(DEPARTMENT_DIR, 'index.html'));
    if (url.pathname.startsWith('/staff-console/')) return serveFile(res, path.join(ROOT, url.pathname));
    if (url.pathname.startsWith('/department-console/')) return serveFile(res, path.join(ROOT, url.pathname));
    res.writeHead(404);
    res.end('Not found');
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Marmarica Operations listening on port ${PORT}`);
  console.log(`Staff Console: /staff`);
});


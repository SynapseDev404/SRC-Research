import { readFileSync } from 'node:fs';
import { sign } from 'node:crypto';

const HEADERS = ['Event ID', 'Event Name', 'Description', 'Date', 'Start Time', 'End Time', 'Time Zone', 'Event Type', 'Location', 'Registration Link', 'Feedback Link', 'Status', 'Published'];
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const STATUSES = new Set(['Upcoming', 'Completed', 'Postponed', 'Cancelled']);
const TYPES = new Set(['Webinar', 'Workshop', 'Competition', 'Meeting', 'Volunteering', 'Other']);
const text = value => String(value ?? '').trim();
const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function date(value) {
    if (typeof value === 'number' && Number.isFinite(value)) {
        const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
        if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10);
    }
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const d = new Date(value + 'T00:00:00Z');
        if (Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value) return value;
    }
    return null;
}
function time(value) {
    if (typeof value === 'number' && value >= 0 && value < 1) {
        const minutes = Math.floor(value * 1440 + 0.000001);
        return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
    }
    if (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return value;
    return null;
}
function link(value) {
    if (!text(value)) return null;
    try {
        const url = new URL(text(value));
        return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch { return null; }
}
function validZone(zone) {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); return Boolean(zone); }
    catch { return false; }
}

export function parseEvents(values) {
    if (!Array.isArray(values) || HEADERS.some((header, index) => text(values[0]?.[index]) !== header)) {
        throw new Error('Unexpected events sheet headers.');
    }
    const events = [];
    const ids = new Set();
    for (const row of values.slice(1)) {
        if (row[12] !== true) continue;
        const [id, name, description, day, start, end, zone, type, location, registration, feedback, status] = row;
        const event = {
            id: text(id), name: text(name), description: text(description),
            date: date(day), startTime: time(start), endTime: time(end), timeZone: text(zone),
            type: text(type), location: text(location), registrationLink: link(registration),
            feedbackLink: link(feedback), status: text(status)
        };
        if (!event.id || !event.name || !event.date || !event.startTime || !validZone(event.timeZone) ||
            !TYPES.has(event.type) || !STATUSES.has(event.status) ||
            (text(end) && !event.endTime)) continue;
        if (ids.has(event.id)) throw new Error('Duplicate published event ID.');
        ids.add(event.id);
        events.push(event);
    }
    return events.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}

export function createEventsReader(env = process.env, request = fetch) {
    let token, expiresAt = 0, cache, cachedAt = 0, pending;
    async function accessToken() {
        if (token && Date.now() < expiresAt) return token;
        const credentials = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON ||
            readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
        if (credentials.type !== 'service_account' || !credentials.client_email || !credentials.private_key) {
            throw new Error('Invalid Google service account configuration.');
        }
        const now = Math.floor(Date.now() / 1000);
        const header = { alg: 'RS256', typ: 'JWT' };
        if (credentials.private_key_id) header.kid = credentials.private_key_id;
        const assertion = encoded(header) + '.' + encoded({
            iss: credentials.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600
        });
        const jwt = assertion + '.' + sign('RSA-SHA256', Buffer.from(assertion), credentials.private_key).toString('base64url');
        const response = await request(TOKEN_URL, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
            signal: AbortSignal.timeout(10000), redirect: 'error'
        });
        if (!response.ok) throw new Error('Google token request failed.');
        const data = await response.json();
        if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) throw new Error('Invalid token response.');
        token = data.access_token;
        expiresAt = Date.now() + Math.max(0, data.expires_in - 60) * 1000;
        return token;
    }
    async function load() {
        if (!env.SRC_EVENTS_SPREADSHEET_ID) throw new Error('Events sheet not configured.');
        const id = encodeURIComponent(env.SRC_EVENTS_SPREADSHEET_ID);
        const range = encodeURIComponent(env.SRC_EVENTS_RANGE || 'Events!A1:M');
        const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + range +
            '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER';
        const read = async () => request(url, {
            headers: { Authorization: 'Bearer ' + await accessToken() },
            signal: AbortSignal.timeout(10000), redirect: 'error'
        });
        let response = await read();
        if (response.status === 401) { token = undefined; response = await read(); }
        if (!response.ok) throw new Error('Google Sheets request failed.');
        const result = await response.json();
        const events = parseEvents(result.values);
        cache = events;
        cachedAt = Date.now();
        return events;
    }
    return async function getEvents() {
        if (cache && Date.now() - cachedAt < 30000) return cache;
        if (!pending) pending = load().finally(() => { pending = undefined; });
        return pending;
    };
}

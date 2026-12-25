import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { createEventsReader, parseEvents } from '../events.mjs';

const headers = ['Event ID', 'Event Name', 'Description', 'Date', 'Start Time', 'End Time', 'Time Zone', 'Event Type', 'Location', 'Registration Link', 'Feedback Link', 'Status', 'Published'];
const row = ['event-1', 'Kickoff webinar', 'Welcome', 46380, 0.5, 0.5625, 'America/Chicago', 'Webinar', 'Online', 'https://example.com/register', 'javascript:alert(1)', 'Upcoming', true];
test('normalizes dates, includes only published valid rows, strips unsafe links', () => {
    const events = parseEvents([headers, row, ['draft', ...row.slice(1, 12), false], [], ['invalid', ...row.slice(1, 6), 'BAD/TZ', ...row.slice(7)]]);
    assert.equal(events.length, 1);
    assert.equal(events[0].date, '2026-12-24');
    assert.equal(events[0].startTime, '12:00');
    assert.equal(events[0].endTime, '13:30');
    assert.equal(events[0].feedbackLink, null);
    assert.equal(events[0].registrationLink, 'https://example.com/register');
});
test('rejects bad headers and duplicate public IDs; accepts an empty tab', () => {
    assert.throws(() => parseEvents([['bad']]));
    assert.throws(() => parseEvents([headers, row, row]));
    assert.deepEqual(parseEvents([headers]), []);
});
test('signs a read-only JWT, queries Sheets, and coalesces and caches reads', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const config = {
        SRC_EVENTS_SPREADSHEET_ID: 'sheet-id',
        GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
            type: 'service_account', client_email: 'test@example.invalid',
            private_key: privateKey.export({ format: 'pem', type: 'pkcs8' })
        })
    };
    let tokens = 0, reads = 0;
    const read = createEventsReader(config, async (url, options) => {
        if (url === 'https://oauth2.googleapis.com/token') {
            tokens++;
            const [header, payload, signature] = options.body.get('assertion').split('.');
            assert.ok(verify('RSA-SHA256', Buffer.from(header + '.' + payload), publicKey, Buffer.from(signature, 'base64url')));
            const claims = JSON.parse(Buffer.from(payload, 'base64url'));
            assert.equal(claims.scope, 'https://www.googleapis.com/auth/spreadsheets.readonly');
            assert.equal(claims.aud, url);
            return Response.json({ access_token: 'test-token', expires_in: 3600 });
        }
        reads++;
        assert.equal(options.headers.Authorization, 'Bearer test-token');
        assert.ok(url.includes('sheet-id/values/Events!A1%3AM'));
        assert.ok(url.includes('valueRenderOption=UNFORMATTED_VALUE'));
        return Response.json({ values: [headers, row] });
    });
    const [a, b] = await Promise.all([read(), read()]);
    assert.deepEqual(a, b);
    assert.deepEqual(await read(), a);
    assert.equal(tokens, 1);
    assert.equal(reads, 1);
});
test('rejects missing configuration without issuing requests', async () => {
    const read = createEventsReader({}, () => { throw new Error('unexpected request'); });
    await assert.rejects(read(), /not configured/);
});

import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('Events page renders, filters, retries, and preserves navigation', async ({ page }) => {
    const directory = mkdtempSync(join(tmpdir(), 'src-events-ui-'));
    const finder = createServer();
    await new Promise(resolve => finder.listen(0, '127.0.0.1', resolve));
    const port = finder.address().port;
    await new Promise(resolve => finder.close(resolve));
    const origin = 'http://127.0.0.1:' + port;
    const env = { ...process.env, BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
        DATABASE_PATH: join(directory, 'test.sqlite'), SMTP_HOST: '127.0.0.1',
        MAIL_FROM: 'SRC <test@example.invalid>', PORT: String(port), HOST: '127.0.0.1' };
    const base = { date: '2027-01-09', startTime: '13:00', endTime: '14:00', timeZone: 'America/Chicago',
        location: 'Online', description: '<b>Plain text</b>', registrationLink: 'https://example.com/register', feedbackLink: null };
    const events = [
        { ...base, id: 'kickoff', name: 'Kickoff Webinar', type: 'Webinar', status: 'Upcoming' },
        { ...base, id: 'workshop', name: 'Past Workshop', type: 'Workshop', status: 'Completed', feedbackLink: 'https://example.com/feedback' },
        { ...base, id: 'cancelled', name: 'Cancelled Meeting', type: 'Meeting', status: 'Cancelled' }
    ];
    let mode = 'error', child;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
        execFileSync(process.execPath, ['server.mjs', '--migrate'], { env });
        child = spawn(process.execPath, ['server.mjs'], { env, stdio: 'ignore' });
        await expect.poll(async () => { try { return (await fetch(origin)).status; } catch { return 0; } }).toBe(200);
        await page.route('**/api/events', route => mode === 'error'
            ? route.fulfill({ status: 503, json: { error: 'Unavailable' } })
            : route.fulfill({ json: { events: mode === 'empty' ? [] : events } }));
        await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto(origin + '/#events', { waitUntil: 'domcontentloaded' });
        await expect(page.getByText('We could not load the event schedule.')).toBeVisible();
        mode = 'success';
        await page.getByRole('button', { name: 'Try Again' }).click();
        await expect(page.getByRole('heading', { name: 'Kickoff Webinar' })).toBeVisible();
        await expect(page.locator('#event-list article')).toHaveCount(3);
        await expect(page.locator('#event-list b')).toHaveCount(0);
        await expect(page.getByText('<b>Plain text</b>').first()).toBeVisible();
        await expect(page.getByRole('link', { name: 'Register', exact: true })).toHaveCount(1);
        await expect(page.getByRole('link', { name: 'Give Feedback' })).toHaveCount(1);
        await page.getByRole('button', { name: 'Workshop', exact: true }).click();
        await expect(page.locator('#event-list article')).toHaveCount(1);
        await expect(page.getByRole('heading', { name: 'Past Workshop' })).toBeVisible();
        await page.locator('#event-status').selectOption('Upcoming');
        await expect(page.getByText('No matching events')).toBeVisible();
        await page.getByRole('button', { name: 'All Events', exact: true }).click();
        await expect(page.locator('#event-list article')).toHaveCount(1);
        await page.locator('#event-status').selectOption('all');
        for (const width of [1440, 768, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await expect(page.locator('#event-list article')).toHaveCount(3);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
        }
        mode = 'empty';
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByText('New opportunities are on the way.')).toBeVisible();
        await page.locator('#events-feed').evaluate(el => el.scrollIntoView());
        await page.locator('#app-content button').filter({ hasText: /^Join Us$/ }).click();
        await expect(page.getByRole('heading', { name: 'Become Part of Something Bigger.' })).toBeVisible();
        expect(errors).toEqual([]);
    } finally {
        if (child) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
        rmSync(directory, { recursive: true, force: true });
    }
});

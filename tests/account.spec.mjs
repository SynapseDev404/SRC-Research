import { expect, test } from '@playwright/test';
import { SMTPServer } from 'smtp-server';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('verified account lifecycle and responsive pages', async ({ page, context }) => {
    const dir = mkdtempSync(join(tmpdir(), 'src-auth-'));
    const messages = [];
    const mail = new SMTPServer({
        disabledCommands: ['AUTH', 'STARTTLS'],
        onData(stream, session, done) {
            let data = '';
            stream.on('data', part => { data += part; });
            stream.on('end', () => {
                messages.push(data.replace(/=\r\n/g, '').replace(/=3D/g, '='));
                done();
            });
        }
    });
    const local = '127.0.0.1';
    await new Promise(resolve => mail.listen(0, local, resolve));
    const portFinder = createServer();
    await new Promise(resolve => portFinder.listen(0, local, resolve));
    const port = portFinder.address().port;
    await new Promise(resolve => portFinder.close(resolve));
    const origin = 'http://' + local + ':' + port;
    const env = { ...process.env, BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
        DATABASE_PATH: join(dir, 'db.sqlite'), SMTP_HOST: local, SMTP_PORT: String(mail.server.address().port),
        SMTP_SECURE: 'false', SMTP_USER: '', MAIL_FROM: 'SRC <test@src.test>', HOST: local, PORT: String(port) };
    const email = 'alex@example.test';
    const password = 'example passphrase 42!';
    let child;
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const go = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    const fill = (id, value) => page.locator('#' + id).fill(value);
    const submit = name => page.getByRole('button', { name, exact: true }).click();
    async function login(secret, remember = false) {
        await go('/login');
        await fill('email', email);
        await fill('password', secret);
        if (remember) await page.getByLabel('Remember me').check();
        const result = page.waitForResponse(r => r.url().endsWith('/sign-in/email'));
        await submit('Log in');
        const response = await result;
        if (response.status() === 429) {
            const seconds = Number(await response.headerValue('x-retry-after')) || 10;
            await new Promise(resolve => setTimeout(resolve, (seconds + 1) * 1000));
            await submit('Log in');
        }
    }
    async function linkFromMail(subject) {
        await expect.poll(() => messages.some(m => m.includes('Subject: ' + subject))).toBeTruthy();
        return messages.filter(m => m.includes('Subject: ' + subject)).at(-1).match(/http:\/\/[^\s]+/)[0];
    }
    async function checkView(name) {
        for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: width === 320 ? 740 : 960 });
            const heading = page.locator('main h1');
            await expect(heading).toBeVisible();
            const bounds = await page.locator('main :is(h1,input,button,a), header [data-auth-nav] :is(a,summary), #mobile-menu-btn').evaluateAll(els =>
                els.filter(el => el.getClientRects().length).every(el => {
                    const r = el.getBoundingClientRect();
                    return r.left >= 0 && r.right <= innerWidth + 1;
                }));
            expect(bounds, name + ' at ' + width).toBeTruthy();
            if (process.env.SCREENSHOT_DIR) {
                mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
                await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, name + '-' + width + '.png') });
            }
        }
    }
    try {
        execFileSync(process.execPath, ['server.mjs', '--migrate'], { env });
        child = spawn(process.execPath, ['server.mjs'], { env, stdio: 'inherit' });
        await expect.poll(async () => { try { return (await fetch(origin)).ok; } catch { return false; } }).toBeTruthy();
        await go('/');
        for (const key of ['home', 'about', 'explorer', 'scholar', 'leadership', 'competitions', 'mentorship', 'volunteering', 'events', 'join', 'contact']) {
            await page.evaluate(key => window.navigate(key), key);
            await expect(page.locator('main h1')).toBeVisible();
        }
        await go('/account');
        await expect(page).toHaveURL(origin + '/login');
        await checkView('login');
        await go('/signup');
        await checkView('signup');
        await fill('name', 'Alex Morgan');
        await fill('email', email);
        await fill('newPassword', password);
        await fill('confirm', password + 'x');
        await page.getByRole('button', { name: 'Show confirm password' }).click();
        await expect(page.locator('#confirm')).toHaveAttribute('type', 'text');
        await submit('Sign up');
        await expect(page.getByRole('status')).toContainText('must match');
        await fill('confirm', password);
        await submit('Sign up');
        await expect(page.getByRole('status')).toContainText('Check your email');
        await login(password);
        await expect(page.getByRole('status')).toContainText(/verif/i);
        await page.goto(await linkFromMail('Verify your SRC email'));
        await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
        await checkView('verified');
        await page.request.post(origin + '/api/auth/sign-up/email', { data: { name: 'Duplicate', email, password }, headers: { origin } });
        await expect.poll(() => messages.some(m => m.includes('account already exists'))).toBeTruthy();
        await login(password, true);
        await expect(page.locator('#account-email')).toHaveText(email);
        const cookie = (await context.cookies()).find(c => c.name.includes('session_token'));
        expect(cookie.httpOnly && cookie.expires > Date.now() / 1000).toBeTruthy();
        await checkView('account');
        await fill('name', 'Alex Rivera');
        await submit('Save profile');
        await expect(page.getByText('Profile saved.')).toBeVisible();
        await page.reload();
        await expect(page.locator('#name')).toHaveValue('Alex Rivera');
        const changed = password + ' change';
        await fill('password', password);
        await fill('newPassword', changed);
        await fill('confirm', changed);
        await submit('Change password');
        await expect(page.getByText('Password changed.')).toBeVisible();
        await page.getByLabel('Account menu').filter({visible:true}).click();
        await submit('Log out');
        await expect(page).toHaveURL(origin + '/login');
        await go('/account');
        await expect(page).toHaveURL(origin + '/login');
        await login(changed);
        await expect(page.locator('#account-email')).toBeVisible();
        expect((await context.cookies()).find(c => c.name.includes('session_token')).expires).toBe(-1);
        await go('/forgot');
        await checkView('forgot');
        await fill('email', email);
        await submit('Send reset link');
        await page.goto(await linkFromMail('Reset your SRC password'));
        await checkView('reset');
        const recovered = password + ' recovered';
        await fill('newPassword', recovered);
        await fill('confirm', recovered);
        await submit('Save new password');
        await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
        await go('/account');
        await expect(page).toHaveURL(origin + '/login');
        await login(changed);
        await expect(page.getByRole('status')).toContainText(/invalid/i);
        await login(recovered);
        await expect(page.locator('#name')).toHaveValue('Alex Rivera');
        const db = new DatabaseSync(env.DATABASE_PATH, { readOnly: true });
        expect(db.prepare('SELECT count(*) AS n FROM user').get().n).toBe(1);
        expect(db.prepare('SELECT password FROM account').get().password).not.toContain(recovered);
        db.close();
        expect(errors).toEqual([]);
    } finally {
        if (child && child.exitCode === null) {
            const stopped = new Promise(resolve => child.once('exit', resolve));
            child.kill();
            await stopped;
        }
        await new Promise(resolve => mail.close(resolve));
        rmSync(dir, { recursive: true, force: true });
    }
});

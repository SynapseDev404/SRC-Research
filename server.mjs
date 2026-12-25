import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { getMigrations } from 'better-auth/db/migration';
import nodemailer from 'nodemailer';
import { createEventsReader } from './events.mjs';

const env = process.env;
for (const key of ['BETTER_AUTH_URL', 'BETTER_AUTH_SECRET', 'SMTP_HOST', 'MAIL_FROM']) {
    if (!env[key]) throw new Error('Missing configuration: ' + key);
}
if (env.BETTER_AUTH_SECRET.length < 32) throw new Error('Use at least 32 random characters for BETTER_AUTH_SECRET.');
const origin = new URL(env.BETTER_AUTH_URL).origin;
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
if (!isLocal && !origin.startsWith('https://')) throw new Error('Set an HTTPS public origin.');
const path = env.DATABASE_PATH || './data/src.sqlite';
mkdirSync(dirname(path), { recursive: true });
const database = new DatabaseSync(path);
database.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
const smtp = nodemailer.createTransport({
    host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: Boolean(env.SMTP_USER) || !isLocal,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
});
function send(to, subject, text) {
    return smtp.sendMail({ from: env.MAIL_FROM, to, subject, text });
}
function validateName(user) {
    if (user.name === undefined) return;
    const name = user.name.trim();
    if (!name || name.length > 120) {
        throw new APIError('BAD_REQUEST', { message: 'Enter a full name of up to 120 characters.' });
    }
    return { data: { ...user, name } };
}
const auth = betterAuth({
    database, baseURL: origin, secret: env.BETTER_AUTH_SECRET,
    advanced: { ipAddress: { ipAddressHeaders: ['x-src-client-ip'] } },
    databaseHooks: { user: { create: { before: validateName }, update: { before: validateName } } },
    rateLimit: { enabled: true, storage: 'database' },
    emailAndPassword: {
        enabled: true, requireEmailVerification: true, minPasswordLength: 12,
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: ({ user, url }) => send(user.email, 'Reset your SRC password', 'Choose a new password:\n' + url),
        onExistingUserSignUp: ({ user }) => send(user.email, 'Your SRC account already exists', 'Sign in to your existing account at ' + origin + '/login. You can request a password reset there.')
    },
    emailVerification: {
        sendOnSignUp: true, sendOnSignIn: true,
        sendVerificationEmail: ({ user, url }) => send(user.email, 'Verify your SRC email', 'Confirm your email address:\n' + url)
    }
});
if (process.argv.includes('--migrate')) {
    const migration = await getMigrations(auth.options);
    await migration.runMigrations();
    database.close();
} else {
    const api = toNodeHandler(auth);
    const getEvents = createEventsReader();
    const pages = new Set(['/', '/index.html', '/signup', '/login', '/forgot', '/reset', '/verified', '/account']);
    const assets = new Map([
        ['/auth.js', ['auth.js', 'application/javascript']],
        ['/site.css', ['dist/site.css', 'text/css']],
        ['/favicon.png', ['favicon.png', 'image/png']]
    ]);
    const html = readFileSync(new URL('./index.html', import.meta.url));
    createServer(async (req, res) => {
        try {
            const url = new URL(req.url, origin);
            res.setHeader('Referrer-Policy', 'no-referrer');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'no-store');
            if (url.pathname.startsWith('/api/auth/')) {
                req.headers['x-src-client-ip'] = req.socket.remoteAddress;
                return await api(req, res);
            }
            if (url.pathname === '/api/events') {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                if (req.method !== 'GET') {
                    res.setHeader('Allow', 'GET');
                    return res.writeHead(405).end(JSON.stringify({ error: 'Method not allowed.' }));
                }
                try {
                    const events = await getEvents();
                    return res.writeHead(200).end(JSON.stringify({ events }));
                } catch {
                    console.error('SRC events feed unavailable.');
                    return res.writeHead(503).end(JSON.stringify({ error: 'Events temporarily unavailable.' }));
                }
            }
            if (req.method === 'GET' && pages.has(url.pathname)) {
                if (url.pathname === '/account' && !await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })) {
                    res.writeHead(302, { Location: '/login' }).end();
                    return;
                }
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
                return;
            }
            const asset = assets.get(url.pathname);
            if (req.method === 'GET' && asset) {
                const bytes = readFileSync(new URL(asset[0], import.meta.url));
                res.writeHead(200, { 'Content-Type': asset[1] }).end(bytes);
                return;
            }
            res.writeHead(404).end();
        } catch {
            console.error('SRC request failed.');
            if (!res.headersSent) res.writeHead(500);
            res.end();
        }
    }).listen(Number(env.PORT || 3000), env.HOST || '127.0.0.1');
}

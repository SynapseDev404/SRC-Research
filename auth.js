// Account views share the public site's page shell, typefaces and surface treatments.
const accountViews = new Set(['signup', 'login', 'forgot', 'reset', 'verified', 'account']);
const accountPath = location.pathname.slice(1);
const query = new URLSearchParams(location.search);
const resetToken = query.get('token');

const primary = 'inline-flex justify-center px-5 py-2.5 rounded-full text-sm font-semibold text-white quantum-cta-gradient shadow-lg shadow-cyan-500/25 hover:shadow-cyan-400/40 hover:-translate-y-0.5 transition-all';
const link = 'text-sm font-semibold text-cyan-300 hover:text-white transition-colors';
const input = 'block w-full mt-2 px-4 py-3 rounded-xl bg-sri-obsidian/80 border border-cyan-500/30 text-white focus:border-cyan-300';
function field(key, label, type, autofill) {
    const password = type === 'password';
    const limit = password && autofill === 'new-password' ? 'minlength="12" maxlength="128"' : '';
    return `<div><label for="${key}" class="text-sm font-medium text-slate-200">${label}</label>
        <div class="relative"><input class="${input} ${password ? 'pr-20' : ''}" name="${key}" id="${key}" type="${type}"
        autocomplete="${autofill}" ${limit} ${key === 'name' ? 'maxlength="120" pattern=".*\\S.*"' : ''} required>
        ${password ? `<button type="button" data-toggle="${key}" aria-label="Show ${label.toLowerCase()}" aria-pressed="false" class="absolute inset-y-0 right-4 ${link}">Show</button>` : ''}</div></div>`;
}
const fullName = () => field('name', 'Full name', 'text', 'name');
const email = () => field('email', 'Email address', 'email', 'email');
const password = () => field('password', 'Password', 'password', 'current-password');
const newPassword = () => field('newPassword', 'New password (12–128 characters)', 'password', 'new-password')
    + field('confirm', 'Confirm password', 'password', 'new-password');
const anchor = (path, label) => `<a class="${link}" href="/${path}">${label}</a>`;
function form(action, fields, button) {
    return `<form method="post" data-action="${action}" class="space-y-5">${fields}
        <button type="submit" class="${primary}">${button}</button>
        <p role="status" aria-live="polite" class="text-sm text-cyan-200"></p></form>`;
}
function view(title, body) {
    document.title = title + ' | Student Research Collective';
    document.querySelector('#app-content').innerHTML = `<section class="cosmic-dark-surface px-4 py-12 sm:py-20">
        <div class="relative mx-auto max-w-lg rounded-3xl border border-cyan-500/20 bg-sri-navy p-6 sm:p-10 space-y-7 shadow-xl">
        <h1 class="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-white">${title}</h1>${body}</div></section>`;
}
async function api(path, body) {
    const response = await fetch('/api/auth/' + path, body === undefined ? { cache: 'no-store' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.message || 'Please try again in a moment.');
    return data;
}
function renderAccountPage(user) {
    const signIn = anchor('login', 'Log in');
    switch (accountPath) {
        case 'login':
            view('Log in', form('login', email() + password() + `<div class="flex flex-wrap justify-between gap-3 text-sm">
                <label><input name="remember" type="checkbox"> Remember me</label>${anchor('forgot', 'Forgot password?')}</div>`, 'Log in')
                + anchor('signup', 'Create an account'));
            break;
        case 'signup':
            view('Create an account', form('signup', fullName() + email() + newPassword(), 'Sign up') + signIn);
            break;
        case 'forgot':
            view('Forgot password?', '<p class="text-slate-300">Enter the email address you use for SRC.</p>'
                + form('forgot', email(), 'Send reset link') + signIn);
            break;
        case 'reset':
            view('Reset password', resetToken ? form('reset', newPassword(), 'Save new password')
                : '<p>This recovery link is invalid or has expired.</p>' + anchor('forgot', 'Request another link'));
            break;
        case 'verified':
            view(query.has('error') ? 'Verification link expired' : 'Email verified',
                '<p class="text-slate-300">' + (query.has('error') ? 'Log in to request a fresh verification email.' : 'You can now log in to your SRC account.') + '</p>' + signIn);
            break;
        case 'account':
            if (!user) { location.replace('/login'); return; }
            view('Your account', '<p id="account-email" class="text-slate-300 break-all"></p>'
                + form('profile', fullName(), 'Save profile')
                + '<h2 class="font-display font-bold text-2xl text-white">Change password</h2>'
                + form('change', password() + newPassword(), 'Change password'));
            document.querySelector('#account-email').textContent = user.email;
            document.querySelector('#name').value = user.name;
    }
}
function renderNav(user) {
    for (const slot of document.querySelectorAll('[data-auth-nav]')) {
        if (!user) {
            slot.innerHTML = `<a class="${link} whitespace-nowrap" href="/login">Log in</a><a class="${primary} whitespace-nowrap" href="/signup">Sign up</a>`;
            continue;
        }
        slot.innerHTML = `<details class="relative"><summary aria-label="Account menu" class="list-none rounded-full p-2.5 border border-cyan-400/35 text-cyan-300 hover:bg-white/10">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg></summary>
            <div class="absolute z-50 right-0 mt-2 w-60 p-4 bg-sri-navy rounded-xl border border-cyan-400/25 shadow-xl space-y-3">
            <strong class="block break-words"></strong><span class="block text-sm text-slate-300 break-all"></span>
            ${anchor('account', 'Your account')}<button type="button" data-logout class="block ${link}">Log out</button><p role="status"></p></div></details>`;
        slot.querySelector('strong').textContent = user.name;
        slot.querySelector('span').textContent = user.email;
    }
}
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') for (const details of document.querySelectorAll('[data-auth-nav] details[open]')) {
        details.open = false;
        details.querySelector('summary').focus();
    }
});
document.addEventListener('click', async event => {
    const button = event.target.closest('button');
    const toggle = button?.dataset.toggle;
    if (toggle) {
        const field = document.getElementById(toggle);
        const show = field.type === 'password';
        field.type = show ? 'text' : 'password';
        button.textContent = show ? 'Hide' : 'Show';
        button.setAttribute('aria-pressed', String(show));
        button.setAttribute('aria-label', button.textContent + ' ' + field.labels[0].textContent.toLowerCase());
    }
    if (button?.hasAttribute('data-logout')) {
        button.disabled = true;
        try { await api('sign-out', {}); location.replace('/login'); }
        catch (error) { button.nextElementSibling.textContent = error.message; button.disabled = false; }
    }
});
document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.dataset.action) return;
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const status = form.querySelector('[role=status]');
    if (values.confirm !== undefined && values.confirm !== values.newPassword) {
        status.textContent = 'The passwords must match.';
        form.elements.confirm.focus();
        return;
    }
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    status.textContent = 'Please wait…';
    try {
        switch (form.dataset.action) {
            case 'signup':
                await api('sign-up/email', { name: values.name.trim(), email: values.email.trim(), password: values.newPassword, callbackURL: '/verified' });
                form.reset();
                status.textContent = 'Check your email for instructions to verify or access your account.';
                break;
            case 'login':
                await api('sign-in/email', { email: values.email.trim(), password: values.password, rememberMe: !!values.remember, callbackURL: '/verified' });
                location.replace('/account');
                break;
            case 'forgot':
                await api('request-password-reset', { email: values.email.trim(), redirectTo: '/reset' });
                status.textContent = 'If an account uses this email, a recovery link is on its way.';
                break;
            case 'reset':
                await api('reset-password', { token: resetToken, newPassword: values.newPassword });
                history.replaceState(null, '', '/reset');
                view('Password updated', anchor('login', 'Log in'));
                break;
            case 'profile':
                await api('update-user', { name: values.name.trim() });
                renderNav((await api('get-session')).user);
                status.textContent = 'Profile saved.';
                break;
            case 'change':
                await api('change-password', { currentPassword: values.password, newPassword: values.newPassword, revokeOtherSessions: true });
                form.reset();
                status.textContent = 'Password changed.';
        }
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
});
async function initAccount() {
    if (accountPath === 'account') view('Your account', '<p role="status">Loading profile…</p>');
    if (accountViews.has(accountPath) && accountPath !== 'account') renderAccountPage();
    try {
        const session = await api('get-session');
        renderNav(session?.user);
        if (accountPath === 'account') renderAccountPage(session?.user);
    } catch {
        renderNav(null);
        if (accountPath === 'account') view('Account unavailable', '<p>Reload the page to try again.</p>');
    }
}
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

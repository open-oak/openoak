import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { createOutlineTestDatabase } from '../helpers/database.mjs';
import { openNoteOptions } from '../helpers/note-options.mjs';
const db = await createOutlineTestDatabase(), port = Number(process.env.OUTLINE_TEST_PORT ?? 3427), origin = 'http://localhost:' + port;
let browser, page, logs = '';
const server = spawn(process.execPath, [createRequire(import.meta.url).resolve('next/dist/bin/next'), 'start', '-p', String(port)], { cwd: fileURLToPath(new URL('../../', import.meta.url)), env: { ...process.env, DATABASE_URL: db.url, OUTLINE_DATABASE_URL: db.url, OUTLINE_DIRECT_URL: db.url, DATABASE_SCHEMA: db.schema, OUTLINE_DATABASE_SCHEMA: db.schema, ACCOUNT_DATABASE_URL: '', ACCOUNT_DATABASE_SCHEMA: '', NEXT_PUBLIC_ACCOUNT_URL: '', AUTH_COOKIE_DOMAIN: '', BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: 'outline-test-secret-at-least-32-characters', NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', d => logs += d);
server.stderr.on('data', d => logs += d);
try {
    for (let i = 0; i < 100; i++) {
        try {
            if ((await fetch(origin + '/login')).ok)
                break;
        }
        catch { }
        if (i === 99)
            throw Error(logs);
        await new Promise(r => setTimeout(r, 100));
    }
    browser = await chromium.launch({ headless: true });
    for (const device of ['desktop', 'mobile']) {
        const context = await browser.newContext(device === 'mobile' ? devices['Pixel 7'] : { viewport: { width: 1440, height: 1000 } });
        const email = randomUUID() + '@example.test';
        const signup = await context.request.post(origin + '/api/auth/sign-up/email', { data: { email, password: 'test-password-only', name: 'Folder verification' }, headers: { origin } });
        assert.equal(signup.status(), 200);
        const { user } = await signup.json();
        page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on('dialog', dialog => dialog.accept());
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin);
        const mobile = device === 'mobile';
        const nav = async () => {
            if (mobile) await page.getByRole('button', { name: 'Open OpenOutline navigation', exact: true }).tap();
        };
        const region = name => page.getByRole('region', { name, exact: true });
        const folders = region('Folders');
        const research = folders.getByRole('region', { name: 'Notes in Research', exact: true });
        const unsorted = folders.getByRole('region', { name: 'Notes in Unsorted notes', exact: true });
        await nav();
        await folders.getByRole('button', { name: 'New folder', exact: true }).click();
        await page.getByRole('textbox', { name: 'New folder name', exact: true }).fill('Research');
        await page.getByRole('button', { name: 'Create folder', exact: true }).click();
        await research.waitFor();
        await page.getByRole('button', { name: 'New note', exact: true }).filter({ visible: true }).click();
        const title = page.getByRole('textbox', { name: 'Note title', exact: true });
        await title.fill('Folder workflow ' + device);
        assert.equal(await page.getByRole('textbox', { name: 'Note title', exact: true, includeHidden: true }).count(), 1);
        const body = page.locator('[contenteditable="true"]');
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
        await page.getByRole('button', { name: 'Bold', exact: true }).filter({ visible: true }).click();
        await page.keyboard.insertText('Original text');
        const selectNoteOption = async (name, submenu) => {
            const menu = await openNoteOptions(page, { mobile, submenu });
            const item = menu.getByRole(mobile ? 'button' : 'menuitem', { name, exact: true });
            if (mobile) await item.tap();
            else await item.click();
        };
        await selectNoteOption('Copy as Markdown');
        await page.getByText('Note copied.', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `Folder workflow ${device}\n\n**Original text**`);
        await body.fill('Original text and https://openoak.org link');
        await title.click();
        const waitForSaved = async (expected, text = 'Original text') => { for (let i = 0; i < 100; i++) {
            const r = (await db.pool.query('SELECT * FROM "Note" WHERE "ownerId"=$1 AND title=$2', [user.id, expected])).rows[0];
            if (r?.body?.includes(text))
                return r;
            await new Promise(r => setTimeout(r, 100));
        } console.log((await db.pool.query('SELECT title,body,"folderId" FROM "Note" WHERE "ownerId"=$1', [user.id])).rows); throw Error('Note text did not persist'); };
        const note = await waitForSaved('Folder workflow ' + device);
        assert.ok(note.folderId);
        await nav();
        const researchButton = folders.getByRole('button', { name: 'Research', exact: true });
        const unsortedButton = folders.getByRole('button', { name: 'Unsorted notes', exact: true });
        const researchNote = research.getByRole('button', { name: /^Folder workflow / });
        await researchNote.waitFor();
        assert.equal(await researchButton.getAttribute('aria-current'), 'true');
        assert.equal(await researchButton.getAttribute('aria-expanded'), 'true');
        assert.equal(await researchButton.getAttribute('aria-controls'), await research.getAttribute('id'));
        const parentBox = await researchButton.boundingBox();
        const noteBox = await researchNote.boundingBox();
        assert.ok(parentBox && noteBox && noteBox.x > parentBox.x && noteBox.y >= parentBox.y + parentBox.height,
            'The note must appear indented below its folder');

        // Use the DOM locator to wait for the region's height to collapse. The
        // role locator stops matching as soon as the region becomes inert.
        const researchContents = folders.locator('[role="region"][aria-label="Notes in Research"]');
        if (mobile) await researchButton.tap();
        else await researchButton.press('Enter');
        assert.equal(await researchButton.getAttribute('aria-expanded'), 'false');
        assert.equal(await researchButton.getAttribute('aria-current'), 'true');
        await researchContents.waitFor({ state: 'hidden' });
        assert.equal(await researchContents.getAttribute('aria-hidden'), 'true');
        assert.equal(await researchContents.evaluate(element => element.inert), true);
        if (mobile) await researchButton.tap();
        else await researchButton.click();
        await research.waitFor();
        await researchNote.waitFor();
        assert.equal(await researchButton.getAttribute('aria-expanded'), 'true');

        const folderOptions = folders.getByRole('button', { name: 'Research options', exact: true });
        if (mobile) {
            await folderOptions.waitFor();
            await unsortedButton.tap();
        } else {
            await page.mouse.move(0, 0);
            await page.evaluate(() => document.activeElement?.blur());
            await folderOptions.waitFor({ state: 'hidden' });
            await researchButton.hover();
            await folderOptions.waitFor();
            await page.mouse.move(0, 0);
            await researchButton.focus();
            await folderOptions.waitFor();
            await unsortedButton.press('Enter');
        }
        await unsorted.getByRole('button', { name: /^Welcome to Notes/ }).waitFor();
        assert.equal(await unsortedButton.getAttribute('aria-current'), 'true');
        assert.equal(await unsortedButton.getAttribute('aria-expanded'), 'true');
        assert.equal(await unsortedButton.getAttribute('aria-controls'), await unsorted.getAttribute('id'));
        assert.equal(await researchButton.getAttribute('aria-current'), null);
        assert.equal(await researchButton.getAttribute('aria-expanded'), 'false');
        await researchContents.waitFor({ state: 'hidden' });
        if (mobile) await researchButton.tap();
        else await researchButton.press('Enter');
        assert.equal(await researchButton.getAttribute('aria-expanded'), 'true');
        assert.equal(await unsortedButton.getAttribute('aria-expanded'), 'false');
        await researchNote.click();
        // Hold only the move response while typing to reproduce the stale snapshot bug.
        let release, seen, finished;
        const held = new Promise(r => release = r), started = new Promise(r => seen = r), completed = new Promise(r => finished = r);
        const intercept = async (route) => { const request = route.request(); if (request.method() === 'POST' && request.postData()?.includes('"noteId"') && request.postData()?.includes('"folderId"')) {
            const response = await route.fetch();
            seen();
            await held;
            await route.fulfill({ response });
            finished();
        }
        else
            await route.continue(); };
        await page.route(origin + '/**', intercept);
        const movedView = page.waitForResponse(response => {
            if (response.request().method() !== 'POST') return false;
            try {
                const input = JSON.parse(response.request().postData() || 'null')?.[0];
                return input && Object.hasOwn(input, 'cursor') && input.folderId === null;
            } catch { return false; }
        });
        assert.equal(await page.getByRole('combobox', { name: 'Move note to folder', exact: true }).count(), 0);
        await selectNoteOption('Unsorted notes', 'Move to');
        await Promise.race([started, new Promise((_, reject) => setTimeout(() => reject(Error('Move was not intercepted')), 10000))]);
        await title.fill('Typed during move ' + device);
        await body.fill('Original text plus a newer draft during move');
        release();
        await Promise.race([completed, new Promise((_, reject) => setTimeout(() => reject(Error('Move response did not complete')), 15000))]);
        await movedView;
        // Keep the interceptor installed through the test; the released promise
        // lets later moves pass immediately, avoiding removal during queued saves.
        assert.equal(await title.inputValue(), 'Typed during move ' + device);
        assert.match(await body.innerText(), /newer draft during move/);
        await title.click();
        await waitForSaved('Typed during move ' + device, 'newer draft during move');
        let row = (await db.pool.query('SELECT * FROM "Note" WHERE id=$1', [note.id])).rows[0];
        assert.equal(row.folderId, null);
        assert.match(row.body, /newer draft during move/);
        await nav();
        await unsorted.getByRole('button').filter({ hasText: 'Typed during move ' + device }).waitFor();
        await researchContents.waitFor({ state: 'hidden' });
        await unsorted.getByRole('button').filter({ hasText: 'Typed during move ' + device }).click();
        // Move back through the note options menu, then find the same note after refresh.
        await selectNoteOption('Research', 'Move to');
        for (let i = 0; i < 100; i++) {
            row = (await db.pool.query('SELECT * FROM "Note" WHERE id=$1', [note.id])).rows[0];
            if (row.folderId === note.folderId)
                break;
            await new Promise(r => setTimeout(r, 100));
        }
        assert.equal(row.folderId, note.folderId);
        await page.goto(origin + '/?note=' + note.id);
        await nav();
        await research.getByRole('button').filter({ hasText: 'Typed during move ' + device }).waitFor();
        assert.equal(await researchButton.getAttribute('aria-current'), 'true');
        assert.equal(await researchButton.getAttribute('aria-expanded'), 'true');
        const search = page.getByRole('searchbox', { name: 'Search notes', exact: true }).filter({ visible: true });
        // Hold the first uncached request until the delayed loading status appears.
        let pageRequests = 0;
        const pendingPage = Promise.withResolvers();
        const delayedPage = async route => {
            const request = route.request();
            let input;
            try { input = JSON.parse(request.postData() || 'null')?.[0]; } catch { }
            if (request.method() === 'POST' && input && Object.hasOwn(input, 'cursor')) {
                pageRequests++;
                await pendingPage.promise;
            }
            await route.fallback();
        };
        await page.route(origin + '/**', delayedPage);
        const allNotes = folders.getByRole('button', { name: 'All notes', exact: true });
        assert.equal(await allNotes.getAttribute('aria-expanded'), null);
        assert.equal(await allNotes.getAttribute('aria-controls'), null);
        const allNotesSection = region('All notes');
        const loadingStatus = allNotesSection.getByText('Loading notes…', { exact: true });
        const welcomeNote = allNotesSection.getByRole('button', { name: /^Welcome to Notes/ });
        try {
            await allNotes.click();
            assert.equal(await loadingStatus.isVisible(), false, 'No immediate loading flash');
            await loadingStatus.waitFor();
        } finally {
            pendingPage.resolve();
        }
        await allNotesSection.getByRole('heading', { name: 'All notes', exact: true }).waitFor();
        await welcomeNote.waitFor();
        await researchContents.waitFor({ state: 'hidden' });
        await researchButton.click();
        await research.getByRole('button').filter({ hasText: 'Typed during move ' + device }).waitFor();
        await allNotes.click();
        await welcomeNote.waitFor();
        await researchButton.click();
        await research.getByRole('button').filter({ hasText: 'Typed during move ' + device }).waitFor();
        assert.equal(pageRequests, 1, 'Cached folder and All notes views must not request their summaries again');
        assert.equal(await loadingStatus.isVisible(), false);
        await page.unroute(origin + '/**', delayedPage);
        const connector = research.locator('.notes-folder-connector').first();
        for (const theme of ['light', 'dark']) {
            await page.evaluate(theme => {
                document.documentElement.classList.toggle('dark', theme === 'dark');
                document.documentElement.classList.toggle('light', theme === 'light');
            }, theme);
            const ratio = await connector.evaluate(element => {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const ctx = canvas.getContext('2d');
                function luminance(color) {
                    ctx.clearRect(0, 0, 1, 1);
                    ctx.fillStyle = color;
                    ctx.fillRect(0, 0, 1, 1);
                    const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3)
                        .map(value => value / 255)
                        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
                    return r * 0.2126 + g * 0.7152 + b * 0.0722;
                }
                const style = getComputedStyle(element);
                const line = luminance(style.color);
                const panel = luminance(style.getPropertyValue('--card'));
                return (Math.max(line, panel) + 0.05) / (Math.min(line, panel) + 0.05);
            });
            assert.ok(ratio >= 3, `${device} ${theme}: folder connector contrast ${ratio} must reach 3:1`);
        }
        await search.fill('Welcome');
        await region('Search results').getByRole('button', { name: /^Welcome to Notes/ }).waitFor();
        await folders.waitFor({ state: 'hidden' });
        await search.fill('');
        await research.getByRole('button').filter({ hasText: 'Typed during move ' + device }).waitFor();
        await page.screenshot({ path: '/tmp/openoak-note-tree-' + device + '.png', fullPage: true });
        await research.getByRole('button').filter({ hasText: 'Typed during move ' + device }).click();
        assert.match(await page.locator('[contenteditable="true"]').innerText(), /newer draft during move/);
        await page.getByRole('dialog', { name: 'OpenOutline navigation' }).waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.screenshot({ path: '/tmp/openoak-note-folders-' + device + '.png', fullPage: true });
        await nav();
        await page.getByRole('button', { name: 'New note', exact: true }).filter({ visible: true }).click();
        await title.fill('Reorder test ' + device);
        await body.click();
        await waitForSaved('Reorder test ' + device, '');
        await nav();
        const rows = research.locator('[data-drop-note]');
        const first = rows.first();
        const second = rows.nth(1);
        await second.waitFor();
        const firstId = await first.getAttribute('data-drop-note');
        const secondId = await second.getAttribute('data-drop-note');
        const firstNote = first.locator('[data-note-select]');
        const secondNote = second.locator('[data-note-select]');
        if (!mobile) {
            const moveButton = first.getByRole('button', { name: /^Move up:/ });
            await page.mouse.move(0, 0);
            await page.evaluate(() => document.activeElement?.blur());
            await moveButton.waitFor({ state: 'hidden' });
            await firstNote.hover();
            await moveButton.waitFor();
            await page.mouse.move(0, 0);
            await moveButton.waitFor({ state: 'hidden' });
            await firstNote.focus();
            await moveButton.waitFor();
            await page.keyboard.press('Tab');
            assert.equal(await moveButton.evaluate(button => button === document.activeElement), true);
            await firstNote.press('Alt+ArrowDown');
            await page.getByText('Moved to position 2 of 2', { exact: true }).waitFor();
        } else {
            await firstNote.scrollIntoViewIfNeeded();
            await secondNote.scrollIntoViewIfNeeded();
            const from = await firstNote.boundingBox(), to = await secondNote.boundingBox();
            const point = (rect) => ({ x: Math.round(rect.x + 20), y: Math.round(rect.y + rect.height / 2) });
            const cdp = await context.newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(from)] });
            await research.locator('[data-dragging]').waitFor();
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(to)] });
            await second.locator('xpath=self::*[@data-drop-edge="after"]').waitFor();
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await cdp.detach();
        }
        await page.waitForFunction(({ firstId, secondId }) => {
            const ids = [...document.querySelectorAll('[data-drop-note]')]
                .filter(row => row.checkVisibility()).map(row => row.dataset.dropNote);
            return ids.indexOf(secondId) >= 0 && ids.indexOf(firstId) > ids.indexOf(secondId);
        }, { firstId, secondId });
        assert.deepEqual(errors, []);
        console.log(device + ': clipboard Markdown, nested folders and options, expand/collapse, connector contrast, create/move, in-flight text, deep-link refresh, global search and note reordering PASS');
        await context.close();
    }
}
catch (e) {
    if (page && !page.isClosed()) {
        console.error(await page.locator('body').innerText());
        await page.screenshot({ path: '/tmp/openoak-note-folders-failure.png' });
    }
    console.error(logs.slice(-3000));
    throw e;
}
finally {
    await browser?.close();
    server.kill('SIGTERM');
    await new Promise(r => server.exitCode !== null ? r() : server.once('exit', r));
    await db.close();
}

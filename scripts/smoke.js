'use strict';

// End-to-end smoke test: loads the unpacked extension in Chromium, serves
// the demo page (index.html) and a page that is already dark, and drives the
// content script, the popup, the options page and the shortcut handler.
// Usage: npm run smoke   (SMOKE_SCREENSHOTS=<dir> saves screenshots, HEADED=1 shows the browser)
//
// The shipped extension is loaded as it is: its content script already runs
// on http pages. Two host names (light.test and dark.test) are mapped to the
// local server so the per-site memory of dark sites can be tested.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const extDir = path.join(root, 'extension');
const shotDir = process.env.SMOKE_SCREENSHOTS || '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file;
    if (url.pathname === '/' || url.pathname === '/index.html') file = path.join(root, 'index.html');
    else if (url.pathname === '/dark') file = path.join(root, 'test', 'fixtures', 'dark.html');
    else if (/^\/(assets|extension)\/[\w./-]+$/.test(url.pathname) && !url.pathname.includes('..')) file = path.join(root, url.pathname);
    if (!file || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** Playwright's own Chromium if installed, else any Playwright-managed build on this machine. */
function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    if (fs.existsSync(chromium.executablePath())) return undefined;
  } catch (e) {
    /* fall through */
  }
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')
      : path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright'));
  if (!fs.existsSync(cache)) return undefined;
  const builds = fs
    .readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const build of builds) {
    const hit = [
      path.join(cache, build, 'chrome-win64', 'chrome.exe'),
      path.join(cache, build, 'chrome-win', 'chrome.exe'),
      path.join(cache, build, 'chrome-linux', 'chrome'),
      path.join(cache, build, 'chrome-linux64', 'chrome'),
      path.join(cache, build, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
    ].find((p) => fs.existsSync(p));
    if (hit) return hit;
  }
  return undefined;
}

const t0 = Date.now();
function step(msg) {
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${msg}`);
}

async function shot(page, name, fullPage = true) {
  if (!shotDir) return;
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, `${name}.png`), fullPage });
}

/** Average color of a small square of the rendered page, read from a real screenshot. */
async function pixel(page, x, y) {
  const png = await page.screenshot({ clip: { x, y, width: 4, height: 4 } });
  const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 3) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  return sum.map((v) => Math.round(v / (data.length / 3)));
}

const isDarkOn = (page) => page.evaluate(() => document.documentElement.hasAttribute('data-dark-mode-lite'));
const waitOn = (page) => page.waitForFunction(() => document.documentElement.hasAttribute('data-dark-mode-lite'), null, { timeout: 10000 });
const waitOff = (page) => page.waitForFunction(() => !document.documentElement.hasAttribute('data-dark-mode-lite'), null, { timeout: 10000 });
// The page changes before the popup hears back from it, so wait for the popup's text.
const waitReason = (popup, text) => popup.waitForFunction((t) => document.getElementById('reason').textContent === t, text, { timeout: 10000 });

async function main() {
  const server = await startServer();
  const port = server.address().port;
  const light = `http://light.test:${port}/`;
  const dark = `http://dark.test:${port}/dark`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dml-profile-'));
  const executablePath = findChromium();

  const context = await chromium.launchPersistentContext(profile, {
    headless: !process.env.HEADED,
    executablePath,
    colorScheme: 'light',
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--host-resolver-rules=MAP *.test 127.0.0.1'
    ]
  });

  try {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    step(`browser: Chromium ${context.browser() ? context.browser().version() : ''} (${executablePath || 'playwright default'})`);
    step(`extension id: ${extensionId}`);
    const storage = () => worker.evaluate(() => chrome.storage.local.get(null));

    // Suggested shortcuts that clash with browser shortcuts are silently dropped.
    const commands = await worker.evaluate(() => chrome.commands.getAll());
    const toggleCmd = commands.find((c) => c.name === 'toggle-site');
    assert.equal(toggleCmd.shortcut, 'Alt+Shift+D', 'site shortcut is bound');
    assert.ok(commands.some((c) => c.name === 'toggle-everywhere'));
    step(`shortcuts: ${commands.map((c) => `${c.name}=${c.shortcut || '(none)'}`).join(', ')}`);

    // ---- light demo page goes dark --------------------------------------
    const page = await context.newPage();
    page.on('pageerror', (err) => console.error('page error:', err.message));
    await page.goto(light);
    await waitOn(page);
    const rootFilter = await page.evaluate(() => getComputedStyle(document.documentElement).filter);
    assert.match(rootFilter, /^invert\(1\) hue-rotate\(180deg\)$/);
    assert.equal(await page.$eval('#sample-photo', (el) => getComputedStyle(el).filter), 'invert(1) hue-rotate(180deg)');
    await page.waitForSelector('#sample-banner[data-dark-mode-lite-bg]');
    assert.equal(await page.$eval('#sample-banner', (el) => getComputedStyle(el).filter), 'invert(1) hue-rotate(180deg)');
    assert.equal(await page.$eval('.brand img', (el) => getComputedStyle(el).filter), 'invert(1) hue-rotate(180deg)', 'PNG logo restored');

    // What is actually painted: the page background is dark, the photo's sky is still blue.
    const bg = await pixel(page, 4, 760);
    const box = await page.$eval('#sample-photo', (el) => {
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const sky = await pixel(page, Math.round(box.x + box.width * 0.2), Math.round(box.y + 6));
    step(`painted: background rgb(${bg}), photo sky rgb(${sky})`);
    assert.ok(bg.every((v) => v < 40), 'page background is painted dark');
    assert.ok(sky[2] > sky[0] + 60, 'photo keeps its blue sky');
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, 'demo-dark', false);

    // The page switches to its own dark theme: the extension steps aside.
    await page.click('[data-theme-choice="dark"]');
    await waitOff(page);
    await page.click('[data-theme-choice="light"]');
    await waitOn(page);
    step('demo page theme switch: extension stepped aside and came back');

    // ---- a site that is already dark is left alone and remembered --------
    const darkPage = await context.newPage();
    await darkPage.goto(dark);
    await darkPage.waitForLoadState('load');
    await darkPage.waitForTimeout(600);
    assert.equal(await isDarkOn(darkPage), false, 'dark site untouched');
    assert.equal(await darkPage.evaluate(() => getComputedStyle(document.documentElement).filter), 'none');
    assert.deepEqual((await storage()).darkHosts, { 'dark.test': true });
    step('already-dark site left alone and remembered');

    // Without the "tabs" permission tab URLs are hidden: ask each tab's content script for its host.
    const tabIdFor = (host) =>
      worker.evaluate(async (h) => {
        for (const tab of await chrome.tabs.query({})) {
          const state = await chrome.tabs.sendMessage(tab.id, { type: 'dml:state' }).catch(() => null);
          if (state && state.host === h) return tab.id;
        }
        return null;
      }, host);
    const lightTab = await tabIdFor('light.test');
    const darkTab = await tabIdFor('dark.test');
    assert.ok(Number.isInteger(lightTab) && Number.isInteger(darkTab), 'tab ids');

    // ---- popup -------------------------------------------------------------
    const popup = await context.newPage();
    popup.on('pageerror', (err) => console.error('popup error:', err.message));
    await popup.setViewportSize({ width: 364, height: 520 });
    await popup.goto(`chrome-extension://${extensionId}/popup/popup.html?tabId=${lightTab}`);
    await popup.waitForSelector('body[data-ready="true"]');
    assert.equal(await popup.textContent('#host'), 'light.test');
    assert.equal(await popup.isChecked('#site-toggle'), true);
    assert.equal(await popup.textContent('#reason'), 'On by default.');
    assert.equal(await popup.textContent('#shortcut'), 'Alt+Shift+D');
    assert.equal(await popup.getAttribute('.credit a', 'href'), 'https://www.asimsaleem.dev');
    await shot(popup, 'popup-light');

    // Sliders preview live, then save for this site only.
    await popup.fill('#brightness', '80');
    await popup.fill('#contrast', '115');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).filter.includes('brightness(0.8) contrast(1.15)'));
    await popup.waitForFunction(() => !document.getElementById('reset-adjust').hidden);
    // Each slider saves when it is released: wait for the second save.
    await popup.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.siteAdjust['light.test']?.contrast === 115);
    assert.deepEqual((await storage()).settings.siteAdjust, { 'light.test': { brightness: 80, contrast: 115 } });
    assert.equal(await popup.textContent('#adjust-scope'), 'Custom values for this site');
    step('sliders: brightness 80%, contrast 115% saved for light.test');
    await shot(popup, 'popup-adjusted');
    await popup.click('#reset-adjust');
    await page.waitForFunction(() => !getComputedStyle(document.documentElement).filter.includes('brightness'));
    assert.deepEqual((await storage()).settings.siteAdjust, {});

    // Site switch: off adds to "never dark", "use the default" removes it.
    await popup.click('#site-toggle');
    await waitOff(page);
    await waitReason(popup, 'Off: on your "never dark" list (light.test).');
    assert.equal(await popup.isChecked('#site-toggle'), false);
    assert.deepEqual((await storage()).settings.deny, ['light.test']);
    await popup.click('#use-default');
    await waitOn(page);
    await waitReason(popup, 'On by default.');
    assert.deepEqual((await storage()).settings.deny, []);
    step('popup site switch and "use the default" work');

    // Pause everywhere: page goes back to normal, badge says OFF.
    await popup.click('#enabled');
    await waitOff(page);
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), 'OFF');
    await waitReason(popup, 'Paused on every site.');
    await popup.click('#enabled');
    await waitOn(page);
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), '');
    step('pause everywhere and badge work');

    await popup.emulateMedia({ colorScheme: 'dark' });
    await shot(popup, 'popup-dark');
    await popup.emulateMedia({ colorScheme: 'light' });

    // Popup on the dark site explains why nothing happens.
    const popupDark = await context.newPage();
    await popupDark.setViewportSize({ width: 364, height: 520 });
    await popupDark.goto(`chrome-extension://${extensionId}/popup/popup.html?tabId=${darkTab}`);
    await popupDark.waitForSelector('body[data-ready="true"]');
    assert.equal(await popupDark.isChecked('#site-toggle'), false);
    assert.equal(await popupDark.textContent('#reason'), 'This site already looks dark, so it is left as it is.');
    await shot(popupDark, 'popup-already-dark');
    await popupDark.close();

    // ---- keyboard shortcut handler -------------------------------------------
    let state = await worker.evaluate((id) => self.handleCommand('toggle-site', { id }), lightTab);
    assert.equal(state.enabled, false);
    await waitOff(page);
    state = await worker.evaluate((id) => self.handleCommand('toggle-site', { id }), lightTab);
    assert.equal(state.enabled, true);
    await waitOn(page);
    // On a tab without the content script the shortcut does nothing, quietly.
    assert.equal(await worker.evaluate(() => self.handleCommand('toggle-site', { id: 999999 })), null);
    assert.equal(await worker.evaluate(() => self.handleCommand('toggle-everywhere')), false);
    await waitOff(page);
    assert.equal(await worker.evaluate(() => self.handleCommand('toggle-everywhere')), true);
    await waitOn(page);
    step('shortcut commands toggle the site and pause everywhere');

    // ---- options page ------------------------------------------------------------
    const options = await context.newPage();
    options.on('pageerror', (err) => console.error('options error:', err.message));
    await options.goto(`chrome-extension://${extensionId}/options/options.html`);
    await options.waitForSelector('body[data-ready="true"]');
    await options.waitForSelector('#shortcuts li');
    assert.ok((await options.textContent('#shortcuts')).includes('Alt+Shift+D'));
    assert.equal(await options.textContent('#dark-count'), '1 site');
    assert.equal(await options.getAttribute('.credit a', 'href'), 'https://www.asimsaleem.dev');

    await options.fill('#allow', 'dark.test\nbad_host');
    await options.click('#save-lists');
    assert.equal(await options.isVisible('#list-errors'), true);
    assert.match(await options.textContent('#list-errors'), /bad_host/);
    await options.fill('#allow', 'https://www.dark.test/page\n# comment\n*.example.org');
    await options.press('#allow', 'Control+Enter');
    await options.waitForFunction(() => document.getElementById('allow').value === 'dark.test\n*.example.org');
    assert.deepEqual((await storage()).settings.allow, ['dark.test', '*.example.org']);
    // "Always dark" beats detection, live.
    await waitOn(darkPage);
    step('options: list validation, save, and the always list applies live to the dark site');

    await options.fill('#brightness', '90');
    await options.dispatchEvent('#brightness', 'change');
    await options.waitForFunction(() => document.getElementById('brightness-value').textContent === '90%');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).filter.includes('brightness(0.9)'));
    assert.equal((await storage()).settings.brightness, 90);
    await options.check('input[name="defaultMode"][value="off"]');
    await waitOff(page);
    await options.check('input[name="defaultMode"][value="on"]');
    await waitOn(page);
    step('options: default brightness and default mode apply to open tabs');

    const [download] = await Promise.all([options.waitForEvent('download'), options.click('#export')]);
    const exported = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(exported.format, 'dark-mode-everywhere-lite');
    assert.deepEqual(exported.settings.allow, ['dark.test', '*.example.org']);
    await options.click('#forget-dark');
    await options.waitForFunction(() => document.getElementById('dark-count').textContent === '0 sites');
    await shot(options, 'options-light');
    await options.emulateMedia({ colorScheme: 'dark' });
    await shot(options, 'options-dark');

    // ---- restricted pages ---------------------------------------------------------
    const blocked = await context.newPage();
    await blocked.goto('chrome://version/');
    const blockedId = await worker.evaluate(async () => {
      // The newest tab is the chrome://version page.
      const tabs = await chrome.tabs.query({});
      return Math.max(...tabs.map((t) => t.id));
    });
    const errPopup = await context.newPage();
    await errPopup.goto(`chrome-extension://${extensionId}/popup/popup.html?tabId=${blockedId}`);
    await errPopup.waitForSelector('body[data-ready="true"]');
    assert.equal(await errPopup.isVisible('#notice'), true);
    assert.equal(await errPopup.isDisabled('#site-toggle'), true);
    step(`restricted page: "${await errPopup.textContent('#notice-text')}"`);

    // ---- demo page at 360px, without the extension's effect ---------------------
    await worker.evaluate(() => chrome.storage.local.set({ settings: { enabled: false } }));
    await waitOff(page);
    await page.bringToFront();
    await page.setViewportSize({ width: 360, height: 740 });
    await page.reload();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal scroll at 360px (overflow ${overflow}px)`);
    await page.check('#demo-on');
    await page.waitForTimeout(400); // let the preview's filter transition finish
    assert.match(await page.$eval('#mock', (el) => el.style.filter), /invert\(1\)/);
    assert.equal(await page.$eval('#sample-photo', (el) => getComputedStyle(el).filter), 'invert(1) hue-rotate(180deg)');
    await shot(page, 'demo-360');
    step('demo page fits 360px and its own preview works');

    console.log('smoke test passed');
  } finally {
    // Chromium on Windows can take a long time to shut down gracefully.
    await Promise.race([context.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
    server.close();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch (e) {
      // A lingering browser process may still hold the profile; it is a temp dir.
    }
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);

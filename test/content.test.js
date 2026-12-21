'use strict';

// Runs the real content script inside jsdom with a small in-memory
// stand-in for chrome.storage and chrome.runtime messaging.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const extDir = path.join(__dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const scripts = manifest.content_scripts[0].js.map((f) => fs.readFileSync(path.join(extDir, f), 'utf8'));

const LIGHT = '<html><body><h1>Light page</h1><div id="hero" style="background-image:url(/hero.jpg)">Hero</div></body></html>';
const DARK = '<html><body style="background:#0d1117;color:#e6edf3"><h1>Dark page</h1></body></html>';

function fakeChrome(initial) {
  const store = JSON.parse(JSON.stringify(initial || {}));
  const onMessage = [];
  const onChanged = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const chrome = {
    storage: {
      local: {
        async get(keys) {
          const list = keys == null ? Object.keys(store) : [].concat(keys);
          const out = {};
          for (const k of list) if (k in store) out[k] = clone(store[k]);
          return out;
        },
        async set(items) {
          const changes = {};
          for (const [k, v] of Object.entries(items)) {
            changes[k] = { oldValue: clone(store[k]), newValue: clone(v) };
            store[k] = clone(v);
          }
          for (const fn of onChanged) fn(changes, 'local');
        }
      },
      onChanged: { addListener: (fn) => onChanged.push(fn) }
    },
    runtime: { onMessage: { addListener: (fn) => onMessage.push(fn) } }
  };
  const send = (msg) =>
    new Promise((resolve) => {
      const keepOpen = onMessage[0](msg, {}, resolve);
      if (keepOpen !== true && keepOpen !== undefined) resolve(keepOpen);
    });
  return { chrome, store, send };
}

async function load(html, stored, url = 'https://www.example.com/page') {
  const dom = new JSDOM(`<!doctype html>${html}`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const fake = fakeChrome(stored);
  dom.window.chrome = fake.chrome;
  for (const src of scripts) dom.window.eval(src);
  await settle();
  return Object.assign(fake, { window: dom.window, doc: dom.window.document });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
async function waitFor(check, timeout = 2000) {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${check}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const isOn = (doc) => doc.documentElement.hasAttribute('data-dark-mode-lite');
const css = (doc) => {
  const el = doc.getElementById('dark-mode-lite-style');
  return el ? el.textContent : '';
};

test('a light page goes dark by default and its background images are restored', async () => {
  const { doc, send } = await load(LIGHT);
  assert.equal(isOn(doc), true);
  assert.match(css(doc), /invert\(1\) hue-rotate\(180deg\)/);
  assert.match(css(doc), /background-color: rgb\(255, 255, 255\)/, 'white canvas painted behind the page');
  await waitFor(() => doc.getElementById('hero').hasAttribute('data-dark-mode-lite-bg'));
  const state = await send({ type: 'dml:state' });
  assert.deepEqual(
    { host: state.host, enabled: state.enabled, reason: state.reason, pageIsDark: state.pageIsDark },
    { host: 'example.com', enabled: true, reason: 'default-on', pageIsDark: false }
  );
});

test('a page that is already dark is left alone and remembered', async () => {
  const { doc, send, store } = await load(DARK);
  assert.equal(isOn(doc), false);
  assert.equal(doc.getElementById('dark-mode-lite-style'), null);
  const state = await send({ type: 'dml:state' });
  assert.equal(state.reason, 'already-dark');
  assert.equal(state.description, 'This site already looks dark, so it is left as it is.');
  assert.deepEqual(store.darkHosts, { 'example.com': true });
});

test('background images set later by a lazy loader or removed by a slider are followed', async () => {
  const { doc } = await load(LIGHT + '<div id="lazy">Photo</div>');
  const lazy = doc.getElementById('lazy');
  const marked = () => lazy.hasAttribute('data-dark-mode-lite-bg');
  await waitFor(() => doc.getElementById('hero').hasAttribute('data-dark-mode-lite-bg'));
  assert.equal(marked(), false);
  lazy.style.backgroundImage = 'url(/late.jpg)';
  await waitFor(marked);
  lazy.style.backgroundImage = 'none';
  await waitFor(() => !marked());
  assert.equal(doc.getElementById('hero').hasAttribute('data-dark-mode-lite-bg'), true, 'others stay marked');
});

test('the never list switches a site off, and list changes apply live', async () => {
  const { doc, chrome } = await load(LIGHT, { settings: { deny: ['*.example.com'] } });
  assert.equal(isOn(doc), false);
  await chrome.storage.local.set({ settings: { deny: [], allow: [] } });
  assert.equal(isOn(doc), true);
  await chrome.storage.local.set({ settings: { enabled: false } });
  assert.equal(isOn(doc), false, 'paused everywhere');
});

test('the always list beats dark detection', async () => {
  const { doc } = await load(DARK, { settings: { allow: ['example.com'] } });
  assert.equal(isOn(doc), true);
});

test('toggle flips the site and saves the rule', async () => {
  const { doc, send, store } = await load(LIGHT);
  let state = await send({ type: 'dml:toggle' });
  assert.equal(state.enabled, false);
  assert.equal(isOn(doc), false);
  assert.deepEqual(store.settings.deny, ['example.com']);
  assert.equal(doc.querySelectorAll('[data-dark-mode-lite-bg]').length, 0, 'markers removed when off');
  state = await send({ type: 'dml:toggle' });
  assert.equal(state.enabled, true);
  assert.deepEqual(store.settings.deny, []);
});

test('slider preview changes the filter until settings are saved', async () => {
  const { doc, send, chrome } = await load(LIGHT, { settings: { brightness: 90 } });
  assert.match(css(doc), /brightness\(0\.9\)/);
  const state = await send({ type: 'dml:preview', values: { brightness: 80, contrast: 120 } });
  assert.equal(state.brightness, 80);
  assert.match(css(doc), /brightness\(0\.8\) contrast\(1\.2\)/);
  await chrome.storage.local.set({ settings: { brightness: 90, siteAdjust: { 'example.com': { brightness: 70, contrast: 100 } } } });
  assert.match(css(doc), /brightness\(0\.7\)/);
  assert.ok(!css(doc).includes('contrast('));
  assert.equal((await send({ type: 'dml:state' })).custom, true);
});

test('a site switching to its own dark theme is measured again', async () => {
  const { doc, window } = await load(LIGHT);
  assert.equal(isOn(doc), true);
  doc.body.setAttribute('style', 'background:#111;color:#eee');
  await new Promise((resolve) => window.setTimeout(resolve, 500));
  assert.equal(isOn(doc), false);
});

test('unrelated messages are ignored and non-web pages do nothing', async () => {
  const { send } = await load(LIGHT);
  assert.equal(await Promise.race([send({ type: 'other' }), settle().then(() => 'ignored')]), 'ignored');
  const { doc } = await load(LIGHT, {}, 'about:blank');
  assert.equal(isOn(doc), false);
});

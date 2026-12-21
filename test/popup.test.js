'use strict';

// Runs the real popup inside jsdom with stand-ins for chrome.storage and
// chrome.tabs. The "page" answers like the content script does.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const extDir = path.join(__dirname, '..', 'extension');
const read = (file) => fs.readFileSync(path.join(extDir, file), 'utf8');

const PAGE_STATE = {
  host: 'example.com',
  enabled: true,
  reason: 'default-on',
  description: 'On by default.',
  pageIsDark: false,
  brightness: 100,
  contrast: 100,
  custom: false
};

async function openPopup() {
  const dom = new JSDOM(read('popup/popup.html'), { url: 'https://popup.test/popup/popup.html', runScripts: 'outside-only' });
  const { window } = dom;
  const store = {};
  const messages = [];
  window.chrome = {
    storage: {
      local: {
        get: async (key) => {
          await flush();
          return { [key]: store[key] };
        },
        set: async (items) => {
          await flush();
          Object.assign(store, JSON.parse(JSON.stringify(items)));
        }
      }
    },
    tabs: {
      query: async () => [{ id: 7 }],
      sendMessage: async (id, message) => {
        messages.push({ ...message, values: { ...message.values } });
        return { ...PAGE_STATE };
      }
    },
    commands: { getAll: async () => [] }
  };
  window.eval(read('lib/sites.js'));
  window.eval(read('popup/popup.js'));
  while (window.document.body.dataset.ready !== 'true') await flush();
  const slide = (id, value, type) => {
    const slider = window.document.getElementById(id);
    slider.value = String(value);
    slider.dispatchEvent(new window.Event(type, { bubbles: true }));
  };
  return { window, doc: window.document, store, messages, slide };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('dragging a slider previews on the page without saving yet', async () => {
  const { window, store, messages, slide } = await openPopup();
  slide('brightness', 80, 'input');
  await flush();
  assert.deepEqual(messages.at(-1), { type: 'dml:preview', values: { brightness: 80, contrast: 100 } });
  assert.equal(store.settings, undefined);
  window.close();
});

test('letting go of a slider saves at once, before the popup can close', async () => {
  const { window, doc, store, slide } = await openPopup();
  slide('brightness', 80, 'input');
  slide('brightness', 80, 'change');
  for (let i = 0; i < 4; i++) await flush();
  window.close(); // what a click on the page does; pending timers die here
  assert.deepEqual(store.settings.siteAdjust, { 'example.com': { brightness: 80, contrast: 100 } });
  assert.equal(doc.getElementById('adjust-scope').textContent, 'Custom values for this site');
});

test('moving the second slider while the first one is being saved keeps both values', async () => {
  const { window, doc, store, slide } = await openPopup();
  slide('brightness', 80, 'input');
  slide('brightness', 80, 'change');
  await flush();
  slide('contrast', 115, 'input');
  slide('contrast', 115, 'change');
  for (let i = 0; i < 8; i++) await flush();
  assert.equal(doc.getElementById('contrast').value, '115', 'the slider does not jump back');
  assert.deepEqual(store.settings.siteAdjust, { 'example.com': { brightness: 80, contrast: 115 } });
  window.close();
});

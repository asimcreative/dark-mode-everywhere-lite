'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const detect = require('../extension/lib/detect.js');

function dom(html, { osDark = false } = {}) {
  const { window } = new JSDOM(`<!doctype html>${html}`, { pretendToBeVisual: true });
  window.matchMedia = (q) => ({ matches: osDark && q.includes('dark'), media: q });
  return window.document;
}

/** Fakes layout: every viewport point hits the given element ids (topmost first). */
function stubPoints(doc, idsPerPoint) {
  let i = 0;
  doc.elementsFromPoint = () => {
    const ids = idsPerPoint[i++ % idsPerPoint.length];
    return ids.map((id) => (id === 'body' ? doc.body : id === 'html' ? doc.documentElement : doc.getElementById(id)));
  };
}

test('a plain unstyled page is light', () => {
  const r = detect.detectPageIsDark(dom('<html><body><p>Hello</p></body></html>'));
  assert.equal(r.dark, false);
  assert.equal(r.canvas, 'rgb(255, 255, 255)');
});

test('a dark body background is detected, also from a stylesheet', () => {
  assert.equal(detect.detectPageIsDark(dom('<html><body style="background:#0d1117;color:#e6edf3">x</body></html>')).dark, true);
  const doc = dom('<html><head><style>body{background-color:rgb(32,33,36)}</style></head><body>x</body></html>');
  assert.equal(detect.detectPageIsDark(doc).dark, true);
});

test('the root background wins over the body when both are set', () => {
  const doc = dom('<html style="background:#fff"><body style="background:#111">x</body></html>');
  // Without layout the body box is sampled: dark.
  assert.equal(detect.detectPageIsDark(doc).dark, true);
  // ...but the canvas behind everything is the root's white.
  const c = detect.canvasColor(doc);
  assert.deepEqual([c.r, c.g, c.b], [255, 255, 255]);
});

test('translucent layers are composited onto the canvas', () => {
  const doc = dom('<html><body style="background:rgba(0,0,0,0.3)">x</body></html>');
  assert.equal(detect.detectPageIsDark(doc).dark, false, '30% black over white is still light');
  const doc2 = dom('<html><body style="background:rgba(0,0,0,0.8)">x</body></html>');
  assert.equal(detect.detectPageIsDark(doc2).dark, true);
});

test('color-scheme: dark only, or light dark with a dark OS, gives a dark canvas', () => {
  assert.equal(detect.detectPageIsDark(dom('<html><head><meta name="color-scheme" content="dark"></head><body>x</body></html>')).dark, true);
  const both = '<html><head><meta name="color-scheme" content="light dark"></head><body>x</body></html>';
  assert.equal(detect.detectPageIsDark(dom(both)).dark, false);
  assert.equal(detect.detectPageIsDark(dom(both, { osDark: true })).dark, true);
});

test('a dark app shell that covers a transparent body is found by sampling points', () => {
  const doc = dom(`<html><body>
    <div id="app" style="background:#18181b"><div id="card" style="background:#27272a">x</div></div>
    <div id="banner" style="background:#fffbe6">promo</div></body></html>`);
  doc.defaultView.innerWidth = 1200;
  doc.defaultView.innerHeight = 800;
  stubPoints(doc, [['card', 'app', 'body', 'html'], ['app', 'body', 'html'], ['banner', 'body', 'html'], ['app', 'body', 'html'], ['card', 'app', 'body', 'html']]);
  const r = detect.detectPageIsDark(doc);
  assert.equal(r.samples.length, 5);
  assert.equal(r.dark, true, '4 of 5 samples are dark');
});

test('a light page with a dark header stays light', () => {
  const doc = dom(`<html><body><header id="nav" style="background:#111">menu</header><main id="main">text</main></body></html>`);
  doc.defaultView.innerWidth = 1200;
  doc.defaultView.innerHeight = 800;
  stubPoints(doc, [['main', 'body', 'html'], ['nav', 'body', 'html'], ['nav', 'body', 'html'], ['main', 'body', 'html'], ['main', 'body', 'html']]);
  const r = detect.detectPageIsDark(doc);
  assert.equal(r.dark, false);
  assert.deepEqual(r.samples, [1, 0.006, 0.006, 1, 1]);
});

test('hidden layers are ignored', () => {
  const doc = dom(`<html><body><div id="modal" style="background:#000;visibility:hidden">x</div></body></html>`);
  doc.defaultView.innerWidth = 100;
  doc.defaultView.innerHeight = 100;
  stubPoints(doc, [['modal', 'body', 'html']]);
  assert.equal(detect.detectPageIsDark(doc).dark, false);
});

test('light body text means a dark image or gradient background', () => {
  const doc = dom('<html><body style="color:#f0f0f0;background-image:linear-gradient(#000,#222)">x</body></html>');
  const r = detect.detectPageIsDark(doc);
  assert.equal(r.dark, true);
  assert.ok(r.textLuminance > 0.8);
});

test('a custom style reader can be passed in', () => {
  const doc = dom('<html><body>x</body></html>');
  const getStyle = (el) => ({ backgroundColor: el === doc.body ? 'oklch(20% 0.02 260)' : 'rgba(0, 0, 0, 0)', color: 'rgb(0, 0, 0)' });
  assert.equal(detect.detectPageIsDark(doc, { getStyle }).dark, true);
});

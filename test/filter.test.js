'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const filter = require('../extension/lib/filter.js');

test('default CSS inverts the page and restores media', () => {
  const css = filter.buildCss({});
  assert.match(css, /html\[data-dark-mode-lite\] \{\n {2}filter: invert\(1\) hue-rotate\(180deg\) !important;\n\}/);
  assert.ok(!css.includes('brightness'), 'no adjustment at 100%');
  assert.ok(!css.includes('background-color'), 'no canvas color unless given');
  for (const sel of ['picture', 'video', 'canvas', 'iframe', 'embed', 'object', 'svg image', '[data-dark-mode-lite-bg]']) {
    assert.ok(css.includes(sel), `restores ${sel}`);
  }
  assert.match(css, /filter: none !important/);
});

test('brightness, contrast and canvas color are applied to the root only', () => {
  const css = filter.buildCss({ brightness: 85, contrast: 110, canvas: 'rgb(250, 250, 250)' });
  const root = css.split('}')[0];
  assert.ok(root.includes('invert(1) hue-rotate(180deg) brightness(0.85) contrast(1.1) !important'));
  assert.ok(root.includes('background-color: rgb(250, 250, 250) !important'));
  const media = css.split('}')[1];
  assert.ok(!media.includes('brightness'));
});

test('SVG images are not restored so icons follow the inverted text', () => {
  const { window } = new JSDOM(`<!doctype html><html data-dark-mode-lite><body>
    <img id="photo" src="/a/photo.jpg">
    <img id="icon" src="/a/logo.SVG?v=2">
    <img id="inline" src="data:image/svg+xml;utf8,<svg/>">
    <picture id="pic"><img id="inner" src="/b.webp"></picture>
  </body></html>`);
  const css = filter.buildCss({});
  const [, mediaRule, nestedRule] = css.split('}').map((r) => r.split('{')[0].trim());
  const doc = window.document;
  const hits = (sel) => [...doc.querySelectorAll(sel)].map((e) => e.id);
  assert.deepEqual(hits(mediaRule), ['photo', 'pic', 'inner']);
  assert.deepEqual(hits(nestedRule), ['inner'], 'image inside picture is not inverted twice');
});

function bgDom() {
  return new JSDOM(`<!doctype html><html><body style="background-image:url(/body.jpg)">
    <div id="hero" style="background-image:url('/hero.jpg')"><span id="text">Hi</span></div>
    <div id="grad" style="background-image:linear-gradient(red, blue)"></div>
    <div id="icon" style="background-image:url(/arrow.svg)"></div>
    <div id="mixed" style="background-image:url(/a.svg), url(/b.png)"></div>
    <div id="plain"></div>
  </body></html>`).window;
}

test('markBackgrounds marks raster background images only, never html or body', () => {
  const window = bgDom();
  const doc = window.document;
  const n = filter.markBackgrounds(doc.documentElement, (el) => window.getComputedStyle(el));
  const marked = [...doc.querySelectorAll('[data-dark-mode-lite-bg]')].map((e) => e.id);
  assert.deepEqual(marked, ['hero', 'mixed']);
  assert.equal(n, 2);
  assert.equal(filter.markBackgrounds(doc.documentElement, (el) => window.getComputedStyle(el)), 0, 'idempotent');
  assert.equal(filter.unmarkBackgrounds(doc), 2);
  assert.equal(doc.querySelectorAll('[data-dark-mode-lite-bg]').length, 0);
});

test('markBackgrounds respects its element limit and tolerates style errors', () => {
  const window = bgDom();
  const doc = window.document;
  assert.equal(filter.markBackgrounds(doc.documentElement, (el) => window.getComputedStyle(el), 4), 1, 'html, head, body, then the hero');
  const boom = () => {
    throw new Error('detached');
  };
  assert.equal(filter.markBackgrounds(doc.getElementById('plain'), boom), 0);
  assert.equal(filter.markBackgrounds(null, boom), 0);
});

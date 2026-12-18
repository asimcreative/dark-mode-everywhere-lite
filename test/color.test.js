'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const color = require('../extension/lib/color.js');

const rgb = (s) => {
  const c = color.parseColor(s);
  return c && [c.r, c.g, c.b, +c.a.toFixed(3)];
};

test('parses the rgb forms getComputedStyle returns', () => {
  assert.deepEqual(rgb('rgb(255, 255, 255)'), [255, 255, 255, 1]);
  assert.deepEqual(rgb('rgba(0, 0, 0, 0)'), [0, 0, 0, 0]);
  assert.deepEqual(rgb('rgba(16, 32, 48, 0.5)'), [16, 32, 48, 0.5]);
  assert.deepEqual(rgb('rgb(10 20 30 / 25%)'), [10, 20, 30, 0.25]);
  assert.deepEqual(rgb('rgb(100%, 0%, 50%)'), [255, 0, 128, 1]);
});

test('parses hex, hsl and keywords', () => {
  assert.deepEqual(rgb('#fff'), [255, 255, 255, 1]);
  assert.deepEqual(rgb('#0E1513'), [14, 21, 19, 1]);
  assert.deepEqual(rgb('#00000080'), [0, 0, 0, 0.502]);
  assert.deepEqual(rgb('#abcd'), [170, 187, 204, 0.867]);
  assert.deepEqual(rgb('hsl(0, 100%, 50%)'), [255, 0, 0, 1]);
  assert.deepEqual(rgb('hsl(120deg 100% 25% / 0.5)'), [0, 128, 0, 0.5]);
  assert.deepEqual(rgb('hsl(0.5turn 100 50)'), [0, 255, 255, 1]);
  assert.deepEqual(rgb('transparent'), [0, 0, 0, 0]);
  assert.deepEqual(rgb('White'), [255, 255, 255, 1]);
});

test('parses color(srgb) and oklab/oklch, as used by modern CSS and Tailwind 4', () => {
  assert.deepEqual(rgb('color(srgb 1 0.5 0)'), [255, 128, 0, 1]);
  assert.deepEqual(rgb('color(srgb 0 0 0 / 0.4)'), [0, 0, 0, 0.4]);
  assert.deepEqual(rgb('oklch(100% 0 0)'), [255, 255, 255, 1]);
  assert.deepEqual(rgb('oklch(0 0 none)'), [0, 0, 0, 1]);
  // Tailwind 4 red-500 and slate-950
  assert.deepEqual(rgb('oklch(63.7% 0.237 25.331)'), [251, 44, 54, 1]);
  assert.deepEqual(rgb('oklch(12.9% 0.042 264.695)'), [2, 6, 24, 1]);
  assert.deepEqual(rgb('oklab(0.5 0 0 / 50%)'), [99, 99, 99, 0.5]);
});

test('parses lab(), lch() and color(display-p3), which getComputedStyle returns as written', () => {
  // Expected values: what Chromium paints for the same colors on an sRGB canvas.
  const near = (input, expected) => {
    const got = rgb(input);
    assert.ok(got, input);
    got.slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= 1, `${input}: got ${got}, expected ${expected}`));
    assert.equal(got[3], expected[3], `${input} alpha`);
  };
  near('lab(50 0 0)', [119, 119, 119, 1]);
  near('lab(10 0 0)', [27, 27, 27, 1]);
  near('lab(20 10 -30)', [40, 45, 93, 1]);
  near('lab(90 -20 40 / 0.5)', [209, 235, 147, 0.5]);
  near('lch(30 40 250)', [0, 79, 129, 1]);
  near('lch(70 50 90)', [192, 170, 76, 1]);
  near('color(display-p3 0.1 0.1 0.12)', [25, 26, 31, 1]);
  near('color(display-p3 1 0.5 0)', [255, 118, 0, 1]);
  // A dark lab() or display-p3 background now counts as dark.
  assert.equal(color.isDark(color.parseColor('lab(10 0 0)')), true);
  assert.equal(color.isDark(color.parseColor('color(display-p3 0.1 0.1 0.12)')), true);
});

test('returns null for anything it cannot read', () => {
  for (const bad of [null, '', 'nope', '#12', '#ggg', 'rgb(1,2)', 'lab(50 0)', 'color(rec2020 1 0 0)', 'url(x.png)']) {
    assert.equal(color.parseColor(bad), null, `null for ${bad}`);
  }
});

test('luminance and darkness threshold', () => {
  assert.equal(color.luminance(color.parseColor('#fff')), 1);
  assert.equal(color.luminance(color.parseColor('#000')), 0);
  assert.ok(Math.abs(color.luminance(color.parseColor('#777')) - 0.184) < 0.001);
  assert.equal(color.isDark(color.parseColor('#0d1117')), true, 'GitHub dark');
  assert.equal(color.isDark(color.parseColor('#202124')), true, 'Google dark');
  assert.equal(color.isDark(color.parseColor('#5f5f5f')), true);
  assert.equal(color.isDark(color.parseColor('#808080')), false);
  assert.equal(color.isDark(color.parseColor('#f5f5f5')), false);
});

test('over composites a translucent color onto an opaque one', () => {
  const c = color.over(color.parseColor('rgba(0, 0, 0, 0.5)'), color.parseColor('#fff'));
  assert.deepEqual([c.r, c.g, c.b, c.a], [128, 128, 128, 1]);
  assert.equal(color.toCss(c), 'rgb(128, 128, 128)');
  assert.equal(color.toCss(color.parseColor('rgba(1, 2, 3, 0.25)')), 'rgba(1, 2, 3, 0.25)');
});

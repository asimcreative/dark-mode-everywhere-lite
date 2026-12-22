'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sites = require('../extension/lib/sites.js');

test('normalizeHost strips scheme, path, port, credentials, trailing dot and www', () => {
  assert.equal(sites.normalizeHost('https://www.Example.com:8080/path?q=1#x'), 'example.com');
  assert.equal(sites.normalizeHost('user:pw@Docs.Example.COM.'), 'docs.example.com');
  assert.equal(sites.normalizeHost('localhost:3000'), 'localhost');
  assert.equal(sites.normalizeHost('127.0.0.1'), '127.0.0.1');
  assert.equal(sites.normalizeHost('www'), 'www', 'a bare "www" host is kept');
  assert.equal(sites.normalizeHost('[::1]:8080'), '[::1]');
});

test('normalizeHost converts international names to punycode and rejects junk', () => {
  assert.equal(sites.normalizeHost('café.example'), 'xn--caf-dma.example');
  for (const bad of ['', '   ', null, undefined, 'exa mple.com', '-bad.com', 'a..b', 'http://', 'ex_ample.com']) {
    assert.equal(sites.normalizeHost(bad), '', `rejects ${JSON.stringify(bad)}`);
  }
});

test('normalizePattern keeps wildcards and accepts a leading dot', () => {
  assert.equal(sites.normalizePattern('*.Google.com'), '*.google.com');
  assert.equal(sites.normalizePattern('.google.com'), '*.google.com');
  assert.equal(sites.normalizePattern('https://www.github.com/settings'), 'github.com');
  assert.equal(sites.normalizePattern('mail.*.com'), '', 'wildcards only at the start');
  assert.equal(sites.normalizePattern('*'), '');
});

test('parseList reads lines, commas and comments, dedupes and reports invalid entries', () => {
  const { entries, invalid } = sites.parseList([
    'github.com',
    '# work tools',
    '*.atlassian.net, www.github.com',
    '  docs.google.com   # always',
    'bad_host!!',
    ''
  ].join('\n'));
  assert.deepEqual(entries, ['github.com', '*.atlassian.net', 'docs.google.com']);
  assert.deepEqual(invalid, ['bad_host!!']);
  assert.deepEqual(sites.parseList('1.2').invalid, ['1.2'], 'IPv4 shorthand is not a host');
  assert.ok(sites.parseList('not_valid').invalid.length === 1);
});

test('plain entries match only that host, wildcards match the domain and subdomains', () => {
  assert.ok(sites.matchScore('example.com', 'example.com'));
  assert.equal(sites.matchScore('example.com', 'app.example.com'), 0);
  assert.ok(sites.matchScore('*.example.com', 'example.com'));
  assert.ok(sites.matchScore('*.example.com', 'a.b.example.com'));
  assert.equal(sites.matchScore('*.example.com', 'badexample.com'), 0);
  assert.ok(sites.matchScore('example.com', 'example.com') > sites.matchScore('*.example.com', 'example.com'));
});

test('withDefaults fills gaps and sanitises stored values', () => {
  const s = sites.withDefaults({
    enabled: 'yes',
    defaultMode: 'weird',
    brightness: 400,
    contrast: '80',
    allow: ['WWW.A.com', 'a.com', 42, '*.b.com'],
    deny: 'nope',
    siteAdjust: { 'https://www.c.com/': { brightness: 10, contrast: 'x' }, '': { brightness: 90 } }
  });
  assert.equal(s.enabled, true);
  assert.equal(s.defaultMode, 'on');
  assert.equal(s.respectDark, true);
  assert.equal(s.brightness, 150);
  assert.equal(s.contrast, 80);
  assert.deepEqual(s.allow, ['a.com', '*.b.com']);
  assert.deepEqual(s.deny, []);
  assert.deepEqual(s.siteAdjust, { 'c.com': { brightness: 50, contrast: 100 } });
  assert.deepEqual(sites.withDefaults(null), sites.withDefaults({}));
});

test('decide follows the documented precedence', () => {
  const base = { allow: ['*.google.com', 'news.example.com'], deny: ['mail.google.com', '*.example.com'] };
  const d = (host, dark, extra) => sites.decide(Object.assign({}, base, extra), host, dark);

  assert.deepEqual(d('', false), { enabled: false, reason: 'unsupported' });
  assert.equal(d('google.com', false, { enabled: false }).reason, 'paused');
  // most specific rule wins
  assert.deepEqual(d('docs.google.com', false), { enabled: true, reason: 'allow', pattern: '*.google.com' });
  assert.deepEqual(d('mail.google.com', false), { enabled: false, reason: 'deny', pattern: 'mail.google.com' });
  assert.deepEqual(d('news.example.com', false), { enabled: true, reason: 'allow', pattern: 'news.example.com' });
  assert.equal(d('shop.example.com', false).reason, 'deny');
  // lists beat dark detection
  assert.equal(d('docs.google.com', true).enabled, true);
  // dark detection beats the default, unless switched off
  assert.deepEqual(d('dark.site', true), { enabled: false, reason: 'already-dark' });
  assert.deepEqual(d('dark.site', true, { respectDark: false }), { enabled: true, reason: 'default-on' });
  assert.deepEqual(d('light.site', null), { enabled: true, reason: 'default-on' });
  assert.deepEqual(d('light.site', false, { defaultMode: 'off' }), { enabled: false, reason: 'default-off' });
});

test('on a tie between lists, "never" wins', () => {
  const r = sites.decide({ allow: ['*.x.com'], deny: ['.x.com'] }, 'x.com', false);
  assert.equal(r.reason, 'deny');
});

test('setSiteMode moves a host between lists without duplicates', () => {
  let s = sites.setSiteMode({ deny: ['a.com'] }, 'https://www.a.com/x', 'on');
  assert.deepEqual([s.allow, s.deny], [['a.com'], []]);
  s = sites.setSiteMode(s, 'a.com', 'on');
  assert.deepEqual(s.allow, ['a.com']);
  s = sites.setSiteMode(s, 'a.com', 'off');
  assert.deepEqual([s.allow, s.deny], [[], ['a.com']]);
  s = sites.setSiteMode(s, 'a.com', 'default');
  assert.deepEqual([s.allow, s.deny], [[], []]);
  assert.deepEqual(sites.setSiteMode({}, '', 'on').allow, []);
});

test('toggleSite flips the effective state and keeps the lists short', () => {
  // default on, light page: turning off adds to "never"
  let s = sites.toggleSite({}, 'a.com', false);
  assert.deepEqual(s.deny, ['a.com']);
  assert.equal(sites.decide(s, 'a.com', false).enabled, false);
  // turning it back on only removes the entry
  s = sites.toggleSite(s, 'a.com', false);
  assert.deepEqual([s.allow, s.deny], [[], []]);
  // a page that is already dark needs an explicit "always" entry to go dark
  s = sites.toggleSite({}, 'dark.site', true);
  assert.deepEqual(s.allow, ['dark.site']);
  assert.equal(sites.decide(s, 'dark.site', true).enabled, true);
  // a wildcard rule is overridden by an exact entry
  s = sites.toggleSite({ deny: ['*.google.com'] }, 'docs.google.com', false);
  assert.deepEqual([s.allow, s.deny], [['docs.google.com'], ['*.google.com']]);
  // default off: turning on adds to "always"
  s = sites.toggleSite({ defaultMode: 'off' }, 'b.com', false);
  assert.deepEqual(s.allow, ['b.com']);
});

test('toggleSite on a page while paused resumes dark mode', () => {
  const s = sites.toggleSite({ enabled: false }, 'a.com', false);
  assert.equal(s.enabled, true);
  assert.deepEqual([s.allow, s.deny], [[], []]);
  assert.equal(sites.decide(s, 'a.com', false).enabled, true);
});

test('per-site brightness and contrast fall back to the defaults', () => {
  let s = sites.withDefaults({ brightness: 90, contrast: 110 });
  assert.deepEqual(sites.getAdjust(s, 'a.com'), { brightness: 90, contrast: 110, custom: false });
  s = sites.setAdjust(s, 'www.a.com', { brightness: 120, contrast: 999 });
  assert.deepEqual(s.siteAdjust, { 'a.com': { brightness: 120, contrast: 150 } });
  assert.deepEqual(sites.getAdjust(s, 'a.com'), { brightness: 120, contrast: 150, custom: true });
  // equal to the defaults: entry dropped
  s = sites.setAdjust(s, 'a.com', { brightness: 90, contrast: 110 });
  assert.deepEqual(s.siteAdjust, {});
  s = sites.setAdjust(s, 'a.com', { brightness: 60, contrast: 100 });
  s = sites.setAdjust(s, 'a.com', null);
  assert.deepEqual(s.siteAdjust, {});
});

test('describe explains each decision in plain words', () => {
  assert.equal(sites.describe({ reason: 'already-dark' }), 'This site already looks dark, so it is left as it is.');
  assert.equal(sites.describe({ reason: 'deny', pattern: '*.x.com' }), 'Off: on your "never dark" list (*.x.com).');
  assert.equal(sites.describe({ reason: 'default-on' }), 'On by default.');
  assert.equal(sites.describe(null), '');
});

test('settingsFromExport accepts an export and rejects null, list or foreign settings', () => {
  const fmt = 'dark-mode-everywhere-lite';
  const ok = sites.settingsFromExport({ format: fmt, version: 1, settings: { brightness: 120, allow: ['a.com'] } }, fmt);
  assert.equal(ok.brightness, 120);
  assert.deepEqual(ok.allow, ['a.com']);
  assert.equal(sites.settingsFromExport({ format: fmt, settings: null }, fmt), null);
  assert.equal(sites.settingsFromExport({ format: fmt, settings: [] }, fmt), null);
  assert.equal(sites.settingsFromExport({ format: fmt, settings: 'x' }, fmt), null);
  assert.equal(sites.settingsFromExport({ format: 'other', settings: {} }, fmt), null);
  assert.equal(sites.settingsFromExport(null, fmt), null);
});

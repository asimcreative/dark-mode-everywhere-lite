'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const extDir = path.join(root, 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const pkg = require('../package.json');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const read = (rel) => fs.readFileSync(path.join(extDir, rel), 'utf8');

test('manifest is MV3 with storage as the only API permission', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
});

test('the content script runs on web pages only, in the top frame, at document_start', () => {
  assert.equal(manifest.content_scripts.length, 1);
  const cs = manifest.content_scripts[0];
  assert.deepEqual(cs.matches, ['http://*/*', 'https://*/*']);
  assert.equal(cs.run_at, 'document_start');
  assert.equal(cs.all_frames, false);
  assert.equal(cs.css, undefined, 'styles are added only when a site is dark');
  assert.equal(cs.js[cs.js.length - 1], 'content/content.js');
});

test('manifest metadata matches package.json and the changelog', () => {
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.author, 'Muhammad Asim Saleem');
  assert.equal(manifest.homepage_url, 'https://github.com/asimcreative/dark-mode-everywhere-lite');
  assert.ok(manifest.description.length <= 132, 'Web Store description limit');
  assert.ok(manifest.short_name.length <= 12, 'short_name fits under an icon');
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes(`## ${pkg.version} - `), 'changelog has an entry for this version');
});

test('the site shortcut has a default key and the pause command exists', () => {
  assert.equal(manifest.commands['toggle-site'].suggested_key.default, 'Alt+Shift+D');
  assert.ok(manifest.commands['toggle-everywhere'].description);
});

test('every file the manifest references exists', () => {
  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...manifest.content_scripts[0].js,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(extDir, file)), `missing ${file}`);
  const worker = read(manifest.background.service_worker);
  for (const [, file] of worker.matchAll(/importScripts\('([^']+)'\)/g)) {
    assert.ok(fs.existsSync(path.join(extDir, file)), `missing imported ${file}`);
  }
});

test('popup and options reference existing files', () => {
  for (const page of ['popup/popup.html', 'options/options.html']) {
    const html = read(page);
    const refs = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 4, page);
    for (const ref of refs) assert.ok(fs.existsSync(path.join(extDir, path.dirname(page), ref)), `${page}: missing ${ref}`);
  }
});

test('popup and options credit the developer', () => {
  for (const page of ['popup/popup.html', 'options/options.html']) {
    assert.match(read(page), /Developed by <a href="https:\/\/www\.asimsaleem\.dev"[^>]*>Asim Saleem<\/a>/, page);
  }
});

test('UI scripts never insert HTML strings', () => {
  for (const file of walk(extDir).filter((f) => f.endsWith('.js'))) {
    const code = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(code, /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/, path.relative(extDir, file));
  }
});

test('extension code makes no network requests and loads no remote code', () => {
  for (const file of walk(extDir).filter((f) => /\.(js|html|css)$/.test(f))) {
    const code = fs.readFileSync(file, 'utf8');
    const rel = path.relative(extDir, file);
    assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\beval\s*\(|new Function/, rel);
    // The only absolute URLs allowed are the credit and source links.
    const urls = [...code.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
    for (const url of urls) {
      assert.ok(/^https:\/\/(www\.asimsaleem\.dev|github\.com\/asimcreative\/)|^https?:\/\/(www\.)?example\.com/i.test(url), `${rel}: unexpected URL ${url}`);
    }
  }
});

test('README and the demo page state the real permissions, not "one permission"', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const [name, text] of [['README.md', readme], ['index.html', page]]) {
    assert.doesNotMatch(text, /\bone (api )?permission\b/i, `${name} undersells the access the extension needs`);
    assert.match(text, /storage/, `${name} names the storage permission`);
    assert.match(text, /all http and https sites/i, `${name} says the content script runs on every site`);
    assert.match(text, /Read and change all your data on all websites/, `${name} quotes the Chrome install warning`);
  }
  const intro = readme.split('\n\n')[1];
  assert.match(intro, /`storage` permission/, 'the README intro names the permission');
  assert.match(intro, /all http and https sites/, 'the README intro mentions the content script');
});

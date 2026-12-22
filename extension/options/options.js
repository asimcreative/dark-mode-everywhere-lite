'use strict';

(function () {
  const { sites } = window.DarkModeLite;
  const $ = (id) => document.getElementById(id);
  const CACHE_KEY = 'darkHosts';
  const EXPORT_FORMAT = 'dark-mode-everywhere-lite';

  let settings = sites.withDefaults({});
  let statusTimer = 0;

  function flash(message) {
    const status = $('status');
    status.textContent = message;
    status.classList.add('show');
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => status.classList.remove('show'), 1800);
  }

  async function load() {
    const data = await chrome.storage.local.get(['settings', CACHE_KEY]);
    settings = sites.withDefaults(data.settings);
    render();
    renderDarkCount(data[CACHE_KEY]);
  }

  async function save(next, message) {
    settings = sites.withDefaults(next);
    await chrome.storage.local.set({ settings });
    render();
    if (message) flash(message);
  }

  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's');
  }

  function renderPreview(b, c) {
    $('brightness-value').textContent = b + '%';
    $('contrast-value').textContent = c + '%';
    const preview = $('preview');
    preview.style.setProperty('--b', b / 100);
    preview.style.setProperty('--c', c / 100);
  }

  function renderCounts() {
    $('allow-count').textContent = '(' + sites.parseList($('allow').value).entries.length + ')';
    $('deny-count').textContent = '(' + sites.parseList($('deny').value).entries.length + ')';
  }

  function renderSites() {
    const hosts = Object.keys(settings.siteAdjust).sort();
    const body = $('site-rows');
    body.replaceChildren();
    $('site-table').hidden = hosts.length === 0;
    $('no-sites').hidden = hosts.length > 0;
    for (const host of hosts) {
      const values = settings.siteAdjust[host];
      const tr = document.createElement('tr');
      for (const text of [host, values.brightness + '%', values.contrast + '%']) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.append(td);
      }
      const td = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-btn';
      button.textContent = 'Remove';
      button.setAttribute('aria-label', 'Remove custom values for ' + host);
      button.addEventListener('click', () => save(sites.setAdjust(settings, host, null), 'Removed ' + host));
      td.append(button);
      tr.append(td);
      body.append(tr);
    }
  }

  function render() {
    $('enabled').checked = settings.enabled;
    $('respectDark').checked = settings.respectDark;
    for (const radio of document.querySelectorAll('input[name="defaultMode"]')) radio.checked = radio.value === settings.defaultMode;
    $('brightness').value = settings.brightness;
    $('contrast').value = settings.contrast;
    renderPreview(settings.brightness, settings.contrast);
    // Do not overwrite a list the user is editing.
    if (document.activeElement !== $('allow')) $('allow').value = settings.allow.join('\n');
    if (document.activeElement !== $('deny')) $('deny').value = settings.deny.join('\n');
    renderCounts();
    renderSites();
  }

  function renderDarkCount(cache) {
    $('dark-count').textContent = plural(Object.keys(cache || {}).length, 'site');
  }

  async function saveLists() {
    const allow = sites.parseList($('allow').value);
    const deny = sites.parseList($('deny').value);
    const invalid = allow.invalid.concat(deny.invalid);
    const errors = $('list-errors');
    if (invalid.length) {
      errors.textContent = 'Not a valid site: ' + invalid.join(', ') + '. Fix or remove these entries, then save again.';
      errors.hidden = false;
      return false;
    }
    errors.hidden = true;
    $('allow').value = allow.entries.join('\n');
    $('deny').value = deny.entries.join('\n');
    await save(Object.assign({}, settings, { allow: allow.entries, deny: deny.entries }), 'Lists saved');
    return true;
  }

  async function renderShortcuts() {
    const list = $('shortcuts');
    list.replaceChildren();
    const commands = await chrome.commands.getAll();
    for (const command of commands) {
      if (!command.description) continue;
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = command.description;
      const key = document.createElement(command.shortcut ? 'kbd' : 'span');
      key.textContent = command.shortcut || 'Not set';
      if (!command.shortcut) key.className = 'muted';
      li.append(label, key);
      list.append(li);
    }
  }

  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function bind() {
    $('enabled').addEventListener('change', (e) =>
      save(Object.assign({}, settings, { enabled: e.target.checked }), e.target.checked ? 'Dark mode on' : 'Paused everywhere')
    );
    $('respectDark').addEventListener('change', (e) => save(Object.assign({}, settings, { respectDark: e.target.checked }), 'Saved'));
    for (const radio of document.querySelectorAll('input[name="defaultMode"]')) {
      radio.addEventListener('change', () => save(Object.assign({}, settings, { defaultMode: radio.value }), 'Saved'));
    }

    const slide = () => renderPreview(Number($('brightness').value), Number($('contrast').value));
    const commit = () =>
      save(Object.assign({}, settings, { brightness: Number($('brightness').value), contrast: Number($('contrast').value) }), 'Saved');
    for (const id of ['brightness', 'contrast']) {
      $(id).addEventListener('input', slide);
      $(id).addEventListener('change', commit);
    }

    $('save-lists').addEventListener('click', saveLists);
    for (const id of ['allow', 'deny']) {
      $(id).addEventListener('input', renderCounts);
      $(id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          saveLists();
        }
      });
    }

    $('edit-shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

    $('forget-dark').addEventListener('click', async () => {
      await chrome.storage.local.remove(CACHE_KEY);
      renderDarkCount({});
      flash('Forgotten');
    });

    $('export').addEventListener('click', () => {
      const payload = { format: EXPORT_FORMAT, version: 1, settings };
      download('dark-mode-lite-settings.json', JSON.stringify(payload, null, 2) + '\n');
    });

    $('import-file').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const imported = sites.settingsFromExport(data, EXPORT_FORMAT);
        if (!imported) throw new Error('format');
        await save(imported, 'Settings imported');
      } catch (err) {
        flash('That file is not a Dark Mode Lite settings export');
      }
    });

    $('reset').addEventListener('click', async () => {
      if (!window.confirm('Reset all settings, lists and per-site values?')) return;
      await chrome.storage.local.clear();
      await load();
      flash('Everything reset');
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.settings) {
        settings = sites.withDefaults(changes.settings.newValue);
        render();
      }
      if (changes[CACHE_KEY]) renderDarkCount(changes[CACHE_KEY].newValue);
    });
  }

  bind();
  load().then(() => {
    document.body.dataset.ready = 'true';
  });
  renderShortcuts();
})();

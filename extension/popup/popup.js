'use strict';

(function () {
  const { sites } = window.DarkModeLite;
  const $ = (id) => document.getElementById(id);
  const SAVE_DELAY = 300;

  const ui = {
    host: $('host'),
    siteToggle: $('site-toggle'),
    reason: $('reason'),
    useDefault: $('use-default'),
    notice: $('notice'),
    noticeText: $('notice-text'),
    reload: $('reload'),
    adjust: $('adjust'),
    brightness: $('brightness'),
    contrast: $('contrast'),
    brightnessValue: $('brightness-value'),
    contrastValue: $('contrast-value'),
    adjustScope: $('adjust-scope'),
    resetAdjust: $('reset-adjust'),
    enabled: $('enabled'),
    shortcut: $('shortcut'),
    setShortcut: $('set-shortcut')
  };

  let tab = null;
  let state = null; // last answer from the page
  let saveTimer = 0;

  async function loadSettings() {
    const { settings } = await chrome.storage.local.get('settings');
    return sites.withDefaults(settings);
  }

  function saveSettings(settings) {
    return chrome.storage.local.set({ settings });
  }

  async function getTab() {
    const forced = new URLSearchParams(location.search).get('tabId');
    if (forced) return chrome.tabs.get(Number(forced)).catch(() => ({ id: Number(forced) }));
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    return active || null;
  }

  function send(message) {
    if (!tab || tab.id == null) return Promise.resolve(null);
    return chrome.tabs.sendMessage(tab.id, message).catch(() => null);
  }

  function showSliders(brightness, contrast, custom) {
    ui.brightness.value = brightness;
    ui.contrast.value = contrast;
    ui.brightnessValue.textContent = brightness + '%';
    ui.contrastValue.textContent = contrast + '%';
    ui.adjustScope.textContent = custom ? 'Custom values for this site' : 'Using your default values';
    ui.resetAdjust.hidden = !custom;
  }

  function render(settings) {
    ui.enabled.checked = settings.enabled;
    if (!state) return;
    ui.host.textContent = state.host;
    ui.siteToggle.disabled = false;
    ui.siteToggle.checked = state.enabled;
    ui.reason.textContent = state.description || '';
    // Offer to drop an exact entry for this host (wildcard rules are edited in the options).
    const exact = settings.allow.includes(state.host) || settings.deny.includes(state.host);
    ui.useDefault.hidden = !exact;
    ui.adjust.disabled = false;
    showSliders(state.brightness, state.contrast, state.custom);
  }

  /** Updates the cached state after a settings change made here, without waiting for the page. */
  function recompute(settings) {
    if (!state) return;
    const decision = sites.decide(settings, state.host, state.pageIsDark);
    const adjust = sites.getAdjust(settings, state.host);
    state = Object.assign({}, state, decision, {
      pattern: decision.pattern || null,
      description: sites.describe(decision),
      brightness: adjust.brightness,
      contrast: adjust.contrast,
      custom: adjust.custom
    });
  }

  // Without the "tabs" permission the popup cannot see the tab's address, so
  // one message covers both cases where the page does not answer.
  function showNotice() {
    ui.notice.hidden = false;
    ui.host.textContent = 'This page';
    ui.noticeText.textContent =
      'Dark mode cannot run on this page. Browser pages and the extension store are off limits to every extension. ' +
      'If this is a normal website that was open before the extension was installed or updated, reload it.';
    ui.reload.hidden = false;
  }

  async function showShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      const cmd = commands.find((c) => c.name === 'toggle-site');
      if (cmd && cmd.shortcut) {
        ui.shortcut.textContent = cmd.shortcut;
        ui.shortcut.hidden = false;
        ui.shortcut.title = 'Toggles dark mode on the current site';
        ui.setShortcut.textContent = 'Change';
      }
    } catch (e) {
      /* commands API unavailable: keep the link */
    }
  }

  async function init() {
    let settings = await loadSettings();
    tab = await getTab();
    state = await send({ type: 'dml:state' });
    if (!state) showNotice();
    render(settings);
    showShortcut();
    document.body.dataset.ready = 'true';

    ui.siteToggle.addEventListener('change', async () => {
      const next = await send({ type: 'dml:toggle' });
      if (next) state = next;
      settings = await loadSettings();
      render(settings);
    });

    ui.useDefault.addEventListener('click', async () => {
      settings = sites.setSiteMode(await loadSettings(), state.host, 'default');
      await saveSettings(settings);
      recompute(settings);
      render(settings);
      ui.siteToggle.focus();
    });

    const sliderValues = () => ({ brightness: Number(ui.brightness.value), contrast: Number(ui.contrast.value) });
    const saveSliders = async () => {
      clearTimeout(saveTimer);
      const values = sliderValues();
      settings = sites.setAdjust(await loadSettings(), state.host, values);
      await saveSettings(settings);
      recompute(settings);
      // A slider moved while this was saving: leave it alone, its own save follows.
      const now = sliderValues();
      if (now.brightness !== values.brightness || now.contrast !== values.contrast) return;
      showSliders(state.brightness, state.contrast, state.custom);
    };
    const onSlide = () => {
      const values = sliderValues();
      ui.brightnessValue.textContent = values.brightness + '%';
      ui.contrastValue.textContent = values.contrast + '%';
      send({ type: 'dml:preview', values });
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveSliders, SAVE_DELAY);
    };
    for (const slider of [ui.brightness, ui.contrast]) {
      slider.addEventListener('input', onSlide);
      // Letting go of the slider saves at once: a click on the page closes the
      // popup, and a timer that is still waiting would never run.
      slider.addEventListener('change', saveSliders);
    }

    ui.resetAdjust.addEventListener('click', async () => {
      clearTimeout(saveTimer);
      settings = sites.setAdjust(await loadSettings(), state.host, null);
      await saveSettings(settings);
      recompute(settings);
      render(settings);
      ui.brightness.focus();
    });

    ui.enabled.addEventListener('change', async () => {
      settings = await loadSettings();
      settings.enabled = ui.enabled.checked;
      await saveSettings(settings);
      recompute(settings);
      render(settings);
    });

    ui.reload.addEventListener('click', () => {
      chrome.tabs.reload(tab.id);
      window.close();
    });

    $('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());
    ui.setShortcut.addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
  }

  init();
})();

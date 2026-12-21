// Runs in every http(s) page at document_start (top frame only). Reads the
// settings, decides whether this site should be dark, and adds or removes
// one <style> element plus an attribute on <html>. All of its CSS is gated
// on that attribute, so switching off leaves the page exactly as it was.
(function () {
  'use strict';

  var root = typeof self !== 'undefined' ? self : this;
  if (root.__darkModeLiteLoaded) return;
  root.__darkModeLiteLoaded = true;

  var lib = root.DarkModeLite;
  var sites = lib.sites;
  var detect = lib.detect;
  var filter = lib.filter;
  var color = lib.color;
  var doc = document;
  var win = window;

  var STYLE_ID = 'dark-mode-lite-style';
  var CACHE_KEY = 'darkHosts';
  var CACHE_MAX = 500;
  var THEME_DEBOUNCE = 400;
  var SCAN_DEBOUNCE = 300;

  var host = sites.normalizeHost(location.hostname);
  if (!host) return;

  var settings = null; // null until storage has answered
  var pageIsDark = null; // null until measured (or known from the cache)
  var canvas = null;
  var preview = null; // unsaved slider values from the popup
  var fullscreen = false;
  var decision = { enabled: false, reason: 'loading' };
  var style = doc.createElement('style');
  style.id = STYLE_ID;

  var scanObserver = null;
  var scanQueue = [];
  var changedEls = new Set();
  var scanTimer = 0;
  var themeTimer = 0;

  function noop() {}

  function getStyle(el) {
    return win.getComputedStyle(el);
  }

  function attachStyle() {
    var parent = doc.head || doc.documentElement;
    if (parent && style.parentNode !== parent) parent.appendChild(style);
  }

  function currentAdjust() {
    return preview || sites.getAdjust(settings || {}, host);
  }

  function render() {
    if (!settings) return;
    var html = doc.documentElement;
    if (!html) return;
    decision = sites.decide(settings, host, pageIsDark);
    if (decision.enabled && !fullscreen) {
      var adjust = currentAdjust();
      var css = filter.buildCss({ brightness: adjust.brightness, contrast: adjust.contrast, canvas: canvas });
      if (style.textContent !== css) style.textContent = css;
      attachStyle();
      if (!html.hasAttribute(filter.ATTR)) html.setAttribute(filter.ATTR, '');
      startScan();
    } else {
      if (html.hasAttribute(filter.ATTR)) html.removeAttribute(filter.ATTR);
      if (style.parentNode) style.parentNode.removeChild(style);
      stopScan();
    }
  }

  // ---- dark design detection ---------------------------------------------

  function remember(dark) {
    chrome.storage.local
      .get(CACHE_KEY)
      .then(function (data) {
        var cache = Object.assign({}, data[CACHE_KEY]);
        if (!!cache[host] === dark) return;
        delete cache[host];
        if (dark) cache[host] = true;
        var keys = Object.keys(cache);
        while (keys.length > CACHE_MAX) delete cache[keys.shift()];
        var update = {};
        update[CACHE_KEY] = cache;
        return chrome.storage.local.set(update);
      })
      .catch(noop);
  }

  /** Reads the page's own colors, with dark mode switched off for that moment. */
  function measure() {
    var html = doc.documentElement;
    if (!html || !doc.body) return;
    var wasOn = html.hasAttribute(filter.ATTR);
    if (wasOn) html.removeAttribute(filter.ATTR);
    try {
      var result = detect.detectPageIsDark(doc);
      canvas = color.toCss(detect.canvasColor(doc));
      if (pageIsDark !== result.dark) {
        pageIsDark = result.dark;
        remember(result.dark);
      }
    } catch (e) {
      // Leave the previous answer in place.
    } finally {
      if (wasOn) html.setAttribute(filter.ATTR, '');
    }
  }

  function refresh() {
    measure();
    render();
  }

  /** Sites that switch their own theme (a toggle on html/body, or the OS setting) are measured again. */
  function watchTheme() {
    var observer = new MutationObserver(function (records) {
      var relevant = records.some(function (r) {
        return r.attributeName !== filter.ATTR && r.attributeName !== filter.BG_ATTR;
      });
      if (!relevant) return;
      clearTimeout(themeTimer);
      themeTimer = setTimeout(refresh, THEME_DEBOUNCE);
    });
    observer.observe(doc.documentElement, { attributes: true });
    if (doc.body) observer.observe(doc.body, { attributes: true });
    if (win.matchMedia) {
      var media = win.matchMedia('(prefers-color-scheme: dark)');
      if (media.addEventListener) {
        media.addEventListener('change', function () {
          clearTimeout(themeTimer);
          themeTimer = setTimeout(refresh, THEME_DEBOUNCE);
        });
      }
    }
  }

  // ---- background images ---------------------------------------------------

  function flushScan() {
    scanTimer = 0;
    var queue = scanQueue;
    scanQueue = [];
    queue.forEach(function (node) {
      if (node.isConnected) filter.markBackgrounds(node, getStyle, 2000);
    });
    var changed = Array.from(changedEls).slice(0, 2000);
    changedEls.clear();
    changed.forEach(function (el) {
      if (el.isConnected) filter.updateBackground(el, getStyle);
    });
  }

  function startScan() {
    if (scanObserver || !doc.body) return;
    scanQueue.push(doc.body);
    scanTimer = setTimeout(flushScan, 0);
    scanObserver = new MutationObserver(function (records) {
      records.forEach(function (r) {
        if (r.type === 'attributes') changedEls.add(r.target);
        for (var i = 0; i < r.addedNodes.length; i++) {
          if (r.addedNodes[i].nodeType === 1) scanQueue.push(r.addedNodes[i]);
        }
      });
      if ((scanQueue.length || changedEls.size) && !scanTimer) scanTimer = setTimeout(flushScan, SCAN_DEBOUNCE);
    });
    // Lazy loaders and sliders set background images on elements that are already there.
    scanObserver.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  }

  function stopScan() {
    if (!scanObserver) return;
    scanObserver.disconnect();
    scanObserver = null;
    clearTimeout(scanTimer);
    scanTimer = 0;
    scanQueue = [];
    changedEls.clear();
    filter.unmarkBackgrounds(doc);
  }

  // ---- messages from the popup and the shortcut ---------------------------

  function snapshot() {
    var adjust = currentAdjust();
    return {
      host: host,
      enabled: decision.enabled,
      reason: decision.reason,
      pattern: decision.pattern || null,
      description: sites.describe(decision),
      pageIsDark: pageIsDark,
      brightness: adjust.brightness,
      contrast: adjust.contrast,
      custom: !!(settings && settings.siteAdjust[host])
    };
  }

  function toggle() {
    return chrome.storage.local.get('settings').then(function (data) {
      var next = sites.toggleSite(data.settings, host, pageIsDark);
      settings = next;
      preview = null;
      render();
      return chrome.storage.local.set({ settings: next }).then(snapshot);
    });
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string') return undefined;
    if (msg.type === 'dml:state') {
      sendResponse(snapshot());
    } else if (msg.type === 'dml:preview') {
      preview = msg.values ? sites.getAdjust(sites.setAdjust(settings || {}, host, msg.values), host) : null;
      render();
      sendResponse(snapshot());
    } else if (msg.type === 'dml:toggle') {
      toggle().then(sendResponse, function () {
        sendResponse(snapshot());
      });
      return true;
    }
    return undefined;
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local' || !changes.settings) return;
    settings = sites.withDefaults(changes.settings.newValue);
    preview = null;
    render();
  });

  // Fullscreen video and the root filter do not mix: pause while fullscreen.
  doc.addEventListener('fullscreenchange', function () {
    fullscreen = !!doc.fullscreenElement;
    render();
  });

  // ---- start ----------------------------------------------------------------

  chrome.storage.local
    .get(['settings', CACHE_KEY])
    .then(function (data) {
      var cache = data[CACHE_KEY] || {};
      if (pageIsDark === null && cache[host]) pageIsDark = true;
      settings = sites.withDefaults(data.settings);
      render();
    })
    .catch(function () {
      settings = sites.withDefaults({});
      render();
    });

  function onReady() {
    refresh();
    watchTheme();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', onReady, { once: true });
  else onReady();
  // Late stylesheets and web fonts can change the picture.
  win.addEventListener('load', refresh, { once: true });
})();

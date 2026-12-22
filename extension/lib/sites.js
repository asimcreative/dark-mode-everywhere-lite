// Settings model and per-site rules: which sites get dark mode, and with
// which brightness and contrast. Pure functions, shared by the content
// script, the popup, the options page and the unit tests.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.DarkModeLite = root.DarkModeLite || {}).sites = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LIMITS = {
    brightness: { min: 50, max: 150, step: 1 },
    contrast: { min: 50, max: 150, step: 1 }
  };

  var DEFAULTS = {
    enabled: true, // master switch: false pauses dark mode everywhere
    defaultMode: 'on', // what sites that are in neither list get
    respectDark: true, // leave sites alone that already use a dark design
    brightness: 100,
    contrast: 100,
    allow: [], // always dark
    deny: [], // never dark
    siteAdjust: {} // host -> { brightness, contrast }
  };

  var MAX_HOST_LENGTH = 253;

  function clamp(value, limit, fallback) {
    var n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(limit.max, Math.max(limit.min, n));
  }

  function stripWww(host) {
    return host.indexOf('www.') === 0 && host.length > 4 ? host.slice(4) : host;
  }

  /**
   * Turns whatever the user typed or the page reports ("https://www.Example.com:8080/path",
   * "Example.COM.", "café.example") into a bare lowercase host without "www.".
   * Returns '' for anything that is not a usable host name.
   */
  function normalizeHost(input) {
    var s = String(input == null ? '' : input).trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
    s = s.split(/[/?#]/)[0];
    var at = s.lastIndexOf('@');
    if (at !== -1) s = s.slice(at + 1);
    if (!s || s.length > MAX_HOST_LENGTH + 10) return '';
    var host;
    try {
      host = new URL('http://' + s).hostname;
    } catch (e) {
      return '';
    }
    host = host.replace(/\.$/, '');
    // "42" or "1.2" would silently become 0.0.0.42 / 1.0.0.2: only accept full IPv4 addresses.
    var typed = s.replace(/:\d*$/, '').replace(/\.$/, '');
    if (/^[\d.]+$/.test(typed) && typed !== host) return '';
    if (!host || host.length > MAX_HOST_LENGTH) return '';
    if (host.charAt(0) === '[') return host; // IPv6 literal
    if (!/^[a-z0-9.-]+$/.test(host) || host.indexOf('..') !== -1) return '';
    if (host.split('.').some(function (label) {
      return !label || label.length > 63 || label.charAt(0) === '-' || label.charAt(label.length - 1) === '-';
    })) return '';
    return stripWww(host);
  }

  /**
   * One list entry: "example.com" matches exactly that host (and its www.
   * twin), "*.example.com" matches example.com and every subdomain.
   */
  function normalizePattern(input) {
    var s = String(input == null ? '' : input).trim().toLowerCase();
    var wildcard = false;
    if (s.indexOf('*.') === 0) {
      wildcard = true;
      s = s.slice(2);
    } else if (s.charAt(0) === '.') {
      wildcard = true;
      s = s.slice(1);
    }
    if (s.indexOf('*') !== -1) return '';
    var host = normalizeHost(s);
    if (!host) return '';
    return wildcard ? '*.' + host : host;
  }

  /** Parses a textarea: one entry per line (commas and spaces work too), "#" starts a comment. */
  function parseList(text) {
    var entries = [];
    var invalid = [];
    String(text == null ? '' : text)
      .split(/\r?\n/)
      .forEach(function (line) {
        var hash = line.indexOf('#');
        if (hash !== -1) line = line.slice(0, hash);
        line.split(/[\s,;]+/).forEach(function (raw) {
          if (!raw) return;
          var pattern = normalizePattern(raw);
          if (!pattern) invalid.push(raw);
          else if (entries.indexOf(pattern) === -1) entries.push(pattern);
        });
      });
    return { entries: entries, invalid: invalid };
  }

  function sanitizeList(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (item) {
      if (typeof item !== 'string') return;
      var p = normalizePattern(item);
      if (p && out.indexOf(p) === -1) out.push(p);
    });
    return out;
  }

  /** How well a pattern matches a host: 0 = no match, higher = more specific. */
  function matchScore(pattern, host) {
    if (!pattern || !host) return 0;
    if (pattern.indexOf('*.') === 0) {
      var base = pattern.slice(2);
      if (host === base || host.slice(-(base.length + 1)) === '.' + base) return base.length + 1;
      return 0;
    }
    return pattern === host ? 10000 + pattern.length : 0;
  }

  /** The most specific matching rule. On a tie, "never" wins over "always". */
  function findRule(settings, host) {
    var best = null;
    [['deny', settings.deny], ['allow', settings.allow]].forEach(function (pair) {
      (pair[1] || []).forEach(function (pattern) {
        var score = matchScore(pattern, host);
        if (score && (!best || score > best.score)) best = { list: pair[0], pattern: pattern, score: score };
      });
    });
    return best ? { list: best.list, pattern: best.pattern } : null;
  }

  function withDefaults(stored) {
    var s = stored && typeof stored === 'object' ? stored : {};
    var adjust = {};
    if (s.siteAdjust && typeof s.siteAdjust === 'object') {
      Object.keys(s.siteAdjust).forEach(function (key) {
        var host = normalizeHost(key);
        var value = s.siteAdjust[key];
        if (!host || !value || typeof value !== 'object') return;
        adjust[host] = {
          brightness: clamp(value.brightness, LIMITS.brightness, DEFAULTS.brightness),
          contrast: clamp(value.contrast, LIMITS.contrast, DEFAULTS.contrast)
        };
      });
    }
    return {
      enabled: s.enabled !== false,
      defaultMode: s.defaultMode === 'off' ? 'off' : 'on',
      respectDark: s.respectDark !== false,
      brightness: clamp(s.brightness, LIMITS.brightness, DEFAULTS.brightness),
      contrast: clamp(s.contrast, LIMITS.contrast, DEFAULTS.contrast),
      allow: sanitizeList(s.allow),
      deny: sanitizeList(s.deny),
      siteAdjust: adjust
    };
  }

  /**
   * The settings inside an exported file, cleaned up, or null when the data is
   * not an export of this extension. A file whose "settings" is null, a list or
   * not an object must not pass: it would reset every setting to its default.
   */
  function settingsFromExport(data, format) {
    if (!data || typeof data !== 'object' || data.format !== format) return null;
    var s = data.settings;
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    return withDefaults(s);
  }

  /**
   * Should this page be dark? pageIsDark is true when the page already has a
   * dark design, false when it is light and null while that is not known yet.
   * Returns { enabled, reason, pattern? } where reason is one of
   * unsupported, paused, deny, allow, already-dark, default-on, default-off.
   */
  function decide(settings, host, pageIsDark) {
    var s = withDefaults(settings);
    var h = normalizeHost(host);
    if (!h) return { enabled: false, reason: 'unsupported' };
    if (!s.enabled) return { enabled: false, reason: 'paused' };
    var rule = findRule(s, h);
    if (rule && rule.list === 'deny') return { enabled: false, reason: 'deny', pattern: rule.pattern };
    if (rule && rule.list === 'allow') return { enabled: true, reason: 'allow', pattern: rule.pattern };
    if (s.respectDark && pageIsDark === true) return { enabled: false, reason: 'already-dark' };
    return s.defaultMode === 'on' ? { enabled: true, reason: 'default-on' } : { enabled: false, reason: 'default-off' };
  }

  function without(list, item) {
    return list.filter(function (x) {
      return x !== item;
    });
  }

  /** Puts a host on the "always" list ('on'), the "never" list ('off'), or on neither ('default'). */
  function setSiteMode(settings, host, mode) {
    var s = withDefaults(settings);
    var h = normalizeHost(host);
    if (!h) return s;
    s.allow = without(s.allow, h);
    s.deny = without(s.deny, h);
    if (mode === 'on') s.allow.push(h);
    else if (mode === 'off') s.deny.push(h);
    return s;
  }

  /**
   * Flips dark mode for one host. When removing the host's own entry is
   * enough to reach the new state, the lists are kept short that way;
   * otherwise the host is added to the matching list.
   */
  function toggleSite(settings, host, pageIsDark) {
    var s = withDefaults(settings);
    var want = !decide(s, host, pageIsDark).enabled;
    if (!s.enabled) {
      // Paused everywhere: switching a site on also resumes the extension.
      s.enabled = true;
      if (decide(s, host, pageIsDark).enabled === want) return s;
    }
    var plain = setSiteMode(s, host, 'default');
    if (decide(plain, host, pageIsDark).enabled === want) return plain;
    return setSiteMode(s, host, want ? 'on' : 'off');
  }

  /** Brightness and contrast for a host: its own values if set, else the defaults. */
  function getAdjust(settings, host) {
    var s = withDefaults(settings);
    var own = s.siteAdjust[normalizeHost(host)];
    return {
      brightness: own ? own.brightness : s.brightness,
      contrast: own ? own.contrast : s.contrast,
      custom: !!own
    };
  }

  /** Stores per-site values; values equal to the defaults (or null) remove the entry. */
  function setAdjust(settings, host, values) {
    var s = withDefaults(settings);
    var h = normalizeHost(host);
    if (!h) return s;
    var adjust = Object.assign({}, s.siteAdjust);
    if (!values) {
      delete adjust[h];
    } else {
      var next = {
        brightness: clamp(values.brightness, LIMITS.brightness, s.brightness),
        contrast: clamp(values.contrast, LIMITS.contrast, s.contrast)
      };
      if (next.brightness === s.brightness && next.contrast === s.contrast) delete adjust[h];
      else adjust[h] = next;
    }
    s.siteAdjust = adjust;
    return s;
  }

  var REASONS = {
    unsupported: 'Dark mode cannot run on this page.',
    paused: 'Paused on every site.',
    deny: 'Off: on your "never dark" list',
    allow: 'On: on your "always dark" list',
    'already-dark': 'This site already looks dark, so it is left as it is.',
    'default-on': 'On by default.',
    'default-off': 'Off by default.'
  };

  /** A short sentence for the popup that explains a decision. */
  function describe(decision) {
    if (!decision) return '';
    var text = REASONS[decision.reason] || '';
    if ((decision.reason === 'allow' || decision.reason === 'deny') && decision.pattern) {
      text += ' (' + decision.pattern + ').';
    } else if (decision.reason === 'allow' || decision.reason === 'deny') {
      text += '.';
    }
    return text;
  }

  return {
    LIMITS: LIMITS,
    DEFAULTS: DEFAULTS,
    normalizeHost: normalizeHost,
    normalizePattern: normalizePattern,
    parseList: parseList,
    matchScore: matchScore,
    findRule: findRule,
    withDefaults: withDefaults,
    settingsFromExport: settingsFromExport,
    decide: decide,
    setSiteMode: setSiteMode,
    toggleSite: toggleSite,
    getAdjust: getAdjust,
    setAdjust: setAdjust,
    describe: describe
  };
});

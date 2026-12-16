// Decides whether a page already has a dark design, by sampling the
// background behind a few points of the viewport. Works on the page's own
// styles: the content script switches its filter off while measuring.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.DarkModeLite = root.DarkModeLite || {}).detect = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var color = typeof module === 'object' && module.exports ? require('./color.js') : root.DarkModeLite.color;

  var WHITE = { r: 255, g: 255, b: 255, a: 1 };
  // Chromium paints a dark color-scheme canvas with this color.
  var DARK_CANVAS = { r: 18, g: 18, b: 18, a: 1 };
  // Viewport points to sample, as fractions of width and height.
  var POINTS = [
    [0.5, 0.5],
    [0.25, 0.3],
    [0.75, 0.3],
    [0.25, 0.75],
    [0.75, 0.75]
  ];
  var LIGHT_TEXT = 0.6;

  function styleGetter(doc, options) {
    if (options && options.getStyle) return options.getStyle;
    var win = doc.defaultView;
    return function (el) {
      return win.getComputedStyle(el);
    };
  }

  function safeStyle(getStyle, el) {
    try {
      return getStyle(el) || null;
    } catch (e) {
      return null;
    }
  }

  function bgOf(getStyle, el) {
    var st = el && safeStyle(getStyle, el);
    return st ? color.parseColor(st.backgroundColor) : null;
  }

  /** The browser's own canvas: dark only when the page opts into a dark color scheme that applies. */
  function defaultCanvas(doc, getStyle) {
    var win = doc.defaultView;
    var scheme = '';
    var st = doc.documentElement && safeStyle(getStyle, doc.documentElement);
    if (st && st.colorScheme && st.colorScheme !== 'normal') scheme = st.colorScheme;
    if (!scheme) {
      var metas = doc.getElementsByTagName('meta');
      for (var i = 0; i < metas.length; i++) {
        if (String(metas[i].getAttribute('name')).toLowerCase() === 'color-scheme') {
          scheme = String(metas[i].getAttribute('content') || '');
          break;
        }
      }
    }
    scheme = scheme.toLowerCase();
    if (!/\bdark\b/.test(scheme)) return WHITE;
    if (!/\blight\b/.test(scheme)) return DARK_CANVAS;
    var osDark = !!(win && win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches);
    return osDark ? DARK_CANVAS : WHITE;
  }

  /**
   * What fills the viewport behind all content. Like browsers do, the root
   * element's background is used, or the body's when the root has none.
   */
  function canvasColor(doc, options) {
    var getStyle = styleGetter(doc, options);
    var base = defaultCanvas(doc, getStyle);
    var htmlBg = bgOf(getStyle, doc.documentElement);
    var source = htmlBg && htmlBg.a > 0 ? htmlBg : bgOf(getStyle, doc.body);
    return source && source.a > 0 ? color.over(source, base) : base;
  }

  /** Composites the background colors of an elementsFromPoint() stack (topmost first) onto the canvas. */
  function backgroundOfStack(stack, getStyle, canvas, skip) {
    var layers = [];
    for (var i = 0; i < stack.length; i++) {
      var el = stack[i];
      if (skip.indexOf(el) !== -1) continue;
      var st = safeStyle(getStyle, el);
      if (!st || st.visibility === 'hidden' || st.opacity === '0') continue;
      var c = color.parseColor(st.backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a >= 0.99) break;
      }
    }
    var result = canvas;
    for (var j = layers.length - 1; j >= 0; j--) result = color.over(layers[j], result);
    return result;
  }

  /**
   * Returns { dark, samples, canvas, textLuminance }. samples are the
   * luminances of the backgrounds found at each viewport point.
   */
  function detectPageIsDark(doc, options) {
    var getStyle = styleGetter(doc, options);
    var win = doc.defaultView || {};
    var html = doc.documentElement;
    var body = doc.body;
    var canvas = canvasColor(doc, { getStyle: getStyle });
    var htmlBg = bgOf(getStyle, html);
    // html and body backgrounds are already part of the canvas color, except
    // a body background when the root has its own (then it only fills the body box).
    var skip = htmlBg && htmlBg.a > 0 ? [html] : [html, body];

    var samples = [];
    var w = win.innerWidth || 0;
    var h = win.innerHeight || 0;
    if (typeof doc.elementsFromPoint === 'function' && w > 0 && h > 0) {
      POINTS.forEach(function (p) {
        var stack = doc.elementsFromPoint(p[0] * w, p[1] * h) || [];
        samples.push(backgroundOfStack(stack, getStyle, canvas, skip));
      });
    }
    if (!samples.length) samples.push(backgroundOfStack(body ? [body] : [], getStyle, canvas, skip));

    var darkCount = samples.filter(color.isDark).length;
    var dark = darkCount * 2 > samples.length;

    // Light text over what looks like a light background means the real
    // background is an image or gradient the colors cannot show: a dark one.
    var textLum = null;
    var textSource = body ? safeStyle(getStyle, body) : null;
    var text = textSource ? color.parseColor(textSource.color) : null;
    if (text && text.a > 0.5) {
      textLum = color.luminance(text);
      if (!dark && textLum > LIGHT_TEXT) dark = true;
    }

    return {
      dark: dark,
      samples: samples.map(function (c) {
        return Math.round(color.luminance(c) * 1000) / 1000;
      }),
      canvas: color.toCss(canvas),
      textLuminance: textLum == null ? null : Math.round(textLum * 1000) / 1000
    };
  }

  return {
    canvasColor: canvasColor,
    detectPageIsDark: detectPageIsDark
  };
});

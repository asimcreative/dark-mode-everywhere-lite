// Builds the dark mode stylesheet: the whole page is inverted with a CSS
// filter (hue-rotate keeps colors close to their original hue), then photos,
// videos, canvases, embeds and background images are inverted a second time
// so they look the way they were made. SVG images are left inverted on
// purpose: they are almost always icons and logos that should follow the text.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.DarkModeLite = root.DarkModeLite || {}).filter = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ATTR = 'data-dark-mode-lite';
  var BG_ATTR = 'data-dark-mode-lite-bg';
  var INVERT = 'invert(1) hue-rotate(180deg)';
  var SVG_SRC = '[src*=".svg" i], [src^="data:image/svg" i]';

  // Elements that get their real colors back.
  var MEDIA = [
    'img:not(' + SVG_SRC + ')',
    'picture',
    'video',
    'canvas',
    'iframe',
    'embed',
    'object',
    'svg image',
    '[' + BG_ATTR + ']'
  ];

  function pct(value) {
    var n = Math.round(Number(value));
    return Number.isFinite(n) ? n / 100 : 1;
  }

  /**
   * CSS text for the given brightness and contrast (percent). canvas is
   * the color to paint behind the page (the page's own background) so that
   * pages without one do not invert to a transparent hole.
   */
  function buildCss(options) {
    var o = options || {};
    var adjust = '';
    var b = pct(o.brightness == null ? 100 : o.brightness);
    var c = pct(o.contrast == null ? 100 : o.contrast);
    if (b !== 1) adjust += ' brightness(' + b + ')';
    if (c !== 1) adjust += ' contrast(' + c + ')';
    var media = ':is(' + MEDIA.join(', ') + ')';
    var lines = [
      'html[' + ATTR + '] {',
      '  filter: ' + INVERT + adjust + ' !important;',
      o.canvas ? '  background-color: ' + o.canvas + ' !important;' : '',
      '}',
      'html[' + ATTR + '] ' + media + ' {',
      '  filter: ' + INVERT + ' !important;',
      '}',
      // Media inside media (an <img> in a <picture>, a video in a
      // re-inverted banner) is already back to normal through its parent.
      'html[' + ATTR + '] ' + media + ' ' + media + ' {',
      '  filter: none !important;',
      '}'
    ];
    return lines.filter(Boolean).join('\n');
  }

  function isImageUrl(value) {
    return /url\(/i.test(value || '');
  }

  function isOnlySvg(value) {
    var urls = String(value).match(/url\([^)]*\)/gi) || [];
    return urls.length > 0 && urls.every(function (u) {
      return /\.svg\b|data:image\/svg/i.test(u);
    });
  }

  function hasRasterBackground(el, getStyle) {
    var st = null;
    try {
      st = getStyle(el);
    } catch (e) {
      st = null;
    }
    var bg = st && st.backgroundImage;
    return !!bg && bg !== 'none' && isImageUrl(bg) && !isOnlySvg(bg);
  }

  /**
   * Marks elements under root whose computed background is a raster image,
   * so the stylesheet can restore them. html and body are never marked:
   * restoring them would undo dark mode for the whole page. Returns the
   * number of elements newly marked. limit caps the work on huge pages.
   */
  function markBackgrounds(rootEl, getStyle, limit) {
    if (!rootEl || rootEl.nodeType !== 1) return 0;
    var doc = rootEl.ownerDocument;
    var max = limit || 5000;
    var seen = 0;
    var marked = 0;
    var walker = doc.createTreeWalker(rootEl, 1 /* SHOW_ELEMENT */);
    var el = rootEl;
    while (el && seen < max) {
      seen++;
      if (el !== doc.documentElement && el !== doc.body && !el.hasAttribute(BG_ATTR) && hasRasterBackground(el, getStyle)) {
        el.setAttribute(BG_ATTR, '');
        marked++;
      }
      el = walker.nextNode();
    }
    return marked;
  }

  /**
   * Checks one element again after its style or class changed: a lazy loader
   * may have set its background image, or a slider may have removed it.
   */
  function updateBackground(el, getStyle) {
    var doc = el.ownerDocument;
    if (el === doc.documentElement || el === doc.body) return;
    var marked = el.hasAttribute(BG_ATTR);
    if (hasRasterBackground(el, getStyle) === marked) return;
    if (marked) el.removeAttribute(BG_ATTR);
    else el.setAttribute(BG_ATTR, '');
  }

  /** Removes every background marker. */
  function unmarkBackgrounds(doc) {
    var list = doc.querySelectorAll('[' + BG_ATTR + ']');
    for (var i = 0; i < list.length; i++) list[i].removeAttribute(BG_ATTR);
    return list.length;
  }

  return {
    ATTR: ATTR,
    BG_ATTR: BG_ATTR,
    MEDIA: MEDIA,
    buildCss: buildCss,
    markBackgrounds: markBackgrounds,
    updateBackground: updateBackground,
    unmarkBackgrounds: unmarkBackgrounds
  };
});

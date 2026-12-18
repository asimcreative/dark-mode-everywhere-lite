// CSS color parsing and WCAG relative luminance, used to tell whether a
// page already has a dark design. Handles the forms getComputedStyle()
// returns in Chromium (rgb, rgba, color(srgb ...), color(display-p3 ...),
// oklab, oklch, lab, lch) plus hex, hsl and a few keywords.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.DarkModeLite = root.DarkModeLite || {}).color = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEYWORDS = {
    transparent: [0, 0, 0, 0],
    white: [255, 255, 255, 1],
    black: [0, 0, 0, 1],
    canvas: [255, 255, 255, 1],
    canvastext: [0, 0, 0, 1]
  };

  // Below this relative luminance a background counts as dark: about #6f6f6f.
  var DARK_LUMINANCE = 0.16;

  function clamp01(n) {
    return Math.min(1, Math.max(0, n));
  }

  function rgba(r, g, b, a) {
    return {
      r: Math.round(clamp01(r / 255) * 255),
      g: Math.round(clamp01(g / 255) * 255),
      b: Math.round(clamp01(b / 255) * 255),
      a: clamp01(a)
    };
  }

  /** A number, "50%" or "none" (treated as 0). percentBase scales percentages. */
  function num(token, percentBase) {
    if (token == null || token === 'none') return 0;
    var s = String(token);
    if (s.slice(-1) === '%') return (parseFloat(s) / 100) * percentBase;
    var n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function hueDegrees(token) {
    var s = String(token);
    var n = parseFloat(s);
    if (/turn$/.test(s)) return n * 360;
    if (/grad$/.test(s)) return n * 0.9;
    if (/rad$/.test(s)) return (n * 180) / Math.PI;
    return n;
  }

  /** "a b c / d", "a, b, c, d" or "a b c" -> { values: [a,b,c], alpha } */
  function splitArgs(body) {
    var alpha = '1';
    var parts;
    if (body.indexOf('/') !== -1) {
      var halves = body.split('/');
      alpha = halves[1].trim();
      parts = halves[0].trim().split(/[\s,]+/);
    } else {
      parts = body.trim().split(/\s*,\s*|\s+/);
      if (parts.length === 4) alpha = parts.pop();
    }
    return { values: parts, alpha: num(alpha, 1) };
  }

  function srgbFromLinear(c) {
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  function linearFromSrgb(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function fromOklab(L, a, b, alpha) {
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    var m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    var s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    var r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    var g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    var bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    return rgba(srgbFromLinear(clamp01(r)) * 255, srgbFromLinear(clamp01(g)) * 255, srgbFromLinear(clamp01(bl)) * 255, alpha);
  }

  /** Linear-light XYZ (D65) to sRGB, clipped to the sRGB gamut. */
  function fromXyzD65(x, y, z, alpha) {
    var r = 3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z;
    var g = -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z;
    var b = 0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z;
    return rgba(srgbFromLinear(clamp01(r)) * 255, srgbFromLinear(clamp01(g)) * 255, srgbFromLinear(clamp01(b)) * 255, alpha);
  }

  /** CIE Lab (D50, as CSS lab() and lch() use) to sRGB. */
  function fromLab(L, a, b, alpha) {
    var e = 216 / 24389;
    var k = 24389 / 27;
    var fy = (L + 16) / 116;
    var fx = fy + a / 500;
    var fz = fy - b / 200;
    var xr = Math.pow(fx, 3) > e ? Math.pow(fx, 3) : (116 * fx - 16) / k;
    var yr = L > k * e ? Math.pow(fy, 3) : L / k;
    var zr = Math.pow(fz, 3) > e ? Math.pow(fz, 3) : (116 * fz - 16) / k;
    var x = (xr * 0.3457) / 0.3585;
    var y = yr;
    var z = (zr * (1 - 0.3457 - 0.3585)) / 0.3585;
    // Bradford adaptation from D50 to D65.
    return fromXyzD65(
      0.955473421488075 * x - 0.02309845494876471 * y + 0.06325924320057072 * z,
      -0.0283697093338637 * x + 1.0099953980813041 * y + 0.021041441191917323 * z,
      0.012314014864481998 * x - 0.020507649298898964 * y + 1.330365926242124 * z,
      alpha
    );
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = clamp01(s);
    l = clamp01(l);
    var k = function (n) {
      return (n + h / 30) % 12;
    };
    var a = s * Math.min(l, 1 - l);
    var f = function (n) {
      return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    };
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }

  /** Parses a CSS color string into { r, g, b, a } (0-255, alpha 0-1), or null. */
  function parseColor(input) {
    if (input == null) return null;
    var s = String(input).trim().toLowerCase();
    if (!s) return null;
    if (KEYWORDS[s]) return rgba.apply(null, KEYWORDS[s]);

    if (s.charAt(0) === '#') {
      var hex = s.slice(1);
      if (!/^[0-9a-f]+$/.test(hex)) return null;
      if (hex.length === 3 || hex.length === 4) hex = hex.replace(/./g, '$&$&');
      if (hex.length !== 6 && hex.length !== 8) return null;
      var v = parseInt(hex.slice(0, 6), 16);
      var alpha = hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1;
      return rgba((v >> 16) & 255, (v >> 8) & 255, v & 255, alpha);
    }

    var m = /^([a-z]+)\((.*)\)$/.exec(s);
    if (!m) return null;
    var fn = m[1];
    var body = m[2];

    if (fn === 'rgb' || fn === 'rgba') {
      var p = splitArgs(body);
      if (p.values.length !== 3) return null;
      var rgb = p.values.map(function (t) {
        return num(t, 255);
      });
      if (rgb.some(isNaN) || isNaN(p.alpha)) return null;
      return rgba(rgb[0], rgb[1], rgb[2], p.alpha);
    }

    if (fn === 'hsl' || fn === 'hsla') {
      var q = splitArgs(body);
      if (q.values.length !== 3) return null;
      var h = hueDegrees(q.values[0]);
      var sat = num(q.values[1], 1);
      var light = num(q.values[2], 1);
      // Unitless saturation/lightness (CSS Color 4) are 0-100.
      if (q.values[1].slice(-1) !== '%') sat /= 100;
      if (q.values[2].slice(-1) !== '%') light /= 100;
      if ([h, sat, light, q.alpha].some(isNaN)) return null;
      var c = hslToRgb(h, sat, light);
      return rgba(c[0], c[1], c[2], q.alpha);
    }

    if (fn === 'color') {
      var parts = body.trim().split(/\s+/);
      var space = parts.shift();
      if (space !== 'srgb' && space !== 'srgb-linear' && space !== 'display-p3') return null;
      var cs = splitArgs(parts.join(' '));
      if (cs.values.length !== 3) return null;
      var vals = cs.values.map(function (t) {
        return num(t, 1);
      });
      if (vals.some(isNaN) || isNaN(cs.alpha)) return null;
      if (space === 'srgb-linear') vals = vals.map(function (x) {
        return srgbFromLinear(clamp01(x));
      });
      if (space === 'display-p3') {
        // Same transfer curve as sRGB, wider primaries: go through XYZ.
        var lin = vals.map(linearFromSrgb);
        return fromXyzD65(
          0.4865709486482162 * lin[0] + 0.26566769316909306 * lin[1] + 0.1982172852343625 * lin[2],
          0.2289745640697488 * lin[0] + 0.6917385218365064 * lin[1] + 0.079286914093745 * lin[2],
          0.04511338185890264 * lin[1] + 1.043944368900976 * lin[2],
          cs.alpha
        );
      }
      return rgba(vals[0] * 255, vals[1] * 255, vals[2] * 255, cs.alpha);
    }

    if (fn === 'oklab' || fn === 'oklch') {
      var o = splitArgs(body);
      if (o.values.length !== 3) return null;
      var L = num(o.values[0], 1);
      if (isNaN(L) || isNaN(o.alpha)) return null;
      var A;
      var B;
      if (fn === 'oklab') {
        A = num(o.values[1], 0.4);
        B = num(o.values[2], 0.4);
      } else {
        var chroma = num(o.values[1], 0.4);
        var hue = o.values[2] === 'none' ? 0 : (hueDegrees(o.values[2]) * Math.PI) / 180;
        A = chroma * Math.cos(hue);
        B = chroma * Math.sin(hue);
      }
      if (isNaN(A) || isNaN(B)) return null;
      return fromOklab(L, A, B, o.alpha);
    }

    if (fn === 'lab' || fn === 'lch') {
      var w = splitArgs(body);
      if (w.values.length !== 3) return null;
      var labL = num(w.values[0], 100);
      if (isNaN(labL) || isNaN(w.alpha)) return null;
      var labA;
      var labB;
      if (fn === 'lab') {
        labA = num(w.values[1], 125);
        labB = num(w.values[2], 125);
      } else {
        var labC = num(w.values[1], 150);
        var labH = w.values[2] === 'none' ? 0 : (hueDegrees(w.values[2]) * Math.PI) / 180;
        labA = labC * Math.cos(labH);
        labB = labC * Math.sin(labH);
      }
      if (isNaN(labA) || isNaN(labB)) return null;
      return fromLab(labL, labA, labB, w.alpha);
    }

    return null;
  }

  /** WCAG 2 relative luminance, 0 (black) to 1 (white). */
  function luminance(c) {
    return (
      0.2126 * linearFromSrgb(c.r / 255) +
      0.7152 * linearFromSrgb(c.g / 255) +
      0.0722 * linearFromSrgb(c.b / 255)
    );
  }

  /** Paints a (possibly translucent) color over an opaque one. */
  function over(top, bottom) {
    var a = top.a;
    return rgba(top.r * a + bottom.r * (1 - a), top.g * a + bottom.g * (1 - a), top.b * a + bottom.b * (1 - a), 1);
  }

  function isDark(c) {
    return luminance(c) < DARK_LUMINANCE;
  }

  function toCss(c) {
    return c.a >= 1 ? 'rgb(' + c.r + ', ' + c.g + ', ' + c.b + ')' : 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + +c.a.toFixed(3) + ')';
  }

  return {
    DARK_LUMINANCE: DARK_LUMINANCE,
    parseColor: parseColor,
    luminance: luminance,
    over: over,
    isDark: isDark,
    toCss: toCss
  };
});

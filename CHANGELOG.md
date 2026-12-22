# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

### Fixed

- Options: importing a settings file whose `settings` entry is `null`, a list or not an object said "Settings imported" and silently reset every setting to its default. Such files are now refused with the "not a Dark Mode Lite settings export" message.

## 1.0.2 - 2026-12-21

### Fixed

- Dark design detection ignored backgrounds written as `lab()`, `lch()` or `color(display-p3 ...)`. Chromium returns those from `getComputedStyle` as written, the color parser returned nothing for them, and such a background counted as transparent, so a dark site styled that way could be inverted to light. They are now converted to sRGB (within 1 step of what Chromium paints).
- Popup: a brightness or contrast change was lost when the popup closed within 0.3 seconds of letting go of the slider, for example by clicking the page right away. The page kept showing the new values until the next reload. Letting go of a slider now saves at once.
- Background photos that a page sets after loading (lazy loading, carousels) stayed inverted like a film negative, because only newly added elements were checked. An element is now checked again when its `style` or `class` changes, and loses its marker when the photo is removed.

## 1.0.1 - 2026-12-16

### Fixed

- The README headline, badge and feature list and the demo page (`index.html`) said "one permission". They now state what the extension really needs: the `storage` permission and a content script on all http and https sites, which Chrome shows at install as "Read and change all your data on all websites".

### Added

- A test that keeps the README and the demo page from claiming "one permission" again.

## 1.0.0 - 2026-12-16

First public release.

### Added

- Dark mode for any website with one CSS filter on the page root (`invert(1) hue-rotate(180deg)`), applied at `document_start` to avoid a white flash.
- Smart media handling: photos, `<picture>`, video, canvas, iframes, embeds and raster background images are inverted back so they keep their real colors. SVG images are left to follow the text, because they are almost always icons and logos.
- Detection of sites that already have a dark design (sampled backgrounds, `color-scheme`, light body text), with a per-site memory so those sites do not flash on the next visit. Sites that switch their own theme are measured again.
- Brightness and contrast sliders (50% to 150%), as defaults in the options and per site from the popup, with live preview.
- "Always dark" and "never dark" lists with `*.example.com` wildcards, where the most specific entry wins.
- Popup with a per-site switch, a sentence explaining why a site is on or off, "use the default" and a pause-everywhere switch.
- Keyboard shortcut `Alt+Shift+D` to toggle the current site, and an optional shortcut to pause or resume everywhere. An "OFF" badge shows while paused.
- Options page with defaults, list editing with validation, per-site values, shortcut overview, settings export/import and reset.
- Fullscreen video is shown without the filter.
- Demo page (`index.html`) to try the extension and its preview without installing it.

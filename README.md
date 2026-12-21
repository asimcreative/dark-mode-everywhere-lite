# Dark Mode Everywhere Lite: dark mode extension for Chrome, Edge and Brave

Dark Mode Everywhere Lite is a free, open-source, lightweight dark mode extension for Chrome, Edge and Brave, built by [Muhammad Asim Saleem](https://www.asimsaleem.dev), that turns any website dark, keeps photos and video looking natural, and leaves sites that already have a dark theme alone. Per-site on/off, brightness and contrast sliders, allow and deny lists, and an `Alt+Shift+D` keyboard shortcut. It uses the `storage` permission and a content script that runs on all http and https sites, which Chrome shows at install as "Read and change all your data on all websites". No tracking, no network requests.

[![CI](https://github.com/asimcreative/dark-mode-everywhere-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/asimcreative/dark-mode-everywhere-lite/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Manifest V3](https://img.shields.io/badge/manifest-v3-5b4ff0.svg)](extension/manifest.json) [![Permissions: storage and all sites](https://img.shields.io/badge/permissions-storage%20%2B%20all%20sites-7b6cff.svg)](#permissions) [![Live demo](https://img.shields.io/badge/demo-live-17133a.svg)](https://asimcreative.github.io/dark-mode-everywhere-lite/)

**Live demo:** https://asimcreative.github.io/dark-mode-everywhere-lite/ (try the effect on a sample page, no install needed)

**Install:** `git clone https://github.com/asimcreative/dark-mode-everywhere-lite.git`, then load the `extension` folder unpacked ([steps below](#install)). It is not on the Chrome Web Store yet.

| Popup, light theme | Popup, dark theme |
| --- | --- |
| ![Dark Mode Everywhere Lite popup with the per-site switch, brightness and contrast sliders, the pause-everywhere switch and the Alt+Shift+D shortcut](docs/popup-light.png) | ![Dark Mode Everywhere Lite popup in dark theme](docs/popup-dark.png) |

![Dark Mode Everywhere Lite demo page with the extension popup and a sample website to try the dark mode filter on](docs/screenshot.png)

Most of the web is still bright white, which is hard on the eyes at night. Big dark mode extensions rewrite every color on the page and can slow sites down; the browser's forced dark flag cannot be switched per site. Dark Mode Everywhere Lite takes the simple, fast route: one CSS filter on the page, smart handling of media, and clear per-site control.

## Features

- **Dark mode on every site** with a single CSS filter (`invert(1) hue-rotate(180deg)`), applied as the page starts loading so there is no white flash.
- **Natural photos and video.** Images, `<picture>`, video, canvas, iframes, embeds and raster background images are inverted back, so they look the way they were made. SVG images are left to follow the text, because they are almost always icons and logos that would otherwise disappear.
- **Respects sites that are already dark.** The extension samples the page's background behind a few points of the screen and checks `color-scheme`. Dark sites (and sites whose own dark theme follows your system) are left untouched, and remembered so they do not flash on the next visit. Sites that switch their own theme are measured again.
- **Brightness and contrast sliders** from 50% to 150%: defaults in the options, or per site from the popup, with a live preview while you drag.
- **Allow and deny lists** ("always dark" and "never dark") with `*.example.com` wildcards. The most specific entry wins, so `*.google.com` on one list and `mail.google.com` on the other does what you expect.
- **Keyboard shortcuts:** `Alt+Shift+D` toggles the current site; an optional second shortcut pauses or resumes dark mode everywhere. The toolbar icon shows **OFF** while paused.
- **Explains itself.** The popup says why a site is dark or not: "On by default", "Off: on your never dark list (example.com)", "This site already looks dark".
- **Fullscreen video** is shown without the filter.
- **Backup:** export and import settings as JSON, or reset everything.
- **Private and small:** the `storage` permission plus a content script on all http and https sites (it has to run on every page to darken it), no network requests, no analytics, about 35 KB zipped, plain JavaScript with no build step.

## Install

The extension is not on a web store yet. Load it unpacked:

### Chrome or Brave

1. Download or clone this repository.
2. Open `chrome://extensions` (Brave: `brave://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `extension` folder.
5. Pin **Dark Mode Everywhere Lite** from the puzzle-piece menu.

### Microsoft Edge

1. Open `edge://extensions`.
2. Turn on **Developer mode** (left sidebar).
3. Click **Load unpacked** and select the `extension` folder.

Tabs that were already open before installing need a reload. To update, pull the latest code and click the reload icon on the extension's card.

## Usage

| What you want | How |
| --- | --- |
| Turn dark mode off (or on) for the site you are on | Press `Alt+Shift+D`, or click the toolbar icon and use **Dark mode on this site** |
| Make a site a bit brighter or softer | Popup sliders: the values are saved for that site only. **Reset** goes back to your defaults |
| Change brightness and contrast for all sites | Options page, **Default brightness and contrast** |
| Stop the extension for a while | Popup **Dark mode everywhere** switch, or assign a key to "Pause or resume dark mode everywhere" |
| Only darken a few chosen sites | Options: **Normal by default**, then add the sites to **Always dark** |
| Undo a per-site choice | Popup: **Use the default for this site** |

### How it decides

For each page, the first matching rule wins:

1. Paused everywhere: off.
2. The most specific matching list entry: "never dark" means off, "always dark" means on. On a tie, "never" wins.
3. The site already looks dark (and "Leave sites that are already dark alone" is on): off.
4. Otherwise the default: dark by default, or normal by default.

Toggling a site from the popup or the shortcut keeps your lists short: if removing the site's own entry already gives the result you asked for, that is all it does; otherwise the site is added to the matching list.

### List syntax

```text
# comments start with #
example.com          # example.com and www.example.com
*.example.org        # example.org and every subdomain
https://docs.example.net/page   # pasted URLs are reduced to the host
```

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt+Shift+D` | Toggle dark mode on the current site |
| (not set) | Pause or resume dark mode everywhere |

Change or add shortcuts at `chrome://extensions/shortcuts` (the options page has a button for it).

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `storage` | Saves your settings, lists and per-site values on your device. |
| Content script on `http://*/*` and `https://*/*` | Dark mode has to be applied as each page starts loading, on every site. Chrome lists this as "Read and change all your data on all websites". The script only reads the host name and the page's background colors, and adds one stylesheet. |

There is no `tabs`, `scripting`, `history`, `cookies` or network permission, and the content script never runs in iframes, on browser pages or on local files.

## Privacy

Nothing leaves your browser. Settings stay in local extension storage, there are no network requests, no analytics and no remote code. Details are in [PRIVACY.md](PRIVACY.md).

## How it works

1. `content/content.js` runs at `document_start` on every web page (top frame), with the pure helpers in `lib/` loaded before it.
2. It reads your settings from `chrome.storage.local` and decides with `sites.decide()` whether the site should be dark.
3. When it should, it adds one `<style>` element and a `data-dark-mode-lite` attribute on `<html>`. Every rule in that stylesheet is scoped to the attribute, so removing it restores the page exactly.
4. The stylesheet inverts the root element and inverts media a second time; media nested inside media is reset so nothing is inverted twice. A `MutationObserver` marks new elements with raster background images, and checks an element again when its `style` or `class` changes (lazy loaders, sliders).
5. After the DOM is ready (and again on `load`), `detect.detectPageIsDark()` samples the background at five points of the viewport with `elementsFromPoint`, composites translucent layers, considers `color-scheme` and light body text, and votes. Our own styles are switched off while measuring.
6. The popup and the shortcut talk to the content script with `chrome.runtime` messages; settings changes reach every open tab through `chrome.storage.onChanged`.

## Limitations

- **Filter-based, not color-by-color.** Inversion is fast and works on any site, but colors are inverted, not redesigned. Brand colors come out close to their hue, not identical. Emoji and colorful inline SVG artwork are inverted along with the text.
- **SVG images are treated as icons.** An SVG illustration or photo-like SVG will appear inverted. Add the site to "never dark" if that matters.
- **Detection is a heuristic.** A page that is dark only in one area, or uses a dark background image without matching text colors, may be misjudged. The lists always override detection.
- **Iframes** are shown with their original colors, not darkened separately.
- **Brief flash on first visit to a dark site.** Until the page is measured once, a dark site may be inverted for a moment. After that it is remembered.
- **Some pages are off limits** to every extension: browser pages (`chrome://`, `edge://`), the extension stores and the built-in PDF viewer. Local `file://` pages are not supported.

## FAQ

### What data does the extension read, and does it send anything?

The content script runs on all http and https sites so it can darken pages before they are painted. It reads only the page's colors (to tell whether a site is already dark) and adds one stylesheet. It makes no network requests and has no analytics, and your settings and site lists stay in the browser's extension storage on this device.

### How do I install it from GitHub?

It is not on the Chrome Web Store yet. Download or clone this repository, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `extension` folder. Full steps are in [Install](#install).

### What are the keyboard shortcuts?

`Alt+Shift+D` turns dark mode off or on for the current site. You can assign a second shortcut to pause or resume dark mode everywhere. Both can be changed at `chrome://extensions/shortcuts`.

### Which browsers are supported?

Chrome, Edge and Brave version 105 or newer (Manifest V3). There is no Firefox build yet; see the last question.

### Does it slow pages down?

The work per page is one stylesheet and one measurement of a few points. Background images are found with a capped scan when the page loads and as new content arrives. A CSS filter is composited by the GPU.

### Why do some images look inverted?

SVG images and icons are intentionally left to follow the text color. If a photo looks inverted, it is probably an SVG or drawn with CSS; add the site to "never dark" or open an issue with the address.

### Can I make only a few sites dark?

Yes: in the options choose **Normal by default**, then list the sites under **Always dark**, or press `Alt+Shift+D` on them.

### Does it sync between my computers?

No. Settings stay on the device. Use **Export settings** and **Import settings** to copy them.

### Does it work in Firefox?

Not yet. The code is plain WebExtension JavaScript, so a Firefox build is on the roadmap.

## Development

Requirements: Node 22 or newer.

```bash
npm install
npm test          # unit tests (node:test + jsdom)
npm run smoke     # end-to-end test in Chromium via Playwright
npm run icons     # re-render extension/icons from assets/icon.svg
npm run zip       # build dist/dark-mode-everywhere-lite-<version>.zip
```

There is no build step: the files in `extension/` are what the browser loads.

### Project layout

```text
extension/
  manifest.json       Manifest V3
  background.js       shortcuts and the paused badge
  content/content.js  applies dark mode on each page
  lib/sites.js        settings, lists, wildcards, decide(), toggleSite()
  lib/color.js        CSS color parsing (rgb, hex, hsl, color(srgb), color(display-p3), oklab, oklch, lab, lch) and luminance
  lib/detect.js       "is this page already dark?"
  lib/filter.js       the stylesheet and background-image markers
  popup/, options/, ui/, icons/
index.html            live demo page (GitHub Pages)
assets/               icon source and the demo photo
scripts/              build-icons.js, zip.js, smoke.js
test/                 unit tests and the dark fixture page
```

### Tests

`npm test` covers host and wildcard parsing, rule precedence, toggling, per-site values, color parsing (including the `oklch()` colors Tailwind 4 uses), dark-page detection on jsdom documents, the stylesheet and background-image marking, and the real content script running in jsdom against an in-memory `chrome.storage`. A manifest test guards the permission list (`storage` only), the content script matches, every referenced file, the developer credit and the absence of network code.

`npm run smoke` serves `index.html` and a dark fixture page under two host names (`light.test` and `dark.test`, mapped to a local server), loads the unpacked extension in Playwright's Chromium, and checks the painted result from real screenshots (dark page background, photo still blue), dark-site detection and memory, the page switching its own theme, the popup switch, sliders, "use the default" and pause, the shortcut handler, the options page lists and defaults, settings export, the notice on a `chrome://` page, and the demo page at 360px. Set `HEADED=1` to watch, `SMOKE_SCREENSHOTS=<dir>` to save screenshots, or `CHROMIUM_PATH` to use a specific Chromium. Branded Google Chrome no longer accepts `--load-extension`, so use Playwright's Chromium (`npx playwright install chromium`).

## Roadmap

- Optional sepia and grayscale sliders.
- Per-site option to darken iframes.
- Firefox build.
- Chrome Web Store and Edge Add-ons listings.

Suggestions and pull requests are welcome. Please include a test with changes to `lib/`.

## License

[MIT](LICENSE) © 2026 Muhammad Asim Saleem.

Built by [Asim Saleem](https://www.asimsaleem.dev).

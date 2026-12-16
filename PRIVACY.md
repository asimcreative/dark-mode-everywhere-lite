# Privacy policy

_Last updated: 16 December 2026_

Dark Mode Everywhere Lite is a browser extension by Muhammad Asim Saleem. This policy explains what it does with data. The short version: **it collects nothing and sends nothing anywhere.**

## What the extension reads

To make a page dark before it is painted, a small content script runs on every `http` and `https` page you open (top frame only). On each page it:

- reads the page's host name (for example `example.com`) to look up your site rules, and
- reads the computed background and text colors of the page to decide whether the site already has a dark design.

It does not read page text, form fields, passwords, cookies or your browsing history, and it does not run on browser pages (`chrome://`, `edge://`), the extension stores or local files.

## What it changes

When dark mode is on for a site, the extension adds one `<style>` element and a `data-dark-mode-lite` attribute to the page, and marks elements with raster background images with a `data-dark-mode-lite-bg` attribute. Switching dark mode off removes all of them.

## What is stored

Everything is kept in the extension's local storage on your device (`chrome.storage.local`). It is not synced and never leaves your browser:

- your settings: on/off, the default mode, whether to respect dark sites, default brightness and contrast,
- your "always dark" and "never dark" lists, and brightness/contrast values you set for individual sites,
- a list of up to 500 host names the extension found to be already dark, so they do not flash on your next visit. You can clear it from the options page ("Forget them").

"Export settings" saves these settings to a file you choose; "Reset everything" deletes them.

## What is never done

- No network requests: the extension contains no analytics, tracking, advertising or remote code.
- No data is sold, shared or transferred to the developer or anyone else.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Saves your settings and site lists on your device. |
| Content script on `http://*/*` and `https://*/*` | Applies dark mode as each page starts loading. Chrome shows this as "Read and change your data on all websites", because a dark mode that works everywhere has to run everywhere. It only reads colors and the host name, as described above. |

## Changes

If this policy changes, the new version will be published in this file in the project repository, with a new date at the top.

## Contact

Questions can be raised in the project's issue tracker: https://github.com/asimcreative/dark-mode-everywhere-lite/issues

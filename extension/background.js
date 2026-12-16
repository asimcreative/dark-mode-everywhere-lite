// Service worker: keyboard shortcuts and the "paused" badge.
'use strict';

importScripts('lib/sites.js');

const { sites } = self.DarkModeLite;

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
}

/** Asks the page's content script to flip dark mode for its site. Resolves to its new state, or null. */
async function toggleSite(tab) {
  if (!tab || tab.id == null) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: 'dml:toggle' });
  } catch (e) {
    // Browser pages, the Web Store, or a tab opened before install: nothing to toggle.
    return null;
  }
}

async function togglePause() {
  const { settings } = await chrome.storage.local.get('settings');
  const next = sites.withDefaults(settings);
  next.enabled = !next.enabled;
  await chrome.storage.local.set({ settings: next });
  return next.enabled;
}

async function updateBadge(settings) {
  const paused = !sites.withDefaults(settings).enabled;
  await chrome.action.setBadgeBackgroundColor({ color: '#5b4ff0' });
  await chrome.action.setBadgeText({ text: paused ? 'OFF' : '' });
  await chrome.action.setTitle({ title: paused ? 'Dark Mode Lite (paused everywhere)' : 'Dark Mode Lite' });
}

async function handleCommand(command, tab) {
  if (command === 'toggle-site') return toggleSite(tab || (await activeTab()));
  if (command === 'toggle-everywhere') return togglePause();
  return null;
}

chrome.commands.onCommand.addListener((command, tab) => {
  handleCommand(command, tab);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) updateBadge(changes.settings.newValue);
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get('settings').then(({ settings }) => updateBadge(settings));
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get('settings').then(({ settings }) => updateBadge(settings));
});

// Exposed for the end-to-end test, which cannot press real shortcut keys.
self.handleCommand = handleCommand;

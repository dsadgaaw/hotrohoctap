'use strict';

const DEFAULT_BLACKLIST = [
  'youtube.com',
  'facebook.com',
  'tiktok.com',
  'instagram.com',
  'threads.net',
  'x.com',
  'twitter.com',
  'reddit.com',
  'discord.com',
  'twitch.tv',
  'netflix.com',
  'y8.com',
  'poki.com'
];

const SAFE_STUDY_HOSTS = [
  'docs.google.com',
  'drive.google.com',
  'classroom.google.com'
];

const FIREBASE_BASES = [
  'https://app-hoc-tap-ee828-default-rtdb.firebaseio.com',
  'https://app-hoc-tap-ee828-default-rtdb.asia-southeast1.firebasedatabase.app'
];
const ALARM_NAME = 'focusos_guard_tick';

const createdTabIds = new Set();

function normalizeDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split(':')[0];
}

function getHostname(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase();
  } catch (e) {
    return '';
  }
}

function hostMatchesDomain(host, domain) {
  if (!host || !domain) return false;
  return host === domain || host.endsWith('.' + domain);
}

function isProtectedUrl(urlStr, state) {
  if (!urlStr) return true;
  if (/^(chrome|edge|about|chrome-extension|moz-extension):/i.test(urlStr)) return true;
  const host = getHostname(urlStr);
  if (!host) return true;
  if (SAFE_STUDY_HOSTS.some(function (d) { return hostMatchesDomain(host, d); })) return true;

  if (state.appTabUrl) {
    const appHost = getHostname(state.appTabUrl);
    if (appHost && host === appHost && urlStr.startsWith(state.appTabUrl.split('#')[0].split('?')[0])) return true;
  }
  if (state.studyUrl) {
    const studyHost = getHostname(state.studyUrl);
    if (studyHost && host === studyHost) return true;
  }
  return false;
}

function isActiveFocus(state) {
  if (!state || !state.isFocusing) return false;
  if (state.endsAt && Number(state.endsAt) > 0 && Date.now() >= Number(state.endsAt)) return false;
  return true;
}

async function getConfig() {
  const data = await chrome.storage.local.get(['focusState', 'blacklist', 'actionMode', 'syncId']);
  return {
    focusState: data.focusState || { isFocusing: false, studyUrl: '', blockType: 'study', endsAt: 0, appTabUrl: '' },
    blacklist: Array.isArray(data.blacklist) ? data.blacklist : DEFAULT_BLACKLIST.slice(),
    actionMode: data.actionMode === 'redirect' ? 'redirect' : 'close',
    syncId: String(data.syncId || '').trim()
  };
}

async function findStudyTab(state, excludeTabId) {
  const tabs = await chrome.tabs.query({});
  const studyBase = state.studyUrl ? state.studyUrl.split('#')[0] : '';
  const appBase = state.appTabUrl ? state.appTabUrl.split('#')[0].split('?')[0] : '';

  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    if (t.id === excludeTabId) continue;
    const u = t.url || t.pendingUrl || '';
    if (studyBase && u.startsWith(studyBase)) return t;
  }
  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    if (t.id === excludeTabId) continue;
    const u = t.url || t.pendingUrl || '';
    if (appBase && u.startsWith(appBase)) return t;
  }
  return null;
}

async function enforceTab(tab, candidateUrl, isNewTab) {
  if (!tab || typeof tab.id !== 'number') return;
  const cfg = await getConfig();
  const state = cfg.focusState;
  if (!isActiveFocus(state)) return;

  const url = candidateUrl || tab.pendingUrl || tab.url || '';
  if (!url || isProtectedUrl(url, state)) return;

  const host = getHostname(url);
  const blocked = cfg.blacklist.some(function (d) { return hostMatchesDomain(host, normalizeDomain(d)); });
  if (!blocked) return;

  const targetUrl = state.studyUrl || state.appTabUrl || '';
  const studyTab = await findStudyTab(state, tab.id);

  if (cfg.actionMode === 'close' && studyTab && (isNewTab || tab.id !== studyTab.id)) {
    chrome.tabs.remove(tab.id).catch(function () {});
    chrome.tabs.update(studyTab.id, { active: true }).catch(function () {});
    if (typeof studyTab.windowId === 'number') {
      chrome.windows.update(studyTab.windowId, { focused: true }).catch(function () {});
    }
    return;
  }

  if (targetUrl) {
    chrome.tabs.update(tab.id, { url: targetUrl }).catch(function () {});
  } else {
    chrome.tabs.remove(tab.id).catch(function () {});
  }
}

async function sweepAllTabs() {
  const cfg = await getConfig();
  if (!isActiveFocus(cfg.focusState)) return;
  const tabs = await chrome.tabs.query({});
  for (let i = 0; i < tabs.length; i++) {
    await enforceTab(tabs[i], tabs[i].pendingUrl || tabs[i].url, false);
  }
}

async function syncFallbackFromFirebase() {
  const cfg = await getConfig();
  if (!cfg.syncId) return;
  try {
    let res = null;
    for (let i = 0; i < FIREBASE_BASES.length; i++) {
      const url = FIREBASE_BASES[i] + '/apphoctap_sync_v1/' + encodeURIComponent(cfg.syncId) + '.json';
      const r = await fetch(url);
      if (r.status === 404) continue;
      res = r;
      break;
    }
    if (!res || !res.ok) return;
    const remote = await res.json();
    if (!remote || typeof remote !== 'object') return;
    if (remote.focusState && typeof remote.focusState.isFocusing === 'boolean') {
      const merged = Object.assign({}, cfg.focusState, remote.focusState);
      await chrome.storage.local.set({ focusState: merged });
      if (isActiveFocus(merged)) await sweepAllTabs();
    }
  } catch (e) {}
}

chrome.runtime.onInstalled.addListener(async function () {
  const data = await chrome.storage.local.get(['blacklist', 'actionMode']);
  const patch = {};
  if (!Array.isArray(data.blacklist)) patch.blacklist = DEFAULT_BLACKLIST.slice();
  if (!data.actionMode) patch.actionMode = 'close';
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});

chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener(async function (alarm) {
  if (!alarm || alarm.name !== ALARM_NAME) return;
  const cfg = await getConfig();
  if (cfg.focusState.isFocusing && cfg.focusState.endsAt && Date.now() >= Number(cfg.focusState.endsAt)) {
    const expired = Object.assign({}, cfg.focusState, { isFocusing: false });
    await chrome.storage.local.set({ focusState: expired });
  }
  await syncFallbackFromFirebase();
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === 'FOCUS_STATE' && msg.payload) {
    chrome.storage.local.get(['focusState']).then(async function (prev) {
      const wasFocusing = !!(prev.focusState && prev.focusState.isFocusing);
      await chrome.storage.local.set({ focusState: msg.payload });
      if (!wasFocusing && isActiveFocus(msg.payload)) await sweepAllTabs();
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg && msg.type === 'SYNC_NOW') {
    syncFallbackFromFirebase().then(function () { sendResponse({ ok: true }); });
    return true;
  }
  return false;
});

chrome.storage.onChanged.addListener(function (changes, area) {
  if (area !== 'local' || !changes.focusState) return;
  const oldVal = changes.focusState.oldValue || {};
  const newVal = changes.focusState.newValue || {};
  if (!oldVal.isFocusing && isActiveFocus(newVal)) {
    sweepAllTabs();
  }
});

chrome.tabs.onCreated.addListener(function (tab) {
  if (typeof tab.id === 'number') {
    createdTabIds.add(tab.id);
    setTimeout(function () { createdTabIds.delete(tab.id); }, 15000);
  }
  enforceTab(tab, tab.pendingUrl || tab.url, true);
});

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
  const url = changeInfo.url || tab.pendingUrl || tab.url;
  if (!url) return;
  enforceTab(tab, url, createdTabIds.has(tabId));
});

chrome.tabs.onActivated.addListener(function (activeInfo) {
  chrome.tabs.get(activeInfo.tabId).then(function (tab) {
    enforceTab(tab, tab.pendingUrl || tab.url, false);
  }).catch(function () {});
});

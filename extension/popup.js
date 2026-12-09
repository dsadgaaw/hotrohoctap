'use strict';

const DEFAULT_BLACKLIST = [
  'youtube.com', 'facebook.com', 'tiktok.com', 'instagram.com',
  'threads.net', 'x.com', 'twitter.com', 'reddit.com',
  'discord.com', 'twitch.tv', 'netflix.com', 'y8.com', 'poki.com'
];

let currentBlacklist = [];
let currentState = { isFocusing: false, studyUrl: '', endsAt: 0, appTabUrl: '' };

function cleanDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split(':')[0];
}

function fmtLeft(endsAt) {
  if (!endsAt || Number(endsAt) <= Date.now()) return '--:--';
  const sec = Math.max(0, Math.ceil((Number(endsAt) - Date.now()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function renderStatus() {
  const active = !!(currentState.isFocusing && (!currentState.endsAt || Number(currentState.endsAt) > Date.now()));
  const pill = document.getElementById('status-pill');
  pill.textContent = active ? 'ĐANG KHÓA TẬP TRUNG' : 'ĐANG NGHỈ';
  pill.className = active ? 'pill on' : 'pill off';
  document.getElementById('time-left').textContent = active ? fmtLeft(currentState.endsAt) : '--:--';
  const target = currentState.studyUrl || currentState.appTabUrl || '';
  document.getElementById('study-url-box').textContent = target ? ('Đích: ' + target) : 'Chưa gắn link bài học';
}

function renderBlacklist() {
  const wrap = document.getElementById('domain-list');
  wrap.innerHTML = '';
  currentBlacklist.forEach(function (domain) {
    const row = document.createElement('div');
    row.className = 'domain-item';
    const span = document.createElement('span');
    span.className = 'mono';
    span.textContent = domain;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-del';
    btn.textContent = 'Xóa';
    btn.addEventListener('click', function () {
      currentBlacklist = currentBlacklist.filter(function (d) { return d !== domain; });
      chrome.storage.local.set({ blacklist: currentBlacklist });
      renderBlacklist();
    });
    row.appendChild(span);
    row.appendChild(btn);
    wrap.appendChild(row);
  });
}

async function initPopup() {
  const data = await chrome.storage.local.get(['focusState', 'blacklist', 'actionMode', 'syncId']);
  currentState = data.focusState || currentState;
  currentBlacklist = Array.isArray(data.blacklist) ? data.blacklist : DEFAULT_BLACKLIST.slice();
  document.getElementById('action-mode').value = data.actionMode === 'redirect' ? 'redirect' : 'close';
  document.getElementById('sync-id-input').value = data.syncId || '';

  renderStatus();
  renderBlacklist();

  document.getElementById('action-mode').addEventListener('change', function () {
    chrome.storage.local.set({ actionMode: this.value });
  });

  document.getElementById('btn-add-domain').addEventListener('click', function () {
    const inp = document.getElementById('domain-input');
    const dom = cleanDomain(inp.value);
    if (!dom || currentBlacklist.indexOf(dom) !== -1) { inp.value = ''; return; }
    currentBlacklist.unshift(dom);
    chrome.storage.local.set({ blacklist: currentBlacklist });
    inp.value = '';
    renderBlacklist();
  });

  document.getElementById('btn-save-sync').addEventListener('click', function () {
    const sid = document.getElementById('sync-id-input').value.trim();
    chrome.storage.local.set({ syncId: sid }, function () {
      document.getElementById('sync-note').textContent = sid ? ('Đã lưu Sync ID: ' + sid) : 'Đã xóa Sync ID dự phòng';
      chrome.runtime.sendMessage({ type: 'SYNC_NOW' }).catch(function () {});
    });
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (changes.focusState) {
      currentState = changes.focusState.newValue || currentState;
      renderStatus();
    }
    if (changes.blacklist) {
      currentBlacklist = changes.blacklist.newValue || [];
      renderBlacklist();
    }
  });

  setInterval(renderStatus, 1000);
}

initPopup();

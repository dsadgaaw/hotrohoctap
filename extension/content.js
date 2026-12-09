(function () {
  'use strict';

  let lastSignature = '';

  function safeParse(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  function readFocusState() {
    let isFocusing = false;
    let studyUrl = '';
    let blockType = 'study';
    let endsAt = 0;

    // 1. Read from document.body.dataset
    const ds = document.body ? document.body.dataset : {};
    if (ds.isFocusing === 'true' || ds.focusing === 'true') isFocusing = true;
    if (ds.studyUrl) studyUrl = ds.studyUrl;
    if (ds.blockType) blockType = ds.blockType;
    if (ds.endsAt) endsAt = Number(ds.endsAt) || 0;

    // 2. Read from localStorage (aurastudy_focus_state, focusState, AppState, or flat keys)
    try {
      const auraState = safeParse(localStorage.getItem('aurastudy_focus_state')) || safeParse(localStorage.getItem('focusState'));
      if (auraState && typeof auraState === 'object') {
        if (typeof auraState.isFocusing === 'boolean') isFocusing = auraState.isFocusing;
        if (auraState.studyUrl) studyUrl = auraState.studyUrl;
        if (auraState.blockType) blockType = auraState.blockType;
        if (auraState.endsAt) endsAt = Number(auraState.endsAt) || 0;
      }
      const flatFocus = localStorage.getItem('isFocusing');
      if (flatFocus === 'true') isFocusing = true;
      else if (flatFocus === 'false' && !auraState) isFocusing = false;

      const flatUrl = localStorage.getItem('studyUrl');
      if (flatUrl && !studyUrl) studyUrl = flatUrl;

      const appState = safeParse(localStorage.getItem('AppState'));
      if (appState && appState.runtime && typeof appState.runtime.isFocusing === 'boolean' && !auraState) {
        isFocusing = appState.runtime.isFocusing;
      }
    } catch (e) {}

    return {
      isFocusing: !!isFocusing,
      studyUrl: String(studyUrl || '').trim(),
      blockType: String(blockType || 'study'),
      endsAt: Number(endsAt) || 0,
      appTabUrl: window.location.href,
      updatedAt: Date.now()
    };
  }

  function pushIfChanged(force) {
    const payload = readFocusState();
    const sig = [payload.isFocusing, payload.studyUrl, payload.blockType, payload.endsAt, payload.appTabUrl].join('|');
    if (!force && sig === lastSignature) return;
    lastSignature = sig;

    try {
      chrome.storage.local.set({ focusState: payload });
      chrome.runtime.sendMessage({ type: 'FOCUS_STATE', payload: payload }).catch(function () {});
    } catch (e) {}
  }

  // Observe DOM dataset mutations on document.body
  if (document.body && typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(function () { pushIfChanged(false); });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-is-focusing', 'data-focusing', 'data-study-url', 'data-block-type', 'data-ends-at']
    });
  }

  // Listen to storage events & custom window events
  window.addEventListener('storage', function () { pushIfChanged(false); });
  window.addEventListener('focusStateChanged', function () { pushIfChanged(true); });
  window.addEventListener('aurastudy:focus', function () { pushIfChanged(true); });

  // Initial sync + 1000ms periodic check
  pushIfChanged(true);
  setInterval(function () { pushIfChanged(false); }, 1000);
})();

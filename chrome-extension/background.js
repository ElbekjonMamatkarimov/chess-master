const DEFAULT_URL = "http://localhost:3000";
let creatingOffscreen = null;

async function ensureOffscreenDocument() {
  if (typeof chrome.runtime.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')],
    });
    if (contexts.length > 0) return;
  }

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  if (!chrome.offscreen || typeof chrome.offscreen.createDocument !== 'function') {
    throw new Error('Chrome offscreen API unavailable.');
  }

  creatingOffscreen = chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS'],
      justification: 'Run Stockfish 19 NNUE WebAssembly inside a dedicated Web Worker.',
    })
    .catch((err) => {
      if (!String(err && err.message).includes('Only a single offscreen')) {
        throw err;
      }
    });

  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'crown-tempo-analyze-selection',
    title: 'Analyze PGN / FEN in Crown & Tempo',
    contexts: ['selection'],
  });

  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }

  ensureOffscreenDocument().catch(() => {});
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'crown-tempo-analyze-selection' && info.selectionText) {
    const raw = info.selectionText.trim();
    const param = raw.includes('/') && raw.split(' ').length >= 4 ? 'fen' : 'pgn';
    chrome.storage.local.get(['studioUrl'], (res) => {
      const base = (res && res.studioUrl ? res.studioUrl : DEFAULT_URL).replace(/\/+$/, '');
      chrome.tabs.create({ url: base + '/?' + param + '=' + encodeURIComponent(raw) });
    });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return false;

  if (msg.type === 'CT_SF_GET_TELEMETRY') {
    (async () => {
      await ensureOffscreenDocument();
      const res = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'OFFSCREEN_SF_GET_TELEMETRY',
      });
      sendResponse(res);
    })().catch(() => {
      sendResponse({ ok: false, telemetry: null });
    });
    return true;
  }

  if (msg.type === 'CT_SF_STOP') {
    (async () => {
      await ensureOffscreenDocument();
      const res = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'OFFSCREEN_SF_STOP',
      });
      sendResponse(res || { ok: true });
    })().catch(() => {
      sendResponse({ ok: false });
    });
    return true;
  }

  if (msg.type === 'CT_SF_ANALYZE') {
    (async () => {
      await ensureOffscreenDocument();
      const sfRes = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'OFFSCREEN_SF_ANALYZE',
        fen: msg.fen,
        baseFen: msg.baseFen,
        movesUci: msg.movesUci,
        multiPv: msg.multiPv || 1,
        depth: msg.depth || 22,
        movetimeMs: typeof msg.movetimeMs === 'number' ? msg.movetimeMs : 1500,
        depthOnly: Boolean(msg.depthOnly),
        movetimeOnly: Boolean(msg.movetimeOnly),
        force: Boolean(msg.force),
      });
      sendResponse(sfRes);
    })().catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }

  return false;
});

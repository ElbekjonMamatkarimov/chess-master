const DEFAULT_URL = "http://localhost:3000";
const DEFAULT_SETTINGS = {
  masterEnabled: true,
  helpMoves: true,
  autoMove: false,
  autoMoveDelayMs: 650,
  mistakeGuard: true,
  threatAlert: true,
  liveEvalOverlay: true,
  assistDepth: 20,
  movetimePreset: 'auto_gear',
  studioUrl: DEFAULT_URL,
};

const PRESET_LABELS = {
  auto_gear: 'Auto Clock Gear',
  fast_500: 'Fast 500ms',
  tournament_1500: 'Tournament 1500ms',
  grandmaster_3000: 'Grandmaster 3000ms',
  depth_22: 'Depth 22',
};

let settings = { ...DEFAULT_SETTINGS };
let detectedThreads = 1;

const elMaster = document.getElementById('opt-master');
const elHelp = document.getElementById('opt-help');
const elAuto = document.getElementById('opt-automove');
const elDelay = document.getElementById('opt-delay');
const elDelayVal = document.getElementById('delay-val');
const elMistake = document.getElementById('opt-mistake');
const elThreat = document.getElementById('opt-threat');
const elEval = document.getElementById('opt-eval');
const elBadge = document.getElementById('active-badge');
const elMultiPvBadge = document.getElementById('multipv-badge');
const elPresetVal = document.getElementById('preset-val');
const elReadoutDepth = document.getElementById('readout-depth');
const elReadoutNps = document.getElementById('readout-nps');
const elReadoutEval = document.getElementById('readout-eval');
const elStatus = document.getElementById('action-status');
const elUrl = document.getElementById('studio-url');
const elLiveLines = document.getElementById('live-lines');
const elBoardDot = document.getElementById('board-dot');
const elBoardLabel = document.getElementById('board-status-label');
const elAutoPill = document.getElementById('automove-status-pill');

function getBaseUrl() {
  return (elUrl.value.trim() || DEFAULT_URL).replace(/\/+$/, '');
}

function setStatus(msg, isError = false) {
  elStatus.textContent = msg;
  elStatus.className = isError ? 'status error' : 'status';
}

function normalizePreset(p) {
  return PRESET_LABELS[p] ? p : 'auto_gear';
}

function formatNps(nps) {
  if (!nps || !Number.isFinite(nps)) return '— n/s';
  if (nps >= 1000000) return (nps / 1000000).toFixed(2) + 'M n/s';
  if (nps >= 1000) return Math.round(nps / 1000) + 'k n/s';
  return nps + ' n/s';
}

function formatEval(scoreCp, mateIn) {
  if (mateIn !== undefined && mateIn !== 0) {
    return (mateIn > 0 ? 'M' : '-M') + Math.abs(mateIn);
  }
  if (typeof scoreCp !== 'number' || !Number.isFinite(scoreCp)) return '—';
  return (scoreCp >= 0 ? '+' : '') + (scoreCp / 100).toFixed(2);
}

function updateBoardStatusUi(status) {
  if (!elBoardLabel || !elBoardDot) return;
  if (status && status.detected) {
    elBoardDot.classList.add('found');
    const side = status.orientation === 'b' ? 'Black' : 'White';
    const clk = status.clockText ? ' · ' + status.clockText : '';
    const gear = status.gearLabel ? ' [' + status.gearLabel + ']' : '';
    elBoardLabel.textContent = status.boardLabel + ' (' + side + ')' + clk + gear;
  } else {
    elBoardDot.classList.remove('found');
    elBoardLabel.textContent = 'No chess board detected on active tab';
  }
}

function updateTelemetryReadout(data) {
  if (!data) return;
  if (typeof data.threads === 'number' && data.threads >= 1 && data.threads !== detectedThreads) {
    detectedThreads = data.threads;
    renderSettings();
  }
  if (data.boardStatus) {
    updateBoardStatusUi(data.boardStatus);
  }
  const depth = data.depth || data.depthReached;
  if (depth) {
    elReadoutDepth.textContent = 'D' + depth + (data.searching ? '…' : '');
  }
  if (data.nps !== undefined) {
    elReadoutNps.textContent = formatNps(data.nps);
  }
  if (data.bestEvalCp !== undefined || data.bestMateIn !== undefined) {
    elReadoutEval.textContent = formatEval(data.bestEvalCp, data.bestMateIn);
  }
}

function renderSettings() {
  settings.movetimePreset = normalizePreset(settings.movetimePreset);
  elMaster.checked = Boolean(settings.masterEnabled);
  elHelp.checked = Boolean(settings.helpMoves);
  elAuto.checked = Boolean(settings.autoMove);
  elDelay.value = String(settings.autoMoveDelayMs);
  elDelayVal.textContent = settings.autoMoveDelayMs + ' ms';
  elMistake.checked = Boolean(settings.mistakeGuard);
  elThreat.checked = Boolean(settings.threatAlert);
  elEval.checked = Boolean(settings.liveEvalOverlay);
  elUrl.value = settings.studioUrl || DEFAULT_URL;
  elBadge.textContent = settings.masterEnabled ? 'SF19 Active' : 'Paused';
  elBadge.className = settings.masterEnabled ? 'status-text on' : 'status-text';

  if (elAutoPill) {
    elAutoPill.textContent = settings.autoMove ? 'Auto: ON (PV1)' : 'Auto: OFF';
    elAutoPill.classList.toggle('active', Boolean(settings.autoMove));
  }

  const activePv = settings.autoMove ? 1 : settings.helpMoves ? 3 : 1;
  const threadTag = detectedThreads > 1 ? ' · ' + detectedThreads + 'T' : '';
  elMultiPvBadge.textContent = 'MultiPV ' + activePv + ' · Skill 20 · Hash 256' + threadTag;
  elPresetVal.textContent = PRESET_LABELS[settings.movetimePreset];
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-preset') === settings.movetimePreset);
  });
}

async function broadcastToTab(payload) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id) {
      return await chrome.tabs.sendMessage(tab.id, payload);
    }
  } catch {
    return null;
  }
  return null;
}

function saveAndSync() {
  chrome.storage?.local.set(settings);
  renderSettings();
  broadcastToTab({ type: 'CT_UPDATE_SETTINGS', settings });
}

async function pollBoardStatus() {
  const res = await broadcastToTab({ type: 'CT_GET_BOARD_STATUS' });
  if (res && res.ok && res.boardStatus) {
    updateBoardStatusUi(res.boardStatus);
  } else {
    updateBoardStatusUi(null);
  }
}

chrome.storage?.local.get(Object.keys(DEFAULT_SETTINGS), (res) => {
  settings = { ...DEFAULT_SETTINGS, ...(res || {}) };
  settings.movetimePreset = normalizePreset(settings.movetimePreset);
  renderSettings();
  pollTelemetry();
  pollBoardStatus();
  refreshTabLines(false);
});

chrome.runtime?.onMessage?.addListener((msg) => {
  if (msg && msg.type === 'CT_SF_TELEMETRY' && msg.telemetry) {
    updateTelemetryReadout(msg.telemetry);
  }
});

async function pollTelemetry() {
  try {
    const res = await chrome.runtime?.sendMessage?.({ type: 'CT_SF_GET_TELEMETRY' });
    if (res && res.ok && res.telemetry) {
      updateTelemetryReadout(res.telemetry);
    }
  } catch {
    // Ignore when worker not yet spun up
  }
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + target).classList.add('active');
  });
});

elMaster.addEventListener('change', () => { settings.masterEnabled = elMaster.checked; saveAndSync(); });
elHelp.addEventListener('change', () => { settings.helpMoves = elHelp.checked; saveAndSync(); });
elAuto.addEventListener('change', () => { settings.autoMove = elAuto.checked; saveAndSync(); });
if (elAutoPill) {
  elAutoPill.addEventListener('click', () => {
    settings.autoMove = !settings.autoMove;
    saveAndSync();
  });
}
elDelay.addEventListener('input', () => { settings.autoMoveDelayMs = Number(elDelay.value); saveAndSync(); });
elMistake.addEventListener('change', () => { settings.mistakeGuard = elMistake.checked; saveAndSync(); });
elThreat.addEventListener('change', () => { settings.threatAlert = elThreat.checked; saveAndSync(); });
elEval.addEventListener('change', () => { settings.liveEvalOverlay = elEval.checked; saveAndSync(); });

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    settings.movetimePreset = normalizePreset(btn.getAttribute('data-preset'));
    settings.assistDepth = settings.movetimePreset === 'depth_22' ? 22 : 20;
    saveAndSync();
  });
});

elUrl.addEventListener('change', () => {
  settings.studioUrl = getBaseUrl();
  saveAndSync();
});

document.getElementById('open-sidepanel').addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ tabId: tab.id });
      window.close();
    }
  } catch {
    chrome.tabs.create({ url: getBaseUrl() + '/?autostart=1' });
  }
});

document.getElementById('play-best-now').addEventListener('click', async () => {
  setStatus('Calculating MultiPV 1 (' + PRESET_LABELS[settings.movetimePreset] + ')...');
  const res = await broadcastToTab({
    type: 'CT_PLAY_BEST_NOW',
    movetimePreset: settings.movetimePreset,
  });
  if (res && res.ok) {
    updateTelemetryReadout(res);
    setStatus('Played: ' + res.from + '->' + res.to + ' (D' + (res.depthReached || 22) + ' · ' + formatNps(res.nps) + ')');
  } else {
    setStatus(res?.error || 'Open any active chess board on the current tab.', true);
  }
});

async function refreshTabLines(forceRefresh = true) {
  const res = await broadcastToTab({
    type: 'CT_GET_LIVE_ANALYSIS',
    movetimePreset: settings.movetimePreset,
    forceRefresh,
  });
  if (res && res.boardStatus) {
    updateBoardStatusUi(res.boardStatus);
  }
  if (res && res.ok) {
    updateTelemetryReadout(res);
    if (res.lines && res.lines.length > 0) {
      elLiveLines.innerHTML = res.lines
        .map((l, i) => {
          const sc = formatEval(l.scoreCp, l.mateIn);
          return '<div>' + (i + 1) + '. <strong>' + l.from + '→' + l.to + '</strong> · d' + (l.depth || res.depthReached || 20) + ' &nbsp; ' + sc + '</div>';
        })
        .join('');
    }
  }
}

document.getElementById('refresh-live').addEventListener('click', () => {
  pollBoardStatus();
  refreshTabLines(true);
});
setInterval(pollTelemetry, 750);
setInterval(pollBoardStatus, 1500);

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const path = btn.getAttribute('data-path') || '/?autostart=1';
    chrome.tabs.create({ url: getBaseUrl() + path });
  });
});

document.getElementById('analyze-manual').addEventListener('click', () => {
  const raw = document.getElementById('manual-input').value.trim();
  if (!raw) return;
  const param = raw.includes('/') && raw.split(' ').length >= 4 ? 'fen' : 'pgn';
  chrome.tabs.create({ url: getBaseUrl() + '/?' + param + '=' + encodeURIComponent(raw) });
});

document.getElementById('capture-tab').addEventListener('click', async () => {
  const res = await broadcastToTab({ type: 'CT_EXTRACT_PGN' });
  if (res && res.ok && res.value) {
    chrome.tabs.create({ url: getBaseUrl() + '/?' + res.type + '=' + encodeURIComponent(res.value) });
  } else {
    setStatus('No active game found on this tab.', true);
  }
});

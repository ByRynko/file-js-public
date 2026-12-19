// ==UserScript==
// @name         Neotopia Fishing Auto V3.15.7 + Auto Drop (Metode 1: Event Emitter)
// @namespace    neotopia-fishing-auto
// @version      3.15.7-m1-emitter
// @description  Auto fishing with offscreen best-bait summon on Start Auto and CustomEvent webhook emitter.
// @match        https://playneotopia.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const existingPanel = document.getElementById('neotopia-fishing-auto-panel');
  if (existingPanel) existingPanel.remove();

  const existingStyle = document.getElementById('neotopia-fishing-auto-style');
  if (existingStyle) existingStyle.remove();

  const CFG = {
    version: '3.15.7-M1-EVENT',
    eventName: 'nfa:security-alert',
    webhookReloadDelayMs: 900,
    castStorageKey: 'nfa3150-cast-points',
    markersHiddenKey: 'nfa-markers-hidden',
    doorCyclesStorageKey: 'nfa-door-cycles',
    dropEnabledStorageKey: 'nfa-drop-enabled',
    dropDoorThresholdStorageKey: 'nfa-drop-door-threshold',
    securityEnabledKey: 'nfa-security-enabled',
    panelSizeStorageKey: 'nfa-panel-size',
    panelMinWidthPx: 210,
    panelMaxWidthPx: 640,
    panelMinHeightPx: 140,
    panelMaxHeightRatio: 0.92,
    safetyWatchdogIntervalMs: 30,
    panelUpdateIntervalMs: 300,
    noGemsTimeoutMs: 10 * 60 * 1000,
    stallRecastTimeoutMs: 2 * 60 * 1000,
    sampleIntervalMs: 65,
    castTapGapMs: 450,
    doorTapGapMs: 450,
    biteWaitTimeoutMs: 120000,
    postCatchDelayMs: 1800,
    reelAbsentConfirmMs: 900,
    reelEntryTimeoutMs: 7000,
    doorRetryWaitMs: 6500,
    doorMaxTapAttempts: 3,
    worldTransitionMinMs: 4500,
    worldReadyTimeoutMs: 18000,
    worldQuietConfirmMs: 1000,
    autoCenterBandPx: 8,
    autoReleaseBandPx: 8,
    autoDirectionVelocityPx: 12,
    autoMaxHoldMs: 950,
    autoReversalWaitFrames: 3,
    autoMinSwitchMs: 130,
    autoMinTrackAgeMs: 240,
    autoMinConfidence: 0.58,
    motionBaseDeadbandPxPerSec: 10,
    motionMaxDeadbandPxPerSec: 26,
    motionHistorySize: 9,
    reelSelector: '.fishing-reel-meter',
    fishSelector: 'img',
    fishMin: 9,
    fishMax: 115,
    fishPreferredMin: 24,
    fishPreferredMax: 36,
    boxMinW: 28,
    boxMaxW: 230,
    boxMinH: 14,
    boxMaxH: 145,
    boxPreferredW: 68,
    boxPreferredH: 44,
    continuityRadius: 95,
    maxTrackGapMs: 650,
    progressStaleMs: 1500,
    reelStuckRecastMs: 35000,
    velocityAlpha: 0.35,
    catchScanIntervalMs: 500,
    catchEndGapMs: 1200,
    gemsSearchRadiusPx: 48,
    walkPulseMs: 180,
    walkIntervalMs: 1400,
    dropScanDelayMs: 6000,
    dropAfterScrollMs: 220,
    dropAfterSummonTapMs: 260,
    dropBeforeHoldMs: 220,
    dropHoldMs: 720,
    dropAfterSheetOpenMs: 320,
    dropAfterActionMs: 320,
    dropBetweenCyclesMs: 550,
    dropMaxItemsPerRun: 80
  };

  const CAL_KEYS = ['bait', 'water', 'price', 'punch', 'door'];

  const STOP_LABELS = {
    no_gems_timeout: 'keamanan aktif: tidak ada penambahan gems selama 10 menit (refresh halaman)',
    manual_stop: 'dihentikan manual oleh pengguna',
    water_tap_failed: 'gagal mengetuk area air (pemulihan otomatis)',
    bite_tap_failed: 'gagal mengetuk prompt gigitan (pemulihan otomatis)'
  };

  const BAIT_PRIORITY = [
    { name: 'eclips', score: 4, pattern: /eclips/i },
    { name: 'prism', score: 3, pattern: /prism/i },
    { name: 'glimme', score: 2, pattern: /glimme/i },
    { name: 'river', score: 1, pattern: /river/i }
  ];

  const SCAN_RULES = {
    bait: {
      selectors: [
        'button[class*="bait" i]',
        '[data-testid*="bait" i]',
        '[class*="bait-btn" i], [id*="bait" i]',
        'img[alt*="bait" i], img[src*="bait" i]',
        'img[alt*="eclips" i], img[alt*="prism" i], img[alt*="glimme" i], img[alt*="river" i]'
      ],
      keywords: /\b(eclips\w*|prism\w*|glimme\w*|river\w*|bait|umpan|tackle)\b/i,
      maxAreaRatio: 0.12
    }
  };

  const EXCLUDE_FISH_KEYWORDS = [
    'grub', 'bait', 'worm', 'lure', 'rod', 'wall mount', 'mount', 'key', 'phone',
    'menu.png', 'store.png', 'market.png', 'social.png', 'chat.png',
    'neotokens', 'punch-fist', 'dirt', 'wood', 'plank', 'chest', 'kelp', 'seaweed', 'seed'
  ];

  const FISH_KEYWORDS = [
    'fish', 'lanternfish', 'discus', 'tetra', 'goby', 'darter', 'perch', 'veiltail',
    'arowana', 'salmon', 'carp', 'bass', 'trout', 'eel', 'ray', 'shark',
    'moonveil', 'sunstripe', 'pebbleback', 'aurora'
  ];

  const BAIT_KEYWORDS = /\b(eclips\w*|prism\w*|glimme\w*|river\w*|bait|grub|worm|lure|umpan|tackle)\b/i;

  const ARROW_KEYS = {
    left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }
  };

  const now = () => performance.now();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const round = (n, d = 2) => Number.isFinite(n) ? Number(n.toFixed(d)) : null;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const ema = (prev, raw) => raw == null ? prev : (prev == null ? raw : CFG.velocityAlpha * raw + (1 - CFG.velocityAlpha) * prev);
  const formatNum = n => {
    if (!Number.isFinite(n)) return '0';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  const formatRuntime = ms => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };
  const formatCountdown = ms => {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };
  const formatLocalDateTime = (date = new Date()) => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const d = String(date.getDate()).padStart(2, '0');
    const m = months[date.getMonth()] || '';
    const y = date.getFullYear();
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `${d} ${m} ${y}, ${hh}.${mm}.${ss}`;
  };
  const rectOf = el => {
    const r = el.getBoundingClientRect();
    return {
      x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom,
      centerX: r.x + r.width / 2, centerY: r.y + r.height / 2
    };
  };
  const visible = el => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.02;
  };
  const inside = (r, outer, pad = 1) =>
    r.x >= outer.x - pad && r.y >= outer.y - pad &&
    r.right <= outer.right + pad && r.bottom <= outer.bottom + pad;
  const dist = (a, b) => Math.hypot(a.centerX - b.centerX, a.centerY - b.centerY);
  function median(values) {
    const a = values.filter(Number.isFinite).slice().sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function isValidPoint(pt) {
    return Boolean(
      pt &&
      typeof pt === 'object' &&
      Number.isFinite(pt.x) &&
      Number.isFinite(pt.y) &&
      pt.x >= 0 && pt.x <= 1 &&
      pt.y >= 0 && pt.y <= 1
    );
  }

  function sanitizeCastPoints(raw) {
    const out = { bait: null, water: null, price: null, punch: null, door: null };
    if (!raw || typeof raw !== 'object') return out;
    for (const k of CAL_KEYS) {
      if (isValidPoint(raw[k])) {
        out[k] = { x: clamp01(raw[k].x), y: clamp01(raw[k].y) };
      }
    }
    return out;
  }

  const state = {
    autoRunning: false,
    autoRunStartedAt: null,
    autoActiveAccumMs: 0,
    securityEnabled: true,
    lastGemGainAt: null,
    lastCycleActivityAt: null,
    lastReelProgressMoveAt: null,
    lastObservedProgress: null,
    recoveryCount: 0,
    dispatchRetryCount: 0,
    trackTimer: null,
    reel: null,
    fishTrack: null,
    boxTrack: null,
    lastProgress: null,
    lastProgressAt: null,
    motionVelocityHistory: [],
    autoHeld: false,
    autoHoldStartedAt: null,
    autoLastSwitchAt: 0,
    autoWaitFrames: 0,
    autoLastDirection: 'unknown',
    autoDispatching: false,
    autoPointerTarget: null,
    autoSawPositiveProgress: false,
    autoBiteTapped: false,
    autoReelAbsentSince: null,
    autoPhase: 'off',
    autoPhaseStartedAt: 0,
    doorAfterCatches: 5,
    catchesSinceDoor: 0,
    doorEntriesTotal: 0,
    doorsSinceDrop: 0,
    doorSequenceAttempts: 0,
    doorLastSequenceAt: 0,
    worldWaitStartedAt: 0,
    worldQuietSince: null,
    stopReason: '',
    reloadingPage: false,
    webhookSending: false,
    webhookLastStatus: 'EVENT',
    calibrationMode: null,
    calibrationMessage: '',
    castPoints: { bait: null, water: null, price: null, punch: null, door: null },
    scanSource: { bait: 'cal', punch: 'cal' },
    autoMinimizeOnRun: true,
    walkMode: 'off',
    walkDir: 'right',
    lastWalkAt: 0,
    walkReleaseTimer: null,
    catchActive: false,
    catchLastReadableAt: 0,
    lastGems: null,
    catchCount: 0,
    totalGems: 0,
    debug: { rawPrice: null, price: null },
    markersHidden: false,
    lastPanelRenderAt: 0,
    dropEnabled: true,
    dropDoorThreshold: 3,
    dropScanTimer: null,
    dropGeneration: 0,
    dropRunning: false,
    dropDroppedTotal: 0,
    dropLastScanCount: 0,
    dropLastError: '',
    baitSummonBusy: false
  };

  function getViewportSize() {
    const vv = window.visualViewport;
    const vw = Math.max(1, Math.round(vv?.width || document.documentElement.clientWidth || window.innerWidth || 1));
    const vh = Math.max(1, Math.round(vv?.height || document.documentElement.clientHeight || window.innerHeight || 1));
    return { vw, vh };
  }

  function getDeviceSummary() {
    const { vw, vh } = getViewportSize();
    const ua = navigator.userAgent || '';
    const isAndroid = /android/i.test(ua);
    const isIOS = /iphone|ipad|ipod/i.test(ua);
    const isMobile = isAndroid || isIOS || /mobile/i.test(ua) || vw <= 640;

    const device = isAndroid
      ? `Mobile / HP • Android (${vw}x${vh})`
      : isIOS
        ? `Mobile / HP • iOS (${vw}x${vh})`
        : isMobile
          ? `Mobile / HP (${vw}x${vh})`
          : `Desktop (${vw}x${vh})`;

    let platform = navigator.platform || 'Unknown';
    if (isAndroid && /aarch64|arm64/i.test(ua)) platform = 'Linux arm64';
    else if (isAndroid) platform = 'Linux armv8l';

    return { device, platform };
  }

  function getAutoRuntimeMs(t = now()) {
    const currentRunMs = state.autoRunning && state.autoRunStartedAt != null
      ? Math.max(0, t - state.autoRunStartedAt)
      : 0;
    return state.autoActiveAccumMs + currentRunMs;
  }

  function getSecurityRemainingMs(t = now()) {
    if (!state.securityEnabled || !state.autoRunning) return CFG.noGemsTimeoutMs;
    const anchor = state.lastGemGainAt ?? t;
    return Math.max(0, CFG.noGemsTimeoutMs - (t - anchor));
  }

  function buildSecurityEmbed({ reason = 'no_gems_timeout', testMode = false } = {}) {
    const t = now();
    const { device, platform } = getDeviceSummary();
    const runtimeStr = formatRuntime(getAutoRuntimeMs(t));
    const timeoutStr = formatCountdown(CFG.noGemsTimeoutMs);
    const localTime = formatLocalDateTime(new Date());
    const targetHost = (location.hostname || 'playneotopia.com').replace(/^www\./, '');

    const description = testMode
      ? `Simulasi alert keamanan: tidak ada penambahan **Gems** selama **${timeoutStr}**. Uji coba manual via CustomEvent.`
      : `Terdeteksi kondisi error/timeout: tidak ada penambahan **Gems** selama **${timeoutStr}**. Script akan melakukan **reload halaman** otomatis.`;

    return {
      username: 'Neotopia Security Guard',
      embeds: [
        {
          author: { name: '⚠️ SECURITY GUARD • RELOAD ALERT' },
          title: testMode
            ? '🧪 Test Webhook — AutoFishing Security Alert'
            : '🛑 AutoFishing Berhenti — Gems Tidak Bertambah',
          description,
          color: testMode ? 0x3b82f6 : 0xef4444,
          fields: [
            { name: '📱 Perangkat', value: `\`${device}\``, inline: false },
            { name: '⚙️ Platform', value: `\`${platform}\``, inline: false },
            { name: '🕒 Waktu Lokal', value: `\`${localTime}\``, inline: false },
            { name: '💎 Akumulasi Gems', value: `\`${formatNum(state.totalGems)}\``, inline: false },
            { name: '🐟 Tangkapan', value: `\`${formatNum(state.catchCount)}\``, inline: false },
            { name: '⏱️ Runtime', value: `\`${runtimeStr}\``, inline: false },
            { name: '🔄 Tindakan', value: `\`${testMode ? 'Test Webhook (CustomEvent)' : 'Reload Halaman'}\``, inline: false },
            { name: '🌐 Target Halaman', value: `[${targetHost}](${location.href})`, inline: false }
          ],
          footer: {
            text: `${testMode ? 'Simulasi test webhook' : 'Alert sebelum reload'} • ${reason} • ${CFG.version}`
          },
          timestamp: new Date().toISOString()
        }
      ]
    };
  }

  function emitWebhookEvent({ reason = 'no_gems_timeout', testMode = false } = {}) {
    const payload = buildSecurityEmbed({ reason, testMode });
    try {
      window.dispatchEvent(new CustomEvent(CFG.eventName, {
        detail: { reason, testMode, payload, sentAt: Date.now() }
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  window.addEventListener('nfa:webhook-status', (ev) => {
    const status = ev?.detail?.status;
    if (status) {
      state.webhookLastStatus = status;
      requestPanelUpdate(true);
    }
  });

  function testWebhookNow() {
    if (state.webhookSending) return;
    state.webhookSending = true;
    const ok = emitWebhookEvent({ reason: 'webhook_test', testMode: true });
    state.webhookLastStatus = ok ? 'EMITTED' : 'ERR_EVENT';
    state.calibrationMessage = ok
      ? 'Event webhook dikirim ke listener terpisah.'
      : 'Gagal memancarkan event webhook.';
    state.webhookSending = false;
    requestPanelUpdate(true);
  }

  function saveCastPoints() {
    const clean = sanitizeCastPoints(state.castPoints);
    state.castPoints = clean;
    try { window.__nfaCastBackup = JSON.parse(JSON.stringify(clean)); } catch (_) {}
    try { localStorage.setItem(CFG.castStorageKey, JSON.stringify(clean)); } catch (_) {}
  }

  function loadCastPoints() {
    let fromStorage = null;
    try {
      const raw = localStorage.getItem(CFG.castStorageKey);
      if (raw) fromStorage = sanitizeCastPoints(JSON.parse(raw));
    } catch (_) {}

    const fromBackup = sanitizeCastPoints(window.__nfaCastBackup);
    const merged = { bait: null, water: null, price: null, punch: null, door: null };
    for (const k of CAL_KEYS) {
      merged[k] = fromStorage?.[k] || fromBackup[k] || null;
    }
    state.castPoints = merged;
    try { window.__nfaCastBackup = JSON.parse(JSON.stringify(merged)); } catch (_) {}
  }

  function markCycleActivity(t = now()) {
    state.lastCycleActivityAt = t;
  }

  loadCastPoints();
  try { state.markersHidden = localStorage.getItem(CFG.markersHiddenKey) === '1'; } catch (_) {}
  try {
    const rawCycles = Number(localStorage.getItem(CFG.doorCyclesStorageKey));
    if (Number.isFinite(rawCycles) && rawCycles >= 0) state.doorAfterCatches = Math.floor(rawCycles);
  } catch (_) {}
  try {
    const rawDropEn = localStorage.getItem(CFG.dropEnabledStorageKey);
    if (rawDropEn === '0') state.dropEnabled = false;
    else if (rawDropEn === '1') state.dropEnabled = true;
  } catch (_) {}
  try {
    const rawDropTh = Number(localStorage.getItem(CFG.dropDoorThresholdStorageKey));
    if (Number.isFinite(rawDropTh) && rawDropTh >= 0) state.dropDoorThreshold = Math.floor(rawDropTh);
  } catch (_) {}
  try {
    const rawSec = localStorage.getItem(CFG.securityEnabledKey);
    if (rawSec === '0') state.securityEnabled = false;
    else if (rawSec === '1') state.securityEnabled = true;
  } catch (_) {}

  function clearDropTimer() {
    state.dropGeneration++;
    if (state.dropScanTimer) {
      clearTimeout(state.dropScanTimer);
      state.dropScanTimer = null;
    }
  }

  function forceResumeFishing(reason, t = now()) {
    clearDropTimer();
    state.dropRunning = false;
    if (reason) state.dropLastError = reason;
    if (!state.autoRunning) {
      state.autoPhase = 'off';
      requestPanelUpdate(true);
      return;
    }
    if (state.autoHeld) attemptAutoRelease();
    releaseAllArrowKeys();
    resetCycleTracking();
    state.doorSequenceAttempts = 0;
    state.worldWaitStartedAt = 0;
    state.worldQuietSince = null;
    state.lastGemGainAt = Math.max(state.lastGemGainAt ?? t, t);
    markCycleActivity(t);
    if (reason) state.calibrationMessage = `Drop gagal (${reason}) -> paksa lanjut fishing.`;
    phaseSet('casting_bait');
  }

  function isTypingInField() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function releaseAllArrowKeys() {
    if (state.walkReleaseTimer) {
      clearTimeout(state.walkReleaseTimer);
      state.walkReleaseTimer = null;
    }
    dispatchArrowKey('left', false);
    dispatchArrowKey('right', false);
  }

  function dispatchArrowKey(dir, down) {
    if (down && isTypingInField()) return false;
    const spec = ARROW_KEYS[dir];
    if (!spec) return false;
    const target = document.activeElement && document.activeElement !== document.body
      ? document.activeElement
      : (document.querySelector('canvas') || document.body);
    const opts = {
      key: spec.key, code: spec.code, keyCode: spec.keyCode, which: spec.keyCode,
      bubbles: true, cancelable: true, composed: true
    };
    try {
      target.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', opts));
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', opts));
      return true;
    } catch (_) {
      return false;
    }
  }

  function pulseArrowKey(dir, holdMs = CFG.walkPulseMs) {
    if (!dispatchArrowKey(dir, true)) return false;
    if (state.walkReleaseTimer) clearTimeout(state.walkReleaseTimer);
    state.walkReleaseTimer = setTimeout(() => {
      dispatchArrowKey(dir, false);
      state.walkReleaseTimer = null;
    }, holdMs);
    return true;
  }

  function findReel() {
    const matches = [...document.querySelectorAll(CFG.reelSelector)].filter(visible);
    if (!matches.length) return null;
    matches.sort((a, b) => {
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      return (br.width * br.height) - (ar.width * ar.height);
    });
    return matches[0];
  }

  function readProgress(reel) {
    const candidates = [];
    const roots = [reel];
    let parent = reel.parentElement;
    for (let i = 0; parent && i < 3; i++, parent = parent.parentElement) roots.push(parent);
    const seen = new Set();
    const add = (value, priority) => {
      if (value == null || !Number.isFinite(Number(value))) return;
      let n = Number(value);
      if (n > 1 && n <= 100) n /= 100;
      if (n < 0 || n > 1) return;
      candidates.push({ value: n, priority });
    };
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll('[aria-valuenow], progress, [data-progress]')]) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.hasAttribute?.('aria-valuenow')) add(el.getAttribute('aria-valuenow'), 1);
        if (el.tagName === 'PROGRESS') add(el.value / (el.max || 1), 1);
        if (el.hasAttribute?.('data-progress')) add(el.getAttribute('data-progress'), 2);
      }
    }
    const textNodes = roots.flatMap(root => [root, ...root.querySelectorAll('*')])
      .filter((el, i, a) => a.indexOf(el) === i).slice(0, 180);
    for (const el of textNodes) {
      const txt = (el.childElementCount === 0 ? el.textContent : '').trim();
      const m = txt.match(/(?:^|\s)(\d{1,3}(?:[.,]\d+)?)\s*%?(?:\s|$)/);
      if (m && (txt.includes('%') || /progress|catch|fishing|reel/i.test((el.className || '') + ' ' + el.id))) {
        const n = Number(m[1].replace(',', '.'));
        if (n >= 0 && n <= 100) add(n > 1 || txt.includes('%') ? n / 100 : n, 3);
      }
    }
    candidates.sort((a, b) => a.priority - b.priority);
    return candidates[0]?.value ?? null;
  }

  function collectCandidates(reel, reelRect) {
    const fish = [], boxes = [];
    for (const el of reel.querySelectorAll('img,div,span,svg,canvas')) {
      if (!visible(el)) continue;
      const r = rectOf(el);
      if (!inside(r, reelRect, 2)) continue;
      const w = r.width, h = r.height;
      if (el.matches(CFG.fishSelector) && w >= CFG.fishMin && w <= CFG.fishMax && h >= CFG.fishMin && h <= CFG.fishMax) {
        const preferred = w >= CFG.fishPreferredMin && w <= CFG.fishPreferredMax && h >= CFG.fishPreferredMin && h <= CFG.fishPreferredMax;
        const score = (preferred ? 45 : 20) + (el.getAttribute('src') ? 8 : 0) +
          (/fish|icon|sprite/i.test((el.alt || '') + ' ' + (el.className || '')) ? 12 : 0) -
          Math.abs(w - h) * 0.35;
        fish.push({ el, rect: r, score: round(score) });
      } else if (el.tagName === 'DIV' && w >= CFG.boxMinW && w <= CFG.boxMaxW && h >= CFG.boxMinH && h <= CFG.boxMaxH) {
        const preferred = Math.abs(w - CFG.boxPreferredW) <= 18 && Math.abs(h - CFG.boxPreferredH) <= 13;
        const score = (preferred ? 48 : 18) - Math.abs(w - CFG.boxPreferredW) * 0.35 - Math.abs(h - CFG.boxPreferredH) * 0.5 +
          (/box|catch|zone|target|progress/i.test((el.className || '') + ' ' + el.id) ? 8 : 0);
        boxes.push({ el, rect: r, score: round(score) });
      }
    }
    return { fish, boxes };
  }

  function chooseCandidate(list, track, t) {
    if (!list.length) return null;
    const ranked = list.map(c => {
      let score = c.score;
      let gap = null;
      if (track && track.el !== c.el && t - track.t <= CFG.maxTrackGapMs) {
        gap = dist(c.rect, track.rect);
        score += Math.max(-65, 38 - gap * 0.75);
      } else if (track && track.el === c.el) {
        gap = 0;
        score += 35;
      }
      return { ...c, adjustedScore: round(score), gap: round(gap) };
    }).sort((a, b) => b.adjustedScore - a.adjustedScore);
    const best = ranked[0];
    if (track && best.gap != null && best.gap > CFG.continuityRadius && best.el !== track.el) {
      const same = ranked.find(c => c.el === track.el);
      if (same) return same;
    }
    return best;
  }

  function updateTrack(key, candidate, t) {
    if (!candidate) {
      state[key] = null;
      return null;
    }
    const prev = state[key];
    const dt = prev ? t - prev.t : 0;
    const sameEl = !!prev && prev.el === candidate.el;
    const vx = prev && dt > 0 ? (candidate.rect.centerX - prev.rect.centerX) / (dt / 1000) : null;
    const vy = prev && dt > 0 ? (candidate.rect.centerY - prev.rect.centerY) / (dt / 1000) : null;
    const smooth = { x: ema(prev?.smooth?.x ?? null, vx), y: ema(prev?.smooth?.y ?? null, vy) };
    const ageMs = sameEl ? prev.ageMs + (dt || 0) : 0;
    state[key] = { el: candidate.el, rect: candidate.rect, t, ageMs, smooth };
    return { el: candidate.el, rect: candidate.rect, trackAgeMs: ageMs, smoothedVelocity: smooth };
  }

  function estimateMotionRel(fishOut, boxOut, relVy, counts) {
    if (!fishOut || !boxOut || !Number.isFinite(relVy)) {
      state.motionVelocityHistory = [];
      return { confidence: 0, quality: 'insufficient_pair' };
    }
    const history = state.motionVelocityHistory;
    history.push(relVy);
    if (history.length > CFG.motionHistorySize) history.shift();
    const center = median(history);
    const mad = median(history.map(v => Math.abs(v - center))) ?? 0;
    const threshold = Math.min(
      CFG.motionMaxDeadbandPxPerSec,
      Math.max(CFG.motionBaseDeadbandPxPerSec, CFG.motionBaseDeadbandPxPerSec + mad * 1.35)
    );
    const minAge = Math.min(fishOut.trackAgeMs ?? 0, boxOut.trackAgeMs ?? 0);
    const trackFactor = Math.max(0, Math.min(1, minAge / 360));
    const uniquenessFactor = (counts.fish === 1 ? 0.5 : 0.25) + (counts.box === 1 ? 0.5 : 0.25);
    const speedFactor = Math.min(1, Math.abs(relVy) / (threshold * 2.5));
    const confidence = round(Math.min(1, trackFactor * 0.45 + uniquenessFactor * 0.35 + speedFactor * 0.20), 2);
    const quality = confidence >= 0.72 ? 'high' : confidence >= 0.48 ? 'medium' : 'low';
    return { confidence, quality, threshold };
  }

  function getBaitRarityScore(el) {
    const meta = [
      el.textContent || '',
      el.getAttribute?.('aria-label') || '',
      el.alt || '',
      el.title || '',
      el.src || '',
      el.className || ''
    ].join(' ');
    for (const item of BAIT_PRIORITY) {
      if (item.pattern.test(meta)) return item.score;
    }
    return 0;
  }

  function isElementOccludedByPanel(rect) {
    const pr = panel.getBoundingClientRect();
    if (pr.width < 1 || pr.height < 1) return false;
    const overlapsX = Math.min(rect.right, pr.right) - Math.max(rect.left, pr.left);
    const overlapsY = Math.min(rect.bottom, pr.bottom) - Math.max(rect.top, pr.top);
    if (overlapsX <= 0 || overlapsY <= 0) return false;
    return ((overlapsX * overlapsY) / Math.max(1, rect.width * rect.height)) > 0.65;
  }

  function collectDeepNodes(root, out, limit = 420) {
    if (!root || out.length >= limit) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node = walker.currentNode;
    while (node && out.length < limit) {
      if (node !== root) out.push(node);
      if (node.shadowRoot) collectDeepNodes(node.shadowRoot, out, limit);
      node = walker.nextNode();
    }
  }

  function scanPointPx(which) {
    if (which !== 'bait') return null;
    const rule = SCAN_RULES.bait;
    const { vw, vh } = getViewportSize();
    const minSide = Math.max(18, Math.min(36, Math.round(Math.min(vw, vh) * 0.03)));
    const maxArea = vw * vh * rule.maxAreaRatio;

    const isValid = el => {
      if (!visible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < minSide || r.height < minSide) return false;
      if ((r.width * r.height) > maxArea) return false;
      if (isElementOccludedByPanel(r)) return false;
      return true;
    };

    const collected = new Set();
    for (const sel of rule.selectors) {
      let list = [];
      try { list = [...document.querySelectorAll(sel)]; } catch (_) {}
      for (const el of list) {
        if (isValid(el)) collected.add(el);
      }
    }

    const deepNodes = [];
    collectDeepNodes(document.body, deepNodes, 420);
    for (const el of deepNodes) {
      if (!el.matches?.('button, [role="button"], img, div, span')) continue;
      if (!isValid(el)) continue;
      if (el.children.length > 2 && el.tagName !== 'BUTTON') continue;
      const meta = `${el.textContent || ''} ${el.getAttribute?.('aria-label') || ''} ${el.alt || ''} ${el.className || ''}`.trim();
      if (rule.keywords.test(meta)) collected.add(el);
    }

    if (!collected.size) return null;
    const candidates = [...collected];
    const calPt = isValidPoint(state.castPoints.bait)
      ? { x: state.castPoints.bait.x * vw, y: state.castPoints.bait.y * vh }
      : null;

    candidates.sort((a, b) => {
      const diff = getBaitRarityScore(b) - getBaitRarityScore(a);
      if (diff !== 0) return diff;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      if (calPt) {
        const da = Math.hypot((ra.left + ra.width / 2) - calPt.x, (ra.top + ra.height / 2) - calPt.y);
        const db = Math.hypot((rb.left + rb.width / 2) - calPt.x, (rb.top + rb.height / 2) - calPt.y);
        return da - db;
      }
      return (rb.width * rb.height) - (ra.width * ra.height);
    });

    const best = candidates[0];
    const r = best.getBoundingClientRect();
    return {
      x: Math.max(1, Math.min(vw - 1, Math.round(r.left + r.width / 2))),
      y: Math.max(1, Math.min(vh - 1, Math.round(r.top + r.height / 2)))
    };
  }

  function dispatchPointer(down) {
    const reel = state.reel || findReel();
    if (down && (!reel || !reel.isConnected)) return false;
    const priorTarget = state.autoPointerTarget;
    const r = reel?.isConnected ? reel.getBoundingClientRect() : (priorTarget?.isConnected ? priorTarget.getBoundingClientRect() : null);
    if (!r) return false;
    const x = Math.max(r.left + 3, Math.min(r.right - 3, r.left + r.width * 0.5));
    const y = Math.max(r.top + 3, Math.min(r.bottom - 3, r.top + r.height * 0.5));
    const target = down ? (document.elementFromPoint(x, y) || reel) : (priorTarget || reel || document.body);
    if (!target || target === panel || panel.contains(target)) return false;
    state.autoDispatching = true;
    try {
      if (typeof PointerEvent === 'function') {
        target.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', {
          bubbles: true, cancelable: true, composed: true, pointerId: 71,
          pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y,
          button: 0, buttons: down ? 1 : 0, pressure: down ? 0.5 : 0
        }));
      } else {
        target.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', {
          bubbles: true, cancelable: true, view: window, clientX: x, clientY: y,
          button: 0, buttons: down ? 1 : 0
        }));
      }
    } catch (_) {
      return false;
    } finally {
      state.autoDispatching = false;
    }
    state.autoPointerTarget = down ? target : null;
    return true;
  }

  function dispatchTapAt(point) {
    if (!point) return false;
    const { vw, vh } = getViewportSize();
    const x = Math.max(1, Math.min(vw - 1, point.x));
    const y = Math.max(1, Math.min(vh - 1, point.y));
    const target = document.elementFromPoint(x, y);
    if (!target || target === panel || panel.contains(target)) return false;
    state.autoDispatching = true;
    try {
      const opts = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1 };
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 72, pointerType: 'mouse', isPrimary: true, pressure: 0.5 }));
      target.dispatchEvent(new MouseEvent('mousedown', opts));
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 72, pointerType: 'mouse', isPrimary: true, buttons: 0, pressure: 0 }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0, detail: 1 }));
    } catch (_) {
      return false;
    } finally {
      state.autoDispatching = false;
    }
    return true;
  }

  function dispatchTapTarget(target, x, y) {
    if (!target || !target.isConnected || panel.contains(target)) return false;
    state.autoDispatching = true;
    try {
      const opts = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1 };
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 73, pointerType: 'touch', isPrimary: true, pressure: 0.5 }));
      target.dispatchEvent(new MouseEvent('mousedown', opts));
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 73, pointerType: 'touch', isPrimary: true, buttons: 0, pressure: 0 }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0, detail: 1 }));
    } catch (_) {
      return false;
    } finally {
      state.autoDispatching = false;
    }
    return true;
  }

  async function dispatchHoldTarget(target, x, y, holdMs) {
    if (!target || !target.isConnected || panel.contains(target)) return false;
    state.autoDispatching = true;
    try {
      const opts = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1 };
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 74, pointerType: 'touch', isPrimary: true, pressure: 0.5 }));
      target.dispatchEvent(new MouseEvent('mousedown', opts));
      await sleep(holdMs);
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 74, pointerType: 'touch', isPrimary: true, buttons: 0, pressure: 0 }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
      return true;
    } catch (_) {
      return false;
    } finally {
      state.autoDispatching = false;
    }
  }

  async function dispatchDragToWorld(target, x, y) {
    if (!target || !target.isConnected || panel.contains(target)) return false;
    const { vw, vh } = getViewportSize();
    const destX = Math.max(24, Math.min(vw - 24, Math.round(vw * 0.55)));
    const destY = Math.max(24, Math.min(vh * 0.5, Math.round(vh * 0.25)));
    state.autoDispatching = true;
    try {
      const base = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons: 1 };
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerId: 75, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, pressure: 0.5 }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...base, clientX: x, clientY: y }));
      await sleep(140);
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointermove', { ...base, pointerId: 75, pointerType: 'touch', isPrimary: true, clientX: destX, clientY: destY, pressure: 0.5 }));
      target.dispatchEvent(new MouseEvent('mousemove', { ...base, clientX: destX, clientY: destY }));
      await sleep(120);
      if (typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerup', { ...base, pointerId: 75, pointerType: 'touch', isPrimary: true, clientX: destX, clientY: destY, buttons: 0, pressure: 0 }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...base, clientX: destX, clientY: destY, buttons: 0 }));
      return true;
    } catch (_) {
      return false;
    } finally {
      state.autoDispatching = false;
    }
  }

  function attemptAutoRelease() {
    if (!state.autoHeld) return true;
    const ok = dispatchPointer(false);
    state.autoHeld = false;
    state.autoHoldStartedAt = null;
    state.autoPointerTarget = null;
    state.autoLastSwitchAt = now();
    return ok;
  }

  function enforceHoldSafety() {
    if (state.dropRunning || state.baitSummonBusy) return;
    if (!state.autoHeld || state.autoHoldStartedAt == null) return;
    if (now() - state.autoHoldStartedAt >= CFG.autoMaxHoldMs) attemptAutoRelease();
  }

  function triggerPageReload(reason = 'no_gems_timeout') {
    if (state.reloadingPage) return;
    state.reloadingPage = true;
    clearDropTimer();
    saveCastPoints();
    state.calibrationMessage = `Mengirim event webhook & reload (${reason})...`;
    try {
      if (state.autoHeld) attemptAutoRelease();
      releaseAllArrowKeys();
      state.autoRunning = false;
      clearInterval(state.trackTimer);
      state.trackTimer = null;
      if (typeof watchdogTimer !== 'undefined') clearInterval(watchdogTimer);
      if (typeof loopTimer !== 'undefined') clearInterval(loopTimer);
      if (typeof catchTimer !== 'undefined') clearInterval(catchTimer);
    } catch (_) {}
    requestPanelUpdate(true);

    emitWebhookEvent({ reason, testMode: false });
    const doReload = () => {
      try { window.location.reload(); } catch (_) { window.location.href = window.location.href; }
    };
    setTimeout(doReload, CFG.webhookReloadDelayMs);
  }

  function enforceNoGemsSafety(t = now()) {
    if (!state.autoRunning || !state.securityEnabled || state.reloadingPage || state.dropRunning || state.baitSummonBusy || state.autoPhase === 'drop_scan_wait' || state.autoPhase === 'summoning_bait') return;
    if (state.lastGemGainAt == null) state.lastGemGainAt = t;
    if (t - state.lastGemGainAt >= CFG.noGemsTimeoutMs) {
      stopAuto('no_gems_timeout');
      triggerPageReload('no_gems_timeout');
    }
  }

  function setAutoHold(hold, force = false) {
    if (!state.autoRunning || hold === state.autoHeld) return;
    const t = now();
    if (!force && t - state.autoLastSwitchAt < CFG.autoMinSwitchMs) return;
    if (hold) {
      if (!dispatchPointer(true)) {
        state.autoHeld = false;
        state.autoHoldStartedAt = null;
        return;
      }
      state.autoHeld = true;
      state.autoHoldStartedAt = t;
      state.autoLastSwitchAt = t;
      markCycleActivity(t);
      requestPanelUpdate(true);
    } else {
      attemptAutoRelease();
    }
  }

  function phaseSet(phase) {
    const t = now();
    state.autoPhase = phase;
    state.autoPhaseStartedAt = t;
    markCycleActivity(t);
    requestPanelUpdate(true);
  }

  function calibratedPoint(which) {
    if (which === 'bait') {
      const scanned = scanPointPx('bait');
      if (scanned) {
        state.scanSource.bait = 'scan';
        return scanned;
      }
      state.scanSource.bait = 'cal';
    }
    if (which === 'punch') state.scanSource.punch = 'cal';
    let p = state.castPoints[which];
    if (!isValidPoint(p)) {
      loadCastPoints();
      p = state.castPoints[which];
    }
    if (!isValidPoint(p)) return null;
    const { vw, vh } = getViewportSize();
    return {
      x: Math.round(p.x * vw),
      y: Math.round(p.y * vh)
    };
  }

  function resetAllCalibration() {
    state.calibrationMode = null;
    state.castPoints = { bait: null, water: null, price: null, punch: null, door: null };
    state.scanSource.punch = 'cal';
    try { delete window.__nfaCastBackup; } catch (_) {}
    try { localStorage.removeItem(CFG.castStorageKey); } catch (_) {}
    renderCalibrationMarkers();
    state.calibrationMessage = 'Semua kalibrasi (U, A, G, K, P) telah direset.';
    requestPanelUpdate(true);
  }

  function fallbackWaterPoint() {
    const { vw, vh } = getViewportSize();
    return { x: Math.round(vw * 0.5), y: Math.round(vh * 0.55) };
  }

  function logDoorSequence(step, pt, ok) {
    try {
      console.log(`[NFA-DOOR] ${step}`, pt, 'ok=', ok, 'src=cal');
    } catch (_) {}
  }

  function resetCycleTracking() {
    state.autoSawPositiveProgress = false;
    state.autoBiteTapped = false;
    state.autoWaitFrames = 0;
    state.autoLastDirection = 'unknown';
    state.lastProgress = null;
    state.lastProgressAt = null;
    state.lastObservedProgress = null;
    state.lastReelProgressMoveAt = null;
    state.autoReelAbsentSince = null;
    state.reel = null;
    state.fishTrack = null;
    state.boxTrack = null;
    state.motionVelocityHistory = [];
  }

  function recoverToCast(reason, t = now()) {
    if (!state.autoRunning) return;
    if (state.autoHeld) attemptAutoRelease();
    releaseAllArrowKeys();
    state.recoveryCount++;
    state.dispatchRetryCount = 0;
    state.doorSequenceAttempts = 0;
    state.doorLastSequenceAt = 0;
    state.worldWaitStartedAt = 0;
    state.worldQuietSince = null;
    resetCycleTracking();
    state.calibrationMessage = `Pemulihan otomatis (${reason}) -> kembali ke cast.`;
    phaseSet('casting_bait');
    markCycleActivity(t);
  }

  function enforceStallRecastSafety(t = now()) {
    if (!state.autoRunning || state.dropRunning || state.baitSummonBusy || state.autoPhase === 'drop_scan_wait' || state.autoPhase === 'summoning_bait') return;
    if (state.lastCycleActivityAt == null) state.lastCycleActivityAt = t;
    if (t - state.lastCycleActivityAt >= CFG.stallRecastTimeoutMs) recoverToCast('stall_2m', t);
  }

  function isBaitName(name) {
    const low = String(name || '').toLowerCase();
    if (FISH_KEYWORDS.some(k => low.includes(k))) return false;
    return BAIT_KEYWORDS.test(low);
  }

  function isExcludedItemName(name) {
    const low = String(name || '').toLowerCase();
    if (EXCLUDE_FISH_KEYWORDS.some(k => low.includes(k))) return true;
    return isBaitName(low);
  }

  function isFishOffscreenName(name) {
    const low = String(name || '').toLowerCase();
    if (isExcludedItemName(low)) return false;
    if (FISH_KEYWORDS.some(k => low.includes(k))) return true;
    return false;
  }

  function isOutsideViewport(rect, vw, vh) {
    return (
      rect.bottom <= 0 ||
      rect.top >= vh ||
      rect.right <= 0 ||
      rect.left >= vw ||
      rect.top > vh * 0.85
    );
  }

  function getAssetKey(img) {
    const src = img.currentSrc || img.getAttribute('src') || '';
    if (src.startsWith('data:')) {
      const b64 = src.split(',')[1] || '';
      return `data:${b64.slice(0, 24)}:${b64.length}`;
    }
    return (src.split('/').pop()?.split('?')[0] || src).slice(0, 48);
  }

  function computeImageFingerprint(img) {
    const assetKey = getAssetKey(img);
    try {
      if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
        return { key: assetKey, hash: null };
      }
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return { key: assetKey, hash: null };
      ctx.drawImage(img, 0, 0, 8, 8);
      const data = ctx.getImageData(0, 0, 8, 8).data;
      const lum = [];
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3] / 255;
        const y = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * alpha;
        lum.push(y);
        sum += y;
      }
      const avg = sum / lum.length;
      return { key: assetKey, hash: lum.map(v => (v >= avg ? '1' : '0')).join('') };
    } catch (_) {
      return { key: assetKey, hash: null };
    }
  }

  function findClickableTarget(img) {
    return img.closest('button, [role="button"], [data-testid], [draggable="true"], li, .slot, [class*="slot" i]') || img;
  }

  function getItemMeta(img) {
    const container = img.closest('button, [role="button"], [data-testid], [draggable="true"], li, .slot, [class*="slot" i]') || img;
    const src = img.currentSrc || img.getAttribute('src') || '';
    const rawName = [
      img.getAttribute('alt') || '',
      img.getAttribute('title') || '',
      container.getAttribute?.('aria-label') || '',
      container.getAttribute?.('data-item-name') || '',
      src.split('/').pop()?.split('?')[0] || ''
    ].join(' ').trim();
    return { name: rawName, container };
  }

  function scanAllBaitOffscreen() {
    const { vw, vh } = getViewportSize();
    const imgs = [...document.querySelectorAll('img.pixelated, img.w-8.h-8, img[alt], img[src]')].filter(el => {
      if (!visible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.height >= 16;
    });

    const candidates = [];
    for (const img of imgs) {
      const r = img.getBoundingClientRect();
      if (!isOutsideViewport(r, vw, vh)) continue;
      const { name, container } = getItemMeta(img);
      if (!isBaitName(name)) continue;
      const score = getBaitRarityScore(img);
      candidates.push({ name, score, target: container });
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  }

  async function summonBestOffscreenBaitOnStart(gen) {
    if (state.baitSummonBusy) return false;
    state.baitSummonBusy = true;
    try {
      const list = scanAllBaitOffscreen();
      if (!list.length) return false;

      const best = list[0];
      try {
        best.target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      } catch (_) {}
      await sleep(CFG.dropAfterScrollMs);
      if (!state.autoRunning || gen !== state.dropGeneration) return false;

      const r = best.target.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const ok = dispatchTapTarget(best.target, cx, cy);
      await sleep(CFG.dropAfterSummonTapMs);
      if (ok) {
        state.calibrationMessage = `Bait terbaik dipanggil ke hotbar: ${best.name || 'bait'}.`;
        requestPanelUpdate(true);
      }
      return ok;
    } catch (_) {
      return false;
    } finally {
      state.baitSummonBusy = false;
    }
  }

  function scanOffscreenBait() {
    const { vw, vh } = getViewportSize();
    const imgs = [...document.querySelectorAll('img.pixelated, img.w-8.h-8, img[alt], img[src]')].filter(el => {
      if (!visible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.height >= 16;
    });
    const list = [];
    for (const img of imgs) {
      const r = img.getBoundingClientRect();
      if (!isOutsideViewport(r, vw, vh)) continue;
      const { name } = getItemMeta(img);
      if (!isBaitName(name)) continue;
      list.push({ name, target: findClickableTarget(img), score: getBaitRarityScore(img) });
    }
    list.sort((a, b) => b.score - a.score);
    return list;
  }

  function hasHotbarBait() {
    if (scanPointPx('bait')) return true;
    const { vh } = getViewportSize();
    const hbImgs = [...document.querySelectorAll('img.pixelated, img.w-8.h-8, img[alt], img[src]')].filter(el => {
      if (!visible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.height >= 16 && r.top >= vh * 0.62 && r.top <= vh * 0.98;
    });
    return hbImgs.some(img => isBaitName(getItemMeta(img).name));
  }

  async function clickOffscreenBaitWithoutDrop(gen) {
    const baits = scanOffscreenBait();
    if (!baits.length) return false;
    const bait = baits[0];
    try { bait.target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch (_) {}
    await sleep(CFG.dropAfterScrollMs);
    if (gen !== state.dropGeneration) return false;
    const r = bait.target.getBoundingClientRect();
    const ok = dispatchTapTarget(bait.target, Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
    await sleep(CFG.dropAfterSummonTapMs);
    return ok;
  }

  function scanInventoryFishTargets() {
    const imgs = [...document.querySelectorAll('img.pixelated, img.w-8.h-8, img[alt], img[src]')].filter(el => {
      if (!visible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.height >= 16 && r.width <= 120 && r.height <= 120;
    });
    const seenTargets = new Set();
    const list = [];
    for (const img of imgs) {
      const { name, container } = getItemMeta(img);
      if (!isFishOffscreenName(name)) continue;
      if (seenTargets.has(container)) continue;
      seenTargets.add(container);
      list.push({ name: name || 'fish', target: container, fp: computeImageFingerprint(img) });
    }
    state.dropLastScanCount = list.length;
    return list;
  }

  function findSheetDropAction() {
    const els = [...document.querySelectorAll('button, [role="button"], div, a')].filter(el => {
      if (!visible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 28 || r.height < 18 || r.height > 120) return false;
      const txt = ((el.innerText || el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 36) return false;
      return /^(all\s*\(\d+\)|drop|trash|discard|buang|throw)$/i.test(txt);
    });
    const allBtn = els.find(el => /^all\s*\(\d+\)$/i.test(((el.innerText || el.textContent || '') + '').replace(/\s+/g, ' ').trim()));
    if (allBtn) return allBtn;
    return els[0] || null;
  }

  async function runAutoDropSequence(gen, { manual = false } = {}) {
    if (state.dropRunning) return;
    if (!manual && !state.autoRunning) return;
    state.dropRunning = true;
    state.dropLastError = '';
    const wasAutoRunning = state.autoRunning;
    if (wasAutoRunning && state.autoHeld) attemptAutoRelease();
    if (wasAutoRunning) releaseAllArrowKeys();
    phaseSet('dropping_fish');
    try {
      await clickOffscreenBaitWithoutDrop(gen);
      if ((manual ? false : !state.autoRunning) || gen !== state.dropGeneration) return;

      if (!hasHotbarBait()) {
        state.calibrationMessage = 'Bait belum di hotbar -> lanjut drop semua ikan.';
        requestPanelUpdate(true);
      }

      const initialList = scanInventoryFishTargets();
      if (!initialList.length) {
        if (wasAutoRunning) forceResumeFishing('no_fish_found');
        else {
          state.dropRunning = false;
          state.dropLastError = 'no_fish_found';
          state.autoPhase = 'off';
          state.calibrationMessage = 'Drop Now: tidak ada ikan terdeteksi di inventory/hotbar.';
          requestPanelUpdate(true);
        }
        return;
      }

      let guard = 0;
      let droppedInRun = 0;
      const attempted = new WeakSet();
      while ((manual || state.autoRunning) && gen === state.dropGeneration && guard < CFG.dropMaxItemsPerRun) {
        guard++;
        const list = scanInventoryFishTargets().filter(it => !attempted.has(it.target));
        if (!list.length) break;
        const item = list[0];
        attempted.add(item.target);

        try { item.target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch (_) {}
        await sleep(CFG.dropAfterScrollMs);
        if ((manual ? false : !state.autoRunning) || gen !== state.dropGeneration) return;

        const rItem = item.target.getBoundingClientRect();
        const cx = Math.round(rItem.left + rItem.width / 2);
        const cy = Math.round(rItem.top + rItem.height / 2);

        dispatchTapTarget(item.target, cx, cy);
        await sleep(CFG.dropAfterSummonTapMs);
        let actBtn = findSheetDropAction();

        if (!actBtn) {
          await sleep(CFG.dropBeforeHoldMs);
          await dispatchHoldTarget(item.target, cx, cy, CFG.dropHoldMs);
          await sleep(CFG.dropAfterSheetOpenMs);
          actBtn = findSheetDropAction();
        }

        if (actBtn) {
          const ar = actBtn.getBoundingClientRect();
          const tapped = dispatchTapTarget(actBtn, Math.round(ar.left + ar.width / 2), Math.round(ar.top + ar.height / 2));
          if (!tapped) throw new Error('sheet_tap_failed');
          state.dropDroppedTotal++;
          droppedInRun++;
        } else {
          const dragged = await dispatchDragToWorld(item.target, cx, cy);
          if (!dragged) throw new Error('drop_action_not_found');
          state.dropDroppedTotal++;
          droppedInRun++;
        }

        markCycleActivity(now());
        await sleep(CFG.dropAfterActionMs + CFG.dropBetweenCyclesMs);
      }

      state.doorsSinceDrop = 0;
      state.dropRunning = false;
      state.calibrationMessage = droppedInRun > 0
        ? `Drop selesai (${droppedInRun} ikan)${wasAutoRunning ? ' -> lanjut fishing.' : '.'}`
        : 'Drop selesai (0 ikan ter-drop).';
      if (wasAutoRunning) forceResumeFishing(droppedInRun > 0 ? '' : '0_dropped');
      else {
        if (droppedInRun === 0) state.dropLastError = '0_dropped';
        state.autoPhase = 'off';
        requestPanelUpdate(true);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (wasAutoRunning) forceResumeFishing(reason || 'drop_error');
      else {
        state.dropRunning = false;
        state.dropLastError = reason || 'drop_error';
        state.autoPhase = 'off';
        state.calibrationMessage = `Drop Now gagal (${state.dropLastError}).`;
        requestPanelUpdate(true);
      }
    }
  }

  function triggerDropNow() {
    clearDropTimer();
    const gen = state.dropGeneration;
    state.calibrationMessage = 'Drop Now dijalankan...';
    requestPanelUpdate(true);
    runAutoDropSequence(gen, { manual: true });
  }

  function schedulePostDoorAutoDrop() {
    clearDropTimer();
    if (!state.autoRunning || !state.dropEnabled || state.dropDoorThreshold <= 0) return;
    if (state.doorsSinceDrop < state.dropDoorThreshold) return;

    const gen = state.dropGeneration;
    phaseSet('drop_scan_wait');
    state.calibrationMessage = `Masuk door ${state.doorsSinceDrop}x -> auto scan 6s...`;
    state.dropScanTimer = setTimeout(() => {
      if (!state.autoRunning || gen !== state.dropGeneration) return;
      runAutoDropSequence(gen, { manual: false });
    }, CFG.dropScanDelayMs);
  }

  function findBitePrompt() {
    const els = [...document.querySelectorAll('button,[role="button"],a,div,span')].filter(el => {
      if (panel.contains(el) || !visible(el) || el.children.length) return false;
      const txt = (el.textContent || '').trim().replace(/\s+/g, ' ');
      return txt.length <= 40 && /tap\s+to\s+reel!?/i.test(txt);
    });
    if (!els.length) return null;
    els.sort((a, b) => {
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      return ar.width * ar.height - br.width * br.height;
    });
    const leaf = els[0];
    let target = leaf;
    for (let el = leaf, i = 0; el && el !== document.body && i < 4; el = el.parentElement, i++) {
      if (el.matches('button,[role="button"],a')) { target = el; break; }
    }
    const r = target.getBoundingClientRect();
    return { target, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function extractOwnText(el) {
    if (!el) return '';
    if (el.tagName === 'IMG') return (el.alt || el.title || '').replace(/\s+/g, ' ').trim();
    const raw = el.children.length === 0
      ? el.textContent
      : [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ');
    return (raw || '').replace(/\s+/g, ' ').trim();
  }

  function parseGemsText(text) {
    if (!text) return null;
    const cleaned = String(text).replace(/\s+/g, ' ').trim();
    const gemsMatch = cleaned.match(/(?:value\s*:\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+)\s*gems?\b/i);
    const numStr = gemsMatch ? gemsMatch[1] : null;
    if (!numStr) return null;
    const n = Number(numStr.replace(/[.,]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  function readGemsAtPoint() {
    const p = calibratedPoint('price');
    if (!p) return { raw: null, gems: null };
    const { vw, vh } = getViewportSize();
    const x = Math.max(0, Math.min(vw - 1, p.x));
    const y = Math.max(0, Math.min(vh - 1, p.y));
    for (const el of document.elementsFromPoint(x, y)) {
      if (panel.contains(el) || !visible(el)) continue;
      const txt = extractOwnText(el);
      const gems = parseGemsText(txt);
      if (gems != null) return { raw: txt, gems };
    }
    let best = null;
    let bestDist = CFG.gemsSearchRadiusPx;
    const nodes = document.body.querySelectorAll('span,div,p,strong,b');
    const limit = Math.min(nodes.length, 450);
    for (let i = 0; i < limit; i++) {
      const el = nodes[i];
      if (panel.contains(el) || el.children.length > 1) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < y - CFG.gemsSearchRadiusPx || r.top > y + CFG.gemsSearchRadiusPx ||
          r.right < x - CFG.gemsSearchRadiusPx || r.left > x + CFG.gemsSearchRadiusPx) continue;
      if (!visible(el)) continue;
      const txt = extractOwnText(el);
      const gems = parseGemsText(txt);
      if (gems == null) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = Math.max(0, r.left - x, x - r.right), dy = Math.max(0, r.top - y, y - r.bottom);
      const scoreDist = Math.min(Math.hypot(dx, dy), Math.hypot(cx - x, cy - y) * 0.65);
      if (scoreDist <= bestDist) { bestDist = scoreDist; best = { raw: txt, gems }; }
    }
    return best || { raw: null, gems: null };
  }

  function scanCatch() {
    if (!isValidPoint(state.castPoints.price)) return;
    const { raw, gems } = readGemsAtPoint();
    state.debug = { rawPrice: raw, price: gems };
    const readable = gems != null && gems > 0;
    const t = now();
    if (readable) {
      state.catchLastReadableAt = t;
      if (!state.catchActive) {
        state.catchActive = true;
        state.lastGems = gems;
        state.catchCount++;
        state.catchesSinceDoor++;
        state.totalGems += gems;
        state.lastGemGainAt = t;
        markCycleActivity(t);
        requestPanelUpdate(true);
      }
    } else if (state.catchActive && t - state.catchLastReadableAt > CFG.catchEndGapMs) {
      state.catchActive = false;
    }
  }

  function hasLoadingOverlay() {
    const nodes = document.body.querySelectorAll('div,span,p');
    const limit = Math.min(nodes.length, 350);
    for (let i = 0; i < limit; i++) {
      const el = nodes[i];
      if (panel.contains(el)) continue;
      const cls = typeof el.className === 'string' ? el.className : '';
      const id = el.id || '';
      const matchedCls = /loading|traveling|travelling|entering|warp|portal|world.*load/i.test(cls + ' ' + id);
      if (!matchedCls && el.children.length > 0) continue;
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const txt = extractOwnText(el);
      if (matchedCls && (r.width * r.height > 12000 || /loading|travel|world|warp/i.test(txt))) return true;
      if (el.children.length === 0 && /^(loading|traveling\.\.\.|entering world\.\.\.|warping\.\.\.)$/i.test(txt)) return true;
    }
    return false;
  }

  function isWorldReadyForFishing(t) {
    const waitElapsed = t - state.worldWaitStartedAt;
    if (waitElapsed < CFG.worldTransitionMinMs) { state.worldQuietSince = null; return false; }
    if (findReel() || hasLoadingOverlay()) { state.worldQuietSince = null; return false; }
    if (state.worldQuietSince == null) state.worldQuietSince = t;
    return (t - state.worldQuietSince) >= CFG.worldQuietConfirmMs || waitElapsed >= CFG.worldReadyTimeoutMs;
  }

  function processWalkPatrol(t) {
    if (!state.autoRunning || state.walkMode !== 'patrol' || state.dropRunning || state.baitSummonBusy) return;
    if (state.autoPhase === 'reel' || state.autoPhase === 'punching_door' || state.autoPhase === 'tapping_door' || state.autoPhase === 'drop_scan_wait' || state.autoPhase === 'dropping_fish' || state.autoPhase === 'summoning_bait') return;
    if (t - state.lastWalkAt < CFG.walkIntervalMs) return;
    pulseArrowKey(state.walkDir, CFG.walkPulseMs);
    state.lastWalkAt = t;
  }

  function processAutoPhases() {
    if (!state.autoRunning) return;
    const t = now();
    enforceNoGemsSafety(t);
    if (!state.autoRunning) return;
    enforceStallRecastSafety(t);
    if (!state.autoRunning) return;
    processWalkPatrol(t);

    if (state.dropRunning || state.baitSummonBusy || state.autoPhase === 'drop_scan_wait' || state.autoPhase === 'dropping_fish' || state.autoPhase === 'summoning_bait') return;

    const elapsed = t - state.autoPhaseStartedAt;

    if (state.autoPhase === 'casting_bait' && elapsed >= 120) {
      const baitPt = calibratedPoint('bait');
      if (!baitPt) { state.calibrationMessage = 'Umpan tidak ditemukan -> lewati ke Air.'; phaseSet('casting_water'); return; }
      if (!dispatchTapAt(baitPt)) { state.dispatchRetryCount++; if (state.dispatchRetryCount >= 4) { state.autoPhaseStartedAt = t + 1200; state.dispatchRetryCount = 0; } return; }
      state.dispatchRetryCount = 0; phaseSet('casting_water'); return;
    }
    if (state.autoPhase === 'casting_water' && elapsed >= CFG.castTapGapMs) {
      const pt = calibratedPoint('water') || fallbackWaterPoint();
      if (!dispatchTapAt(pt)) { state.dispatchRetryCount++; if (state.dispatchRetryCount >= 4) recoverToCast('water_tap_failed', t); return; }
      state.dispatchRetryCount = 0; phaseSet('waiting_bite'); return;
    }
    if (state.autoPhase === 'post_catch_wait') {
      const absentLongEnough = state.autoReelAbsentSince != null && t - state.autoReelAbsentSince >= CFG.reelAbsentConfirmMs;
      if ((elapsed >= CFG.postCatchDelayMs && absentLongEnough && !state.reel && !findReel()) || elapsed >= 12000) {
        resetCycleTracking();
        if (state.doorAfterCatches > 0 && state.catchesSinceDoor >= state.doorAfterCatches) {
          if (!isValidPoint(state.castPoints.punch) || !isValidPoint(state.castPoints.door)) {
            state.catchesSinceDoor = 0;
            state.calibrationMessage = 'Punch/Door belum dikalibrasi -> lanjut cast.';
            phaseSet('casting_bait');
            return;
          }
          state.doorSequenceAttempts = 0; state.doorLastSequenceAt = 0; phaseSet('punching_door'); return;
        }
        phaseSet('casting_bait');
      }
      return;
    }
    if (state.autoPhase === 'punching_door' && elapsed >= 120) {
      if (!isValidPoint(state.castPoints.punch) || !isValidPoint(state.castPoints.door)) { state.catchesSinceDoor = 0; phaseSet('casting_bait'); return; }
      const punchPt = calibratedPoint('punch');
      const ok = dispatchTapAt(punchPt);
      logDoorSequence('punching_door', punchPt, ok);
      if (!ok) { state.dispatchRetryCount++; if (state.dispatchRetryCount >= 4) recoverToCast('punch_tap_failed', t); return; }
      state.dispatchRetryCount = 0; state.doorSequenceAttempts++; state.doorLastSequenceAt = t; phaseSet('tapping_door'); return;
    }
    if (state.autoPhase === 'tapping_door' && elapsed >= CFG.doorTapGapMs) {
      if (!isValidPoint(state.castPoints.door)) { state.catchesSinceDoor = 0; phaseSet('casting_bait'); return; }
      const doorPt = calibratedPoint('door');
      const ok = dispatchTapAt(doorPt);
      logDoorSequence('tapping_door', doorPt, ok);
      if (!ok) { state.dispatchRetryCount++; if (state.dispatchRetryCount >= 4) recoverToCast('door_tap_failed', t); return; }
      state.dispatchRetryCount = 0; state.worldWaitStartedAt = t; state.worldQuietSince = null; phaseSet('waiting_world_ready'); return;
    }
    if (state.autoPhase === 'waiting_world_ready') {
      if (!state.worldWaitStartedAt) state.worldWaitStartedAt = t;
      if (isWorldReadyForFishing(t)) {
        state.catchesSinceDoor = 0;
        state.doorEntriesTotal++;
        state.doorsSinceDrop++;
        state.doorSequenceAttempts = 0;
        state.worldWaitStartedAt = 0;
        state.worldQuietSince = null;
        resetCycleTracking();
        if (state.dropEnabled && state.dropDoorThreshold > 0 && state.doorsSinceDrop >= state.dropDoorThreshold) {
          schedulePostDoorAutoDrop();
          return;
        }
        phaseSet('casting_bait');
        return;
      }
      if (!hasLoadingOverlay() && state.doorSequenceAttempts < CFG.doorMaxTapAttempts && (t - state.doorLastSequenceAt >= CFG.doorRetryWaitMs)) { phaseSet('punching_door'); return; }
      if (t - state.worldWaitStartedAt >= CFG.worldReadyTimeoutMs + 6000) recoverToCast('world_timeout', t);
      return;
    }
    if (state.autoPhase === 'waiting_bite') {
      const prompt = findBitePrompt();
      if (prompt && !state.autoBiteTapped) {
        if (!dispatchTapAt({ x: prompt.x, y: prompt.y })) { state.dispatchRetryCount++; if (state.dispatchRetryCount >= 4) recoverToCast('bite_tap_failed', t); return; }
        state.dispatchRetryCount = 0; state.autoBiteTapped = true; phaseSet('await_reel'); return;
      }
      if (elapsed > CFG.biteWaitTimeoutMs) recoverToCast('bite_wait_timeout', t);
    }
    if (state.autoPhase === 'await_reel' && elapsed > CFG.reelEntryTimeoutMs) recoverToCast('reel_not_detected', t);
  }

  function beginAutoLoopWait() {
    if (!state.autoRunning) return;
    if (state.autoHeld) attemptAutoRelease();
    state.autoWaitFrames = 0; state.autoLastDirection = 'unknown'; state.autoReelAbsentSince = null; state.autoSawPositiveProgress = false; state.autoBiteTapped = false;
    phaseSet('post_catch_wait');
  }

  function autoControllerStepUpgraded(f) {
    if (!state.autoRunning || state.autoPhase !== 'reel') return;
    const t = now();
    if (!state.reel || !state.reel.isConnected) { beginAutoLoopWait(); return; }
    if (state.autoHeld && state.autoHoldStartedAt != null && t - state.autoHoldStartedAt >= CFG.autoMaxHoldMs) { setAutoHold(false, true); state.autoWaitFrames = 2; return; }
    if (f.progressFresh && Number.isFinite(f.progress)) {
      if (f.progress > 0.001) { state.autoSawPositiveProgress = true; markCycleActivity(t); }
      else if (state.autoSawPositiveProgress && f.progress <= 0.001) { beginAutoLoopWait(); return; }
    }
    if (state.lastReelProgressMoveAt != null && t - state.lastReelProgressMoveAt >= CFG.reelStuckRecastMs) { recoverToCast('reel_progress_stuck', t); return; }
    const fishAge = f.fish?.trackAgeMs ?? 0, boxAge = f.box?.trackAgeMs ?? 0;
    if (!f.fish || !f.box || f.sameElement || !Number.isFinite(f.relativeVelocityY) || !Number.isFinite(f.fishBoxDeltaY) ||
        f.motionQuality === 'insufficient_pair' || f.motionConfidence < CFG.autoMinConfidence || fishAge < CFG.autoMinTrackAgeMs || boxAge < CFG.autoMinTrackAgeMs) {
      if (state.autoHeld) setAutoHold(false, true);
      state.autoWaitFrames = 0; return;
    }
    const bandVel = CFG.autoDirectionVelocityPx, releaseBandPx = CFG.autoReleaseBandPx ?? CFG.autoCenterBandPx;
    const dir = f.relativeVelocityY > bandVel ? 'down' : f.relativeVelocityY < -bandVel ? 'up' : 'stable';
    if (dir !== 'stable' && state.autoLastDirection !== 'unknown' && dir !== state.autoLastDirection) { state.autoWaitFrames = CFG.autoReversalWaitFrames; state.autoLastDirection = dir; return; }
    if (state.autoWaitFrames > 0) { state.autoWaitFrames--; return; }
    if (dir !== 'stable') state.autoLastDirection = dir;
    if (f.fishBoxDeltaY < -CFG.autoCenterBandPx && dir !== 'down') { setAutoHold(true); return; }
    if (f.fishBoxDeltaY > releaseBandPx && dir !== 'up') { setAutoHold(false); return; }
    if (dir === 'down' && f.fishBoxDeltaY > 0) setAutoHold(false);
  }

  function trackFrame() {
    if (!state.autoRunning || state.dropRunning || state.baitSummonBusy || state.autoPhase === 'drop_scan_wait' || state.autoPhase === 'dropping_fish' || state.autoPhase === 'summoning_bait') return;
    const t = now(), reel = findReel();
    if (!reel) {
      state.reel = null; state.fishTrack = null; state.boxTrack = null; state.motionVelocityHistory = [];
      if (state.autoPhase === 'reel') beginAutoLoopWait();
      if (state.autoRunning && state.autoPhase === 'post_catch_wait' && state.autoReelAbsentSince == null) state.autoReelAbsentSince = t;
      return;
    }
    state.reel = reel;
    if (state.autoPhase === 'post_catch_wait') state.autoReelAbsentSince = null;
    if (state.autoPhase === 'await_reel' || state.autoPhase === 'waiting_bite') phaseSet('reel');
    const p = readProgress(reel);
    if (p != null) {
      if (state.lastObservedProgress == null || Math.abs(p - state.lastObservedProgress) >= 0.005) { state.lastReelProgressMoveAt = t; state.lastObservedProgress = p; markCycleActivity(t); }
      state.lastProgress = p; state.lastProgressAt = t;
    } else if (state.lastReelProgressMoveAt == null) state.lastReelProgressMoveAt = t;
    const progressFresh = state.lastProgressAt != null && (t - state.lastProgressAt) <= CFG.progressStaleMs;
    const found = collectCandidates(reel, rectOf(reel));
    let fish = chooseCandidate(found.fish, state.fishTrack, t), box = chooseCandidate(found.boxes, state.boxTrack, t);
    if (fish && box && fish.el === box.el) {
      const nextBox = found.boxes.filter(c => c.el !== fish.el).sort((a, b) => b.score - a.score)[0];
      const nextFish = found.fish.filter(c => c.el !== box.el).sort((a, b) => b.score - a.score)[0];
      if (nextBox) box = nextBox; else if (nextFish) fish = nextFish; else box = null;
    }
    const fishOut = updateTrack('fishTrack', fish, t), boxOut = updateTrack('boxTrack', box, t);
    const sameElement = Boolean(fishOut && boxOut && fishOut.el === boxOut.el);
    const fishBoxDeltaY = fishOut && boxOut ? fishOut.rect.centerY - boxOut.rect.centerY : null;
    const relativeVelocityY = (Number.isFinite(fishOut?.smoothedVelocity?.y) && Number.isFinite(boxOut?.smoothedVelocity?.y)) ? fishOut.smoothedVelocity.y - boxOut.smoothedVelocity.y : null;
    const motion = sameElement ? { confidence: 0, quality: 'insufficient_pair' } : estimateMotionRel(fishOut, boxOut, relativeVelocityY, { fish: found.fish.length, box: found.boxes.length });
    autoControllerStepUpgraded({ fish: fishOut ? { trackAgeMs: fishOut.trackAgeMs } : null, box: boxOut ? { trackAgeMs: boxOut.trackAgeMs } : null, sameElement, progress: state.lastProgress, progressFresh, motionQuality: motion.quality, motionConfidence: motion.confidence, fishBoxDeltaY, relativeVelocityY });
  }

  function startAuto() {
    if (state.autoRunning) return;
    const t = now();
    clearDropTimer();
    const gen = state.dropGeneration;
    state.dropRunning = false;
    state.baitSummonBusy = false;
    state.autoRunning = true; state.autoRunStartedAt = t; state.lastGemGainAt = t; state.lastCycleActivityAt = t;
    state.lastReelProgressMoveAt = t; state.lastObservedProgress = null; state.recoveryCount = 0; state.dispatchRetryCount = 0;
    state.autoHeld = false; state.autoHoldStartedAt = null; state.autoLastSwitchAt = 0; state.autoWaitFrames = 0; state.autoLastDirection = 'unknown';
    state.autoSawPositiveProgress = false; state.autoBiteTapped = false; state.autoReelAbsentSince = null;
    state.doorSequenceAttempts = 0; state.doorLastSequenceAt = 0; state.worldWaitStartedAt = 0; state.worldQuietSince = null;
    state.reel = null; state.fishTrack = null; state.boxTrack = null; state.lastProgress = null; state.lastProgressAt = null; state.motionVelocityHistory = [];
    state.stopReason = '';
    clearInterval(state.trackTimer); state.trackTimer = setInterval(trackFrame, CFG.sampleIntervalMs);
    if (state.autoMinimizeOnRun && typeof setPanelMinimized === 'function') setPanelMinimized(true);

    phaseSet('summoning_bait');
    summonBestOffscreenBaitOnStart(gen).finally(() => {
      if (!state.autoRunning || gen !== state.dropGeneration) return;
      if (state.autoPhase === 'summoning_bait') phaseSet('casting_bait');
    });
  }

  function stopAuto(reason = 'manual_stop') {
    if (reason === 'no_gems_timeout' && !state.securityEnabled) { recoverToCast(reason); return; }
    const t = now();
    clearDropTimer();
    state.dropRunning = false;
    state.baitSummonBusy = false;
    if (state.autoRunning && state.autoRunStartedAt != null) state.autoActiveAccumMs += Math.max(0, t - state.autoRunStartedAt);
    state.autoRunning = false; state.autoRunStartedAt = null;
    if (state.autoHeld) attemptAutoRelease();
    releaseAllArrowKeys();
    clearInterval(state.trackTimer); state.trackTimer = null;
    resetCycleTracking(); state.autoWaitFrames = 0; state.autoLastDirection = 'unknown'; state.autoPhase = 'off';
    state.stopReason = reason;
    requestPanelUpdate(true);
  }

  function toggleAutoDrop() {
    state.dropEnabled = !state.dropEnabled;
    try { localStorage.setItem(CFG.dropEnabledStorageKey, state.dropEnabled ? '1' : '0'); } catch (_) {}
    if (!state.dropEnabled) {
      clearDropTimer();
      state.dropRunning = false;
      if (state.autoRunning && (state.autoPhase === 'drop_scan_wait' || state.autoPhase === 'dropping_fish')) {
        forceResumeFishing('');
      }
    }
    state.calibrationMessage = state.dropEnabled ? 'Auto Drop: ON (scan 6s setelah door).' : 'Auto Drop: OFF.';
    requestPanelUpdate(true);
  }

  function setDropDoorThreshold(val) {
    state.dropDoorThreshold = Math.max(0, Math.min(99, Math.floor(val)));
    try { localStorage.setItem(CFG.dropDoorThresholdStorageKey, String(state.dropDoorThreshold)); } catch (_) {}
    requestPanelUpdate(true);
  }

  function toggleSecurity() {
    state.securityEnabled = !state.securityEnabled;
    if (state.securityEnabled && state.autoRunning) state.lastGemGainAt = now();
    try { localStorage.setItem(CFG.securityEnabledKey, state.securityEnabled ? '1' : '0'); } catch (_) {}
    requestPanelUpdate(true);
  }

  const calibrationMarkers = {};
  const MARKER_SPECS = [
    { key: 'bait', label: 'U', color: '#3b82f6', title: 'Posisi umpan' },
    { key: 'water', label: 'A', color: '#60a5fa', title: 'Posisi air' },
    { key: 'price', label: 'G', color: '#ffffff', title: 'Area gems' },
    { key: 'punch', label: 'K', color: '#2563eb', title: 'Posisi punch' },
    { key: 'door', label: 'P', color: '#93c5fd', title: 'Posisi door' }
  ];
  const CAL_LABELS = { bait: 'umpan', water: 'area air', price: 'area gems', punch: 'punch', door: 'door' };

  function renderCalibrationMarkers() {
    const { vw, vh } = getViewportSize();
    for (const spec of MARKER_SPECS) {
      let marker = calibrationMarkers[spec.key];
      const point = state.castPoints[spec.key];
      if (!isValidPoint(point) || state.markersHidden) {
        if (marker) marker.style.display = 'none';
        continue;
      }
      if (!marker || !marker.isConnected) {
        marker = document.createElement('div');
        marker.setAttribute('data-nfa-marker', spec.key);
        marker.style.cssText = 'position:fixed;width:20px;height:20px;box-sizing:border-box;border:2px solid #ffffff;border-radius:50%;display:flex;align-items:center;justify-content:center;font:bold 10px/1 Arial,sans-serif;color:#05070c;pointer-events:none;z-index:2147483646;transform:translate(-50%,-50%);';
        marker.textContent = spec.label;
        marker.style.background = spec.color;
        document.documentElement.appendChild(marker);
        calibrationMarkers[spec.key] = marker;
      }
      marker.style.left = (point.x * vw) + 'px';
      marker.style.top = (point.y * vh) + 'px';
      marker.style.display = 'flex';
      marker.style.opacity = '1';
      marker.style.visibility = 'visible';
    }
  }

  const styleEl = document.createElement('style');
  styleEl.id = 'neotopia-fishing-auto-style';
  styleEl.textContent = `
    #neotopia-fishing-auto-panel { position: fixed; background: #0b0f17; color: #ffffff; border-radius: 10px; border: 1.5px solid #2563eb; box-shadow: 0 6px 18px rgba(0,0,0,0.72); display: flex; flex-direction: column; gap: 5px; box-sizing: border-box; user-select: none; transition: opacity 0.15s ease; }
    #neotopia-fishing-auto-panel.nfa-resizing { border-color: #60a5fa; }
    #neotopia-fishing-auto-panel .nfa-scroll-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; padding-right: 2px; }
    #neotopia-fishing-auto-panel button { font-family: Arial, sans-serif; cursor: pointer; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-shrink: 0; min-height: 30px; }
    .nfa-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
    .nfa-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
    .nfa-grid-top { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 5px; }
    .nfa-grid-door { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 5px; }
    .nfa-card { background: #0c111d; border: 1px solid #172554; border-radius: 8px; padding: 5px 7px; min-width: 0; }
    .nfa-rz-right { position: absolute; top: 6px; right: -6px; width: 14px; height: calc(100% - 20px); cursor: ew-resize; touch-action: none; z-index: 5; }
    .nfa-rz-bottom { position: absolute; left: 6px; bottom: -6px; width: calc(100% - 22px); height: 14px; cursor: ns-resize; touch-action: none; z-index: 5; }
    .nfa-rz-corner { position: absolute; right: -5px; bottom: -5px; width: 26px; height: 26px; cursor: nwse-resize; touch-action: none; z-index: 6; display: flex; align-items: flex-end; justify-content: flex-end; padding: 3px; }
    .nfa-rz-corner::after { content: ""; width: 12px; height: 12px; border-right: 2.5px solid #93c5fd; border-bottom: 2.5px solid #93c5fd; border-bottom-right-radius: 3px; }
  `;
  document.documentElement.appendChild(styleEl);

  const panel = document.createElement('div');
  panel.id = 'neotopia-fishing-auto-panel';
  panel.style.cssText = 'position:fixed;z-index:2147483647;left:8px;top:8px;right:auto;padding:8px;font:12px/1.3 Arial,sans-serif;width:308px;height:auto;max-width:calc(100vw - 12px);max-height:92vh;box-sizing:border-box;';
  panel.innerHTML = `
    <div id="nfa-drag-handle" style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700;padding:6px 8px;border-radius:8px;background:#0d1322;border:1px solid #1e3a8a;cursor:move;touch-action:none;flex-shrink:0">
      <span id="nfa-title-text">Auto Fishing V${CFG.version}</span>
      <span style="display:flex;align-items:center;gap:6px">
        <span id="nfa-badge" style="font-size:10px;padding:2px 7px;border-radius:10px;background:#090c14;color:#93c5fd;border:1px solid #1e3a8a">OFF</span>
        <button data-act="minimize" style="min-height:24px;padding:2px 8px;border:1px solid #3b82f6;border-radius:5px;background:#090c14;color:#fff;font-weight:700">-</button>
      </span>
    </div>
    <div id="nfa-mini-summary" style="display:none;align-items:center;justify-content:space-between;gap:6px;background:#0c111d;border:1px solid #1e3a8a;border-radius:8px;padding:6px 7px;font-size:11px;font-weight:700">
      <span id="nfa-mini-gems">0 Gems</span>
      <button data-act="autoToggle" style="border:1px solid #60a5fa;border-radius:6px;padding:4px 8px;background:#1d4ed8;color:#fff;font-weight:700;font-size:11px">Start Auto</button>
      <span id="nfa-mini-runtime" style="color:#93c5fd;font-variant-numeric:tabular-nums">00:00:00</span>
    </div>
    <div class="nfa-scroll-body nfa-full-body">
      <div class="nfa-grid-2 nfa-stats-row">
        <div class="nfa-card"><div style="font-size:10px;color:#60a5fa;font-weight:700">AKUMULASI GEMS</div><div id="nfa-total-gems" style="font-size:14px;font-weight:700">0</div><div id="nfa-gems-meta" style="font-size:10px;color:#cbd5e1">0 tangkapan · avg 0</div></div>
        <div class="nfa-card"><div style="font-size:10px;color:#60a5fa;font-weight:700">STATUS AKSI</div><div id="nfa-action" style="font-size:13px;font-weight:700">IDLE</div><div id="nfa-last-gems" style="font-size:10px;color:#cbd5e1">Terakhir: —</div></div>
      </div>
      <div class="nfa-grid-top">
        <button data-act="autoToggle" style="border:1px solid #60a5fa;border-radius:7px;padding:6px;background:#1d4ed8;color:#fff;font-weight:700;font-size:11px">Start Auto</button>
        <button id="nfa-drop-toggle-btn" data-act="dropToggle" style="border:1px solid #22c55e;border-radius:7px;padding:6px;background:#0c2216;color:#86efac;font-weight:700;font-size:11px">Drop: ON</button>
      </div>
      <button id="nfa-drop-now-btn" data-act="dropNow" style="border:1px solid #4ade80;border-radius:7px;padding:6px 8px;background:#14532d;color:#dcfce7;font-weight:700;font-size:11px">Drop Now (Scan & Buang)</button>
      <div class="nfa-grid-door">
        <button id="nfa-drop-door-btn" data-act="dropDoorPreset" style="border:1px solid #16a34a;border-radius:7px;padding:6px 8px;background:#0b1812;color:#bbf7d0;font-weight:700;font-size:11px;text-align:left">Drop Door: 3x (0)</button>
        <button data-act="dropDoorMinus" style="padding:6px 10px;border:1px solid #16a34a;border-radius:7px;background:#0b1812;color:#fff;font-weight:700">-</button>
        <button data-act="dropDoorPlus" style="padding:6px 10px;border:1px solid #16a34a;border-radius:7px;background:#0b1812;color:#fff;font-weight:700">+</button>
      </div>
      <div class="nfa-grid-2">
        <button data-act="securityToggle" style="border:1px solid #3b82f6;border-radius:7px;padding:5px 8px;background:#0c1324;color:#fff;font-weight:700;font-size:11px">Sec: ON (10:00)</button>
        <button id="nfa-webhook-test-btn" data-act="testWebhook" style="border:1px solid #f97316;border-radius:7px;padding:5px 8px;background:#27130a;color:#fdba74;font-weight:700;font-size:11px">Test Webhook</button>
      </div>
      <div class="nfa-grid-3 nfa-cal-row">
        <button data-act="calBait" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#fff;font-size:11px;font-weight:700">Set Umpan</button>
        <button data-act="calWater" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#fff;font-size:11px;font-weight:700">Set Air</button>
        <button data-act="calPrice" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#fff;font-size:11px;font-weight:700">Set Gems</button>
        <button data-act="calPunch" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#fff;font-size:11px;font-weight:700">Set Punch</button>
        <button data-act="calDoor" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#fff;font-size:11px;font-weight:700">Set Door</button>
        <button data-act="resetCal" style="border:1px solid #991b1b;border-radius:6px;padding:5px;background:#2a0d12;color:#fca5a5;font-size:11px;font-weight:700">Reset Kal</button>
      </div>
      <div class="nfa-grid-3">
        <button data-act="walkLeft" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0c1324;color:#fff;font-size:11px;font-weight:700">← Kiri</button>
        <button id="nfa-walk-mode-btn" data-act="walkMode" style="border:1px solid #2563eb;border-radius:6px;padding:5px;background:#0c1324;color:#93c5fd;font-size:11px;font-weight:700">Walk: OFF</button>
        <button data-act="walkRight" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0c1324;color:#fff;font-size:11px;font-weight:700">Kanan →</button>
      </div>
      <div class="nfa-grid-door">
        <button id="nfa-door-cycle-btn" data-act="doorCyclePreset" style="border:1px solid #2563eb;border-radius:7px;padding:6px 8px;background:#0c1324;color:#fff;font-weight:700;font-size:11px;text-align:left">Door: 5x (0)</button>
        <button data-act="doorMinus" style="padding:6px 10px;border:1px solid #2563eb;border-radius:7px;background:#0c1324;color:#fff;font-weight:700">-</button>
        <button data-act="doorPlus" style="padding:6px 10px;border:1px solid #2563eb;border-radius:7px;background:#0c1324;color:#fff;font-weight:700">+</button>
      </div>
      <div class="nfa-grid-2">
        <button data-act="toggleMarkers" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#fff;font-size:11px;font-weight:700">Lingkaran</button>
        <button data-act="resetTotal" style="border:1px solid #1e40af;border-radius:6px;padding:5px;background:#0b101b;color:#93c5fd;font-size:11px;font-weight:700">Reset Gems</button>
      </div>
      <div style="background:#090d16;border:1px solid #172554;border-radius:7px;padding:6px 7px;font-size:10px;color:#e2e8f0;flex-shrink:0">
        <div id="nfa-cal">Kalibrasi: U belum · A belum · G belum · K belum · P belum</div>
        <div id="nfa-phase" style="margin-top:2px">Fase: off</div>
        <div id="nfa-drop-info" style="margin-top:2px;color:#86efac">Drop: total 0 · scan 0 · err —</div>
        <div id="nfa-webhook-info" style="margin-top:2px;color:#fdba74">Webhook: EVENT</div>
        <div id="nfa-debug" style="margin-top:2px;color:#93c5fd">Baca gems: —</div>
      </div>
      <div id="nfa-message" style="font-size:11px;font-weight:700;color:#60a5fa;flex-shrink:0"></div>
    </div>
    <div class="nfa-rz-right" data-rz="right" title="Tarik untuk mengubah lebar"></div>
    <div class="nfa-rz-bottom" data-rz="bottom" title="Tarik untuk mengubah tinggi"></div>
    <div class="nfa-rz-corner" data-rz="both" title="Tarik untuk mengubah ukuran panel"></div>
  `;

  function onPointerDown(e) {
    if (!e.isTrusted || state.autoDispatching || !state.calibrationMode || panel.contains(e.target)) return;
    const { vw, vh } = getViewportSize();
    const mode = state.calibrationMode;
    if (!CAL_KEYS.includes(mode)) return;
    state.castPoints[mode] = { x: clamp01(e.clientX / vw), y: clamp01(e.clientY / vh) };
    saveCastPoints();
    renderCalibrationMarkers();
    state.calibrationMessage = `Posisi ${CAL_LABELS[mode] || mode} tersimpan.`;
    state.calibrationMode = null;
    requestPanelUpdate(true);
  }
  document.addEventListener('pointerdown', onPointerDown, true);

  let panelMinimized = false;
  const miniSummary = panel.querySelector('#nfa-mini-summary'), fullBodyEls = [...panel.querySelectorAll('.nfa-full-body')];
  const minBtn = panel.querySelector('[data-act="minimize"]'), badgeEl = panel.querySelector('#nfa-badge');
  const autoToggleBtns = [...panel.querySelectorAll('[data-act="autoToggle"]')];
  const dropToggleBtn = panel.querySelector('#nfa-drop-toggle-btn');
  const dropNowBtn = panel.querySelector('#nfa-drop-now-btn');
  const dropDoorBtn = panel.querySelector('#nfa-drop-door-btn');
  const secBtn = panel.querySelector('[data-act="securityToggle"]');
  const webhookTestBtn = panel.querySelector('#nfa-webhook-test-btn');
  const miniGemsEl = panel.querySelector('#nfa-mini-gems'), miniRuntimeEl = panel.querySelector('#nfa-mini-runtime');
  const actionEl = panel.querySelector('#nfa-action'), totalGemsEl = panel.querySelector('#nfa-total-gems');
  const gemsMetaEl = panel.querySelector('#nfa-gems-meta'), lastGemsEl = panel.querySelector('#nfa-last-gems');
  const walkModeBtn = panel.querySelector('#nfa-walk-mode-btn');
  const doorBtn = panel.querySelector('#nfa-door-cycle-btn'), calEl = panel.querySelector('#nfa-cal');
  const phaseEl = panel.querySelector('#nfa-phase'), dropInfoEl = panel.querySelector('#nfa-drop-info');
  const webhookInfoEl = panel.querySelector('#nfa-webhook-info');
  const debugEl = panel.querySelector('#nfa-debug'), messageEl = panel.querySelector('#nfa-message');
  const DOOR_PRESETS = [0, 3, 5, 8, 10, 15];
  const DROP_DOOR_PRESETS = [0, 1, 2, 3, 5, 8, 10];

  function applySavedPanelSize() {
    try {
      const raw = JSON.parse(localStorage.getItem(CFG.panelSizeStorageKey) || 'null');
      if (!raw) return;
      const { vw, vh } = getViewportSize();
      const maxW = Math.max(CFG.panelMinWidthPx, vw - 12);
      const maxH = Math.max(CFG.panelMinHeightPx, vh * CFG.panelMaxHeightRatio);
      if (Number.isFinite(raw.w)) panel.style.width = `${Math.round(Math.max(CFG.panelMinWidthPx, Math.min(CFG.panelMaxWidthPx, maxW, raw.w)))}px`;
      if (!panelMinimized && Number.isFinite(raw.h) && raw.h > 0) panel.style.height = `${Math.round(Math.max(CFG.panelMinHeightPx, Math.min(maxH, raw.h)))}px`;
      else if (!panelMinimized) panel.style.height = 'auto';
    } catch (_) {}
  }

  function savePanelSize() {
    const rect = panel.getBoundingClientRect();
    try { localStorage.setItem(CFG.panelSizeStorageKey, JSON.stringify({ w: Math.round(rect.width), h: panelMinimized ? null : Math.round(rect.height) })); } catch (_) {}
  }

  function setPanelMinimized(minimized) {
    panelMinimized = Boolean(minimized);
    miniSummary.style.display = panelMinimized ? 'flex' : 'none';
    fullBodyEls.forEach(el => { el.style.display = panelMinimized ? 'none' : ''; });
    if (panelMinimized) panel.style.height = 'auto'; else applySavedPanelSize();
    minBtn.textContent = panelMinimized ? '□' : '-';
    requestPanelUpdate(true);
  }

  function applyPanelAntiOverlap() {
    const isReeling = state.autoRunning && state.autoPhase === 'reel';
    panel.style.opacity = state.calibrationMode ? '0.45' : (isReeling ? '0.55' : '1');
    const rect = panel.getBoundingClientRect();
    const { vw, vh } = getViewportSize();
    const maxLeft = Math.max(0, vw - rect.width);
    const maxTop = Math.max(0, vh - rect.height);
    if (rect.left > maxLeft || rect.top > maxTop) {
      panel.style.left = `${Math.min(maxLeft, Math.max(0, rect.left))}px`;
      panel.style.top = `${Math.min(maxTop, Math.max(0, rect.top))}px`;
      panel.style.bottom = 'auto';
    }
  }

  function setDoorAfterCatches(val) {
    state.doorAfterCatches = Math.max(0, Math.min(99, Math.floor(val)));
    try { localStorage.setItem(CFG.doorCyclesStorageKey, String(state.doorAfterCatches)); } catch (_) {}
    requestPanelUpdate(true);
  }

  [...panel.querySelectorAll('button')].forEach(b => {
    if (b.dataset.act === 'minimize') return;
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'autoToggle') state.autoRunning ? stopAuto('manual_stop') : startAuto();
      if (act === 'dropToggle') toggleAutoDrop();
      if (act === 'dropNow') triggerDropNow();
      if (act === 'dropDoorPreset') { const i = DROP_DOOR_PRESETS.indexOf(state.dropDoorThreshold); setDropDoorThreshold(i >= 0 ? DROP_DOOR_PRESETS[(i + 1) % DROP_DOOR_PRESETS.length] : 3); }
      if (act === 'dropDoorMinus') setDropDoorThreshold(state.dropDoorThreshold - 1);
      if (act === 'dropDoorPlus') setDropDoorThreshold(state.dropDoorThreshold + 1);
      if (act === 'securityToggle') toggleSecurity();
      if (act === 'testWebhook') testWebhookNow();
      if (act === 'calBait') { state.calibrationMode = 'bait'; state.calibrationMessage = 'Ketuk posisi umpan (fallback scan).'; }
      if (act === 'calWater') { state.calibrationMode = 'water'; state.calibrationMessage = 'Ketuk area air.'; }
      if (act === 'calPrice') { state.calibrationMode = 'price'; state.calibrationMessage = 'Ketuk area gems.'; }
      if (act === 'calPunch') { state.calibrationMode = 'punch'; state.calibrationMessage = 'Ketuk tombol punch untuk masuk door.'; }
      if (act === 'calDoor') { state.calibrationMode = 'door'; state.calibrationMessage = 'Ketuk posisi door.'; }
      if (act === 'resetCal') resetAllCalibration();
      if (act === 'walkLeft') { state.walkDir = 'left'; pulseArrowKey('left', CFG.walkPulseMs); state.calibrationMessage = 'Input ArrowLeft dikirim.'; }
      if (act === 'walkRight') { state.walkDir = 'right'; pulseArrowKey('right', CFG.walkPulseMs); state.calibrationMessage = 'Input ArrowRight dikirim.'; }
      if (act === 'walkMode') {
        state.walkMode = state.walkMode === 'off' ? 'patrol' : 'off';
        if (state.walkMode === 'off') releaseAllArrowKeys();
        state.calibrationMessage = state.walkMode === 'patrol' ? `Auto walk ${state.walkDir.toUpperCase()} aktif.` : 'Auto walk dimatikan.';
      }
      if (act === 'doorCyclePreset') { const i = DOOR_PRESETS.indexOf(state.doorAfterCatches); setDoorAfterCatches(i >= 0 ? DOOR_PRESETS[(i + 1) % DOOR_PRESETS.length] : 5); }
      if (act === 'doorMinus') setDoorAfterCatches(state.doorAfterCatches - 1);
      if (act === 'doorPlus') setDoorAfterCatches(state.doorAfterCatches + 1);
      if (act === 'resetTotal') { state.totalGems = 0; state.catchCount = 0; state.catchesSinceDoor = 0; state.doorEntriesTotal = 0; state.doorsSinceDrop = 0; state.lastGems = null; }
      if (act === 'toggleMarkers') { state.markersHidden = !state.markersHidden; try { localStorage.setItem(CFG.markersHiddenKey, state.markersHidden ? '1' : '0'); } catch (_) {} renderCalibrationMarkers(); }
      requestPanelUpdate(true);
    });
  });

  minBtn.addEventListener('click', () => setPanelMinimized(!panelMinimized));
  document.documentElement.appendChild(panel);

  const dragHandle = panel.querySelector('#nfa-drag-handle');
  let panelDrag = null;
  dragHandle.addEventListener('pointerdown', e => {
    if (minBtn.contains(e.target) || (e.button !== undefined && e.button !== 0)) return;
    const rect = panel.getBoundingClientRect();
    panelDrag = { pointerId: e.pointerId, offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
    panel.style.left = `${rect.left}px`; panel.style.top = `${rect.top}px`; panel.style.right = 'auto';
    dragHandle.setPointerCapture?.(e.pointerId); e.preventDefault();
  });
  dragHandle.addEventListener('pointermove', e => {
    if (!panelDrag || e.pointerId !== panelDrag.pointerId) return;
    const { vw, vh } = getViewportSize();
    panel.style.left = `${Math.min(Math.max(0, vw - panel.offsetWidth), Math.max(0, e.clientX - panelDrag.offsetX))}px`;
    panel.style.top = `${Math.min(Math.max(0, vh - panel.offsetHeight), Math.max(0, e.clientY - panelDrag.offsetY))}px`;
    panel.style.bottom = 'auto';
  });
  const endDrag = e => { if (panelDrag && e.pointerId === panelDrag.pointerId) panelDrag = null; };
  dragHandle.addEventListener('pointerup', endDrag); dragHandle.addEventListener('pointercancel', endDrag);

  let panelResize = null;
  panel.querySelectorAll('[data-rz]').forEach(handle => {
    handle.addEventListener('pointerdown', e => {
      const axis = handle.dataset.rz;
      if ((panelMinimized && axis !== 'right') || (e.button !== undefined && e.button !== 0)) return;
      const rect = panel.getBoundingClientRect();
      panelResize = { pointerId: e.pointerId, axis, handle, startX: e.clientX, startY: e.clientY, startW: rect.width, startH: rect.height, left: rect.left, top: rect.top };
      panel.classList.add('nfa-resizing'); handle.setPointerCapture?.(e.pointerId); e.preventDefault(); e.stopPropagation();
    });
    handle.addEventListener('pointermove', e => {
      if (!panelResize || e.pointerId !== panelResize.pointerId || panelResize.handle !== handle) return;
      const { vw, vh } = getViewportSize();
      const maxW = Math.max(CFG.panelMinWidthPx, Math.min(CFG.panelMaxWidthPx, vw - panelResize.left - 6));
      const maxH = Math.max(CFG.panelMinHeightPx, Math.min(vh * CFG.panelMaxHeightRatio, vh - panelResize.top - 6));
      if (panelResize.axis === 'right' || panelResize.axis === 'both') panel.style.width = `${Math.round(Math.max(CFG.panelMinWidthPx, Math.min(maxW, panelResize.startW + (e.clientX - panelResize.startX))))}px`;
      if (!panelMinimized && (panelResize.axis === 'bottom' || panelResize.axis === 'both')) panel.style.height = `${Math.round(Math.max(CFG.panelMinHeightPx, Math.min(maxH, panelResize.startH + (e.clientY - panelResize.startY))))}px`;
    });
    const endResize = e => { if (panelResize && e.pointerId === panelResize.pointerId && panelResize.handle === handle) { panelResize = null; panel.classList.remove('nfa-resizing'); savePanelSize(); } };
    handle.addEventListener('pointerup', endResize); handle.addEventListener('pointercancel', endResize);
  });

  function updatePanel() {
    const t = now();
    state.lastPanelRenderAt = t;
    renderCalibrationMarkers();
    badgeEl.textContent = state.reloadingPage ? 'RELOAD' : (state.autoRunning ? 'ON' : 'OFF');
    autoToggleBtns.forEach(btn => { btn.textContent = state.autoRunning ? 'Stop Auto' : 'Start Auto'; });
    miniGemsEl.textContent = `${formatNum(state.totalGems)} Gems`;
    miniRuntimeEl.textContent = formatRuntime(getAutoRuntimeMs(t));
    if (panelMinimized) { applyPanelAntiOverlap(); return; }
    if (dropToggleBtn) {
      dropToggleBtn.textContent = state.dropEnabled ? 'Drop: ON' : 'Drop: OFF';
      dropToggleBtn.style.borderColor = state.dropEnabled ? '#22c55e' : '#475569';
      dropToggleBtn.style.color = state.dropEnabled ? '#86efac' : '#94a3b8';
    }
    if (dropNowBtn) {
      dropNowBtn.textContent = state.dropRunning ? 'Dropping...' : 'Drop Now (Scan & Buang)';
      dropNowBtn.disabled = state.dropRunning;
    }
    if (dropDoorBtn) {
      dropDoorBtn.textContent = state.dropDoorThreshold > 0
        ? `Drop Door: ${state.dropDoorThreshold}x (${state.doorsSinceDrop})`
        : `Drop Door: OFF (${state.doorsSinceDrop})`;
    }
    if (secBtn) secBtn.textContent = state.securityEnabled ? `Sec: ON (${formatCountdown(getSecurityRemainingMs(t))})` : 'Sec: OFF';
    if (webhookTestBtn) {
      webhookTestBtn.textContent = state.webhookSending ? 'Sending...' : 'Test Webhook';
      webhookTestBtn.disabled = state.webhookSending;
    }
    if (walkModeBtn) walkModeBtn.textContent = state.walkMode === 'patrol' ? `Walk: ${state.walkDir.toUpperCase()}` : 'Walk: OFF';
    actionEl.textContent = state.reloadingPage ? 'RELOADING' : (state.dropRunning ? 'DROPPING' : (state.baitSummonBusy ? 'SUMMON_BAIT' : (state.autoRunning ? (state.autoPhase === 'reel' ? (state.autoHeld ? 'HOLD' : 'RELEASE') : state.autoPhase.toUpperCase()) : 'IDLE')));
    const avg = state.catchCount > 0 ? Math.round(state.totalGems / state.catchCount) : 0;
    totalGemsEl.textContent = formatNum(state.totalGems);
    gemsMetaEl.textContent = `${formatNum(state.catchCount)} tangkapan · avg ${formatNum(avg)}`;
    lastGemsEl.textContent = state.lastGems != null ? `Terakhir: +${formatNum(state.lastGems)}` : 'Terakhir: —';
    if (doorBtn) doorBtn.textContent = state.doorAfterCatches > 0 ? `Door: ${state.doorAfterCatches}x (${state.catchesSinceDoor})` : `Door: OFF (${state.catchesSinceDoor})`;
    calEl.textContent = `Kalibrasi: U ${isValidPoint(state.castPoints.bait) ? 'OK' : state.scanSource.bait} · A ${isValidPoint(state.castPoints.water) ? 'OK' : 'belum'} · G ${isValidPoint(state.castPoints.price) ? 'OK' : 'belum'} · K ${isValidPoint(state.castPoints.punch) ? 'OK' : 'belum'} · P ${isValidPoint(state.castPoints.door) ? 'OK' : 'belum'}`;
    phaseEl.textContent = `Fase: ${state.autoPhase} · doorIn=${state.doorEntriesTotal} · rec=${state.recoveryCount}`;
    if (dropInfoEl) dropInfoEl.textContent = `Drop: total ${state.dropDroppedTotal} · scan ${state.dropLastScanCount} · err ${state.dropLastError || '—'}`;
    if (webhookInfoEl) webhookInfoEl.textContent = `Webhook: ${state.webhookLastStatus}`;
    debugEl.textContent = isValidPoint(state.castPoints.price) ? `Baca gems: ${state.debug.rawPrice ?? '—'} -> ${state.debug.price != null ? formatNum(state.debug.price) : '—'}` : 'Baca gems: area gems belum dikalibrasi';
    messageEl.textContent = state.calibrationMessage || (state.autoRunning ? '' : (state.stopReason ? `Auto berhenti: ${STOP_LABELS[state.stopReason] || state.stopReason}` : ''));
    applyPanelAntiOverlap();
  }

  function requestPanelUpdate(force = false) { if (force || (now() - state.lastPanelRenderAt >= CFG.panelUpdateIntervalMs)) updatePanel(); }

  const onViewportChange = () => {
    renderCalibrationMarkers();
    applySavedPanelSize();
    applyPanelAntiOverlap();
  };

  const onVisibilityOrShow = () => {
    if (document.visibilityState === 'hidden') {
      saveCastPoints();
      return;
    }
    loadCastPoints();
    renderCalibrationMarkers();
    requestPanelUpdate(true);
  };

  window.addEventListener('resize', onViewportChange, { passive: true });
  window.visualViewport?.addEventListener('resize', onViewportChange, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityOrShow);
  window.addEventListener('pageshow', onVisibilityOrShow);
  renderCalibrationMarkers();
  applySavedPanelSize();
  updatePanel();

  const watchdogTimer = setInterval(enforceHoldSafety, CFG.safetyWatchdogIntervalMs);
  const loopTimer = setInterval(() => { enforceNoGemsSafety(now()); processAutoPhases(); requestPanelUpdate(false); }, 120);
  const catchTimer = setInterval(scanCatch, CFG.catchScanIntervalMs);

  const cleanup = () => {
    clearDropTimer();
    saveCastPoints();
    stopAuto('manual_stop');
    clearInterval(watchdogTimer);
    clearInterval(loopTimer);
    clearInterval(catchTimer);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('visibilitychange', onVisibilityOrShow);
    window.removeEventListener('pageshow', onVisibilityOrShow);
    window.removeEventListener('resize', onViewportChange);
    window.visualViewport?.removeEventListener('resize', onViewportChange);
  };
  window.addEventListener('pagehide', cleanup, { once: true });
  window.addEventListener('beforeunload', cleanup, { once: true });
})();

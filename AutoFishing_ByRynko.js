// ==UserScript==
// @name         Neotopia Fishing Auto V3.15.7 - Tampermonkey Manual Toggle
// @namespace    neotopia-fishing-auto
// @version      3.15.7-tm.6
// @description  Auto fishing Tampermonkey userscript with window-like multi-edge touch resize, responsive controls, auto-refresh on no-gems security, and upgraded reel controller.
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
    version: '3.15.7-TM',
    castStorageKey: 'nfa3150-cast-points',
    markersHiddenKey: 'nfa-markers-hidden',
    doorCyclesStorageKey: 'nfa-door-cycles',
    securityEnabledKey: 'nfa-security-enabled',
    panelSizeStorageKey: 'nfa-panel-size',
    panelMinWidthPx: 190,
    panelMaxWidthPx: 640,
    panelMinHeightPx: 130,
    panelMaxHeightRatio: 0.94,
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
    gemsSearchRadiusPx: 48
  };

  const STOP_LABELS = {
    no_gems_timeout: 'keamanan aktif: tidak ada penambahan gems selama 10 menit (refresh halaman)',
    manual_stop: 'dihentikan manual oleh pengguna',
    water_tap_failed: 'gagal mengetuk area air (pemulihan otomatis)',
    bite_tap_failed: 'gagal mengetuk prompt gigitan (pemulihan otomatis)'
  };

  const now = () => performance.now();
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
    doorSequenceAttempts: 0,
    doorLastSequenceAt: 0,
    worldWaitStartedAt: 0,
    worldQuietSince: null,
    stopReason: '',
    reloadingPage: false,
    calibrationMode: null,
    calibrationMessage: '',
    castPoints: { bait: null, water: null, price: null, punch: null, door: null },
    catchActive: false,
    catchLastReadableAt: 0,
    lastGems: null,
    catchCount: 0,
    totalGems: 0,
    debug: { rawPrice: null, price: null },
    markersHidden: false,
    lastPanelRenderAt: 0
  };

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

  function markCycleActivity(t = now()) {
    state.lastCycleActivityAt = t;
  }

  try {
    const saved = JSON.parse(localStorage.getItem(CFG.castStorageKey) || '{}');
    for (const k of ['bait', 'water', 'price', 'punch', 'door']) {
      if (saved[k] && Number.isFinite(saved[k].x) && Number.isFinite(saved[k].y)) {
        state.castPoints[k] = saved[k];
      }
    }
  } catch (_) {}
  try { state.markersHidden = localStorage.getItem(CFG.markersHiddenKey) === '1'; } catch (_) {}
  try {
    const rawCycles = Number(localStorage.getItem(CFG.doorCyclesStorageKey));
    if (Number.isFinite(rawCycles) && rawCycles >= 0) state.doorAfterCatches = Math.floor(rawCycles);
  } catch (_) {}
  try {
    const rawSec = localStorage.getItem(CFG.securityEnabledKey);
    if (rawSec === '0') state.securityEnabled = false;
    else if (rawSec === '1') state.securityEnabled = true;
  } catch (_) {}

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
    const vw = Math.max(1, document.documentElement.clientWidth);
    const vh = Math.max(1, document.documentElement.clientHeight);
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
    if (!state.autoHeld || state.autoHoldStartedAt == null) return;
    if (now() - state.autoHoldStartedAt >= CFG.autoMaxHoldMs) attemptAutoRelease();
  }

  function triggerPageReload(reason = 'no_gems_timeout') {
    if (state.reloadingPage) return;
    state.reloadingPage = true;
    state.calibrationMessage = `Melakukan refresh halaman (${reason})...`;
    try {
      if (state.autoHeld) attemptAutoRelease();
      state.autoRunning = false;
      clearInterval(state.trackTimer);
      state.trackTimer = null;
      if (typeof watchdogTimer !== 'undefined') clearInterval(watchdogTimer);
      if (typeof loopTimer !== 'undefined') clearInterval(loopTimer);
      if (typeof catchTimer !== 'undefined') clearInterval(catchTimer);
    } catch (_) {}
    requestPanelUpdate(true);
    setTimeout(() => {
      try {
        window.location.reload();
      } catch (_) {
        window.location.href = window.location.href;
      }
    }, 120);
  }

  function enforceNoGemsSafety(t = now()) {
    if (!state.autoRunning || !state.securityEnabled || state.reloadingPage) return;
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
    const p = state.castPoints[which];
    if (!p) return null;
    return {
      x: Math.round(p.x * document.documentElement.clientWidth),
      y: Math.round(p.y * document.documentElement.clientHeight)
    };
  }

  function fallbackWaterPoint() {
    const w = Math.max(1, document.documentElement.clientWidth);
    const h = Math.max(1, document.documentElement.clientHeight);
    return { x: Math.round(w * 0.5), y: Math.round(h * 0.55) };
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
    if (!state.autoRunning) return;
    if (state.lastCycleActivityAt == null) state.lastCycleActivityAt = t;
    if (t - state.lastCycleActivityAt >= CFG.stallRecastTimeoutMs) {
      recoverToCast('stall_2m', t);
    }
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
    if (el.tagName === 'IMG') {
      return (el.alt || el.title || '').replace(/\s+/g, ' ').trim();
    }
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
    const vw = Math.max(1, document.documentElement.clientWidth);
    const vh = Math.max(1, document.documentElement.clientHeight);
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
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = Math.max(0, r.left - x, x - r.right);
      const dy = Math.max(0, r.top - y, y - r.bottom);
      const edgeDist = Math.hypot(dx, dy);
      const centerDist = Math.hypot(cx - x, cy - y);
      const scoreDist = Math.min(edgeDist, centerDist * 0.65);
      if (scoreDist <= bestDist) {
        bestDist = scoreDist;
        best = { raw: txt, gems };
      }
    }
    if (best) return best;

    for (const el of document.elementsFromPoint(x, y)) {
      if (panel.contains(el) || !visible(el)) continue;
      const txt = extractOwnText(el);
      if (txt) return { raw: txt, gems: null };
    }
    return { raw: null, gems: null };
  }

  function scanCatch() {
    if (!state.castPoints.price) return;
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
      if (matchedCls && (r.width * r.height > 12000 || /loading|travel|world|warp/i.test(txt))) {
        return true;
      }
      if (el.children.length === 0 && /^(loading|traveling\.\.\.|entering world\.\.\.|warping\.\.\.)$/i.test(txt)) {
        return true;
      }
    }
    return false;
  }

  function isWorldReadyForFishing(t) {
    const waitElapsed = t - state.worldWaitStartedAt;
    if (waitElapsed < CFG.worldTransitionMinMs) {
      state.worldQuietSince = null;
      return false;
    }
    if (findReel() || hasLoadingOverlay()) {
      state.worldQuietSince = null;
      return false;
    }
    if (state.worldQuietSince == null) state.worldQuietSince = t;
    const quietEnough = (t - state.worldQuietSince) >= CFG.worldQuietConfirmMs;
    const timedOut = waitElapsed >= CFG.worldReadyTimeoutMs;
    return quietEnough || timedOut;
  }

  function processAutoPhases() {
    if (!state.autoRunning) return;
    const t = now();
    enforceNoGemsSafety(t);
    if (!state.autoRunning) return;
    enforceStallRecastSafety(t);
    if (!state.autoRunning) return;

    const elapsed = t - state.autoPhaseStartedAt;

    if (state.autoPhase === 'casting_bait' && elapsed >= 120) {
      const baitPt = calibratedPoint('bait');
      if (!baitPt) {
        state.calibrationMessage = 'Kalibrasi Umpan (U) belum diatur -> lewati ke Air.';
        phaseSet('casting_water');
        return;
      }
      if (!dispatchTapAt(baitPt)) {
        state.dispatchRetryCount++;
        if (state.dispatchRetryCount >= 4) {
          state.autoPhaseStartedAt = t + 1200;
          state.dispatchRetryCount = 0;
        }
        return;
      }
      state.dispatchRetryCount = 0;
      phaseSet('casting_water');
      return;
    }

    if (state.autoPhase === 'casting_water' && elapsed >= CFG.castTapGapMs) {
      const pt = calibratedPoint('water') || fallbackWaterPoint();
      if (!dispatchTapAt(pt)) {
        state.dispatchRetryCount++;
        if (state.dispatchRetryCount >= 4) recoverToCast('water_tap_failed', t);
        return;
      }
      state.dispatchRetryCount = 0;
      phaseSet('waiting_bite');
      return;
    }

    if (state.autoPhase === 'post_catch_wait') {
      const absentLongEnough = state.autoReelAbsentSince != null &&
        t - state.autoReelAbsentSince >= CFG.reelAbsentConfirmMs;
      if ((elapsed >= CFG.postCatchDelayMs && absentLongEnough && !state.reel && !findReel()) || elapsed >= 12000) {
        resetCycleTracking();
        if (state.doorAfterCatches > 0 && state.catchesSinceDoor >= state.doorAfterCatches) {
          if (!state.castPoints.punch || !state.castPoints.door) {
            state.catchesSinceDoor = 0;
            state.calibrationMessage = 'Punch/Door belum dikalibrasi -> lanjut cast.';
            phaseSet('casting_bait');
            return;
          }
          state.doorSequenceAttempts = 0;
          state.doorLastSequenceAt = 0;
          phaseSet('punching_door');
          return;
        }
        phaseSet('casting_bait');
      }
      return;
    }

    if (state.autoPhase === 'punching_door' && elapsed >= 120) {
      if (!state.castPoints.punch || !state.castPoints.door) {
        state.catchesSinceDoor = 0;
        phaseSet('casting_bait');
        return;
      }
      if (!dispatchTapAt(calibratedPoint('punch'))) {
        state.dispatchRetryCount++;
        if (state.dispatchRetryCount >= 4) recoverToCast('punch_tap_failed', t);
        return;
      }
      state.dispatchRetryCount = 0;
      state.doorSequenceAttempts++;
      state.doorLastSequenceAt = t;
      phaseSet('tapping_door');
      return;
    }

    if (state.autoPhase === 'tapping_door' && elapsed >= CFG.doorTapGapMs) {
      if (!state.castPoints.door) {
        state.catchesSinceDoor = 0;
        phaseSet('casting_bait');
        return;
      }
      if (!dispatchTapAt(calibratedPoint('door'))) {
        state.dispatchRetryCount++;
        if (state.dispatchRetryCount >= 4) recoverToCast('door_tap_failed', t);
        return;
      }
      state.dispatchRetryCount = 0;
      state.worldWaitStartedAt = t;
      state.worldQuietSince = null;
      phaseSet('waiting_world_ready');
      return;
    }

    if (state.autoPhase === 'waiting_world_ready') {
      if (!state.worldWaitStartedAt) state.worldWaitStartedAt = t;
      if (isWorldReadyForFishing(t)) {
        state.catchesSinceDoor = 0;
        state.doorSequenceAttempts = 0;
        state.worldWaitStartedAt = 0;
        state.worldQuietSince = null;
        resetCycleTracking();
        phaseSet('casting_bait');
        return;
      }
      if (!hasLoadingOverlay() &&
          state.doorSequenceAttempts < CFG.doorMaxTapAttempts &&
          (t - state.doorLastSequenceAt >= CFG.doorRetryWaitMs)) {
        phaseSet('punching_door');
        return;
      }
      if (t - state.worldWaitStartedAt >= CFG.worldReadyTimeoutMs + 6000) {
        recoverToCast('world_timeout', t);
      }
      return;
    }

    if (state.autoPhase === 'waiting_bite') {
      const prompt = findBitePrompt();
      if (prompt && !state.autoBiteTapped) {
        if (!dispatchTapAt({ x: prompt.x, y: prompt.y })) {
          state.dispatchRetryCount++;
          if (state.dispatchRetryCount >= 4) recoverToCast('bite_tap_failed', t);
          return;
        }
        state.dispatchRetryCount = 0;
        state.autoBiteTapped = true;
        phaseSet('await_reel');
        return;
      }
      if (elapsed > CFG.biteWaitTimeoutMs) {
        recoverToCast('bite_wait_timeout', t);
      }
    }

    if (state.autoPhase === 'await_reel' && elapsed > CFG.reelEntryTimeoutMs) {
      recoverToCast('reel_not_detected', t);
    }
  }

  function beginAutoLoopWait() {
    if (!state.autoRunning) return;
    if (state.autoHeld) attemptAutoRelease();
    state.autoWaitFrames = 0;
    state.autoLastDirection = 'unknown';
    state.autoReelAbsentSince = null;
    state.autoSawPositiveProgress = false;
    state.autoBiteTapped = false;
    phaseSet('post_catch_wait');
  }

  function autoControllerStepUpgraded(f) {
    if (!state.autoRunning || state.autoPhase !== 'reel') return;
    const t = now();
    if (!state.reel || !state.reel.isConnected) {
      beginAutoLoopWait();
      return;
    }
    if (state.autoHeld && state.autoHoldStartedAt != null && t - state.autoHoldStartedAt >= CFG.autoMaxHoldMs) {
      setAutoHold(false, true);
      state.autoWaitFrames = 2;
      return;
    }
    if (f.progressFresh && Number.isFinite(f.progress)) {
      if (f.progress > 0.001) {
        state.autoSawPositiveProgress = true;
        markCycleActivity(t);
      } else if (state.autoSawPositiveProgress && f.progress <= 0.001) {
        beginAutoLoopWait();
        return;
      }
    }
    if (state.lastReelProgressMoveAt != null && t - state.lastReelProgressMoveAt >= CFG.reelStuckRecastMs) {
      recoverToCast('reel_progress_stuck', t);
      return;
    }
    const fishAge = f.fish?.trackAgeMs ?? 0;
    const boxAge = f.box?.trackAgeMs ?? 0;
    if (
      !f.fish || !f.box || f.sameElement ||
      !Number.isFinite(f.relativeVelocityY) || !Number.isFinite(f.fishBoxDeltaY) ||
      f.motionQuality === 'insufficient_pair' ||
      f.motionConfidence < CFG.autoMinConfidence ||
      fishAge < CFG.autoMinTrackAgeMs || boxAge < CFG.autoMinTrackAgeMs
    ) {
      if (state.autoHeld) setAutoHold(false, true);
      state.autoWaitFrames = 0;
      return;
    }

    const bandVel = CFG.autoDirectionVelocityPx;
    const releaseBandPx = CFG.autoReleaseBandPx ?? CFG.autoCenterBandPx;
    const dir = f.relativeVelocityY > bandVel ? 'down' : f.relativeVelocityY < -bandVel ? 'up' : 'stable';
    if (dir !== 'stable' && state.autoLastDirection !== 'unknown' && dir !== state.autoLastDirection) {
      state.autoWaitFrames = CFG.autoReversalWaitFrames;
      state.autoLastDirection = dir;
      return;
    }
    if (state.autoWaitFrames > 0) {
      state.autoWaitFrames--;
      return;
    }
    if (dir !== 'stable') state.autoLastDirection = dir;

    if (f.fishBoxDeltaY < -CFG.autoCenterBandPx && dir !== 'down') {
      setAutoHold(true);
      return;
    }
    if (f.fishBoxDeltaY > releaseBandPx && dir !== 'up') {
      setAutoHold(false);
      return;
    }
    if (dir === 'down' && f.fishBoxDeltaY > 0) {
      setAutoHold(false);
    }
  }

  function trackFrame() {
    if (!state.autoRunning) return;
    const t = now();
    const reel = findReel();
    if (!reel) {
      state.reel = null;
      state.fishTrack = null;
      state.boxTrack = null;
      state.motionVelocityHistory = [];
      if (state.autoPhase === 'reel') {
        beginAutoLoopWait();
      }
      if (state.autoRunning && state.autoPhase === 'post_catch_wait' && state.autoReelAbsentSince == null) {
        state.autoReelAbsentSince = t;
      }
      return;
    }
    state.reel = reel;
    if (state.autoPhase === 'post_catch_wait') state.autoReelAbsentSince = null;
    if (state.autoPhase === 'await_reel' || state.autoPhase === 'waiting_bite') phaseSet('reel');

    const p = readProgress(reel);
    if (p != null) {
      if (state.lastObservedProgress == null || Math.abs(p - state.lastObservedProgress) >= 0.005) {
        state.lastReelProgressMoveAt = t;
        state.lastObservedProgress = p;
        markCycleActivity(t);
      }
      state.lastProgress = p;
      state.lastProgressAt = t;
    } else if (state.lastReelProgressMoveAt == null) {
      state.lastReelProgressMoveAt = t;
    }
    const progressAge = state.lastProgressAt == null ? null : t - state.lastProgressAt;
    const progressFresh = progressAge != null && progressAge <= CFG.progressStaleMs;

    const found = collectCandidates(reel, rectOf(reel));
    let fish = chooseCandidate(found.fish, state.fishTrack, t);
    let box = chooseCandidate(found.boxes, state.boxTrack, t);
    if (fish && box && fish.el === box.el) {
      const nextBox = found.boxes.filter(c => c.el !== fish.el).sort((a, b) => b.score - a.score)[0];
      const nextFish = found.fish.filter(c => c.el !== box.el).sort((a, b) => b.score - a.score)[0];
      if (nextBox) box = nextBox;
      else if (nextFish) fish = nextFish;
      else box = null;
    }

    const fishOut = updateTrack('fishTrack', fish, t);
    const boxOut = updateTrack('boxTrack', box, t);
    const sameElement = Boolean(fishOut && boxOut && fishOut.el === boxOut.el);
    const fishBoxDeltaY = fishOut && boxOut ? fishOut.rect.centerY - boxOut.rect.centerY : null;
    const relativeVelocityY = (Number.isFinite(fishOut?.smoothedVelocity?.y) && Number.isFinite(boxOut?.smoothedVelocity?.y))
      ? fishOut.smoothedVelocity.y - boxOut.smoothedVelocity.y
      : null;
    const motion = sameElement
      ? { confidence: 0, quality: 'insufficient_pair' }
      : estimateMotionRel(fishOut, boxOut, relativeVelocityY, { fish: found.fish.length, box: found.boxes.length });

    autoControllerStepUpgraded({
      fish: fishOut ? { trackAgeMs: fishOut.trackAgeMs } : null,
      box: boxOut ? { trackAgeMs: boxOut.trackAgeMs } : null,
      sameElement,
      progress: state.lastProgress,
      progressFresh,
      motionQuality: motion.quality,
      motionConfidence: motion.confidence,
      fishBoxDeltaY,
      relativeVelocityY
    });
  }

  function startAuto() {
    if (state.autoRunning) return;
    if (!state.castPoints.bait) {
      state.calibrationMessage = 'Umpan belum dikalibrasi; akan langsung ke posisi Air.';
    }
    const t = now();
    state.autoRunning = true;
    state.autoRunStartedAt = t;
    state.lastGemGainAt = t;
    state.lastCycleActivityAt = t;
    state.lastReelProgressMoveAt = t;
    state.lastObservedProgress = null;
    state.recoveryCount = 0;
    state.dispatchRetryCount = 0;
    state.autoHeld = false;
    state.autoHoldStartedAt = null;
    state.autoLastSwitchAt = 0;
    state.autoWaitFrames = 0;
    state.autoLastDirection = 'unknown';
    state.autoSawPositiveProgress = false;
    state.autoBiteTapped = false;
    state.autoReelAbsentSince = null;
    state.doorSequenceAttempts = 0;
    state.doorLastSequenceAt = 0;
    state.worldWaitStartedAt = 0;
    state.worldQuietSince = null;
    state.reel = null;
    state.fishTrack = null;
    state.boxTrack = null;
    state.lastProgress = null;
    state.lastProgressAt = null;
    state.motionVelocityHistory = [];
    state.stopReason = '';
    clearInterval(state.trackTimer);
    state.trackTimer = setInterval(trackFrame, CFG.sampleIntervalMs);
    phaseSet('casting_bait');
  }

  function stopAuto(reason = 'manual_stop') {
    if (reason === 'no_gems_timeout' && !state.securityEnabled) {
      recoverToCast(reason);
      return;
    }
    const t = now();
    if (state.autoRunning && state.autoRunStartedAt != null) {
      state.autoActiveAccumMs += Math.max(0, t - state.autoRunStartedAt);
    }
    state.autoRunning = false;
    state.autoRunStartedAt = null;
    if (state.autoHeld) attemptAutoRelease();
    clearInterval(state.trackTimer);
    state.trackTimer = null;
    resetCycleTracking();
    state.autoWaitFrames = 0;
    state.autoLastDirection = 'unknown';
    state.autoPhase = 'off';
    state.autoBiteTapped = false;
    state.doorSequenceAttempts = 0;
    state.doorLastSequenceAt = 0;
    state.worldWaitStartedAt = 0;
    state.worldQuietSince = null;
    state.stopReason = reason;
    if (reason === 'manual_stop') {
      state.calibrationMessage = 'Auto dimatikan manual. Tekan Start Auto untuk melanjutkan.';
    }
    requestPanelUpdate(true);
  }

  function toggleSecurity() {
    state.securityEnabled = !state.securityEnabled;
    if (state.securityEnabled && state.autoRunning) {
      state.lastGemGainAt = now();
    }
    try { localStorage.setItem(CFG.securityEnabledKey, state.securityEnabled ? '1' : '0'); } catch (_) {}
    state.calibrationMessage = state.securityEnabled
      ? 'Keamanan 10 menit (auto-refresh) diaktifkan.'
      : 'Keamanan 10 menit (auto-refresh) dimatikan.';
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
    const vw = Math.max(1, document.documentElement.clientWidth);
    const vh = Math.max(1, document.documentElement.clientHeight);
    for (const spec of MARKER_SPECS) {
      let marker = calibrationMarkers[spec.key];
      const point = state.castPoints[spec.key];
      const show = !!point && !state.markersHidden;
      if (!show) {
        if (marker) marker.style.display = 'none';
        continue;
      }
      if (!marker) {
        marker = document.createElement('div');
        marker.setAttribute('aria-hidden', 'true');
        marker.style.cssText = 'position:fixed;width:20px;height:20px;box-sizing:border-box;border:2px solid #ffffff;border-radius:50%;display:flex;align-items:center;justify-content:center;font:bold 10px/1 Arial,sans-serif;color:#05070c;pointer-events:none;z-index:2147483646;transform:translate(-50%,-50%);';
        document.documentElement.appendChild(marker);
        calibrationMarkers[spec.key] = marker;
        marker.textContent = spec.label;
        marker.title = spec.title;
        marker.style.background = spec.color;
      }
      marker.style.left = (point.x * vw) + 'px';
      marker.style.top = (point.y * vh) + 'px';
      marker.style.display = 'flex';
    }
  }

  function setMarkersHidden(hidden) {
    state.markersHidden = hidden;
    try { localStorage.setItem(CFG.markersHiddenKey, hidden ? '1' : '0'); } catch (_) {}
    renderCalibrationMarkers();
    requestPanelUpdate(true);
  }

  function onPointerDown(e) {
    if (state.autoDispatching || !state.calibrationMode || panel.contains(e.target)) return;
    const w = Math.max(1, document.documentElement.clientWidth);
    const h = Math.max(1, document.documentElement.clientHeight);
    const mode = state.calibrationMode;
    state.castPoints[mode] = { x: clamp01(e.clientX / w), y: clamp01(e.clientY / h) };
    try { localStorage.setItem(CFG.castStorageKey, JSON.stringify(state.castPoints)); } catch (_) {}
    renderCalibrationMarkers();
    state.calibrationMessage = `Posisi ${CAL_LABELS[mode] || mode} tersimpan.`;
    state.calibrationMode = null;
    requestPanelUpdate(true);
  }
  document.addEventListener('pointerdown', onPointerDown, true);

  const styleEl = document.createElement('style');
  styleEl.id = 'neotopia-fishing-auto-style';
  styleEl.textContent = `
    #neotopia-fishing-auto-panel {
      position: fixed;
      background: #0b0f17;
      color: #ffffff;
      border-radius: 10px;
      border: 1.5px solid #2563eb;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.72);
      container-type: inline-size;
      display: flex;
      flex-direction: column;
      gap: 6px;
      box-sizing: border-box;
      user-select: none;
      -webkit-user-select: none;
    }
    #neotopia-fishing-auto-panel.nfa-resizing {
      border-color: #60a5fa;
    }
    #neotopia-fishing-auto-panel .nfa-scroll-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      touch-action: pan-y;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-right: 2px;
    }
    #neotopia-fishing-auto-panel button {
      font-family: Arial, sans-serif;
      cursor: pointer;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      touch-action: manipulation;
    }
    .nfa-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
    .nfa-grid-top { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 5px; }
    .nfa-grid-door { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 5px; }
    .nfa-card { background: #0c111d; border: 1px solid #172554; border-radius: 8px; padding: 6px 7px; min-width: 0; }

    .nfa-rz-right {
      position: absolute;
      top: 6px;
      right: -6px;
      width: 14px;
      height: calc(100% - 20px);
      cursor: ew-resize;
      touch-action: none;
      z-index: 5;
    }
    .nfa-rz-bottom {
      position: absolute;
      left: 6px;
      bottom: -6px;
      width: calc(100% - 22px);
      height: 14px;
      cursor: ns-resize;
      touch-action: none;
      z-index: 5;
    }
    .nfa-rz-corner {
      position: absolute;
      right: -5px;
      bottom: -5px;
      width: 26px;
      height: 26px;
      cursor: nwse-resize;
      touch-action: none;
      z-index: 6;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
      padding: 3px;
    }
    .nfa-rz-corner::after {
      content: "";
      width: 12px;
      height: 12px;
      border-right: 2.5px solid #93c5fd;
      border-bottom: 2.5px solid #93c5fd;
      border-bottom-right-radius: 3px;
      opacity: 0.9;
    }
    #neotopia-fishing-auto-panel.nfa-minimized .nfa-rz-bottom,
    #neotopia-fishing-auto-panel.nfa-minimized .nfa-rz-corner {
      display: none;
    }

    @container (max-width: 235px) {
      #neotopia-fishing-auto-panel .nfa-grid-2,
      #neotopia-fishing-auto-panel .nfa-grid-top {
        grid-template-columns: minmax(0, 1fr);
      }
      #neotopia-fishing-auto-panel button {
        font-size: 10px !important;
        padding: 5px 5px !important;
      }
      #neotopia-fishing-auto-panel #nfa-total-gems {
        font-size: 13px !important;
      }
      #neotopia-fishing-auto-panel #nfa-action {
        font-size: 12px !important;
      }
    }
    @container (min-width: 370px) {
      #neotopia-fishing-auto-panel .nfa-cal-row {
        grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
      }
      #neotopia-fishing-auto-panel button {
        font-size: 12px !important;
      }
    }
    @container (min-width: 460px) {
      #neotopia-fishing-auto-panel .nfa-stats-row {
        grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
      }
    }
  `;
  document.documentElement.appendChild(styleEl);

  const panel = document.createElement('div');
  panel.id = 'neotopia-fishing-auto-panel';
  panel.style.cssText = 'position:fixed;z-index:2147483647;left:8px;top:8px;right:auto;padding:9px;font:12px/1.35 Arial,sans-serif;width:286px;height:430px;max-width:calc(100vw - 12px);max-height:94vh;box-sizing:border-box;';
  panel.innerHTML = `
    <div id="nfa-drag-handle" style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700;padding:7px 8px;border-radius:8px;background:#0d1322;border:1px solid #1e3a8a;cursor:move;touch-action:none;user-select:none;-webkit-user-select:none;flex-shrink:0">
      <span id="nfa-title-text" style="color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Auto Fishing V${CFG.version}</span>
      <span style="display:flex;align-items:center;gap:6px;flex-shrink:0">
        <span id="nfa-badge" style="font-size:10px;padding:2px 7px;border-radius:10px;background:#090c14;color:#93c5fd;border:1px solid #1e3a8a">OFF</span>
        <button data-act="minimize" style="padding:2px 8px;border:1px solid #3b82f6;border-radius:5px;background:#090c14;color:#ffffff;font-weight:700">-</button>
      </span>
    </div>

    <div id="nfa-mini-summary" style="display:none;align-items:center;justify-content:space-between;gap:6px;background:#0c111d;border:1px solid #1e3a8a;border-radius:8px;padding:6px 7px;font-size:11px;font-weight:700">
      <span id="nfa-mini-gems" style="color:#ffffff;white-space:nowrap">0 Gems</span>
      <button data-act="autoToggle" style="border:1px solid #60a5fa;border-radius:6px;padding:4px 8px;background:#1d4ed8;color:#ffffff;font-weight:700;font-size:11px;white-space:nowrap">Start Auto</button>
      <span id="nfa-mini-runtime" style="color:#93c5fd;font-variant-numeric:tabular-nums;white-space:nowrap">00:00:00</span>
    </div>

    <div class="nfa-scroll-body nfa-full-body">
      <div class="nfa-grid-2 nfa-stats-row">
        <div class="nfa-card">
          <div style="font-size:10px;color:#60a5fa;font-weight:700">AKUMULASI GEMS</div>
          <div id="nfa-total-gems" style="font-size:15px;font-weight:700;color:#ffffff;margin-top:2px">0</div>
          <div id="nfa-gems-meta" style="font-size:10px;color:#cbd5e1;margin-top:2px">0 tangkapan · avg 0</div>
        </div>
        <div class="nfa-card">
          <div style="font-size:10px;color:#60a5fa;font-weight:700">STATUS AKSI</div>
          <div id="nfa-action" style="font-size:14px;font-weight:700;color:#ffffff;margin-top:2px">IDLE</div>
          <div id="nfa-last-gems" style="font-size:10px;color:#cbd5e1;margin-top:2px">Terakhir: —</div>
        </div>
      </div>

      <div class="nfa-grid-top">
        <button data-act="autoToggle" style="border:1px solid #60a5fa;border-radius:7px;padding:8px;background:#1d4ed8;color:#ffffff;font-weight:700;font-size:12px">Start Auto</button>
        <button data-act="securityToggle" style="border:1px solid #3b82f6;border-radius:7px;padding:8px 6px;background:#0c1324;color:#ffffff;font-weight:700;font-size:11px;font-variant-numeric:tabular-nums">Sec: ON (10:00)</button>
      </div>

      <div class="nfa-grid-2 nfa-cal-row">
        <button data-act="calBait" style="border:1px solid #1e40af;border-radius:6px;padding:6px 5px;background:#0b101b;color:#ffffff;font-size:11px;font-weight:700">Set Umpan</button>
        <button data-act="calWater" style="border:1px solid #1e40af;border-radius:6px;padding:6px 5px;background:#0b101b;color:#ffffff;font-size:11px;font-weight:700">Set Air</button>
        <button data-act="calPrice" style="border:1px solid #1e40af;border-radius:6px;padding:6px 4px;background:#0b101b;color:#ffffff;font-size:11px;font-weight:700">Set Gems</button>
        <button data-act="calPunch" style="border:1px solid #1e40af;border-radius:6px;padding:6px 4px;background:#0b101b;color:#ffffff;font-size:11px;font-weight:700">Set Punch</button>
        <button data-act="calDoor" style="border:1px solid #1e40af;border-radius:6px;padding:6px 4px;background:#0b101b;color:#ffffff;font-size:11px;font-weight:700">Set Door</button>
      </div>

      <div class="nfa-grid-door">
        <button id="nfa-door-cycle-btn" data-act="doorCyclePreset" style="border:1px solid #2563eb;border-radius:7px;padding:8px 8px;background:#0c1324;color:#ffffff;font-weight:700;font-size:12px;text-align:left">Door: 5x (0)</button>
        <button data-act="doorMinus" style="padding:8px 12px;border:1px solid #2563eb;border-radius:7px;background:#0c1324;color:#ffffff;font-weight:700;font-size:13px">-</button>
        <button data-act="doorPlus" style="padding:8px 12px;border:1px solid #2563eb;border-radius:7px;background:#0c1324;color:#ffffff;font-weight:700;font-size:13px">+</button>
      </div>

      <div class="nfa-grid-2">
        <button data-act="toggleMarkers" style="border:1px solid #1e40af;border-radius:6px;padding:6px 5px;background:#0b101b;color:#ffffff;font-size:11px;font-weight:700">Lingkaran</button>
        <button data-act="resetTotal" style="border:1px solid #1e40af;border-radius:6px;padding:6px 5px;background:#0b101b;color:#93c5fd;font-size:11px;font-weight:700">Reset Gems</button>
      </div>

      <div style="background:#090d16;border:1px solid #172554;border-radius:7px;padding:6px 7px;font-size:10px;color:#e2e8f0">
        <div id="nfa-cal">Kalibrasi: U belum · A belum · G belum · K belum · P belum</div>
        <div id="nfa-phase" style="margin-top:2px">Fase: off</div>
        <div id="nfa-debug" style="margin-top:2px;color:#93c5fd">Baca gems: —</div>
      </div>

      <div id="nfa-message" style="font-size:11px;font-weight:700;color:#60a5fa"></div>
    </div>

    <div class="nfa-rz-right" data-rz="right" title="Tarik untuk mengubah lebar"></div>
    <div class="nfa-rz-bottom" data-rz="bottom" title="Tarik untuk mengubah tinggi"></div>
    <div class="nfa-rz-corner" data-rz="both" title="Tarik untuk mengubah ukuran panel"></div>
  `;

  const DOOR_PRESETS = [0, 3, 5, 8, 10, 15];

  function setDoorAfterCatches(val) {
    state.doorAfterCatches = Math.max(0, Math.min(99, Math.floor(val)));
    try { localStorage.setItem(CFG.doorCyclesStorageKey, String(state.doorAfterCatches)); } catch (_) {}
    state.calibrationMessage = state.doorAfterCatches > 0
      ? `Masuk door (Punch -> Door) tiap ${state.doorAfterCatches} tangkapan.`
      : 'Masuk door otomatis dinonaktifkan (OFF).';
    requestPanelUpdate(true);
  }

  function cycleDoorPreset() {
    const idx = DOOR_PRESETS.indexOf(state.doorAfterCatches);
    const next = idx >= 0 ? DOOR_PRESETS[(idx + 1) % DOOR_PRESETS.length] : 5;
    setDoorAfterCatches(next);
  }

  let panelMinimized = false;
  const titleTextEl = panel.querySelector('#nfa-title-text');
  const miniSummary = panel.querySelector('#nfa-mini-summary');
  const fullBodyEls = [...panel.querySelectorAll('.nfa-full-body')];
  const minBtn = panel.querySelector('[data-act="minimize"]');
  const badgeEl = panel.querySelector('#nfa-badge');
  const autoToggleBtns = [...panel.querySelectorAll('[data-act="autoToggle"]')];
  const secBtn = panel.querySelector('[data-act="securityToggle"]');
  const miniGemsEl = panel.querySelector('#nfa-mini-gems');
  const miniRuntimeEl = panel.querySelector('#nfa-mini-runtime');
  const actionEl = panel.querySelector('#nfa-action');
  const totalGemsEl = panel.querySelector('#nfa-total-gems');
  const gemsMetaEl = panel.querySelector('#nfa-gems-meta');
  const lastGemsEl = panel.querySelector('#nfa-last-gems');
  const doorBtn = panel.querySelector('#nfa-door-cycle-btn');
  const calEl = panel.querySelector('#nfa-cal');
  const phaseEl = panel.querySelector('#nfa-phase');
  const debugEl = panel.querySelector('#nfa-debug');
  const messageEl = panel.querySelector('#nfa-message');
  const toggleMarkersBtn = panel.querySelector('[data-act="toggleMarkers"]');

  function applySavedPanelSize() {
    try {
      const raw = JSON.parse(localStorage.getItem(CFG.panelSizeStorageKey) || 'null');
      if (!raw) return;
      const vw = Math.max(CFG.panelMinWidthPx, document.documentElement.clientWidth - 12);
      const vh = Math.max(CFG.panelMinHeightPx, document.documentElement.clientHeight * CFG.panelMaxHeightRatio);
      if (Number.isFinite(raw.w)) {
        const w = Math.max(CFG.panelMinWidthPx, Math.min(CFG.panelMaxWidthPx, vw, raw.w));
        panel.style.width = `${Math.round(w)}px`;
      }
      if (!panelMinimized && Number.isFinite(raw.h) && raw.h > 0) {
        const h = Math.max(CFG.panelMinHeightPx, Math.min(vh, raw.h));
        panel.style.height = `${Math.round(h)}px`;
      }
    } catch (_) {}
  }

  function savePanelSize() {
    const rect = panel.getBoundingClientRect();
    try {
      localStorage.setItem(CFG.panelSizeStorageKey, JSON.stringify({
        w: Math.round(rect.width),
        h: panelMinimized ? null : Math.round(rect.height)
      }));
    } catch (_) {}
  }

  function applyMinimizeView() {
    panel.classList.toggle('nfa-minimized', panelMinimized);
    miniSummary.style.display = panelMinimized ? 'flex' : 'none';
    fullBodyEls.forEach(el => { el.style.display = panelMinimized ? 'none' : ''; });
    if (panelMinimized) panel.style.height = 'auto';
    else applySavedPanelSize();
    minBtn.textContent = panelMinimized ? '□' : '-';
    titleTextEl.textContent = panelMinimized
      ? 'AutoFishing By Rynko'
      : `Auto Fishing V${CFG.version}`;
    titleTextEl.style.color = '#ffffff';
  }

  [...panel.querySelectorAll('button')].forEach(b => {
    if (b.dataset.act === 'minimize') return;
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'autoToggle') {
        if (!state.autoRunning) startAuto();
        else stopAuto('manual_stop');
        requestPanelUpdate(true);
      }
      if (act === 'securityToggle') toggleSecurity();
      if (act === 'calBait') {
        state.calibrationMode = 'bait';
        state.calibrationMessage = 'Ketuk posisi ikon umpan di dalam game.';
        requestPanelUpdate(true);
      }
      if (act === 'calWater') {
        state.calibrationMode = 'water';
        state.calibrationMessage = 'Ketuk area air untuk melempar kail.';
        requestPanelUpdate(true);
      }
      if (act === 'calPrice') {
        state.calibrationMode = 'price';
        state.calibrationMessage = 'Ketuk teks "Value: ... gems" di layar hasil tangkapan.';
        requestPanelUpdate(true);
      }
      if (act === 'calPunch') {
        state.calibrationMode = 'punch';
        state.calibrationMessage = 'Ketuk posisi tombol/ikon punch di dalam game.';
        requestPanelUpdate(true);
      }
      if (act === 'calDoor') {
        state.calibrationMode = 'door';
        state.calibrationMessage = 'Ketuk posisi door/pintu di dalam game.';
        requestPanelUpdate(true);
      }
      if (act === 'doorCyclePreset') cycleDoorPreset();
      if (act === 'doorMinus') setDoorAfterCatches(state.doorAfterCatches - 1);
      if (act === 'doorPlus') setDoorAfterCatches(state.doorAfterCatches + 1);
      if (act === 'resetTotal') {
        state.totalGems = 0;
        state.catchCount = 0;
        state.catchesSinceDoor = 0;
        state.lastGems = null;
        state.calibrationMessage = 'Akumulasi gems dan hitungan siklus direset.';
        requestPanelUpdate(true);
      }
      if (act === 'toggleMarkers') setMarkersHidden(!state.markersHidden);
    });
  });

  minBtn.addEventListener('click', () => {
    panelMinimized = !panelMinimized;
    applyMinimizeView();
    requestPanelUpdate(true);
  });

  document.documentElement.appendChild(panel);

  const dragHandle = panel.querySelector('#nfa-drag-handle');
  let panelDrag = null;
  dragHandle.addEventListener('pointerdown', e => {
    if (minBtn.contains(e.target)) return;
    if (e.button !== undefined && e.button !== 0) return;
    const rect = panel.getBoundingClientRect();
    panelDrag = { pointerId: e.pointerId, offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
    panel.style.left = `${rect.left}px`;
    panel.style.top = `${rect.top}px`;
    panel.style.right = 'auto';
    dragHandle.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  dragHandle.addEventListener('pointermove', e => {
    if (!panelDrag || e.pointerId !== panelDrag.pointerId) return;
    const maxLeft = Math.max(0, document.documentElement.clientWidth - panel.offsetWidth);
    const maxTop = Math.max(0, document.documentElement.clientHeight - panel.offsetHeight);
    const left = Math.min(maxLeft, Math.max(0, e.clientX - panelDrag.offsetX));
    const top = Math.min(maxTop, Math.max(0, e.clientY - panelDrag.offsetY));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.bottom = 'auto';
  });
  const finishPanelDrag = e => {
    if (panelDrag && e.pointerId === panelDrag.pointerId) panelDrag = null;
  };
  dragHandle.addEventListener('pointerup', finishPanelDrag);
  dragHandle.addEventListener('pointercancel', finishPanelDrag);
  dragHandle.addEventListener('lostpointercapture', () => { panelDrag = null; });

  let panelResize = null;
  panel.querySelectorAll('[data-rz]').forEach(handle => {
    handle.addEventListener('pointerdown', e => {
      const axis = handle.dataset.rz;
      if (panelMinimized && axis !== 'right') return;
      if (e.button !== undefined && e.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      panelResize = {
        pointerId: e.pointerId,
        axis,
        handle,
        startX: e.clientX,
        startY: e.clientY,
        startW: rect.width,
        startH: rect.height,
        left: rect.left,
        top: rect.top
      };
      panel.classList.add('nfa-resizing');
      handle.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      e.stopPropagation();
    });

    handle.addEventListener('pointermove', e => {
      if (!panelResize || e.pointerId !== panelResize.pointerId || panelResize.handle !== handle) return;
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const maxW = Math.max(CFG.panelMinWidthPx, Math.min(CFG.panelMaxWidthPx, vw - panelResize.left - 6));
      const maxH = Math.max(CFG.panelMinHeightPx, Math.min(vh * CFG.panelMaxHeightRatio, vh - panelResize.top - 6));

      if (panelResize.axis === 'right' || panelResize.axis === 'both') {
        const nextW = Math.max(CFG.panelMinWidthPx, Math.min(maxW, panelResize.startW + (e.clientX - panelResize.startX)));
        panel.style.width = `${Math.round(nextW)}px`;
      }
      if (!panelMinimized && (panelResize.axis === 'bottom' || panelResize.axis === 'both')) {
        const nextH = Math.max(CFG.panelMinHeightPx, Math.min(maxH, panelResize.startH + (e.clientY - panelResize.startY)));
        panel.style.height = `${Math.round(nextH)}px`;
      }
    });

    const finishResize = e => {
      if (panelResize && e.pointerId === panelResize.pointerId && panelResize.handle === handle) {
        panelResize = null;
        panel.classList.remove('nfa-resizing');
        savePanelSize();
      }
    };
    handle.addEventListener('pointerup', finishResize);
    handle.addEventListener('pointercancel', finishResize);
    handle.addEventListener('lostpointercapture', () => {
      if (panelResize && panelResize.handle === handle) {
        panelResize = null;
        panel.classList.remove('nfa-resizing');
        savePanelSize();
      }
    });
  });

  function updatePanel() {
    const t = now();
    state.lastPanelRenderAt = t;

    badgeEl.textContent = state.reloadingPage ? 'RELOAD' : (state.autoRunning ? 'ON' : 'OFF');
    badgeEl.style.background = state.reloadingPage ? '#92400e' : (state.autoRunning ? '#1d4ed8' : '#090c14');
    badgeEl.style.color = '#ffffff';
    badgeEl.style.borderColor = state.reloadingPage ? '#fbbf24' : (state.autoRunning ? '#ffffff' : '#1e3a8a');

    autoToggleBtns.forEach(btn => {
      btn.textContent = state.autoRunning ? 'Stop Auto' : 'Start Auto';
      btn.style.background = state.autoRunning ? '#7f1d1d' : '#1d4ed8';
      btn.style.borderColor = state.autoRunning ? '#f87171' : '#60a5fa';
      btn.style.color = '#ffffff';
    });

    const totalGemsText = `${formatNum(state.totalGems)} Gems`;
    const runtimeText = formatRuntime(getAutoRuntimeMs(t));
    miniGemsEl.textContent = totalGemsText;
    miniRuntimeEl.textContent = runtimeText;

    if (panelMinimized) return;

    if (secBtn) {
      const rem = formatCountdown(getSecurityRemainingMs(t));
      secBtn.textContent = state.securityEnabled ? `Sec: ON (${rem})` : 'Sec: OFF';
      secBtn.style.background = state.securityEnabled ? '#172554' : '#090c14';
      secBtn.style.borderColor = state.securityEnabled ? '#93c5fd' : '#475569';
      secBtn.style.color = state.securityEnabled ? '#ffffff' : '#94a3b8';
    }

    actionEl.textContent = state.reloadingPage
      ? 'RELOADING'
      : (state.autoRunning
          ? (state.autoPhase === 'reel' ? (state.autoHeld ? 'HOLD' : 'RELEASE') : state.autoPhase.toUpperCase())
          : 'IDLE');
    actionEl.style.color = state.autoRunning
      ? (state.autoPhase === 'reel' && state.autoHeld ? '#ffffff' : '#60a5fa')
      : '#ffffff';

    const avg = state.catchCount > 0 ? Math.round(state.totalGems / state.catchCount) : 0;
    totalGemsEl.textContent = formatNum(state.totalGems);
    gemsMetaEl.textContent = `${formatNum(state.catchCount)} tangkapan · avg ${formatNum(avg)}`;
    lastGemsEl.textContent = state.lastGems != null
      ? `Terakhir: +${formatNum(state.lastGems)}`
      : 'Terakhir: —';

    if (doorBtn) {
      doorBtn.textContent = state.doorAfterCatches > 0
        ? `Door: ${state.doorAfterCatches}x (${state.catchesSinceDoor})`
        : `Door: OFF (${state.catchesSinceDoor})`;
    }

    calEl.textContent =
      `Kalibrasi: U ${state.castPoints.bait ? 'OK' : 'belum'} · A ${state.castPoints.water ? 'OK' : 'belum'} · G ${state.castPoints.price ? 'OK' : 'belum'} · K ${state.castPoints.punch ? 'OK' : 'belum'} · P ${state.castPoints.door ? 'OK' : 'belum'}`;
    phaseEl.textContent =
      `Fase: ${state.autoPhase} · recover=${state.recoveryCount}${state.calibrationMode ? ' · menunggu sentuhan ' + (CAL_LABELS[state.calibrationMode] || state.calibrationMode) : ''}`;

    const d = state.debug;
    debugEl.textContent = state.castPoints.price
      ? `Baca gems: ${d.rawPrice ?? '—'} -> ${d.price != null ? formatNum(d.price) : '—'} · aktif=${state.catchActive ? 'ya' : 'tidak'}`
      : 'Baca gems: area gems belum dikalibrasi';

    let msg = state.calibrationMessage;
    if (!msg && state.autoRunning) {
      msg = state.autoPhase === 'waiting_bite' ? 'Mendeteksi teks "Tap to reel!"...'
        : state.autoPhase === 'post_catch_wait' ? 'Tangkapan selesai · menunggu area reel siap untuk siklus berikutnya...'
        : state.autoPhase === 'punching_door' ? 'Mengetuk Punch sebelum masuk door...'
        : state.autoPhase === 'tapping_door' ? 'Mengetuk Door untuk perpindahan world...'
        : state.autoPhase === 'waiting_world_ready' ? 'Menunggu perpindahan world (4-5 detik)...'
        : '';
    }
    if (!msg && !state.autoRunning && state.stopReason) {
      msg = `Auto berhenti: ${STOP_LABELS[state.stopReason] || state.stopReason}`;
    }
    messageEl.textContent = msg;

    if (toggleMarkersBtn) toggleMarkersBtn.textContent = state.markersHidden ? 'Tampilkan' : 'Sembunyikan';
  }

  function requestPanelUpdate(force = false) {
    if (force || (now() - state.lastPanelRenderAt >= CFG.panelUpdateIntervalMs)) {
      updatePanel();
    }
  }

  window.addEventListener('resize', renderCalibrationMarkers, { passive: true });
  renderCalibrationMarkers();
  applySavedPanelSize();
  applyMinimizeView();
  updatePanel();

  const watchdogTimer = setInterval(enforceHoldSafety, CFG.safetyWatchdogIntervalMs);
  const loopTimer = setInterval(() => {
    const t = now();
    enforceNoGemsSafety(t);
    processAutoPhases();
    requestPanelUpdate(false);
  }, 120);
  const catchTimer = setInterval(scanCatch, CFG.catchScanIntervalMs);

  const cleanup = () => {
    stopAuto('manual_stop');
    clearInterval(watchdogTimer);
    clearInterval(loopTimer);
    clearInterval(catchTimer);
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('resize', renderCalibrationMarkers);
  };
  window.addEventListener('pagehide', cleanup, { once: true });
  window.addEventListener('beforeunload', cleanup, { once: true });
})();

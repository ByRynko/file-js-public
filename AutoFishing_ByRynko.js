// ==UserScript==
// @name         Neotopia Fishing Auto V3.15.6 - Kurama Shippuden
// @namespace    neotopia-fishing-auto
// @version      3.15.6
// @description  Auto fishing loop with hold safety watchdog, 5-minute no-gems auto stop, session gems accumulator, punch-then-door world loop, active auto runtime, toggle button, and Naruto Shippuden Kurama nine-tails dark theme.
// @match        https://playneotopia.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.__NEOTOPIA_FISHING_AUTO_LEAN__) return;
  window.__NEOTOPIA_FISHING_AUTO_LEAN__ = true;

  const CFG = {
    version: '3.15.6',
    castStorageKey: 'nfa3150-cast-points',
    markersHiddenKey: 'nfa-markers-hidden',
    doorCyclesStorageKey: 'nfa-door-cycles',
    safetyWatchdogIntervalMs: 25,
    noGemsTimeoutMs: 5 * 60 * 1000,
    sampleIntervalMs: 60,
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
    velocityAlpha: 0.35,
    catchScanIntervalMs: 250,
    catchEndGapMs: 1200,
    gemsSearchRadiusPx: 48
  };

  const STOP_LABELS = {
    user_stop: 'dihentikan manual',
    no_gems_timeout: 'tidak ada penambahan gems selama 5 menit',
    reel_panel_missing: 'panel reel hilang',
    reel_panel_not_detected_after_bite_tap: 'panel reel tidak muncul setelah tap',
    bite_wait_timeout: 'timeout menunggu gigitan',
    bait_tap_failed: 'gagal mengetuk umpan',
    water_tap_failed: 'gagal mengetuk area air',
    bite_tap_failed: 'gagal mengetuk prompt gigitan',
    punch_tap_failed: 'gagal mengetuk punch',
    door_tap_failed: 'gagal mengetuk door',
    door_points_missing: 'titik punch atau door belum dikalibrasi',
    input_target_unavailable: 'target input tidak tersedia'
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
    lastGemGainAt: null,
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
    autoReelAbsentSince: null,
    autoPhase: 'off',
    autoPhaseStartedAt: 0,
    autoBiteTapped: false,
    doorAfterCatches: 5,
    catchesSinceDoor: 0,
    doorSequenceAttempts: 0,
    doorLastSequenceAt: 0,
    worldWaitStartedAt: 0,
    worldQuietSince: null,
    stopReason: '',
    calibrationMode: null,
    calibrationMessage: '',
    castPoints: { bait: null, water: null, price: null, punch: null, door: null },
    catchActive: false,
    catchLastReadableAt: 0,
    lastGems: null,
    catchCount: 0,
    totalGems: 0,
    debug: { rawPrice: null, price: null },
    markersHidden: false
  };

  function getAutoRuntimeMs(t = now()) {
    const currentRunMs = state.autoRunning && state.autoRunStartedAt != null
      ? Math.max(0, t - state.autoRunStartedAt)
      : 0;
    return state.autoActiveAccumMs + currentRunMs;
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
      .filter((el, i, a) => a.indexOf(el) === i).slice(0, 320);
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

  function estimateMotion(fishOut, boxOut, counts) {
    if (!fishOut || !boxOut || !Number.isFinite(fishOut.smoothedVelocity?.y)) {
      state.motionVelocityHistory = [];
      return { confidence: 0, quality: 'insufficient_pair' };
    }
    const vy = fishOut.smoothedVelocity.y;
    const history = state.motionVelocityHistory;
    history.push(vy);
    if (history.length > CFG.motionHistorySize) history.shift();
    const center = median(history);
    const mad = median(history.map(v => Math.abs(v - center))) ?? 0;
    const threshold = Math.min(CFG.motionMaxDeadbandPxPerSec,
      Math.max(CFG.motionBaseDeadbandPxPerSec, CFG.motionBaseDeadbandPxPerSec + mad * 1.35));
    const age = fishOut.trackAgeMs ?? 0;
    const trackFactor = Math.max(0, Math.min(1, age / 360));
    const uniquenessFactor = (counts.fish === 1 ? 0.5 : 0.25) + (counts.box === 1 ? 0.5 : 0.25);
    const speedFactor = Math.min(1, Math.abs(vy) / (threshold * 2.5));
    const confidence = round(Math.min(1, trackFactor * 0.45 + uniquenessFactor * 0.35 + speedFactor * 0.20), 2);
    const quality = confidence >= 0.72 ? 'high' : confidence >= 0.48 ? 'medium' : 'low';
    return { confidence, quality };
  }

  function dispatchPointer(down) {
    const reel = state.reel;
    if (down && (!reel || !reel.isConnected)) return false;
    const priorTarget = state.autoPointerTarget;
    const r = reel?.isConnected ? reel.getBoundingClientRect() : (priorTarget?.isConnected ? priorTarget.getBoundingClientRect() : null);
    if (!r) return false;
    const x = Math.max(r.left + 3, Math.min(r.right - 3, r.left + r.width * 0.5));
    const y = Math.max(r.top + 3, Math.min(r.bottom - 3, r.top + r.height * 0.5));
    const target = down ? (document.elementFromPoint(x, y) || reel) : (priorTarget || reel);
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
    const x = Math.max(1, Math.min(document.documentElement.clientWidth - 1, point.x));
    const y = Math.max(1, Math.min(document.documentElement.clientHeight - 1, point.y));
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
    if (!dispatchPointer(false)) return false;
    state.autoHeld = false;
    state.autoHoldStartedAt = null;
    state.autoLastSwitchAt = now();
    return true;
  }

  function enforceHoldSafety() {
    if (!state.autoHeld || state.autoHoldStartedAt == null) return;
    if (now() - state.autoHoldStartedAt >= CFG.autoMaxHoldMs) attemptAutoRelease();
  }

  function enforceNoGemsSafety(t = now()) {
    if (!state.autoRunning) return;
    if (state.lastGemGainAt == null) state.lastGemGainAt = t;
    if (t - state.lastGemGainAt >= CFG.noGemsTimeoutMs) {
      stopAuto('no_gems_timeout');
    }
  }

  function setAutoHold(hold, force = false) {
    if (!state.autoRunning || hold === state.autoHeld) return;
    const t = now();
    if (!force && t - state.autoLastSwitchAt < CFG.autoMinSwitchMs) return;
    if (hold) {
      if (!dispatchPointer(true)) {
        stopAuto('input_target_unavailable');
        return;
      }
      state.autoHeld = true;
      state.autoHoldStartedAt = t;
      state.autoLastSwitchAt = t;
      updatePanel();
    } else {
      attemptAutoRelease();
    }
  }

  function phaseSet(phase) {
    state.autoPhase = phase;
    state.autoPhaseStartedAt = now();
    updatePanel();
  }

  function calibratedPoint(which) {
    const p = state.castPoints[which];
    if (!p) return null;
    return {
      x: Math.round(p.x * document.documentElement.clientWidth),
      y: Math.round(p.y * document.documentElement.clientHeight)
    };
  }

  function findBitePrompt() {
    const els = [...document.querySelectorAll('body *')].filter(el => {
      if (panel.contains(el) || !visible(el) || el.children.length) return false;
      const txt = (el.textContent || '').trim().replace(/\s+/g, ' ');
      return /tap\s+to\s+reel!?/i.test(txt);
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
    for (const el of document.body.querySelectorAll('span,div,p,strong,b')) {
      if (panel.contains(el) || !visible(el) || el.children.length > 1) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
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
        updatePanel();
      }
    } else if (state.catchActive && t - state.catchLastReadableAt > CFG.catchEndGapMs) {
      state.catchActive = false;
    }
  }

  function hasLoadingOverlay() {
    for (const el of document.body.querySelectorAll('div,span,p')) {
      if (panel.contains(el) || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      const cls = typeof el.className === 'string' ? el.className : '';
      const id = el.id || '';
      const txt = extractOwnText(el);
      if (/loading|traveling|travelling|entering|warp|portal|world.*load/i.test(cls + ' ' + id) &&
          (r.width * r.height > 12000 || /loading|travel|world|warp/i.test(txt))) {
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

  function resetCycleTracking() {
    state.autoSawPositiveProgress = false;
    state.autoBiteTapped = false;
    state.autoWaitFrames = 0;
    state.autoLastDirection = 'unknown';
    state.lastProgress = null;
    state.lastProgressAt = null;
    state.autoReelAbsentSince = null;
  }

  function processAutoPhases() {
    if (!state.autoRunning) return;
    const t = now();
    if (state.lastGemGainAt == null) state.lastGemGainAt = t;
    if (t - state.lastGemGainAt >= CFG.noGemsTimeoutMs) {
      stopAuto('no_gems_timeout');
      return;
    }
    const elapsed = t - state.autoPhaseStartedAt;

    if (state.autoPhase === 'casting_bait' && elapsed >= 120) {
      if (!dispatchTapAt(calibratedPoint('bait'))) { stopAuto('bait_tap_failed'); return; }
      phaseSet('casting_water');
      return;
    }

    if (state.autoPhase === 'casting_water' && elapsed >= CFG.castTapGapMs) {
      if (!dispatchTapAt(calibratedPoint('water'))) { stopAuto('water_tap_failed'); return; }
      phaseSet('waiting_bite');
      return;
    }

    if (state.autoPhase === 'post_catch_wait') {
      const absentLongEnough = state.autoReelAbsentSince != null &&
        t - state.autoReelAbsentSince >= CFG.reelAbsentConfirmMs;
      if (elapsed >= CFG.postCatchDelayMs && absentLongEnough && !state.reel && !findReel()) {
        resetCycleTracking();
        if (state.doorAfterCatches > 0 && state.catchesSinceDoor >= state.doorAfterCatches) {
          if (!state.castPoints.punch || !state.castPoints.door) {
            stopAuto('door_points_missing');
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
        stopAuto('door_points_missing');
        return;
      }
      if (!dispatchTapAt(calibratedPoint('punch'))) {
        stopAuto('punch_tap_failed');
        return;
      }
      state.doorSequenceAttempts++;
      state.doorLastSequenceAt = t;
      phaseSet('tapping_door');
      return;
    }

    if (state.autoPhase === 'tapping_door' && elapsed >= CFG.doorTapGapMs) {
      if (!state.castPoints.door) {
        stopAuto('door_points_missing');
        return;
      }
      if (!dispatchTapAt(calibratedPoint('door'))) {
        stopAuto('door_tap_failed');
        return;
      }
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
      }
      return;
    }

    if (state.autoPhase === 'waiting_bite') {
      const prompt = findBitePrompt();
      if (prompt && !state.autoBiteTapped) {
        if (!dispatchTapAt({ x: prompt.x, y: prompt.y })) { stopAuto('bite_tap_failed'); return; }
        state.autoBiteTapped = true;
        phaseSet('await_reel');
        return;
      }
      if (elapsed > CFG.biteWaitTimeoutMs) { stopAuto('bite_wait_timeout'); return; }
    }

    if (state.autoPhase === 'await_reel' && elapsed > CFG.reelEntryTimeoutMs) {
      stopAuto('reel_panel_not_detected_after_bite_tap');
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

  function autoControllerStep(f) {
    if (!state.autoRunning || state.autoPhase !== 'reel') return;
    if (!state.reel || !state.reel.isConnected) {
      if (Number.isFinite(state.lastProgress) && state.lastProgress >= 0.98) beginAutoLoopWait();
      else stopAuto('reel_panel_missing');
      return;
    }
    if (state.autoHeld && state.autoHoldStartedAt != null && now() - state.autoHoldStartedAt >= CFG.autoMaxHoldMs) {
      setAutoHold(false, true);
      state.autoWaitFrames = 2;
      return;
    }
    if (f.progressFresh && Number.isFinite(f.progress) && f.progress > 0.001) state.autoSawPositiveProgress = true;
    if (state.autoSawPositiveProgress && f.progressFresh && Number.isFinite(f.progress) && f.progress <= 0.001) {
      beginAutoLoopWait();
      return;
    }
    if (!f.fish || !f.box || !Number.isFinite(f.relativeVelocityY) || !Number.isFinite(f.fishBoxDeltaY) ||
        f.motionQuality === 'insufficient_pair' || f.motionConfidence < CFG.autoMinConfidence ||
        (f.fish.trackAgeMs ?? 0) < CFG.autoMinTrackAgeMs || (f.box.trackAgeMs ?? 0) < CFG.autoMinTrackAgeMs) {
      if (state.autoHeld) setAutoHold(false, true);
      state.autoWaitFrames = 0;
      return;
    }

    const band = CFG.autoDirectionVelocityPx;
    const dir = f.relativeVelocityY > band ? 'down' : f.relativeVelocityY < -band ? 'up' : 'stable';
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

    if (dir === 'down') {
      setAutoHold(false);
      return;
    }
    if (dir === 'up' && f.fishBoxDeltaY < -CFG.autoCenterBandPx) {
      setAutoHold(true);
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
        if (Number.isFinite(state.lastProgress) && state.lastProgress >= 0.98) beginAutoLoopWait();
        else stopAuto('reel_panel_missing');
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
      state.lastProgress = p;
      state.lastProgressAt = t;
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
    const motion = estimateMotion(fishOut, boxOut, { fish: found.fish.length, box: found.boxes.length });
    const fishBoxDeltaY = fishOut && boxOut ? fishOut.rect.centerY - boxOut.rect.centerY : null;
    const relativeVelocityY = Number.isFinite(fishOut?.smoothedVelocity?.y) && Number.isFinite(boxOut?.smoothedVelocity?.y)
      ? fishOut.smoothedVelocity.y - boxOut.smoothedVelocity.y : null;

    autoControllerStep({
      fish: fishOut ? { trackAgeMs: fishOut.trackAgeMs } : null,
      box: boxOut ? { trackAgeMs: boxOut.trackAgeMs } : null,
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
    if (!state.castPoints.bait || !state.castPoints.water) {
      state.calibrationMessage = 'Kalibrasi posisi umpan dan area air terlebih dahulu.';
      updatePanel();
      return;
    }
    if (state.doorAfterCatches > 0 && (!state.castPoints.punch || !state.castPoints.door)) {
      state.calibrationMessage = 'Kalibrasi posisi Punch dan Door terlebih dahulu (atau set Door = 0).';
      updatePanel();
      return;
    }
    const t = now();
    state.autoRunning = true;
    state.autoRunStartedAt = t;
    state.lastGemGainAt = t;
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
    state.calibrationMessage = '';
    state.stopReason = '';
    state.trackTimer = setInterval(trackFrame, CFG.sampleIntervalMs);
    phaseSet('casting_bait');
  }

  function stopAuto(reason = 'user_stop') {
    const t = now();
    if (state.autoRunning && state.autoRunStartedAt != null) {
      state.autoActiveAccumMs += Math.max(0, t - state.autoRunStartedAt);
    }
    state.autoRunning = false;
    state.autoRunStartedAt = null;
    state.lastGemGainAt = null;
    if (state.autoHeld) attemptAutoRelease();
    clearInterval(state.trackTimer);
    state.trackTimer = null;
    state.autoWaitFrames = 0;
    state.autoLastDirection = 'unknown';
    state.autoPhase = 'off';
    state.autoBiteTapped = false;
    state.doorSequenceAttempts = 0;
    state.worldWaitStartedAt = 0;
    state.worldQuietSince = null;
    state.reel = null;
    state.fishTrack = null;
    state.boxTrack = null;
    state.stopReason = reason;
    updatePanel();
  }

  function toggleAuto() {
    if (state.autoRunning) stopAuto('user_stop');
    else startAuto();
  }

  // ---------- Calibration ----------

  const calibrationMarkers = {};
  const MARKER_SPECS = [
    { key: 'bait', label: 'U', color: '#ff9f1c', title: 'Posisi umpan' },
    { key: 'water', label: 'A', color: '#38bdf8', title: 'Posisi air' },
    { key: 'price', label: 'G', color: '#4ade80', title: 'Area gems' },
    { key: 'punch', label: 'K', color: '#ff3b1f', title: 'Posisi punch' },
    { key: 'door', label: 'P', color: '#f43f5e', title: 'Posisi door' }
  ];
  const CAL_LABELS = { bait: 'umpan', water: 'area air', price: 'area gems', punch: 'punch', door: 'door' };

  function renderCalibrationMarkers() {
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
        marker.style.cssText = 'position:fixed;width:20px;height:20px;box-sizing:border-box;border:2px solid #fff3e6;border-radius:50%;display:flex;align-items:center;justify-content:center;font:bold 10px/1 Arial,sans-serif;color:#140507;box-shadow:0 0 0 2px #000c,0 0 8px #ff4d2999;pointer-events:none;z-index:2147483646;transform:translate(-50%,-50%);';
        document.documentElement.appendChild(marker);
        calibrationMarkers[spec.key] = marker;
        marker.textContent = spec.label;
        marker.title = spec.title;
        marker.style.background = spec.color;
      }
      marker.style.left = (point.x * Math.max(1, document.documentElement.clientWidth)) + 'px';
      marker.style.top = (point.y * Math.max(1, document.documentElement.clientHeight)) + 'px';
      marker.style.display = 'flex';
    }
  }

  function setMarkersHidden(hidden) {
    state.markersHidden = hidden;
    try { localStorage.setItem(CFG.markersHiddenKey, hidden ? '1' : '0'); } catch (_) {}
    renderCalibrationMarkers();
    updatePanel();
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
    updatePanel();
  }
  document.addEventListener('pointerdown', onPointerDown, true);

  // ---------- Kurama Shippuden Theme & Rainbow Minimized Brand ----------

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    @keyframes nfaKuramaChakraPulse {
      0%, 100% {
        box-shadow: 0 6px 20px rgba(0,0,0,0.85), 0 0 10px rgba(255,59,31,0.35);
        border-color: #991b1b;
      }
      50% {
        box-shadow: 0 6px 24px rgba(0,0,0,0.92), 0 0 16px rgba(255,107,26,0.62);
        border-color: #ef4444;
      }
    }
    @keyframes nfaRainbowCycle {
      0% { color: #ff6b6b; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
      17% { color: #ffbe55; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
      34% { color: #7ee787; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
      51% { color: #56cfe1; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
      68% { color: #c77dff; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
      85% { color: #ff758f; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
      100% { color: #ff6b6b; text-shadow: 0 1px 6px rgba(0,0,0,0.9); }
    }
    #neotopia-fishing-auto-panel.nfa-kurama-active {
      animation: nfaKuramaChakraPulse 2.2s ease-in-out infinite;
    }
    .nfa-rainbow-title {
      animation: nfaRainbowCycle 2.4s linear infinite;
      letter-spacing: 0.2px;
    }
    #neotopia-fishing-auto-panel button {
      font-family: Arial, sans-serif;
      cursor: pointer;
    }
  `;
  document.documentElement.appendChild(styleEl);

  // ---------- Panel ----------

  const panel = document.createElement('div');
  panel.id = 'neotopia-fishing-auto-panel';
  panel.style.cssText = 'position:fixed;z-index:2147483647;left:8px;top:8px;right:auto;background:linear-gradient(180deg,#180608 0%,#0f0406 100%);color:#fff5f2;border:1px solid #8b1e1e;border-radius:11px;padding:9px;font:12px/1.35 Arial,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,0.85);width:278px;max-width:calc(100vw - 16px);max-height:74vh;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;box-sizing:border-box;';
  panel.innerHTML = `
    <div id="nfa-drag-handle" style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700;margin:-1px -1px 8px;padding:7px 8px;border-radius:8px;background:linear-gradient(90deg,#3b090e 0%,#24060a 100%);border:1px solid #9e2323;cursor:move;touch-action:none;user-select:none;-webkit-user-select:none">
      <span id="nfa-title-text" style="color:#ffedd5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">🦊 Auto Fishing V${CFG.version}</span>
      <span style="display:flex;align-items:center;gap:6px;flex-shrink:0">
        <span id="nfa-badge" style="font-size:10px;padding:2px 7px;border-radius:10px;background:#2a1215;color:#e7c5be;border:1px solid #572429">OFF</span>
        <button data-act="minimize" style="padding:2px 8px;border:1px solid #b93829;border-radius:5px;background:#4a1214;color:#fff7ed;font-weight:700">−</button>
      </span>
    </div>

    <div id="nfa-mini-summary" style="display:none;align-items:center;justify-content:space-between;gap:6px;background:#21080b;border:1px solid #8c2323;border-radius:8px;padding:6px 7px;font-size:11px;font-weight:700">
      <span id="nfa-mini-gems" style="color:#ffe8cc;white-space:nowrap">💎 0</span>
      <button data-act="autoToggle" style="border:1px solid #4ade80;border-radius:6px;padding:4px 8px;background:#166534;color:#ffffff;font-weight:700;font-size:11px;white-space:nowrap">Start Auto</button>
      <span id="nfa-mini-runtime" style="color:#ffb4a2;font-variant-numeric:tabular-nums;white-space:nowrap">⏱️ 00:00:00</span>
    </div>

    <div class="nfa-full-body" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px">
      <div style="background:#21080b;border:1px solid #7f1d1d;border-radius:8px;padding:7px 8px">
        <div style="font-size:10px;color:#ff9e7d;font-weight:700">AKUMULASI GEMS</div>
        <div id="nfa-total-gems" style="font-size:15px;font-weight:700;color:#fff7ed;margin-top:2px">💎 0</div>
        <div id="nfa-gems-meta" style="font-size:10px;color:#f5c2b0;margin-top:2px">0 tangkapan · avg 0</div>
      </div>
      <div style="background:#24090d;border:1px solid #8c2323;border-radius:8px;padding:7px 8px">
        <div style="font-size:10px;color:#ffb36b;font-weight:700">STATUS AKSI</div>
        <div id="nfa-action" style="font-size:14px;font-weight:700;color:#fff5f2;margin-top:2px">IDLE</div>
        <div id="nfa-last-gems" style="font-size:10px;color:#f5c2b0;margin-top:2px">Terakhir: —</div>
      </div>
    </div>

    <div class="nfa-full-body" style="margin-bottom:7px">
      <button data-act="autoToggle" style="width:100%;border:1px solid #4ade80;border-radius:7px;padding:7px 8px;background:#166534;color:#ffffff;font-weight:700;font-size:12px">Start Auto</button>
    </div>

    <div class="nfa-full-body" style="display:grid;grid-template-columns:repeat(2,1fr);gap:5px;margin-bottom:5px">
      <button data-act="calBait" style="border:1px solid #b45309;border-radius:6px;padding:6px 5px;background:#3b1806;color:#ffedd5;font-size:11px;font-weight:700">Set Umpan</button>
      <button data-act="calWater" style="border:1px solid #0369a1;border-radius:6px;padding:6px 5px;background:#0c283b;color:#e0f2fe;font-size:11px;font-weight:700">Set Air</button>
    </div>
    <div class="nfa-full-body" style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-bottom:6px">
      <button data-act="calPrice" style="border:1px solid #15803d;border-radius:6px;padding:6px 4px;background:#0d2e1b;color:#dcfce7;font-size:11px;font-weight:700">Set Gems</button>
      <button data-act="calPunch" style="border:1px solid #dc2626;border-radius:6px;padding:6px 4px;background:#3d0c11;color:#fee2e2;font-size:11px;font-weight:700">Set Punch</button>
      <button data-act="calDoor" style="border:1px solid #be185d;border-radius:6px;padding:6px 4px;background:#360a1f;color:#fce7f3;font-size:11px;font-weight:700">Set Door</button>
    </div>

    <div class="nfa-full-body" style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:#1d080b;border:1px solid #6b1d22;border-radius:7px;padding:5px 7px;margin-bottom:6px;font-size:11px">
      <span id="nfa-door-cycle-label" style="color:#ffd6cc;font-weight:700">Door tiap: 5 ikan (0)</span>
      <span style="display:flex;gap:4px">
        <button data-act="doorMinus" style="padding:2px 8px;border:1px solid #8c2d33;border-radius:5px;background:#361014;color:#ffffff;font-weight:700;font-size:11px">−</button>
        <button data-act="doorPlus" style="padding:2px 8px;border:1px solid #8c2d33;border-radius:5px;background:#361014;color:#ffffff;font-weight:700;font-size:11px">+</button>
      </span>
    </div>

    <div class="nfa-full-body" style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:7px">
      <button data-act="toggleMarkers" style="border:1px solid #7f2d2d;border-radius:6px;padding:6px 5px;background:#260d11;color:#ffe4de;font-size:11px;font-weight:700">Lingkaran</button>
      <button data-act="resetTotal" style="border:1px solid #991b1b;border-radius:6px;padding:6px 5px;background:#380b10;color:#fecaca;font-size:11px;font-weight:700">Reset Gems</button>
    </div>

    <div class="nfa-full-body" style="background:#110406;border:1px solid #5c181d;border-radius:7px;padding:6px 7px;font-size:10px;color:#e6bdb6">
      <div id="nfa-cal">Kalibrasi: U belum · A belum · G belum · K belum · P belum</div>
      <div id="nfa-phase" style="margin-top:2px">Fase: off</div>
      <div id="nfa-debug" style="margin-top:2px;color:#c9968e">Baca gems: —</div>
    </div>

    <div id="nfa-message" class="nfa-full-body" style="margin-top:5px;font-size:11px;font-weight:700;color:#ffbe55"></div>
    <div class="nfa-full-body" style="margin-top:4px;font-size:10px;color:#c9968e">Jika kontrol salah, tekan Stop Auto.</div>
  `;

  function setDoorAfterCatches(val) {
    state.doorAfterCatches = Math.max(0, Math.min(99, Math.floor(val)));
    try { localStorage.setItem(CFG.doorCyclesStorageKey, String(state.doorAfterCatches)); } catch (_) {}
    state.calibrationMessage = state.doorAfterCatches > 0
      ? `Masuk door (Punch -> Door) tiap ${state.doorAfterCatches} tangkapan.`
      : 'Masuk door otomatis dinonaktifkan (0).';
    updatePanel();
  }

  let panelMinimized = false;
  const titleTextEl = panel.querySelector('#nfa-title-text');
  const miniSummary = panel.querySelector('#nfa-mini-summary');
  const fullBodyEls = [...panel.querySelectorAll('.nfa-full-body')];

  function applyMinimizeView() {
    miniSummary.style.display = panelMinimized ? 'flex' : 'none';
    fullBodyEls.forEach(el => { el.style.display = panelMinimized ? 'none' : ''; });
    minBtn.textContent = panelMinimized ? '□' : '−';
    if (panelMinimized) {
      titleTextEl.textContent = 'AutoFishing By Rynko';
      titleTextEl.classList.add('nfa-rainbow-title');
    } else {
      titleTextEl.textContent = `🦊 Auto Fishing V${CFG.version}`;
      titleTextEl.classList.remove('nfa-rainbow-title');
      titleTextEl.style.color = '#ffedd5';
    }
  }

  [...panel.querySelectorAll('button')].forEach(b => {
    if (b.dataset.act === 'minimize') return;
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'autoToggle') toggleAuto();
      if (act === 'calBait') {
        state.calibrationMode = 'bait';
        state.calibrationMessage = 'Ketuk posisi ikon umpan di dalam game.';
        updatePanel();
      }
      if (act === 'calWater') {
        state.calibrationMode = 'water';
        state.calibrationMessage = 'Ketuk area air untuk melempar kail.';
        updatePanel();
      }
      if (act === 'calPrice') {
        state.calibrationMode = 'price';
        state.calibrationMessage = 'Ketuk teks "Value: ... gems" di layar hasil tangkapan.';
        updatePanel();
      }
      if (act === 'calPunch') {
        state.calibrationMode = 'punch';
        state.calibrationMessage = 'Ketuk posisi tombol/ikon punch di dalam game.';
        updatePanel();
      }
      if (act === 'calDoor') {
        state.calibrationMode = 'door';
        state.calibrationMessage = 'Ketuk posisi door/pintu di dalam game.';
        updatePanel();
      }
      if (act === 'doorMinus') setDoorAfterCatches(state.doorAfterCatches - 1);
      if (act === 'doorPlus') setDoorAfterCatches(state.doorAfterCatches + 1);
      if (act === 'resetTotal') {
        state.totalGems = 0;
        state.catchCount = 0;
        state.catchesSinceDoor = 0;
        state.lastGems = null;
        state.calibrationMessage = 'Akumulasi gems dan hitungan siklus direset.';
        updatePanel();
      }
      if (act === 'toggleMarkers') setMarkersHidden(!state.markersHidden);
    });
  });

  const minBtn = panel.querySelector('[data-act="minimize"]');
  minBtn.addEventListener('click', () => {
    panelMinimized = !panelMinimized;
    applyMinimizeView();
    updatePanel();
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

  function updatePanel() {
    const t = now();
    panel.classList.toggle('nfa-kurama-active', state.autoRunning);

    const badge = panel.querySelector('#nfa-badge');
    badge.textContent = state.autoRunning ? 'ON' : 'OFF';
    badge.style.background = state.autoRunning ? '#7f1d1d' : '#2a1215';
    badge.style.color = state.autoRunning ? '#ffedd5' : '#e7c5be';
    badge.style.borderColor = state.autoRunning ? '#ff5722' : '#572429';

    panel.querySelectorAll('[data-act="autoToggle"]').forEach(btn => {
      btn.textContent = state.autoRunning ? 'Stop Auto' : 'Start Auto';
      btn.style.background = state.autoRunning ? '#991b1b' : '#166534';
      btn.style.borderColor = state.autoRunning ? '#f87171' : '#4ade80';
      btn.style.color = '#ffffff';
    });

    const totalGemsText = `💎 ${formatNum(state.totalGems)}`;
    const runtimeText = `⏱️ ${formatRuntime(getAutoRuntimeMs(t))}`;
    panel.querySelector('#nfa-mini-gems').textContent = totalGemsText;
    panel.querySelector('#nfa-mini-runtime').textContent = runtimeText;

    const actionEl = panel.querySelector('#nfa-action');
    actionEl.textContent = state.autoRunning
      ? (state.autoPhase === 'reel' ? (state.autoHeld ? 'HOLD' : 'RELEASE') : state.autoPhase.toUpperCase())
      : 'IDLE';
    actionEl.style.color = state.autoRunning
      ? (state.autoPhase === 'reel' && state.autoHeld ? '#ffbe55' : '#ff8a65')
      : '#e6bdb6';

    const avg = state.catchCount > 0 ? Math.round(state.totalGems / state.catchCount) : 0;
    panel.querySelector('#nfa-total-gems').textContent = totalGemsText;
    panel.querySelector('#nfa-gems-meta').textContent = `${formatNum(state.catchCount)} tangkapan · avg ${formatNum(avg)}`;
    panel.querySelector('#nfa-last-gems').textContent = state.lastGems != null
      ? `Terakhir: +${formatNum(state.lastGems)}`
      : 'Terakhir: —';

    const doorLabel = panel.querySelector('#nfa-door-cycle-label');
    if (doorLabel) {
      doorLabel.textContent = state.doorAfterCatches > 0
        ? `Door tiap: ${state.doorAfterCatches} ikan (${state.catchesSinceDoor})`
        : `Door tiap: OFF (${state.catchesSinceDoor})`;
    }

    panel.querySelector('#nfa-cal').textContent =
      `Kalibrasi: U ${state.castPoints.bait ? 'OK' : 'belum'} · A ${state.castPoints.water ? 'OK' : 'belum'} · G ${state.castPoints.price ? 'OK' : 'belum'} · K ${state.castPoints.punch ? 'OK' : 'belum'} · P ${state.castPoints.door ? 'OK' : 'belum'}`;
    panel.querySelector('#nfa-phase').textContent =
      `Fase: ${state.autoPhase}${state.calibrationMode ? ' · menunggu sentuhan ' + (CAL_LABELS[state.calibrationMode] || state.calibrationMode) : ''}`;

    const d = state.debug;
    panel.querySelector('#nfa-debug').textContent = state.castPoints.price
      ? `Baca gems: ${d.rawPrice ?? '—'} → ${d.price != null ? formatNum(d.price) : '—'} · aktif=${state.catchActive ? 'ya' : 'tidak'}`
      : 'Baca gems: area gems belum dikalibrasi';

    let msg = state.calibrationMessage;
    if (!msg && state.autoRunning) {
      msg = state.autoPhase === 'waiting_bite' ? 'Mendeteksi teks “Tap to reel!”…'
        : state.autoPhase === 'post_catch_wait' ? 'Tangkapan selesai · menunggu area reel siap untuk siklus berikutnya…'
        : state.autoPhase === 'punching_door' ? 'Mengetuk Punch sebelum masuk door…'
        : state.autoPhase === 'tapping_door' ? 'Mengetuk Door untuk perpindahan world…'
        : state.autoPhase === 'waiting_world_ready' ? 'Menunggu perpindahan world (4–5 detik)…'
        : '';
    }
    if (!msg && !state.autoRunning && state.stopReason) {
      msg = `Auto berhenti: ${STOP_LABELS[state.stopReason] || state.stopReason}`;
    }
    panel.querySelector('#nfa-message').textContent = msg;

    const toggle = panel.querySelector('[data-act="toggleMarkers"]');
    if (toggle) toggle.textContent = state.markersHidden ? 'Tampilkan' : 'Sembunyikan';
  }

  window.addEventListener('resize', renderCalibrationMarkers, { passive: true });
  renderCalibrationMarkers();
  applyMinimizeView();
  updatePanel();

  setInterval(enforceHoldSafety, CFG.safetyWatchdogIntervalMs);
  setInterval(() => {
    const t = now();
    enforceNoGemsSafety(t);
    processAutoPhases();
    updatePanel();
  }, 100);
  setInterval(scanCatch, CFG.catchScanIntervalMs);
})();

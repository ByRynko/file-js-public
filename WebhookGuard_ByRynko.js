// ==UserScript==
// @name         Neotopia Webhook Listener (Metode 1)
// @namespace    neotopia-webhook-listener
// @version      1.0.0
// @description  Listens to nfa:security-alert CustomEvent and posts Discord webhook off the main fishing script.
// @match        https://playneotopia.com/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @connect      discord.com
// ==/UserScript==

(() => {
  'use strict';

  const WEBHOOK_URL = 'https://discord.com/api/webhooks/1583859115329855518/5StaVRz_6hiid5sTBbVnSeHD6ml9B-LvbvCYV8m5v39mXEUUEmdeoF_iC4eDAeZEqihZ';
  const EVENT_NAME = 'nfa:security-alert';

  function reportStatus(status) {
    try {
      window.dispatchEvent(new CustomEvent('nfa:webhook-status', { detail: { status } }));
    } catch (_) {}
  }

  function sendViaGmXhr(body) {
    return new Promise((resolve) => {
      if (typeof GM_xmlhttpRequest !== 'function') {
        resolve(null);
        return;
      }
      try {
        GM_xmlhttpRequest({
          method: 'POST',
          url: WEBHOOK_URL,
          headers: { 'Content-Type': 'application/json' },
          data: body,
          timeout: 8000,
          onload: (res) => {
            if (res && res.status >= 200 && res.status < 300) resolve({ ok: true, mode: 'gm_xhr' });
            else resolve({ ok: false, error: `gm_http_${res?.status || 0}` });
          },
          onerror: () => resolve({ ok: false, error: 'gm_network_error' }),
          ontimeout: () => resolve({ ok: false, error: 'gm_timeout' })
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  window.addEventListener(EVENT_NAME, async (ev) => {
    const payload = ev?.detail?.payload;
    if (!payload) return;
    const body = JSON.stringify(payload);

    const gmRes = await sendViaGmXhr(body);
    if (gmRes && gmRes.ok) {
      reportStatus(`OK (${gmRes.mode})`);
      return;
    }

    try {
      const res = await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true
      });
      if (res.ok) {
        reportStatus('OK (fetch)');
        return;
      }
      reportStatus(`ERR (http_${res.status})`);
    } catch (_) {
      reportStatus(`ERR (${gmRes?.error || 'fetch_failed'})`);
    }
  });
})();

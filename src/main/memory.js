'use strict';
// RAM watch. Web chats running for days tend to leak; when an account grows
// past the threshold while its popup is hidden, reload it quietly. The unread
// count lives on the server, so nothing is lost.

const { pickPressureReload, RECENT_USE_MS } = require('./tuning');

const CHECK_MS = 5 * 60 * 1000;
// Free RAM is cheap to read, so the machine is watched more often.
const PRESSURE_MS = 30 * 1000;
const RELOAD_COOLDOWN_MS = 30 * 60 * 1000;

function shouldReload({ mb, thresholdMB, popupVisible, lastReloadAt, lastUsedAt, now }) {
  if (!thresholdMB || thresholdMB <= 0) return false;
  if (popupVisible) return false;
  if (lastUsedAt && now - lastUsedAt < RECENT_USE_MS) return false;
  if (lastReloadAt && now - lastReloadAt < RELOAD_COOLDOWN_MS) return false;
  return mb > thresholdMB;
}

/**
 * Private memory of a process in KB. On Windows this is what Task Manager's
 * "Memory" column shows; the working set double-counts shared pages.
 */
function kb(m) {
  if (!m.memory) return 0;
  return m.memory.privateBytes || m.memory.workingSetSize || 0;
}

/**
 * Splits app.getAppMetrics() into per-account and "frame" (Chatlings itself).
 * @param metrics  Electron ProcessMetric[] (memory sizes in KB)
 * @param pidToAccount Map<pid, accountId>
 */
function summarize(metrics, pidToAccount) {
  const accounts = {};
  let frame = 0;
  let total = 0;
  for (const m of metrics) {
    const mb = kb(m) / 1024;
    total += mb;
    const id = pidToAccount.get(m.pid);
    if (id) accounts[id] = (accounts[id] || 0) + mb;
    else frame += mb;
  }
  const round = (v) => Math.round(v);
  for (const k of Object.keys(accounts)) accounts[k] = round(accounts[k]);
  return { accounts, frameMB: round(frame), totalMB: round(total) };
}

/**
 * @param opts.app Electron app
 * @param opts.accounts AccountManager (pidMap(), isShowing(id), reload(id), lastReloadAt(id), lastUsedAt(id))
 * @param opts.getThreshold () => MB
 * @param opts.getFreeMB () => free physical RAM in MB (optional)
 * @param opts.getPressureFreeMB () => below this free RAM, reload the biggest hidden account
 */
function createMemoryWatch({ app, accounts, getThreshold, getFreeMB, getPressureFreeMB }) {
  let last = { accounts: {}, frameMB: 0, totalMB: 0, at: 0 };
  let timer = null;
  let pressureTimer = null;
  const api = {
    sample() {
      last = { ...summarize(app.getAppMetrics(), accounts.pidMap()), at: Date.now() };
      return last;
    },
    last: () => last,
    check() {
      const s = api.sample();
      const now = Date.now();
      for (const [id, mb] of Object.entries(s.accounts)) {
        if (shouldReload({ mb, thresholdMB: getThreshold(), popupVisible: accounts.isShowing(id), lastReloadAt: accounts.lastReloadAt(id), lastUsedAt: accounts.lastUsedAt(id), now })) {
          accounts.reload(id, { quiet: true });
        }
      }
      return s;
    },
    /**
     * The machine is running out of RAM (Windows would start paging and
     * everything stutters): reload the biggest account that is not on screen.
     * It stays realtime: the reload takes a few seconds and the new page is
     * much smaller than one that ran for hours. One per check, at most.
     */
    pressure(now = Date.now()) {
      if (!getFreeMB || !getPressureFreeMB) return null;
      const freeMB = getFreeMB();
      const pressureFreeMB = getPressureFreeMB();
      if (!(freeMB < pressureFreeMB)) return null;
      const s = api.sample();
      const list = Object.entries(s.accounts).map(([id, mb]) => ({ id, mb, showing: accounts.isShowing(id), lastReloadAt: accounts.lastReloadAt(id), lastUsedAt: accounts.lastUsedAt(id) }));
      const id = pickPressureReload(list, { freeMB, pressureFreeMB, now });
      if (id) {
        console.warn(`[memory] ${Math.round(freeMB)} MB free: reloading ${id} (${s.accounts[id]} MB)`);
        accounts.reload(id, { quiet: true });
      }
      return id;
    },
    start() {
      timer = setInterval(() => api.check(), CHECK_MS);
      pressureTimer = setInterval(() => api.pressure(), PRESSURE_MS);
    },
    stop() {
      clearInterval(timer);
      clearInterval(pressureTimer);
    },
  };
  return api;
}

module.exports = { PRESSURE_MS, CHECK_MS, RELOAD_COOLDOWN_MS, kb, shouldReload, summarize, createMemoryWatch };

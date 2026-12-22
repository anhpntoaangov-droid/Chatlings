'use strict';
// Auto-tuning: picks Chatlings' limits from the machine it runs on, so an
// 8 GB laptop and a 32 GB desktop both stay smooth without anyone opening
// Settings. Pure functions, no Electron (unit-tested with node:test).
//
// Every awake account stays realtime; tuning only decides
//  - when a hidden account that has grown big is quietly reloaded (leak guard),
//  - when the machine is short of free RAM and the biggest hidden account
//    should be reloaded right away (memory pressure),
//  - how often unread badges are counted in the page (CPU).

const GB = 1024;
// A chat used this recently is probably about to be opened again: reloading it
// would show a loading page on click and lose a half-written message.
const RECENT_USE_MS = 10 * 60 * 1000;

/**
 * @param totalMB  physical RAM in MB (os.totalmem() / 1048576)
 * @param cpus     logical processors (os.cpus().length)
 * @returns {{tier:'low'|'mid'|'high', totalMB:number, cpus:number, memThresholdMB:number, pressureFreeMB:number, domPollMs:number}}
 */
function machineProfile({ totalMB, cpus }) {
  const total = Number(totalMB) || 0;
  const threads = Number(cpus) || 0;
  // "8 GB" machines report a bit less than 8192 (reserved for the GPU etc.).
  const tier = total <= 8.5 * GB ? 'low' : total <= 16.5 * GB ? 'mid' : 'high';
  return {
    tier,
    totalMB: Math.round(total),
    cpus: threads,
    // Leak guard: reload a hidden account that grew past this.
    memThresholdMB: { low: 500, mid: 800, high: 1200 }[tier],
    // Memory pressure: below this much free RAM, Windows starts paging to disk
    // and everything stutters.
    pressureFreeMB: { low: 900, mid: 1200, high: 1500 }[tier],
    // Badge counting forces a layout in the page; slower CPUs count less often.
    domPollMs: threads && threads <= 4 ? 15000 : 10000,
  };
}

/** The leak-guard threshold in effect: the machine's when auto, else the user's. */
function effectiveThreshold(settings, profile) {
  return settings.memAuto !== false ? profile.memThresholdMB : Number(settings.memThresholdMB) || 0;
}

/**
 * Under memory pressure, which account to reload: the biggest one that is not
 * on screen, is big enough for a reload to free something, and was not
 * used or reloaded recently. Returns its id, or null.
 * @param accounts  [{id, mb, showing, lastReloadAt, lastUsedAt}]
 */
function pickPressureReload(accounts, { freeMB, pressureFreeMB, now, minMB = 250, cooldownMs = 30 * 60 * 1000 }) {
  if (!(freeMB < pressureFreeMB)) return null;
  let best = null;
  for (const a of accounts) {
    if (a.showing || !(a.mb >= minMB)) continue;
    if (a.lastUsedAt && now - a.lastUsedAt < RECENT_USE_MS) continue;
    if (a.lastReloadAt && now - a.lastReloadAt < cooldownMs) continue;
    if (!best || a.mb > best.mb) best = a;
  }
  return best ? best.id : null;
}

module.exports = { RECENT_USE_MS, machineProfile, effectiveThreshold, pickPressureReload };

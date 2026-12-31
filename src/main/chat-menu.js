'use strict';
// Right-click menu of the chat pages: copy a picture, cut / copy / paste text.
// Electron shows no right-click menu by itself. A site that draws its own menu cancels the event,
// so the two never appear together.
const { Menu } = require('electron');
const { t } = require('./i18n');

const WORLD = 1003; // isolated from the page (1001 / 1002 are used by accounts.js)
const RESTORE_MS = 300;

/**
 * Runs in the page. Many apps lay an empty element over the picture (hover
 * shade, click target). Chromium still reports the picture under it, but
 * copyImageAt() only looks at the topmost element: let it through for a moment.
 */
function uncover(x, y, ms) {
  const els = document.elementsFromPoint(x, y);
  const above = els.slice(0, Math.max(0, els.findIndex((e) => e.tagName === 'IMG' || e.tagName === 'CANVAS')));
  const old = above.map((e) => [e, e.style.getPropertyValue('pointer-events'), e.style.getPropertyPriority('pointer-events')]);
  for (const [e] of old) e.style.setProperty('pointer-events', 'none', 'important');
  setTimeout(() => {
    for (const [e, v, p] of old) e.style.setProperty('pointer-events', v, p);
  }, ms);
}

async function copyImage(wc, p) {
  if (wc.isDestroyed()) return;
  // Only in the main frame: positions inside an iframe are different.
  if (p.frame === wc.mainFrame) {
    const zoom = wc.getZoomFactor();
    const code = `(${uncover})(${p.x / zoom}, ${p.y / zoom}, ${RESTORE_MS})`;
    await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]).catch(() => {});
  }
  if (!wc.isDestroyed()) wc.copyImageAt(p.x, p.y);
}

/** @param win the window the page is shown in */
function attachChatMenu(wc, win) {
  const edit = (action, enabled = true) => ({ label: t('chat.' + action), enabled, click: () => !wc.isDestroyed() && wc[action]() });
  wc.on('context-menu', (_e, p) => {
    const items = [];
    if (p.isEditable) {
      // Paste stays enabled: many sites take pictures in a text-only box.
      items.push(edit('cut', p.editFlags.canCut), edit('copy', p.editFlags.canCopy), edit('paste'));
    } else {
      if (p.mediaType === 'canvas' || (p.mediaType === 'image' && p.hasImageContents)) items.push({ label: t('chat.copyImage'), click: () => copyImage(wc, p) });
      if (p.selectionText.trim() && p.editFlags.canCopy) items.push(edit('copy'));
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

module.exports = { attachChatMenu };

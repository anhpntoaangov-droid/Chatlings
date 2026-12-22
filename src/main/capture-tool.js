'use strict';
// Is a screenshot tool in front right now? The compact popup hides when it
// loses focus; without this it would vanish the moment you press Win+Shift+S,
// before you can snip the chat or paste the picture into it. Windows only.

const CAPTURE_TOOLS = new Set([
  'snippingtool.exe', // Windows 11 (Win+Shift+S and the app)
  'screenclippinghost.exe', // Windows 10 Win+Shift+S
  'screensketch.exe', // Windows 10 Snip & Sketch
  'lightshot.exe',
  'sharex.exe',
  'greenshot.exe',
  'picpick.exe',
  'flameshot.exe',
  'snagit32.exe',
  'snagiteditor.exe',
  'snagitcapture.exe',
]);

function isCaptureTool(exePath) {
  return CAPTURE_TOOLS.has(String(exePath || '').split(/[\\/]/).pop().toLowerCase());
}

let queryFn = null;
function loadQuery() {
  if (queryFn !== null) return queryFn;
  queryFn = false;
  if (process.platform !== 'win32') return queryFn;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const getForeground = user32.func('intptr_t __stdcall GetForegroundWindow()');
    const getPid = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');
    const openProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
    const imageName = kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, _Out_ uint16_t *name, _Inout_ uint32_t *size)');
    const closeHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)');
    queryFn = () => {
      const pid = [0];
      getPid(getForeground(), pid);
      if (!pid[0]) return '';
      const h = openProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid[0]);
      if (!h) return '';
      try {
        const buf = Buffer.alloc(2048);
        const size = [1024];
        return imageName(h, 0, buf, size) ? buf.toString('utf16le', 0, size[0] * 2) : '';
      } finally {
        closeHandle(h);
      }
    };
  } catch (e) {
    console.warn('[capture-tool] detection unavailable:', e.message);
  }
  return queryFn;
}

/** Path of the program that owns the foreground window ('' when unknown). */
function foregroundExe() {
  const q = loadQuery();
  try {
    return q ? q() : '';
  } catch {
    return '';
  }
}

module.exports = { isCaptureTool, foregroundExe, captureToolInFront: () => isCaptureTool(foregroundExe()) };

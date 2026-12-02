'use strict';

// Preload of the FocusTrack panel: the only bridge between the screens and the engine.
// window.tt.call(name, args) -> Promise; errors arrive as rejected promises with a Dutch message.
const { contextBridge, ipcRenderer } = require('electron');

const tt = {
  call: async (name, args) => {
    const r = await ipcRenderer.invoke('tt:call', String(name), args || {});
    if (!r || !r.ok) throw new Error((r && r.error) || 'Onbekende fout');
    return r.value;
  },
};

try { contextBridge.exposeInMainWorld('tt', tt); } catch (_) { window.tt = tt; }

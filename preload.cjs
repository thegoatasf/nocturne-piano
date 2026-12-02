const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pianoLibrary', {
  restore: () => ipcRenderer.invoke('library-restore'),
  folder: () => ipcRenderer.invoke('library-folder'),
  file: () => ipcRenderer.invoke('library-file'),
  read: id => ipcRenderer.invoke('library-read', id)
});
contextBridge.exposeInMainWorld('studioPrefs', {
  song: key => ipcRenderer.sendSync('song-load',key),
  saveSong: (key,data) => ipcRenderer.sendSync('song-save',key,data),
  load: () => ipcRenderer.sendSync('prefs-load'),
  save: values => { if (!ipcRenderer.sendSync('prefs-save',values)) throw Error('Save failed'); }
});

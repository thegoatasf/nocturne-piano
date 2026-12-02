const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pianoLibrary', {
  launchFile: () => ipcRenderer.invoke('launch-file'),
  onLaunchFile: listener => { ipcRenderer.on('launch-file-ready',()=>listener()); },
  collection: () => ipcRenderer.invoke('library-collection'),
  edit: (action,id) => ipcRenderer.invoke('library-edit',action,id),
  restore: () => ipcRenderer.invoke('library-restore'),
  folder: () => ipcRenderer.invoke('library-folder'),
  file: () => ipcRenderer.invoke('library-file'),
  read: id => ipcRenderer.invoke('library-read', id)
});
contextBridge.exposeInMainWorld('studioPrefs', {
  version: () => ipcRenderer.sendSync('studio-version'),
  song: key => ipcRenderer.sendSync('song-load',key),
  saveSong: (key,data) => ipcRenderer.sendSync('song-save',key,data),
  load: () => ipcRenderer.sendSync('prefs-load'),
  save: values => { if (!ipcRenderer.sendSync('prefs-save',values)) throw Error('Save failed'); }
});

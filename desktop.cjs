const { availableUpdate } = require('./updates.cjs');
const { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

let window;
let library = new Map();
const isMidi = name => /\.(mid|midi|kar)$/i.test(name);

async function scan(root) {
  const pending = [root];
  const files = new Map();
  while (pending.length) {
    const folder = pending.pop();
    let entries;
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (folder !== root && ['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) continue;
      throw error;
    }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else if (entry.isFile() && isMidi(entry.name)) files.set(randomUUID(), full);
    }
  }
  library = files;
  return [...files].map(([id, full]) => ({ id, name: path.relative(root, full) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

ipcMain.handle('library-folder', async () => {
  const result = await dialog.showOpenDialog(window, { title: 'Choose a MIDI folder', properties: ['openDirectory'] });
  if(result.canceled) return null;
  const root=result.filePaths[0];
  const files=await scan(root);
  writeState('library.json',{root});
  return {root,files};
});
ipcMain.handle('library-restore',async()=>{
  const {root}=readState('library.json');
  if(!root)return null;
  try{return {root,files:await scan(root)};}
  catch{return {root,files:[],unavailable:true};}
});

async function readMidi(full) {
  return { name: path.basename(full), bytes: await fs.readFile(full) };
}

ipcMain.handle('library-read', (_, id) => {
  const full = library.get(id);
  if (!full) throw new Error('Select the folder again.');
  return readMidi(full);
});
ipcMain.handle('library-file', async () => {
  const result = await dialog.showOpenDialog(window, {
    title: 'Open a MIDI file', properties: ['openFile'],
    filters: [{ name: 'MIDI files', extensions: ['mid', 'midi', 'kar'] }]
  });
  return result.canceled ? null : readMidi(result.filePaths[0]);
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 540, minHeight: 440,
    backgroundColor: '#100e14', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const allowMidi = (contents, permission) => contents === window.webContents && permission === 'midi';
  session.defaultSession.setPermissionCheckHandler(allowMidi);
  session.defaultSession.setPermissionRequestHandler((contents, permission, respond) => respond(allowMidi(contents, permission)));
  window.once('ready-to-show', () => {
    window.show();
    if (app.isPackaged) checkForUpdate(window).catch(error => console.warn('Update check:', error.message));
  });
  window.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
const disk = require('node:fs');
function readState(name){
  try{return JSON.parse(disk.readFileSync(path.join(app.getPath('userData'),name),'utf8'));}
  catch{return {};}
}
function writeState(name,data){
  const file=path.join(app.getPath('userData'),name);
  disk.writeFileSync(file+'.tmp',JSON.stringify(data));
  disk.renameSync(file+'.tmp',file);
}
const validSong=key=>typeof key==='string' && /^(demo|drill-(scale|arp|chords)|[a-f0-9]{64})$/.test(key);
ipcMain.on('song-load',(event,key)=>{event.returnValue=validSong(key)?readState('song-'+key+'.json'):{};});
ipcMain.on('song-save',(event,key,data)=>{
  try{if(!validSong(key))throw Error();writeState('song-'+key+'.json',data);event.returnValue=true;}
  catch{event.returnValue=false;}
});
ipcMain.on('prefs-load', event => {
  try { event.returnValue = JSON.parse(disk.readFileSync(path.join(app.getPath('userData'),'preferences.json'),'utf8')); }
  catch { event.returnValue = {}; }
});
ipcMain.on('prefs-save', (event, values) => {
  const file = path.join(app.getPath('userData'),'preferences.json');
  try {
    disk.writeFileSync(file+'.tmp', JSON.stringify(values));
    disk.renameSync(file+'.tmp',file);
    event.returnValue = true;
  } catch { event.returnValue = false; }
});

async function checkForUpdate(parent) {
  const update = await availableUpdate(app.getVersion());
  if (!update || parent.isDestroyed()) return;
  const {response} = await dialog.showMessageBox(parent, {
    type: 'info', title: 'Nocturne update',
    message: 'Nocturne ' + update.version + ' is available',
    detail: 'You have version ' + app.getVersion() + '. Open the release to download the new Windows app.',
    buttons: ['View release', 'Later'], defaultId: 0, cancelId: 1
  });
  if (response === 0) await shell.openExternal(update.url);
}

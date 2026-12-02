const { availableUpdate } = require('./updates.cjs');
const { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let window;
let queuedMidi=null;
function queueMidi(argv,directory){
  const filename=argv.find(arg=>!arg.startsWith('-') && /\.(mid|midi|kar)$/i.test(arg));
  if(!filename)return;
  queuedMidi=path.resolve(directory,filename);
  if(window && !window.isDestroyed())window.webContents.send('launch-file-ready');
}
const primary=app.requestSingleInstanceLock();
if(!primary)app.quit();
else {
  queueMidi(process.argv.slice(1),process.cwd());
  app.on('second-instance',(_,argv,directory)=>{
    queueMidi(argv.slice(1),directory);
    if(window && !window.isDestroyed()){
      if(window.isMinimized())window.restore();
      window.focus();
    }
  });
}
let library = new Set();
const isMidi = name => /\.(mid|midi|kar)$/i.test(name);

async function scan(root) {
  const pending = [root];
  const files = new Set();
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
      else if (entry.isFile() && isMidi(entry.name)) files.add(full);
    }
  }
  library = files;
  return [...files].map(full => ({ id:full, name: path.relative(root, full) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

// Only files discovered in a selected folder or chosen in a native picker can enter the collection.
let pickedFile=null, collection=null;
function getCollection(){
  if(collection)return collection;
  const saved=readState('collection.json');
  const paths=items=>Array.isArray(items)?items.filter(id=>typeof id==='string' && path.isAbsolute(id) && isMidi(id)):[];
  collection={recent:paths(saved.recent).slice(0,24),stars:paths(saved.stars)};
  return collection;
}
function allowedFile(id){
  const {recent,stars}=getCollection();
  return library.has(id) || id===pickedFile || recent.includes(id) || stars.includes(id);
}
function collectionInfo(){
  const {recent,stars}=getCollection();
  const entry=id=>({id,name:path.basename(id)});
  return {recent:recent.map(entry),stars:stars.map(entry)};
}
ipcMain.handle('library-collection',()=>collectionInfo());
ipcMain.handle('library-edit',(_,action,id)=>{
  if(!allowedFile(id))throw Error('Select the MIDI file first.');
  const {recent,stars}=getCollection();
  let next;
  if(action==='opened')next={stars,recent:[id,...recent.filter(item=>item!==id)].slice(0,24)};
  else if(action==='star')next={recent,stars:stars.includes(id)?stars:[...stars,id]};
  else if(action==='unstar')next={recent,stars:stars.filter(item=>item!==id)};
  else if(action==='forget')next={stars,recent:recent.filter(item=>item!==id)};
  else throw Error('Unknown collection action.');
  writeState('collection.json',next);collection=next;
  return collectionInfo();
});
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
  return { id:full, name: path.basename(full), bytes: await fs.readFile(full) };
}

ipcMain.handle('launch-file',async()=>{
  if(!queuedMidi)return null;
  const full=queuedMidi;queuedMidi=null;
  const result=await readMidi(full);pickedFile=full;return result;
});
ipcMain.handle('library-read', (_, id) => {
  if (!allowedFile(id)) throw new Error('Select the folder again.');
  return readMidi(id);
});
ipcMain.handle('library-file', async () => {
  const result = await dialog.showOpenDialog(window, {
    title: 'Open a MIDI file', properties: ['openFile'],
    filters: [{ name: 'MIDI files', extensions: ['mid', 'midi', 'kar'] }]
  });
  if(result.canceled)return null;
  pickedFile=result.filePaths[0];
  return readMidi(pickedFile);
});

if(primary)app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 540, minHeight: 440,
    backgroundColor: '#100e14', show: false, icon:path.join(__dirname,'assets','nocturne.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const studioPage = pathToFileURL(path.join(__dirname, 'index.html')).href;
  // Chromium checks both MIDI permissions even when the client requests notes only.
  const allowMidi = (contents, permission) => contents === window.webContents
    && contents.getURL() === studioPage
    && (permission === 'midi' || permission === 'midiSysex');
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
  try{const value=JSON.parse(disk.readFileSync(path.join(app.getPath('userData'),name),'utf8'));return value && typeof value==='object' && !Array.isArray(value)?value:{};}
  catch{return {};}
}
function writeState(name,data){
  const file=path.join(app.getPath('userData'),name);
  disk.writeFileSync(file+'.tmp',JSON.stringify(data));
  disk.renameSync(file+'.tmp',file);
}
const validSong=key=>typeof key==='string' && /^(demo|drill-(scale|arp|chords)|lesson-[a-z]{1,20}-(?:[0-9]|1[01])-(?:left|right|both)|[a-f0-9]{64})$/.test(key);
ipcMain.on('song-load',(event,key)=>{event.returnValue=validSong(key)?readState('song-'+key+'.json'):{};});
ipcMain.on('song-save',(event,key,data)=>{
  try{if(!validSong(key))throw Error();writeState('song-'+key+'.json',data);event.returnValue=true;}
  catch{event.returnValue=false;}
});
ipcMain.on('studio-version',event=>{event.returnValue=app.getVersion();});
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

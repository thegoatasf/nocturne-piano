'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {Midi}=require('../vendor/midi.js');

// Exercise the main-process IPC handlers against a disposable profile without starting Electron.
function profile(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nocturne-ipc-test-'));
  t.after(()=>{if(path.dirname(dir)===os.tmpdir())fs.rmSync(dir,{recursive:true,force:true});});
  return dir;
}
function mainProcess(dir, argv=[]){
  const commands=new Map(),events=new Map();
  let selection;
  const app={
    requestSingleInstanceLock:()=>true, whenReady:()=>new Promise(()=>{}),
    getPath:()=>dir, getVersion:()=>'1.2.0-rc.1', on:(name,cb)=>events.set(name,cb)
  };
  const electron={
    app,ipcMain:{handle:(key,action)=>commands.set(key,action),on:(key,action)=>commands.set(key,action)},
    dialog:{showOpenDialog:async()=>({canceled:!selection,filePaths:selection?[selection]:[]})}
  };
  const script=path.resolve(__dirname,'../desktop.cjs');
  vm.runInNewContext(fs.readFileSync(script,'utf8'),{
    __dirname:path.dirname(script),process:{argv:['Nocturne.exe',...argv],cwd:()=>dir},
    require:key=>key==='electron'?electron:key==='./updates.cjs'?require('../updates.cjs'):require(key),
    console
  },{filename:script});
  return {
    select:full=>{selection=full;},
    call:async(key,...args)=>commands.get(key)({},...args),
    sync:(key,...args)=>{const event={};commands.get(key)(event,...args);return event.returnValue;},
    emit:(key,...args)=>events.get(key)({},...args)
  };
}
test('saved folder refresh, favorites and recent files across restarts',async t=>{
  const dir=profile(t),songs=path.join(dir,'songs');fs.mkdirSync(songs);
  const full=path.join(songs,'Song.mid'),bytes=new Midi().toArray();fs.writeFileSync(full,bytes);
  let main=mainProcess(dir);main.select(songs);
  const initial=await main.call('library-folder');assert.equal(initial.files.length,1);
  await main.call('library-edit','star',full);await main.call('library-edit','opened',full);
  main=mainProcess(dir);
  assert.equal((await main.call('library-collection')).recent[0].id,full);
  assert.equal((await main.call('library-collection')).stars[0].id,full);
  assert.deepEqual((await main.call('library-read',full)).bytes,Buffer.from(bytes));
  const sub=path.join(songs,'New');fs.mkdirSync(sub);fs.writeFileSync(path.join(sub,'Etude.MIDI'),bytes);
  assert.equal((await main.call('library-restore')).files.length,2);fs.unlinkSync(full);
  assert.equal((await main.call('library-restore')).files.length,1);
  await assert.rejects(main.call('library-read',full));
  await main.call('library-edit','forget',full);await main.call('library-edit','unstar',full);
  await assert.rejects(main.call('library-read',full),/Select the folder/);
});
test('files passed on launch or on a second open can be added to recents',async t=>{
  const dir=profile(t),midi=path.join(dir,'Double click.mid');
  fs.writeFileSync(midi,new Midi().toArray());
  const main=mainProcess(dir,[midi]);
  assert.equal((await main.call('launch-file')).id,midi);
  assert.equal(await main.call('launch-file'),null);
  await main.call('library-edit','opened',midi);
  main.emit('second-instance',['Nocturne.exe','Double click.mid'],dir);
  assert.equal((await main.call('launch-file')).id,midi);
});
test('per-song data persists for imported and generated lessons; old profiles without journals load',t=>{
  const dir=profile(t),main=mainProcess(dir),legacy={pos:2.4,part:'left'};
  fs.writeFileSync(path.join(dir,'song-drill-arp.json'),JSON.stringify(legacy));
  assert.deepEqual(JSON.parse(JSON.stringify(main.sync('song-load','drill-arp'))),legacy);
  const name='lesson-minor-11-both',data={takes:[{hit:10}],passages:[{name:'Intro',a:0,b:4}]};
  assert.equal(main.sync('song-save',name,data),true);
  assert.deepEqual(JSON.parse(JSON.stringify(mainProcess(dir).sync('song-load',name))),data);
});


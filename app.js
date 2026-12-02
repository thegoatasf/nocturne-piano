'use strict';
const $ = id => document.getElementById(id);
const canvas = $('roll'), ctx = canvas.getContext('2d');
const names = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const pitchName = p => names[p % 12] + (Math.floor(p / 12) - 1);
const black = p => [1,3,6,8,10].includes(p % 12);
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2,'0');
const font = MIDI.Soundfont.acoustic_grand_piano;
const samples = new Map();
for (const [name, uri] of Object.entries(font)) {
  const match = /^([A-G])([b#]?)(-?\d+)$/.exec(name);
  if (match) samples.set((+match[3]+1)*12 + ({C:0,D:2,E:4,F:5,G:7,A:9,B:11}[match[1]]) + (match[2]==='b'?-1:match[2]==='#'?1:0), uri);
}
let audio, output, master;
const buffers = new Map(), voices = new Set();
function wake() {
  if (!audio) {
    audio = new AudioContext();
    output = audio.createDynamicsCompressor();
    master=audio.createGain(); master.gain.value=prefs.volume/80;
    output.connect(master).connect(audio.destination);
  }
  if (audio.state === 'suspended') audio.resume().catch(() => notice('Click Play to enable audio.'));
}
// Blend the end of the sustained section into its beginning for seamless long holds.
function prepareSample(buffer){
  const rate=buffer.sampleRate;
  const end=Math.min(buffer.duration*.72,1.55);
  const start=end*.60, fade=Math.min(.045,start/3);
  const tail=Math.floor(end*rate), head=Math.floor(start*rate), size=Math.floor(fade*rate);
  for(let channel=0;channel<buffer.numberOfChannels;channel++){
    const samples=buffer.getChannelData(channel);
    for(let i=0;i<size;i++){
      const mix=i/size;
      samples[tail-size+i]=samples[tail-size+i]*(1-mix)+samples[head-size+i]*mix;
    }
  }
  return {buffer,start:head/rate,end:tail/rate};
}
const backing=new Set();
function stopBacking(){for(const stop of [...backing])stop();backing.clear();}
function voice(pitch, velocity, duration = Infinity, elapsed=0, automatic=false) {
  wake();
  const sample = samples.has(pitch) ? pitch : [...samples.keys()].reduce((a,b) => Math.abs(a-pitch)<=Math.abs(b-pitch)?a:b);
  if (!buffers.has(sample)) {
    const bytes = Uint8Array.from(atob(samples.get(sample).split(',')[1]), c=>c.charCodeAt(0));
    buffers.set(sample,audio.decodeAudioData(bytes.buffer).then(prepareSample));
  }
  let src, gain, stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    voices.delete(stop);backing.delete(stop);
    if (!src) return;
    const t = audio.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(Math.max(.0001,gain.gain.value),t,.001);
    gain.gain.setTargetAtTime(.0001,t+.003,.035);
    src.stop(t+.19);
  };
  voices.add(stop);
  if(automatic)backing.add(stop);
  buffers.get(sample).then(({buffer,start,end:loopEnd}) => {
    if (stopped) return;
    src = audio.createBufferSource(); gain = audio.createGain();
    src.buffer = buffer; src.playbackRate.value = 2**((pitch-sample)/12);
    gain.gain.value = Math.max(.025,velocity)*.6;
    src.loop=true;src.loopStart=start;src.loopEnd=loopEnd;
    const offset=elapsed*src.playbackRate.value;
    const phase=offset<loopEnd?offset:start+(offset-start)%(loopEnd-start);
    if(elapsed>0){const level=gain.gain.value;gain.gain.setValueAtTime(0,audio.currentTime);gain.gain.linearRampToValueAtTime(level,audio.currentTime+.012);}
    src.connect(gain).connect(output);
    src.onended = () => { voices.delete(stop); backing.delete(stop); src.disconnect(); gain.disconnect(); };
    src.start(0,phase);
    if (Number.isFinite(duration)) {
      const end = audio.currentTime + Math.max(.04,duration);
      gain.gain.setTargetAtTime(.0001,end,.055);
      src.stop(end+.28);
    }
  }).catch(() => { voices.delete(stop);backing.delete(stop); notice('Could not decode the grand piano sample.'); });
  return stop;
}
let noticeTimer;
function notice(msg) { $('toast').textContent=msg; clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>$('toast').textContent='',3500); }
function demo() {
  const notes=[];
  const chords=[[50,57,62,65],[46,53,58,62],[53,60,65,69],[48,55,60,64]];
  for(let bar=0;bar<16;bar++){
    const chord=chords[bar%4];
    for(let step=0;step<8;step++){
      const time=.8+(bar*8+step)*.32;
      notes.push({time,p:chord[[0,1,2,3,1,2,3,2][step]]+12,d:.27,v:.65});
      if(step%4===0) notes.push({time,p:chord[step===0?0:1]-12,d:1.05,v:.52});
    }
  }
  return notes;
}
let notes=[], groups=[], cursor=0, pos=0, duration=1, speed=1, learning=false, playing=false, pending=null, last=0, played=0;
let low=21,high=108, octave=4, loadId=0;
const held=new Map(), sustained=new Map(), pedals=new Set();
function silence(){for(const stop of [...voices])stop(); held.clear(); sustained.clear(); pedals.clear();}
function setPlayLabel(){ $('play').textContent=playing?'Ⅱ  Pause':'▶  Play'; }
function seek(t){
  stopBacking(); pending=null; $('target').textContent='';
  pos=Math.max(0,Math.min(duration,t));
  cursor=groups.findIndex(g=>g.t>=pos-.00001); if(cursor<0)cursor=groups.length;
  beatId='';alignRhythm();last=performance.now();
  if(playing)chase();
}
function chase(){
  if(pending)return;
  for(let i=cursor-1;i>=0 && groups[i].maxEnd>pos;i--){
    for(const n of groups[i].notes){
      const remaining=n.time+n.d-pos;
      if(remaining>.005 && autoNote(n))voice(n.p,n.v,remaining/speed,Math.max(0,pos-n.time)/speed,true);
    }
  }
}
function install(title,data,source,key='demo',header=null,tracks=[]){
  saveSong();silence();
  data.sort((a,b)=>a.time-b.time); notes=data; groups=[];
  let upper=108,lower=21;duration=0;
  for(const n of notes){
    let g=groups.at(-1);
    if(!g || n.time-g.t>.019){g={t:n.time,notes:[]};groups.push(g);}
    n.maxEnd=Math.max(duration,n.time+n.d); g.notes.push(n); duration=Math.max(duration,n.time+n.d);
    g.maxEnd=n.maxEnd;upper=Math.max(upper,n.p);lower=Math.min(lower,n.p);
  }
  low=black(lower)?lower-1:lower;high=black(upper)?upper+1:upper;
  duration+=.3;playing=false;played=0;restoreSong(key,header,tracks);setPlayLabel();layout();
  document.title=title+' · Nocturne MIDI Piano';$('title').textContent=title;$('source').textContent=source;$('end').textContent=clock(duration);$('seek').max=duration; revealTitle();
}
function toggle(){
  wake();
  if(!playing && (pos>=duration || (loopOn && (pos<loopA || pos>=loopB))))seek(loopOn?loopA:0);
  playing=!playing;
  if(playing){startedThisLaunch=true;revealTitle();chase();}else{stopBacking();saveSong();}
  last=performance.now();setPlayLabel();
}
$('play').onclick=toggle;$('restart').onclick=()=>{resetScore();played=0;seek(loopOn?loopA:0);saveSong();};
$('seek').oninput=e=>seek(+e.target.value);
$('seek').onchange=saveSong;
$('speed').onchange=e=>{speed=+e.target.value;stopBacking();if(playing)chase();last=performance.now();saveSong();};
function mode(name){
  if(modeName===name)return;
  modeName=name;learning=name==='learn';resetScore();seek(pos);updatePracticeUI();saveSong();
  if(learning)notice('Play the highlighted keys to continue.');
  if(name==='rhythm')notice('Play your part when the notes reach the keyboard.');
}
for(const name of ['listen','learn','rhythm'])$(name).onclick=()=>mode(name);
function showTarget(){ $('target').textContent=pending?'Play  '+[...pending].sort((a,b)=>a-b).map(pitchName).join(' + '):''; }
function press(id,p,v=.78){
  if(held.has(id))return;
  held.set(id,{p,stop:voice(p,v)});
  if(playing && modeName==='rhythm')judgeRhythm(p);
  if(playing && pending && pending.delete(p)){
    sessionStats.hit++;sessionStats.feedback=pitchName(p);displayScore();
    played++;if(!pending.size){pending=null;last=performance.now();chase();}showTarget();
  }else if(playing && pending){sessionStats.extra++;sessionStats.feedback='Try '+[...pending].map(pitchName).join(' + ');displayScore();}
}
function release(id,device){
  const key=held.get(id);if(!key)return;
  if(device && pedals.has(device)){
    if(!sustained.has(device))sustained.set(device,[]);
    sustained.get(device).push(key.stop);
  }else key.stop();
  held.delete(id);
}
const keyboard='awsedftgyhujkolp', offsets=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15];
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.target.matches('select'))return;
  const key=e.key.toLowerCase(),i=keyboard.indexOf(key);
  if(key===' ' && !e.target.matches('button,input')){e.preventDefault();toggle();}
  else if(key==='[' || key===']'){octave=Math.max(-1,Math.min(8,octave+(key===']'?1:-1)));notice('Computer keyboard starts at C'+octave);}
  else if(key.length===1 && i>=0){const p=(octave+1)*12+offsets[i];if(p<=127)press(e.code,p);}
});
document.addEventListener('keyup',e=>release(e.code));
window.addEventListener('blur',()=>{if(playing){playing=false;setPlayLabel();saveSong();}silence();});
let midiAccess;
function attachInputs(){
  const ports=[...midiAccess.inputs.values()].filter(p=>p.state==='connected');
  for(const port of ports)port.onmidimessage=e=>{
    const [status,p,v]=e.data, cmd=status>>4,device=port.id+'/'+(status&15),id=device+'/'+p;
    if(cmd===9 && v)press(id,p,v/127);
    else if(cmd===8 || cmd===9)release(id,device);
    else if(cmd===11 && p===64){
      if(v>=64)pedals.add(device);else{pedals.delete(device);for(const stop of sustained.get(device)||[])stop();sustained.delete(device);}
    }
  };
  $('midi').textContent=ports.length?'MIDI connected':'Connect MIDI';
  return ports.length;
}
$('midi').onclick=async()=>{
  try{
    wake();if(!navigator.requestMIDIAccess)throw Error();
    midiAccess=await navigator.requestMIDIAccess();midiAccess.onstatechange=()=>{silence();attachInputs();};
    notice(attachInputs()?'MIDI keyboard connected.':'Connect a MIDI keyboard, then play a key.');
  }catch{notice('MIDI access unavailable. Try Edge or Chrome and allow MIDI access.');}
};
$('library').onclick=()=>$('drawer').showModal();$('keys').onclick=()=>$('help').showModal();
for(const btn of document.querySelectorAll('.close'))btn.onclick=()=>btn.closest('dialog').close();
$('folderBtn').onclick=()=>$('folder').click();$('fileBtn').onclick=()=>$('file').click();
async function openFile(file){
  const id=++loadId;
  try{
    const bytes=await file.arrayBuffer();
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const key=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    const midi=new Midi(bytes);
    if(id!==loadId)return;
    const data=[];
    const tracks=[];
    for(const [track,tr] of midi.tracks.entries()){
      if(tr.instrument.percussion || !tr.notes.length)continue;
      tracks.push([track,'Track '+(track+1)+' · '+(tr.name||tr.instrument.name)]);
      const pedal=tr.controlChanges[64]||[];
      let i=0,down=false;
      for(const n of tr.notes){
        const end=n.time+n.duration;
        // Notes may overlap, so find the pedal state independently at each release.
        let a=0,b=pedal.length;
        while(a<b){const m=(a+b)>>1;if(pedal[m].time<=end)a=m+1;else b=m;}
        i=a;down=i>0 && pedal[i-1].value>=.5;
        while(down && i<pedal.length && pedal[i].value>=.5)i++;
        const finish=down?(pedal[i]?.time??Math.max(end,tr.duration)):end;
        data.push({track,time:n.time,p:n.midi,d:Math.max(.04,finish-n.time),v:n.velocity});
      }
    }
    if(!data.length)throw Error('This file contains no pitched notes.');
    install(file.name.replace(/\.[^.]+$/,''),data,'MIDI FILE',key,midi.header,tracks);$('drawer').close();
  }catch(e){if(id===loadId)$('libStatus').textContent=e.message==='This file contains no pitched notes.'?e.message:'Could not read this MIDI file. Choose another file.';}
}
$('folder').onchange=e=>{
  const files=[...e.target.files].filter(f=>/\.(mid|midi|kar)$/i.test(f.name)).sort((a,b)=>a.webkitRelativePath.localeCompare(b.webkitRelativePath,undefined,{numeric:true}));
  $('list').replaceChildren();$('libStatus').textContent=files.length?files.length+' MIDI file'+(files.length===1?'':'s'):'No MIDI files found in this folder.';
  for(const f of files){const btn=document.createElement('button');btn.textContent=f.webkitRelativePath.split('/').slice(1).join('/')||f.name;btn.onclick=()=>openFile(f);$('list').append(btn);}
  e.target.value='';
};
$('file').onchange=e=>{const f=e.target.files[0];if(f)openFile(f);e.target.value='';};
let w=0,h=0,line=0,keys=[],map=new Map();
function layout(){
  const rect=canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio||1,2);
  w=rect.width;h=rect.height;canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);
  line=h*(1-prefs.keyHeight/100);keys=[];map.clear();
  const pitches=Array.from({length:high-low+1},(_,i)=>low+i), kw=w/pitches.filter(p=>!black(p)).length;
  let white=0;
  for(const p of pitches){
    const dark=black(p),k={p,dark,x:dark?(white-.30)*kw:white*kw,width:kw*(dark?.60:1),height:(h-line)*(dark?.64:1)};
    if(!dark)white++;keys.push(k);map.set(p,k);
  }
  keys.sort((a,b)=>a.dark-b.dark);
  $('count').style.top=(line-31)+'px';
}
new ResizeObserver(layout).observe(canvas);
function pointerKey(e){
  const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top-line;
  if(y<0)return;
  return keys.findLast(k=>x>=k.x && x<k.x+k.width && y<k.height);
}
canvas.onpointerdown=e=>{const k=pointerKey(e);if(k){canvas.setPointerCapture(e.pointerId);press('touch'+e.pointerId,k.p);}};
canvas.onpointermove=e=>{if(!canvas.hasPointerCapture(e.pointerId))return;const k=pointerKey(e),id='touch'+e.pointerId;if(held.get(id)?.p!==k?.p){release(id);if(k)press(id,k.p);}};
canvas.onlostpointercapture=e=>release('touch'+e.pointerId);
function advance(dt){
  if(!playing || pending)return;
  const limit=loopOn?loopB:duration;
  const next=Math.min(limit,pos+dt*speed);
  while(cursor<groups.length && groups[cursor].t<=next && (!loopOn || groups[cursor].t<loopB)){
    const g=groups[cursor++];
    const targets=learning?g.notes.filter(practiceNote):[];
    if(targets.length){
      pos=g.t;pending=new Set(targets.map(n=>n.p));stopBacking();metronome(pos);showTarget();return;
    }
    for(const n of g.notes)if(autoNote(n))voice(n.p,n.v,n.d/speed,0,true);
    if(modeName==='listen')played+=g.notes.length;
  }
  pos=next;metronome(pos);
  if(modeName==='rhythm')expireRhythm(pos,pos>=limit);
  if(pos>=limit){
    if(loopOn){seek(loopA);return;}
    playing=false;setPlayLabel();saveSong();
  }
}
function gradient(y1,y2,colors){const g=ctx.createLinearGradient(0,y1,0,y2);for(const [s,c] of colors)g.addColorStop(s,c);return g;}
function drawPrism(x,y,width,height,color){
  // Project the top and right faces backwards so the front edge meets the strike line.
  const depth=Math.min(7,width*.32),right=x+width-depth,bottom=y+height;
  const face=ctx.createLinearGradient(x,0,right,0);
  face.addColorStop(0,'white');face.addColorStop(.23,color);face.addColorStop(1,color);
  ctx.fillStyle=face;ctx.fillRect(x,y,right-x,height);ctx.shadowBlur=0;
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+depth,y-depth);
  ctx.lineTo(right+depth,y-depth);ctx.lineTo(right,y);ctx.closePath();
  ctx.fillStyle=color;ctx.fill();ctx.fillStyle='#ffffff88';ctx.fill();
  ctx.beginPath();ctx.moveTo(right,y);ctx.lineTo(right+depth,y-depth);
  ctx.lineTo(right+depth,bottom-depth);ctx.lineTo(right,bottom);ctx.closePath();
  ctx.fillStyle=color;ctx.fill();ctx.fillStyle='#14091d77';ctx.fill();
}
function render(ts){
  advance(Math.min(.12,Math.max(0,(ts-last)/1000)));last=ts;
  const horizon=prefs.lookAhead,scale=line/horizon;
  ctx.fillStyle=gradient(0,line,[[0,'#0b090e'],[.7,'#110b16'],[1,'#25102e']]);ctx.fillRect(0,0,w,h);
  const active=new Set([...held.values()].map(k=>k.p));
  // A prefix maximum keeps sustained notes visible across seeks.
  let a=0,b=notes.length;
  while(a<b){const m=(a+b)>>1;if(notes[m].maxEnd<pos)a=m+1;else b=m;}
  ctx.save();ctx.beginPath();ctx.rect(0,0,w,line);ctx.clip();
  for(let i=a;i<notes.length;i++){
    const n=notes[i];if(n.time>pos+horizon)break;if(n.time+n.d<pos)continue;
    const k=map.get(n.p),bottom=line-(n.time-pos)*scale,top=bottom-Math.max(7,Math.min(n.d,30)*scale),x=k.x+k.width*.18,bw=k.width*.64;
    ctx.globalAlpha=modeName!=='listen' && !practiceNote(n) ? .42 : 1;
    const col=n.p<60?prefs.bass:prefs.treble;
    ctx.shadowBlur=prefs.glow;ctx.shadowColor=col;ctx.fillStyle=col;
    if(prefs.style==='prism'){ drawPrism(x,top,bw,bottom-top,col); } else {
    ctx.beginPath();ctx.roundRect(x,top,bw,bottom-top,Math.min(4,bw/2));ctx.fill();ctx.shadowBlur=0;
    ctx.fillStyle='#ffffff85';ctx.fillRect(x+bw*.18,top+3,Math.max(1,bw*.19),Math.max(1,bottom-top-6));
    }
    if(autoNote(n) && n.time<=pos && playing && !pending)active.add(n.p);
  }
  ctx.restore();
  ctx.fillStyle=gradient(line-33,line,[[0,'#d900ff00'],[.78,'#cf00ea29'],[1,'#ff50eab0']]);ctx.fillRect(0,line-33,w,33);
  const highlights=new Set([...active,...(pending||[])]);
  for(const k of keys){
    const lit=highlights.has(k.p);
    ctx.fillStyle=k.dark?gradient(line,line+k.height,[[0,lit?'#9963b5':'#161019'],[1,lit?'#ddacff':'#322b36']]):gradient(line,h,[[0,lit?'#d5a1fa':'#c3b7ca'],[.28,lit?'#e8cbff':'#e9e4eb'],[1,lit?'#bba6ff':'#d4cfd7']]);
    ctx.fillRect(k.x+.5,line,Math.max(.5,k.width-1),k.height-2);
    if(prefs.labels==='all' || (prefs.labels==='octave' && k.p%12===0)){
      ctx.fillStyle=k.dark?'#eee4f4':'#62576a';ctx.font='10px Consolas,monospace';ctx.textAlign='center';
      ctx.fillText(pitchName(k.p),k.x+k.width/2,line+k.height-9,k.width-1);
    }
  }
  ctx.shadowBlur=12;ctx.shadowColor='#ff29e9';ctx.fillStyle='#ffc6ff';ctx.fillRect(0,line-2,w,3);ctx.shadowBlur=0;
  if(prefs.particles)for(const p of highlights){const k=map.get(p);if(!k)continue;const x=k.x+k.width/2;
    for(let j=0;j<12;j++){const phase=(ts*.00065+j*.087)%1;ctx.globalAlpha=1-phase;ctx.fillStyle=j%2?'#ffe2ff':'#b6caff';ctx.fillRect(x+Math.sin(j*73+p)*phase*24,line-phase*(19+j*5),1.8,2.5);}
  }
  ctx.globalAlpha=1;$('count').textContent='Notes played  '+played;$('now').textContent=clock(pos);$('seek').value=pos;
  requestAnimationFrame(render);
}
$('settingsBtn').onclick=()=>$('preferences').showModal();
$('restore').onclick=()=>{
  for(const item of options)prefs[item.key]=item.value;
  if(master)master.gain.setTargetAtTime(prefs.volume/80,audio.currentTime,.02);
  $('count').hidden=!prefs.counter;
  layout();revealTitle();buildSettings();savePreferences();
};
bindPractice();buildSettings();
$('count').hidden=!prefs.counter;
install('Afterglow',demo(),'DEMO SESSION');
requestAnimationFrame(render);

if (window.pianoLibrary) {
  async function openNative(request) {
    try {
      const result = await request();
      if (result) await openFile(new File([result.bytes], result.name));
    } catch {
      $('libStatus').textContent = 'Could not open this file. Check that it is still available.';
    }
  }
  $('fileBtn').onclick = () => openNative(window.pianoLibrary.file);
  let entries=[],requestId=0;
  function listFiles(){
    const search=$('filter').value.toLowerCase();
    const rows=document.createDocumentFragment();
    for(const file of entries){
      if(!file.name.toLowerCase().includes(search))continue;
      const button=document.createElement('button');
      button.textContent=file.name;
      button.onclick=()=>openNative(()=>window.pianoLibrary.read(file.id));
      rows.append(button);
    }
    $('list').replaceChildren(rows);
  }
  async function loadFolder(request){
    const id=++requestId;
    try{
      const result=await request();
      if(!result || id!==requestId)return;
      entries=result.files;$('folderPath').textContent=result.root;
      $('libStatus').textContent=result.unavailable?'Saved folder unavailable. Reconnect it or choose another folder.':entries.length+' MIDI files';
      $('filter').value='';listFiles();
    }catch{if(id===requestId)$('libStatus').textContent='Could not read this folder.';}
  }
  $('filter').oninput=listFiles;
  $('folderBtn').onclick=()=>loadFolder(window.pianoLibrary.folder);
  loadFolder(window.pianoLibrary.restore);
}

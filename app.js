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
let audio, output, master, backingGain;
const buffers = new Map(), voices = new Set();
function wake() {
  if (!audio) {
    audio = new AudioContext();
    output = audio.createDynamicsCompressor();
    backingGain=audio.createGain();backingGain.gain.value=prefs.backingVolume/85;backingGain.connect(output);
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
function stopBacking(){for(const stop of [...backing])stop();backing.clear();clearPlannedClicks();}
function voice(pitch, velocity, duration = Infinity, elapsed=0, automatic=false, scheduledAt) {
  wake();
  const sample = samples.has(pitch) ? pitch : [...samples.keys()].reduce((a,b) => Math.abs(a-pitch)<=Math.abs(b-pitch)?a:b);
  if (!buffers.has(sample)) {
    const bytes = Uint8Array.from(atob(samples.get(sample).split(',')[1]), c=>c.charCodeAt(0));
    buffers.set(sample,audio.decodeAudioData(bytes.buffer).then(prepareSample));
  }
  const requestedStart=scheduledAt??audio.currentTime;
  let src, gain, startTime, stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    voices.delete(stop);backing.delete(stop);
    if (!src) return;
    const t = audio.currentTime;
    if(startTime>=t){src.stop(t);return;}
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(Math.max(.0001,gain.gain.value),t,.001);
    gain.gain.setTargetAtTime(.0001,t+.003,.035);
    src.stop(t+.19);
  };
  voices.add(stop);
  if(automatic)backing.add(stop);
  buffers.get(sample).then(({buffer,start,end:loopEnd}) => {
    if (stopped) return;
    startTime=Math.max(requestedStart,audio.currentTime);
    const late=scheduledAt===undefined?0:startTime-requestedStart;
    if(late>=duration){stop();return;}
    src = audio.createBufferSource(); gain = audio.createGain();
    src.buffer = buffer; src.playbackRate.value = 2**((pitch-sample)/12);
    gain.gain.value = Math.max(.025,velocity)*.6;
    src.loop=true;src.loopStart=start;src.loopEnd=loopEnd;
    const offset=(elapsed+late)*src.playbackRate.value;
    const phase=offset<loopEnd?offset:start+(offset-start)%(loopEnd-start);
    if(elapsed>0){const level=gain.gain.value;gain.gain.setValueAtTime(0,audio.currentTime);gain.gain.linearRampToValueAtTime(level,audio.currentTime+.012);}
    src.connect(gain).connect(automatic?backingGain:output);
    src.onended = () => { voices.delete(stop); backing.delete(stop); src.disconnect(); gain.disconnect(); };
    src.start(startTime,phase);
    if (Number.isFinite(duration)) {
      const end = startTime + Math.max(.025,duration-late);
      gain.gain.setTargetAtTime(.0001,end,.055);
      src.stop(end+.28);
    }
  }).catch(() => { voices.delete(stop);backing.delete(stop); notice('Could not decode the grand piano sample.'); });
  return stop;
}
let noticeTimer;
function notice(msg) {
  if($('preferences').open && currentSection==='Input')$('deviceNotice').textContent=msg;
  $('toast').textContent=msg; clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>$('toast').textContent='',3500); }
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
let low=21,high=108, songLow=21,songHigh=108, octave=4, loadId=0;
let audioCursor=0,anchorTime=0,anchorScore=0,frameId=0,clickThrough=0;
const plannedClicks=new Set();
function clearPlannedClicks(){
  for(const click of plannedClicks)click.stop();
  plannedClicks.clear();
}
function paint(){if(!frameId)frameId=requestAnimationFrame(render);}
function anchorTransport(){
  audioCursor=cursor;anchorScore=pos;clickThrough=pos;anchorTime=audio?.currentTime||0;
}
function scheduleBacking(){
  if(!audio || !playing || countIn || modeName==='learn')return;
  const now=audio.currentTime,until=anchorScore+(now+.13-anchorTime)*speed;
  const end=loopOn?loopB:duration;
  if(clickOn && clickThrough<=until){
    for(const mark of beatMap.lines(clickThrough,Math.min(end,until))){
      if(mark.time<clickThrough-1e-7 || mark.time>=end)continue;
      const when=anchorTime+(mark.time-anchorScore)/speed;
      if(when<now-.015)continue;
      const click=clickSound(Math.max(now,when),mark.downbeat);
      plannedClicks.add(click);
      click.addEventListener('ended',()=>plannedClicks.delete(click),{once:true});
    }
    clickThrough=until+.000001;
  }
  while(audioCursor<groups.length && groups[audioCursor].t<=until && groups[audioCursor].t<end){
    const group=groups[audioCursor++];
    for(const n of group.notes){
      if(!autoNote(n))continue;
      const at=anchorTime+(n.time-anchorScore)/speed;
      const length=(Math.min(end,n.time+n.d)-n.time)/speed;
      if(length>0 && at+length>now)voice(n.p,n.v,length,0,true,at);
    }
  }
}
const held=new Map(), sustained=new Map(), pedals=new Set();
function silence(){for(const stop of [...voices])stop(); held.clear(); sustained.clear(); pedals.clear();}
function setPlayLabel(){paint(); $('play').textContent=playing?'Ⅱ  Pause':'▶  Play'; }
function seek(t){
  cancelCountIn();countInArmed=true;stopBacking(); pending=null; $('target').textContent='';
  pos=Math.max(0,Math.min(duration,t));
  let left=0,right=groups.length;
  while(left<right){const mid=(left+right)>>>1;if(groups[mid].t<pos-.00001)left=mid+1;else right=mid;}
  cursor=left;
  beatId='';alignRhythm();anchorTransport();paint();last=performance.now();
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
  loadId++;finishTake();saveSong();silence();
  data.sort((a,b)=>a.time-b.time); notes=data; groups=[];
  let upper=0,lower=127;duration=0;
  for(const n of notes){
    let g=groups.at(-1);
    if(!g || n.time-g.t>.019){g={t:n.time,notes:[]};groups.push(g);}
    n.maxEnd=Math.max(duration,n.time+n.d); g.notes.push(n); duration=Math.max(duration,n.time+n.d);
    g.maxEnd=n.maxEnd;upper=Math.max(upper,n.p);lower=Math.min(lower,n.p);
  }
  songLow=lower;songHigh=upper;
  duration+=.3;playing=false;played=0;restoreSong(key,header,tracks);setPlayLabel();layout();
  $('songName').textContent=title;document.title=title+' · Nocturne MIDI Piano';$('title').textContent=title;$('source').textContent=source;$('end').textContent=clock(duration);$('seek').max=duration; revealTitle();
}
function toggle(){
  wake();
  if(!playing && pos>=duration){finishTake();resetScore();played=0;}
  if(!playing && (pos>=duration || (loopOn && (pos<loopA || pos>=loopB))))seek(loopOn?loopA:0);
  playing=!playing;anchorTransport();
  if(playing){startedThisLaunch=true;revealTitle();if(!beginCountIn())chase();}else{cancelCountIn();finishTake();stopBacking();holdTargets.clear();saveSong();}
  last=performance.now();setPlayLabel();
}
$('play').onclick=toggle;$('restart').onclick=()=>{finishCoach();finishTake();resetScore();played=0;seek(loopOn?loopA:0);saveSong();};
$('seek').oninput=e=>{finishTake();seek(+e.target.value);};
$('seek').onchange=saveSong;
$('speed').onchange=e=>{finishTake();speed=+e.target.value;cancelCountIn();anchorTransport();stopBacking();if(playing)chase();last=performance.now();saveSong();};
function mode(name){
  if(modeName===name)return;
  finishCoach();
  finishTake();modeName=name;learning=name==='learn';resetScore();seek(pos);updatePracticeUI();saveSong();
  if(learning)notice('Play the highlighted keys to continue.');
  if(name==='rhythm')notice('Play your part when the notes reach the keyboard.');
}
for(const name of ['listen','learn','rhythm'])$(name).onclick=()=>mode(name);
function typingKey(p){
  const index=p-(octave+1)*12;
  return index>=0 && index<keyboard.length?keyboard[index].toUpperCase():'';
}
function showTarget(){
  if(!pending){$('target').textContent='';return;}
  const pitches=[...pending].sort((a,b)=>a-b);
  const hints=prefs.typingHints;
  const labels=pitches.map(p=>pitchName(p)+(hints && typingKey(p)?' ['+typingKey(p)+']':''));
  const outside=hints && pitches.every(p=>!typingKey(p));
  $('target').textContent='Play '+labels.join(' + ')+(outside?' · Press \\ to match octave':'');
}
function setOctave(next){
  octave=Math.max(-1,Math.min(8,next));showTarget();paint();
  notice('Computer keyboard starts at C'+octave);
}
function releaseComputerPedal(){
  pedals.delete('computer');
  for(const stop of sustained.get('computer')||[])stop();
  sustained.delete('computer');
}
function press(id,p,v=.78){
  if(held.has(id))return;
  held.set(id,{p,stop:voice(p,v)});paint();
  if(playing && !countIn && modeName==='rhythm')judgeRhythm(id,p);
  if(playing && pending && pending.delete(p)){
    logPractice('hit');sessionStats.hit++;sessionStats.feedback=pitchName(p);displayScore();
    played++;if(!pending.size){pending=null;last=performance.now();chase();}showTarget();
  }else if(playing && pending){logPractice('extra');sessionStats.extra++;sessionStats.feedback='Try '+[...pending].map(pitchName).join(' + ');displayScore();}
}
function release(id,device){
  const key=held.get(id);if(!key)return;
  if(playing && modeName==='rhythm')releaseFeedback(id,rhythmTime());
  if(device && pedals.has(device)){
    if(!sustained.has(device))sustained.set(device,[]);
    sustained.get(device).push(key.stop);
  }else key.stop();
  held.delete(id);paint();
}
const keyboard='awsedftgyhujkolp', offsets=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15];
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]') || e.repeat)return;
  const key=e.key.toLowerCase();
  if((e.ctrlKey || e.metaKey) && !e.altKey){
    if(key==='o'){e.preventDefault();$('library').click();}
    if(key===','){e.preventDefault();$('settingsBtn').click();}
    return;
  }
  if(e.altKey || e.target.matches('select,textarea,input:not([type=range]):not([type=checkbox])'))return;
  if(key==='shift'){pedals.add('computer');return;}
  if(key==='?' && !e.ctrlKey){e.preventDefault();$('keys').click();return;}
  if(key===' ' && !e.target.matches('button,input,summary')){e.preventDefault();toggle();return;}
  if(key==='[' || key===']'){setOctave(octave+(key===']'?1:-1));return;}
  if(key==='\\' && pending){setOctave(Math.floor(Math.min(...pending)/12)-1);return;}
  const index=keyboard.indexOf(key);
  if(key.length===1 && index>=0){
    const p=(octave+1)*12+offsets[index];
    if(p<=127)press(e.code,p);
  }
});
document.addEventListener('keyup',e=>{
  if(e.key==='Shift' && !e.shiftKey)releaseComputerPedal();
  else release(e.code,'computer');
});
window.addEventListener('blur',()=>{if(playing){cancelCountIn();playing=false;finishTake();holdTargets.clear();setPlayLabel();saveSong();}silence();});
let midiAccess;
const attachedInputs=new Map();
function receiveMidi(e){
  const [status,p,v]=e.data,cmd=status>>4,device=e.currentTarget.id+'/'+(status&15),id=device+'/'+p;
  if(cmd===9 && v)press(id,p,v/127);
  else if(cmd===8 || cmd===9)release(id,device);
  else if(cmd===11 && p===64){
    if(v>=64)pedals.add(device);
    else{pedals.delete(device);for(const stop of sustained.get(device)||[])stop();sustained.delete(device);}
  }
}
function detachInput(port){
  port.onmidimessage=null;
  for(let channel=0;channel<16;channel++){
    const device=port.id+'/'+channel;
    pedals.delete(device);
    for(const stop of sustained.get(device)||[])stop();
    sustained.delete(device);
    for(const id of held.keys())if(id.startsWith(device+'/'))release(id);
  }
  attachedInputs.delete(port.id);
}
async function attachInput(port){
  if(port.state!=='connected'){detachInput(port);return;}
  if(attachedInputs.has(port.id))return;
  attachedInputs.set(port.id,port);
  try{
    await port.open();
    if(attachedInputs.get(port.id)===port)port.onmidimessage=receiveMidi;
  }catch(error){attachedInputs.delete(port.id);throw error;}
}
function midiStatus(){
  const names=[...attachedInputs.values()].filter(port=>port.connection==='open').map(port=>port.name||'MIDI input');
  $('midi').textContent=names.length?'MIDI connected':'Connect MIDI';
  $('midi').title=names.join(', ');
  return names;
}
$('midi').onclick=async()=>{
  try{
    wake();
    midiAccess=await navigator.requestMIDIAccess({sysex:false});
    midiAccess.onstatechange=async({port})=>{
      if(port.type!=='input')return;
      try{await attachInput(port);}catch{notice('Could not open '+(port.name||'the keyboard')+'. Close other MIDI apps and reconnect.');}
      midiStatus();
    };
    const results=await Promise.allSettled([...midiAccess.inputs.values()].map(attachInput));
    const names=midiStatus();
    if(names.length)notice('Connected to '+names.join(', '));
    else if(results.some(result=>result.status==='rejected'))notice('Windows could not open the MIDI input. Close other MIDI apps and try again.');
    else notice('MIDI is ready. Plug in your keyboard and it will connect automatically.');
  }catch(error){
    notice(error.name==='NotAllowedError'?'MIDI permission was denied in Nocturne. Reopen the updated app and try again.':'Could not start MIDI input: '+error.message);
  }
};
function openPanel(panel){
  if(playing && (modeName!=='listen' || panel==='drawer'))toggle();
  $(panel).showModal();
}
$('library').onclick=()=>openPanel('drawer');$('keys').onclick=()=>openPanel('help');
for(const btn of document.querySelectorAll('.close'))btn.onclick=()=>btn.closest('dialog').close();
function libraryTab(exercises){
  $('songsTab').setAttribute('aria-pressed',!exercises);
  $('lessonsTab').setAttribute('aria-pressed',exercises);
  $('songLibrary').hidden=exercises;$('lessonLibrary').hidden=!exercises;
}
$('songsTab').onclick=()=>libraryTab(false);$('lessonsTab').onclick=()=>libraryTab(true);
$('folderBtn').onclick=()=>$('folder').click();$('fileBtn').onclick=()=>$('file').click();
async function openFile(file){
  const id=++loadId;
  try{
    const bytes=await file.arrayBuffer();
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const key=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    if(id!==loadId)return false;
    const {data,tracks,header}=readScore(bytes,Midi);
    install(file.name.replace(/\.[^.]+$/,''),data,'MIDI FILE',key,header,tracks);
    $('drawer').close();
    return true;
  }catch(e){
    if(id===loadId){
      const message=e instanceof MidiImportError?e.message:'Could not read this MIDI file. Choose another file.';
      $('libStatus').textContent=message;if(!$('drawer').open)notice(message);
    }
    return false;
  }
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
  if(prefs.viewRange==='song'){
    low=Math.floor(songLow/12)*12;
    high=Math.min(127,Math.max(low+23,Math.ceil((songHigh+1)/12)*12-1));
    low=Math.min(low,high-23);
  }else{low=Math.min(21,songLow);high=Math.max(108,songHigh);}
  if(black(low))low--;if(black(high))high++;
  paint();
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
  if(!playing || updateCountIn() || pending)return;
  const limit=loopOn?loopB:duration;
  const next=Math.min(limit,pos+dt*speed);
  while(cursor<groups.length && groups[cursor].t<=next && (!loopOn || groups[cursor].t<loopB)){
    const g=groups[cursor++];
    const targets=learning?g.notes.filter(practiceNote):[];
    if(targets.length){
      pos=g.t;pending=new Set(targets.map(n=>n.p));stopBacking();metronome(pos);showTarget();return;
    }
    if(learning)for(const n of g.notes)if(autoNote(n))voice(n.p,n.v,n.d/speed,0,true);
    if(modeName==='listen')played+=g.notes.length;
  }
  pos=next;if(learning)metronome(pos);
  if(modeName==='rhythm')expireRhythm(pos,pos>=limit);
  if(pos>=limit){
    if(loopOn){
      if(modeName==='rhythm')for(const id of holdTargets.keys())releaseFeedback(id,pos);
      completePass();if(playing)seek(loopA);return;
    }
    if(modeName==='rhythm')for(const id of holdTargets.keys())releaseFeedback(id,pos);
    finishTake();playing=false;setPlayLabel();saveSong();
  }
}
function gradient(y1,y2,colors){const g=ctx.createLinearGradient(0,y1,0,y2);for(const [s,c] of colors)g.addColorStop(s,c);return g;}
function render(ts){
  frameId=0;
  scheduleBacking();
  const dt=playing && !learning && !countIn ? (anchorScore+(audio.currentTime-anchorTime)*speed-pos)/speed : (ts-last)/1000;
  advance(Math.max(0,dt));last=ts;
  drawHoldCue();
  const horizon=prefs.lookAhead,scale=line/horizon;
  ctx.fillStyle=gradient(0,line,[[0,'#0b090e'],[.7,'#110b16'],[1,'#25102e']]);ctx.fillRect(0,0,w,h);
  const beat=beatMap.at(pos);
  const location='Bar '+beat.bar+' · '+beat.beats+'/'+beat.unit+' · '+Math.round(beat.bpm*speed)+' BPM';
  if($('beatPosition').textContent!==location)$('beatPosition').textContent=location;
  if(prefs.grid!=='off'){
    ctx.save();ctx.textAlign='right';ctx.font='10px Consolas, monospace';
    for(const mark of beatMap.lines(pos,pos+horizon)){
      if(!mark.downbeat && prefs.grid!=='beats')continue;
      const y=line-(mark.time-pos)*scale;
      ctx.fillStyle=mark.downbeat?'#ffffff12':'#ffffff08';ctx.fillRect(0,y,w,1);
      if(mark.downbeat){ctx.fillStyle='#9885a5';ctx.fillText(String(mark.bar),w-9,y-4);}
    }
    ctx.restore();
  }
  const active=new Set([...held.values()].map(k=>k.p));
  // A prefix maximum keeps sustained notes visible across seeks.
  let a=0,b=notes.length;
  while(a<b){const m=(a+b)>>1;if(notes[m].maxEnd<pos)a=m+1;else b=m;}
  ctx.save();ctx.beginPath();ctx.rect(0,0,w,line);ctx.clip();
  for(let i=a;i<notes.length;i++){
    const n=notes[i];if(n.time>pos+horizon)break;if(n.time+n.d<pos)continue;
    const k=map.get(n.p),bottom=line-(n.time-pos)*scale,top=bottom-Math.max(7,Math.min(n.d,30)*scale),x=k.x+k.width*.18,bw=k.width*.64;
    ctx.globalAlpha=modeName!=='listen' && !practiceNote(n) ? .42 : 1;
    const col=n.p<splitPitch?prefs.bass:prefs.treble;
    drawNote(ctx,prefs.style,x,top,bw,bottom-top,col,prefs.glow);
    if(prefs.noteNames && bw>=10 && bottom-top>13){
      ctx.fillStyle=['glass','rails','wire','comet'].includes(prefs.style)?'#f9f3ff':'#25172b';ctx.font='bold 10px Consolas, monospace';ctx.textAlign='center';
      const labelY=Math.min(line-3,bottom-3);
      if(labelY>=top+9)ctx.fillText(pitchName(n.p),x+bw/2,labelY,bw);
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
  if(playing || (held.size && prefs.particles))paint();
}
const helpVersion=document.querySelector('#helpVersion');
if(helpVersion && window.studioPrefs?.version)helpVersion.textContent='Nocturne '+window.studioPrefs.version();
$('settingsBtn').onclick=()=>openPanel('preferences');
$('restore').onclick=()=>{
  for(const item of options)prefs[item.key]=item.value;
  if(master){master.gain.setTargetAtTime(prefs.volume/80,audio.currentTime,.02);backingGain.gain.setTargetAtTime(prefs.backingVolume/85,audio.currentTime,.02);}
  $('count').hidden=!prefs.counter;
  showTarget();layout();revealTitle();buildSettings();savePreferences();
};
bindJournal();bindPractice();buildSettings();
$('count').hidden=!prefs.counter;
install('Afterglow',demo(),'DEMO SESSION');
paint();
for(const event of ['input','change','click','keydown','keyup'])document.addEventListener(event,paint);

function hasFiles(event){return event.dataTransfer && [...event.dataTransfer.types].includes('Files');}
window.addEventListener('dragover',event=>{if(hasFiles(event)){event.preventDefault();event.dataTransfer.dropEffect='copy';}});
window.addEventListener('drop',event=>{
  if(!hasFiles(event))return;
  event.preventDefault();
  const file=[...event.dataTransfer.files].find(file=>/\.(mid|midi|kar)$/i.test(file.name));
  if(!file){notice('Choose a .mid, .midi, or .kar file.');return;}
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  openFile(file);
});

if (window.pianoLibrary) {
  const library=window.pianoLibrary;
  let entries=[],currentRoot=null,unavailable=false,limit=80;
  let collection={stars:[],recent:[]},folderQueue=Promise.resolve();
  async function edit(action,id){
    try{
      collection=await library.edit(action,id);listFiles();
    }catch{notice('Could not save the library change.');}
  }
  async function openNative(request){
    try{
      const result=await request();
      if(result && await openFile(new File([result.bytes],result.name)))await edit('opened',result.id);
    }catch{
      const message='Could not open this file. Check whether it was moved or deleted.';
      $('libStatus').textContent=message;if(!$('drawer').open)notice(message);
    }
  }
  function listFiles(){
    const shelf=$('shelf').value,query=$('filter').value.trim().toLowerCase();
    const all=shelf==='folder'?entries:collection[shelf];
    const matches=all.filter(file=>file.name.toLowerCase().includes(query));
    const stars=new Set(collection.stars.map(file=>file.id));
    const rows=document.createDocumentFragment();
    for(const file of matches.slice(0,limit)){
      const row=document.createElement('div');row.className='fileRow';
      const button=document.createElement('button');
      button.textContent=file.name;button.title=file.id;
      button.onclick=()=>openNative(()=>library.read(file.id));
      const star=document.createElement('button'),active=stars.has(file.id);
      star.type='button';star.className='star';star.textContent=active?'★':'☆';
      star.setAttribute('aria-pressed',active);star.setAttribute('aria-label',(active?'Unfavorite ':'Favorite ')+file.name);
      star.title=active?'Remove from favorites':'Add to favorites';
      star.onclick=()=>edit(active?'unstar':'star',file.id);
      row.append(button,star);
      if(shelf==='recent'){
        const forget=document.createElement('button');forget.className='forget';forget.textContent='×';
        forget.title='Remove from recent files';forget.setAttribute('aria-label','Remove '+file.name+' from recent files');
        forget.onclick=()=>edit('forget',file.id);row.append(forget);
      }
      rows.append(row);
    }
    $('list').replaceChildren(rows);
    $('folderPath').textContent=shelf==='folder'?(currentRoot||'Choose a MIDI folder or drop a file onto the piano.'):(shelf==='stars'?'Your favorite MIDI files':'Your last 24 MIDI files opened from the library');
    $('libStatus').textContent=shelf==='folder' && unavailable?'Saved folder unavailable. Reconnect it or choose another folder.':
      query && !matches.length?'No matching MIDI files.':matches.length+' MIDI '+(matches.length===1?'file':'files');
    $('moreFiles').hidden=limit>=matches.length;
  }
  function loadFolder(request){
    folderQueue=folderQueue.then(async()=>{
      const result=await request();
      if(!result)return;
      if(currentRoot!==result.root){$('filter').value='';limit=80;}
      currentRoot=result.root;entries=result.files;unavailable=!!result.unavailable;listFiles();
    }).catch(()=>{$('libStatus').textContent='Could not read this folder.';});
  }
  const refresh=()=>loadFolder(library.restore);
  $('filter').oninput=$('shelf').onchange=()=>{limit=80;listFiles();};
  $('moreFiles').onclick=()=>{limit+=80;listFiles();};
  $('fileBtn').onclick=()=>openNative(library.file);
  $('folderBtn').onclick=()=>loadFolder(async()=>{
    const result=await library.folder();if(result)$('shelf').value='folder';return result;
  });
  $('library').addEventListener('click',refresh);
  window.addEventListener('focus',()=>{if($('drawer').open)refresh();});
  const openLaunchFile=()=>openNative(library.launchFile);
  library.onLaunchFile(openLaunchFile);openLaunchFile();
  library.collection().then(data=>{collection=data;listFiles();}).catch(()=>notice('Could not read your favorite files.'));
  refresh();
}else{$('shelf').hidden=true;}

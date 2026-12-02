'use strict';
let songKey='', songHeader=null, modeName='listen', part='all', splitPitch=60;
let loopA=0,loopB=0,loopOn=false,clickOn=false,beatId='',sessionStats;
const recentHits=new Set();
let rhythmTargets=[], rhythmCursor=0, lastSaved='';
const timingWindow=.18;
function practiceNote(n){
  if(part==='left')return n.p<splitPitch;
  if(part==='right')return n.p>=splitPitch;
  return part==='all' || part==='track-'+n.track;
}
function autoNote(n){return modeName==='listen' || !practiceNote(n);}
function resetScore(){
  sessionStats={hit:0,miss:0,extra:0,feedback:''};
  displayScore();
}
function displayScore(){
  const s=sessionStats;
  $('score').textContent=modeName==='listen'?'':[
    modeName==='rhythm'?'Rhythm':'Learn',s.hit+' correct',
    ...(modeName==='rhythm'?[s.miss+' missed']:[]),s.extra+' off target',s.feedback
  ].filter(Boolean).join('  ·  ');
}
function buildRhythmTargets(){
  rhythmTargets=[];
  for(const g of groups){
    const pitches=new Set(g.notes.filter(practiceNote).map(n=>n.p));
    for(const p of pitches)rhythmTargets.push({time:g.t,p,hit:false});
  }
}
function alignRhythm(){
  let lo=0,hi=rhythmTargets.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(rhythmTargets[mid].time<pos-.00001)lo=mid+1;else hi=mid;}
  rhythmCursor=lo;
  for(const target of recentHits)target.hit=false;
  recentHits.clear();
}
function expireRhythm(t,finish=false){
  const limit=finish?t:t-timingWindow*speed;
  let changed=false;
  while(rhythmCursor<rhythmTargets.length && rhythmTargets[rhythmCursor].time<limit){
    const target=rhythmTargets[rhythmCursor++];
    if(!target.hit){sessionStats.miss++;changed=true;}
    target.hit=false;recentHits.delete(target);
  }
  if(changed)displayScore();
}
function judgeRhythm(p){
  const t=Math.min(duration,pos+Math.max(0,(performance.now()-last)/1000)*speed);
  expireRhythm(t);
  let best=null;
  for(let i=rhythmCursor;i<rhythmTargets.length;i++){
    const target=rhythmTargets[i];
    if(target.time>t+timingWindow*speed || (loopOn && target.time>=loopB))break;
    if(!target.hit && target.p===p && (!best || Math.abs(t-target.time)<Math.abs(t-best.time)))best=target;
  }
  if(best){
    best.hit=true;recentHits.add(best);sessionStats.hit++;played++;
    const delta=Math.round((t-best.time)*1000/speed);
    sessionStats.feedback=Math.abs(delta)<=45?'On time':Math.abs(delta)+' ms '+(delta<0?'early':'late');
  }else{sessionStats.extra++;sessionStats.feedback='Off target';}
  displayScore();
}
function metronome(t){
  if(!clickOn || !audio)return;
  let index,beats=4,section=0;
  if(songHeader){
    const tick=songHeader.secondsToTicks(t);
    const sig=songHeader.timeSignatures.findLast(s=>s.ticks<=tick);
    section=sig?.ticks||0;
    const [num,den]=sig?.timeSignature||[4,4];beats=num;
    index=Math.floor((tick-section)/(songHeader.ppq*4/den));
  }else index=Math.floor(t/.64);
  const id=section+'/'+index;if(id===beatId)return;
  beatId=id;
  const osc=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;
  osc.frequency.value=index%beats===0?1350:900;gain.gain.setValueAtTime(.17,now);
  gain.gain.exponentialRampToValueAtTime(.0001,now+.045);
  osc.connect(gain).connect(master);osc.onended=()=>{osc.disconnect();gain.disconnect();};
  osc.start(now);osc.stop(now+.05);
}
function saveSong(){
  if(!songKey)return;
  const data={pos,speed,part,splitPitch,loopA,loopB,loopOn,clickOn,modeName};
  const json=JSON.stringify(data);if(json===lastSaved)return;
  try{
    if(window.studioPrefs){if(!window.studioPrefs.saveSong(songKey,data))throw Error();}
    else localStorage.setItem('song-'+songKey,json);
    lastSaved=json;
  }catch{notice('Could not save your place in this song.');}
}
function updatePracticeUI(){
  $('splitWrap').hidden=!['left','right'].includes(part);
  $('split').value=splitPitch;$('part').value=part;
  $('loop').checked=loopOn;$('clickBeat').checked=clickOn;
  const stamp=t=>clock(t)+'.'+Math.floor((t%1)*10);
  $('loopRange').textContent='A '+stamp(loopA)+'  –  B '+stamp(loopB);
  for(const id of ['listen','learn','rhythm'])$(id).setAttribute('aria-pressed',id===modeName);
  $('speed').value=String(speed).replace(/^0\./,'.');
}
function restoreSong(key,header,tracks){
  songKey=key;songHeader=header;lastSaved='';
  let saved={};
  try{saved=(window.studioPrefs?window.studioPrefs.song(key):JSON.parse(localStorage.getItem('song-'+key)))||{};}catch{}
  const partSelect=$('part');partSelect.replaceChildren(new Option('Both hands','all'),new Option('Left hand','left'),new Option('Right hand','right'));
  for(const [id,name] of tracks)partSelect.add(new Option(name,'track-'+id));
  part=[...partSelect.options].some(o=>o.value===saved.part)?saved.part:'all';
  splitPitch=Number.isInteger(saved.splitPitch)&&saved.splitPitch>=1&&saved.splitPitch<=127?saved.splitPitch:60;
  speed=[.25,.5,.75,1,1.25,1.5].includes(saved.speed)?saved.speed:1;
  loopA=Math.max(0,Math.min(duration-.1,Number(saved.loopA)||0));
  loopB=Math.min(duration,Math.max(loopA+.1,Number(saved.loopB)||duration));
  loopOn=saved.loopOn===true;clickOn=saved.clickOn===true;
  modeName=['learn','rhythm'].includes(saved.modeName)?saved.modeName:'listen';learning=modeName==='learn';
  resetScore();buildRhythmTargets();seek(Number(saved.pos)||0);updatePracticeUI();
}
function bindPractice(){
  const drills={
    scale:[[60],[62],[64],[65],[67],[69],[71],[72],[71],[69],[67],[65],[64],[62],[60]],
    arp:[[60],[64],[67],[72],[67],[64],[57],[60],[64],[69],[64],[60]],
    chords:[[60,64,67],[60,65,69],[59,62,67],[60,64,67]]
  };
  for(const button of document.querySelectorAll('[data-drill]')){
    button.onclick=()=>{
      const key=button.dataset.drill,step=key==='chords'?1.28:.64;
      const data=drills[key].flatMap((chord,i)=>chord.map(p=>({time:.64+i*step,p,d:step*.8,v:.7})));
      install(button.textContent,data,'EXERCISE','drill-'+key);
      if(modeName==='listen')mode('learn');
      $('drawer').close();
    };
  }
  for(let pitch=1;pitch<=127;pitch++)$('split').add(new Option(pitchName(pitch),pitch));
  function changePart(){part=$('part').value;splitPitch=+$('split').value;buildRhythmTargets();resetScore();seek(pos);updatePracticeUI();saveSong();}
  $('part').onchange=changePart;$('split').onchange=changePart;
  $('clickBeat').onchange=()=>{clickOn=$('clickBeat').checked;beatId='';saveSong();};
  $('loop').onchange=()=>{loopOn=$('loop').checked;if(loopOn && (pos<loopA||pos>=loopB))seek(loopA);saveSong();};
  $('markA').onclick=()=>{
    if(pos>=duration-.1){notice('Choose a start before the end of the song.');return;}
    loopA=pos;if(loopB<=loopA+.1)loopB=duration;updatePracticeUI();saveSong();
  };
  $('markB').onclick=()=>{
    if(pos<=loopA+.1){notice('Move the playhead past A before setting B.');return;}
    loopB=pos;loopOn=true;seek(loopA);updatePracticeUI();saveSong();
  };
  window.addEventListener('beforeunload',saveSong);
  setInterval(()=>{if(playing)saveSong();},5000);
}


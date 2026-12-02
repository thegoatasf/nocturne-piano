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
const mistakes=new Map(), holdTargets=new Map();
const speedSteps=[.25,.5,.75,1,1.25,1.5];
let coach=null,passHits=0,passErrors=0,fullPass=false;
function measureWindow(t){
  const tick=songHeader?songHeader.secondsToTicks(t):t/.64;
  const signatures=songHeader?.timeSignatures||[];
  const signature=signatures.findLast(s=>s.ticks<=tick);
  const start=signature?.ticks||0;
  const [beats,unit]=signature?.timeSignature||[4,4];
  const bar=(songHeader?.ppq||1)*beats*4/unit;
  const left=start+Math.floor((tick-start)/bar)*bar;
  const right=Math.min(left+bar*2,signatures.find(s=>s.ticks>tick)?.ticks??Infinity);
  const seconds=v=>songHeader?songHeader.ticksToSeconds(v):v*.64;
  return {a:seconds(left),b:Math.min(duration,seconds(right))};
}
function difficulty(t){
  passErrors++;
  const {a,b}=measureWindow(t);
  const entry=mistakes.get(a)||{a,b,count:0};
  entry.count++;mistakes.set(a,entry);
}
function resetPass(){
  passHits=0;passErrors=0;fullPass=Boolean(coach && Math.abs(pos-loopA)<.001);
}
function startCoach(){
  const passages=[...mistakes.values()].sort((a,b)=>a.a-b.a);
  let phrase=null,highest=0;
  for(let i=0;i<passages.length;i++){
    const passage=passages[i],next=passages[i+1];
    const weight=passage.count+(next && next.a<passage.b ? next.count : 0);
    if(weight>highest){highest=weight;phrase=passage;}
  }
  if(!phrase)return;
  finishTake();
  coach={target:speed,original:{speed,loopA,loopB,loopOn,pos},streak:0};
  loopA=phrase.a;loopB=phrase.b;loopOn=true;
  speed=speedSteps[Math.max(0,speedSteps.indexOf(speed)-1)];
  seek(loopA);updatePracticeUI();displayScore();
  if(!playing)toggle();
}
function finishCoach(restore=true){
  if(!coach)return;
  const original=coach.original;coach=null;
  if(restore){
    if(playing)toggle();
    speed=original.speed;loopA=original.loopA;loopB=original.loopB;loopOn=original.loopOn;
    seek(original.pos);updatePracticeUI();saveSong();
  }
  displayScore();
}
function completePass(){
  if(!coach)return;
  coach.streak=fullPass && passHits>0 && !passErrors?coach.streak+1:0;
  if(coach.streak===3){
    coach.streak=0;
    if(speed>=coach.target){finishCoach();notice('Three clean repeats at your original tempo.');return;}
    finishTake();
    speed=Math.min(coach.target,speedSteps[speedSteps.indexOf(speed)+1]);
    updatePracticeUI();notice('Three clean repeats. Tempo raised to '+Math.round(speed*100)+'%.');
  }
  displayScore();
}
function rhythmTime(){
  return Math.min(loopOn?loopB:duration,anchorScore+Math.max(0,audio.currentTime-anchorTime)*speed);
}
function releaseFeedback(id,t){
  const target=holdTargets.get(id);
  if(!target)return;
  holdTargets.delete(id);
  const delta=(t-target.end)/speed-prefs.timingOffset/1000;
  logPractice('release',Math.abs(delta)<=.12);
  if(Math.abs(delta)>.12){
    difficulty(target.time);
    sessionStats.feedback=pitchName(target.p)+' released '+Math.round(Math.abs(delta)*1000)+' ms '+(delta<0?'early':'late');
  }else{sessionStats.feedback=pitchName(target.p)+' held on time';}
  displayScore();
}
function drawHoldCue(){
  const target=holdTargets.values().next().value,cue=$('releaseCue');
  cue.hidden=!target;if(!target)return;
  cue.firstElementChild.textContent=(pos>=target.end?'Release ':'Hold ')+pitchName(target.p);
  cue.lastElementChild.value=Math.min(1,Math.max(0,(pos-target.time)/(target.end-target.time)));
}
function resetScore(){
  coach=null;mistakes.clear();holdTargets.clear();
  sessionStats={hit:0,miss:0,extra:0,feedback:''};
  displayScore();
}
function displayScore(){
  const s=sessionStats;
  const total=s.hit+s.miss+s.extra;
  $('retryPhrase').hidden=modeName!=='rhythm'||!mistakes.size||Boolean(coach);
  $('endCoach').hidden=!coach;
  $('score').textContent=modeName==='listen'?'':rhythmTargets.length===0 && groups.length?'No notes in this part. Choose another part or adjust the split.':[
    modeName==='rhythm'&&total?Math.round(100*s.hit/total)+'% accuracy':'',s.hit+' correct',
    ...(modeName==='rhythm'?[s.miss+' missed']:[]),s.extra+' off target',s.feedback,coach?'Drill '+Math.round(speed*100)+'% ? '+coach.streak+'/3 clean repeats':''
  ].filter(Boolean).join('  ·  ');
}
function buildRhythmTargets(){
  rhythmTargets=[];
  for(const g of groups){
    const ends=new Map();
    for(const n of g.notes.filter(practiceNote)){
      ends.set(n.p,Math.max(ends.get(n.p)||0,n.time+(n.keyDuration??n.d)));
    }
    for(const [p,end] of ends)rhythmTargets.push({time:g.t,p,end,hit:false});
  }
}
function alignRhythm(){
  holdTargets.clear();resetPass();
  let lo=0,hi=rhythmTargets.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(rhythmTargets[mid].time<pos-.00001)lo=mid+1;else hi=mid;}
  rhythmCursor=lo;
  for(const target of recentHits)target.hit=false;
  recentHits.clear();
}
function expireRhythm(t,finish=false){
  const limit=finish?t:t-(timingWindow+prefs.timingOffset/1000)*speed;
  let changed=false;
  while(rhythmCursor<rhythmTargets.length && rhythmTargets[rhythmCursor].time<limit){
    const target=rhythmTargets[rhythmCursor++];
    if(!target.hit){logPractice('miss');sessionStats.miss++;difficulty(target.time);changed=true;}
    target.hit=false;recentHits.delete(target);
  }
  if(changed)displayScore();
}
function judgeRhythm(id,p){
  const t=rhythmTime()-prefs.timingOffset*speed/1000;
  expireRhythm(t);
  let best=null;
  for(let i=rhythmCursor;i<rhythmTargets.length;i++){
    const target=rhythmTargets[i];
    if(target.time>t+timingWindow*speed || (loopOn && target.time>=loopB))break;
    if(!target.hit && target.p===p && (!best || Math.abs(t-target.time)<Math.abs(t-best.time)))best=target;
  }
  if(best){
    best.hit=true;recentHits.add(best);sessionStats.hit++;played++;
    passHits++;
    const delta=Math.round((t-best.time)*1000/speed);
    logPractice('hit',delta);
    if(Math.abs(delta)>90)difficulty(best.time);
    const end=Math.min(best.end,loopOn?loopB:duration);
    if((end-best.time)/speed>=.20)holdTargets.set(id,{p,time:best.time,end});
    sessionStats.feedback=Math.abs(delta)<=45?'On time':Math.abs(delta)+' ms '+(delta<0?'early':'late');
  }else{logPractice('extra');sessionStats.extra++;difficulty(t);sessionStats.feedback='Off target';}
  displayScore();
}
let beatMap=makeBeatMap(null);
let countIn=null, countInArmed=true;
function clickSound(when,accent){
  const osc=audio.createOscillator(),gain=audio.createGain();
  osc.frequency.value=accent?1350:900;gain.gain.setValueAtTime(Math.max(.0001,.17*prefs.clickVolume/65),when);
  gain.gain.exponentialRampToValueAtTime(.0001,when+.045);
  osc.connect(gain).connect(master);osc.onended=()=>{osc.disconnect();gain.disconnect();};
  osc.start(when);osc.stop(when+.05);
  return osc;
}
function metronome(t){
  if(!clickOn || !audio)return;
  const beat=beatMap.at(t);
  const id=beat.bar+'/'+beat.beat;
  if(id===beatId)return;
  beatId=id;
  clickSound(audio.currentTime,beat.beat===1);
}
function cancelCountIn(){
  if(countIn){
    for(const click of countIn.clicks)click.stop();
    countIn=null;
  }
  $('countInCue').hidden=true;
}
function beginCountIn(){
  const armed=countInArmed;countInArmed=false;
  if(!armed || prefs.leadIn==='off' || modeName==='listen')return false;
  const beat=beatMap.at(pos);
  const count=beat.beats*(prefs.leadIn==='two'?2:1);
  const interval=beat.beatSeconds/speed;
  const start=audio.currentTime+.025;
  countIn={start,interval,count,beats:beat.beats,clicks:[]};
  for(let i=0;i<count;i++)countIn.clicks.push(clickSound(start+i*interval,i%beat.beats===0));
  $('countInCue').hidden=false;
  return true;
}
function updateCountIn(){
  if(!countIn)return false;
  const n=Math.max(0,Math.floor((audio.currentTime-countIn.start)/countIn.interval));
  if(n>=countIn.count){
    countIn=null;$('countInCue').hidden=true;anchorTransport();chase();return true;
  }
  $('countInCue').textContent='Count in  '+(n%countIn.beats+1)+' / '+countIn.beats;
  return true;
}
function saveSong(){
  if(!songKey)return;
  const data={...snapshotJournal(),pos,speed,part,splitPitch,loopA,loopB,loopOn,clickOn,modeName};
  if(coach)Object.assign(data,coach.original);
  const json=JSON.stringify(data);if(json===lastSaved)return;
  try{
    if(window.studioPrefs){if(!window.studioPrefs.saveSong(songKey,data))throw Error();}
    else localStorage.setItem('song-'+songKey,json);
    lastSaved=json;
  }catch{notice('Could not save your place in this song.');}
}
function updatePracticeUI(){
  $('partGroup').hidden=modeName==='listen';
  $('splitWrap').hidden=!['left','right'].includes(part);
  for(const control of ['markA','markB','loop','speed','seek'])$(control).disabled=Boolean(coach);
  $('split').value=splitPitch;$('part').value=part;
  $('loop').checked=loopOn;$('clickBeat').checked=clickOn;
  const stamp=t=>clock(t)+'.'+Math.floor((t%1)*10);
  $('loopRange').textContent='A '+stamp(loopA)+'  –  B '+stamp(loopB);
  for(const id of ['listen','learn','rhythm'])$(id).setAttribute('aria-pressed',id===modeName);
  $('speed').value=String(speed).replace(/^0\./,'.');
}
function restoreSong(key,header,tracks){
  songKey=key;songHeader=header;beatMap=makeBeatMap(header);lastSaved='';
  let saved={};
  try{saved=(window.studioPrefs?window.studioPrefs.song(key):JSON.parse(localStorage.getItem('song-'+key)))||{};}catch{}
  readJournal(saved);
  const partSelect=$('part');partSelect.replaceChildren(new Option('Both hands','all'),new Option('Left hand','left'),new Option('Right hand','right'));
  for(const [id,name] of tracks)partSelect.add(new Option(name,'track-'+id));
  part=[...partSelect.options].some(o=>o.value===saved.part)?saved.part:'all';
  splitPitch=Number.isInteger(saved.splitPitch)&&saved.splitPitch>=1&&saved.splitPitch<=127?saved.splitPitch:60;
  speed=[.25,.5,.75,1,1.25,1.5].includes(saved.speed)?saved.speed:1;
  loopA=Math.max(0,Math.min(duration-.1,Number(saved.loopA)||0));
  loopB=Math.min(duration,Math.max(loopA+.1,Number(saved.loopB)||duration));
  loopOn=saved.loopOn===true;clickOn=saved.clickOn===true;
  modeName=['learn','rhythm'].includes(saved.modeName)?saved.modeName:'listen';learning=modeName==='learn';
  buildRhythmTargets();resetScore();seek(Number(saved.pos)||0);updatePracticeUI();
}
function bindPractice(){
  $('retryPhrase').onclick=startCoach;
  $('endCoach').onclick=()=>finishCoach();
  bindLessons();
  for(let pitch=1;pitch<=127;pitch++)$('split').add(new Option(pitchName(pitch),pitch));
  function changePart(){const nextPart=$('part').value,nextSplit=+$('split').value;finishCoach();finishTake();part=nextPart;splitPitch=nextSplit;buildRhythmTargets();resetScore();seek(pos);updatePracticeUI();saveSong();}
  document.querySelector('footer').addEventListener('change',event=>{
    if(event.target.tagName==='SELECT')event.target.blur();
  });
  $('part').onchange=changePart;$('split').onchange=changePart;
  $('clickBeat').onchange=()=>{clickOn=$('clickBeat').checked;clearPlannedClicks();clickThrough=pos;beatId='';saveSong();};
  $('loop').onchange=()=>{loopOn=$('loop').checked;seek(loopOn && (pos<loopA||pos>=loopB)?loopA:pos);saveSong();};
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


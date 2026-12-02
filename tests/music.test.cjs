'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Midi}=require('../vendor/midi.js');
const {makeBeatMap}=require('../music.js');
const {lessonCatalog,lessonNotes}=require('../lessons.js');
const {availableUpdate}=require('../updates.cjs');

test('fallback meter and bar boundaries',()=>{
  const grid=makeBeatMap(null);
  assert.equal(grid.at(0).bar,1);
  assert.equal(grid.at(4*.64).bar,2);
  assert.deepEqual(grid.lines(0,2.56).map(x=>x.downbeat),[true,false,false,false,true]);
});
test('tempo and meter changes keep measures continuous, including partial bars',()=>{
  const midi=new Midi(),h=midi.header,q=h.ppq;
  h.tempos.push({ticks:0,bpm:120},{ticks:q*4,bpm:60});
  h.timeSignatures.push({ticks:0,timeSignature:[4,4]},{ticks:q*5,timeSignature:[6,8]});
  h.update();
  const grid=makeBeatMap(h);
  assert.equal(grid.at(2).bar,2);
  const changed=grid.at(3);
  assert.deepEqual([changed.bar,changed.beat,changed.beats,changed.unit,changed.beatSeconds],[3,1,6,8,.5]);
  assert.equal(grid.at(6).bar,4);
  const marks=grid.lines(2,6);
  assert.deepEqual(marks.filter(x=>x.downbeat).map(x=>x.time),[2,3,6]);
  assert.equal(new Set(marks.map(x=>x.time)).size,marks.length);
});
test('every lesson generates playable pitches and sensible durations for all keys and hands',()=>{
  for(const lesson of lessonCatalog)for(let key=0;key<12;key++){
    const right=lessonNotes(lesson,key,'right'),left=lessonNotes(lesson,key,'left'),both=lessonNotes(lesson,key,'both');
    assert(right.length>0);
    assert.equal(both.length,right.length*2);
    right.forEach((n,i)=>{
      assert(Number.isFinite(n.time)&&n.d>0&&n.p<=108&&n.p>=21);
      assert.equal(n.p-left[i].p,12);assert.equal(n.time,left[i].time);
      assert.equal(n.track,1);assert.equal(left[i].track,0);
    });
  }
});
test('updater offers only a newer stable release with a downloadable Windows asset',async()=>{
  const release={tag_name:'v1.10.0',assets:[{name:'Nocturne.exe',state:'uploaded'}]};
  const fetchRelease=async()=>({ok:true,json:async()=>release});
  assert.equal((await availableUpdate('1.2.0',fetchRelease)).version,'1.10.0');
  assert.equal(await availableUpdate('1.10.0',fetchRelease),null);
  release.prerelease=true;assert.equal(await availableUpdate('1.2.0',fetchRelease),null);
  release.prerelease=false;release.assets=[];assert.equal(await availableUpdate('1.2.0',fetchRelease),null);
});
test('a preview defers to the matching stable version but not an earlier release',async()=>{
  const fetchRelease=tag=>async()=>({ok:true,json:async()=>({tag_name:tag,assets:[{name:'Nocturne.exe',state:'uploaded'}]})});
  assert.equal((await availableUpdate('1.2.0-rc.1',fetchRelease('v1.2.0'))).version,'1.2.0');
  assert.equal(await availableUpdate('1.2.0-rc.1',fetchRelease('v1.1.0')),null);
});
test('beat lines stay bounded for a dense tempo map',()=>{
  const midi=new Midi(),header=midi.header;
  for(let i=0;i<1000;i++)header.tempos.push({ticks:i*header.ppq,bpm:90+i%100});
  header.update();const map=makeBeatMap(header);
  const marks=map.lines(100,108);
  assert(marks.length>=10 && marks.length<30);
  assert(marks.every((m,i)=>m.time>=99.999 && m.time<=108.001 && (i===0 || marks[i-1].time<m.time)));
});
test('a large MIDI remains seekable and long pedal holds keep their written release times',()=>{
  const {readScore}=require('../music.js');
  const midi=new Midi(),n=10000;
  for(let channel=0;channel<4;channel++){
    const track=midi.addTrack();track.channel=channel;
    track.addCC({number:64,ticks:0,value:1});
    for(let i=0;i<n/4;i++)track.addNote({midi:40+(i%36),ticks:i*60,durationTicks:48,velocity:.65});
    track.addCC({number:64,ticks:60*n/4,value:0});
  }
  const bytes=midi.toArray();
  const parsed=readScore(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),Midi);
  assert.equal(parsed.data.length,n);assert.equal(parsed.tracks.length,4);
  assert(parsed.data.every(note=>note.d>=note.keyDuration));
});

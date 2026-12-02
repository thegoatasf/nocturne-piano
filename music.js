'use strict';

// A segment begins at each time-signature change. A partial bar ends at that change.
function makeBeatMap(header, fallbackBeat = .64) {
  const ppq = header?.ppq || 1;
  const ticks = header ? seconds => header.secondsToTicks(seconds) : seconds => seconds / fallbackBeat;
  const seconds = header ? tick => header.ticksToSeconds(tick) : tick => tick * fallbackBeat;
  const sections = [{tick:0, bar:1, beats:4, unit:4, step:ppq}];
  for (const item of header?.timeSignatures || []) {
    const [beats, unit] = item.timeSignature;
    if (!Number.isInteger(beats) || beats < 1 || beats > 64 || ![1,2,4,8,16,32,64].includes(unit)) continue;
    const prev = sections.at(-1);
    if (item.ticks < prev.tick) continue;
    const bar = prev.bar + Math.ceil((item.ticks - prev.tick) / (prev.step * prev.beats));
    if (item.ticks === prev.tick) sections.pop();
    sections.push({tick:item.ticks, bar, beats, unit, step:ppq*4/unit});
  }
  const tempos = header?.tempos || [];
  function at(t) {
    const tick = ticks(Math.max(0,t));
    const section = sections[atOrBefore(sections,tick,x=>x.tick)];
    const beatIndex = Math.floor((tick-section.tick)/section.step+1e-9);
    const beat = beatIndex % section.beats;
    const startTick = section.tick + beatIndex*section.step;
    const tempoIndex = atOrBefore(tempos,tick,x=>x.ticks);
    const bpm = tempos[tempoIndex]?.bpm || (header ? 120 : 60/fallbackBeat);
    return {bar:section.bar+Math.floor(beatIndex/section.beats), beat:beat+1, beats:section.beats,
      unit:section.unit, bpm, beatSeconds:60/bpm*4/section.unit, start:seconds(startTick)};
  }
  function lines(from,to) {
    const initial = ticks(Math.max(0,from)), lastTick = ticks(Math.max(0,to));
    const result = [];
    for(let i=atOrBefore(sections,initial,s=>s.tick);i<sections.length;i++){
      const section=sections[i];
      if(section.tick>lastTick)break;
      const end=sections[i+1]?.tick??Infinity;
      let index=Math.max(0,Math.ceil((initial-section.tick)/section.step));
      for(let tick=section.tick+index*section.step;tick<end && tick<=lastTick;tick+=section.step,index++){
        result.push({time:seconds(tick),bar:section.bar+Math.floor(index/section.beats),downbeat:index%section.beats===0});
        if(result.length>=256)return result;
      }
    }
    return result;
  }
  return {at,lines};
}

function atOrBefore(items, value, key) {
  let low=0,high=items.length;
  while(low<high){
    const mid=(low+high)>>>1;
    if(key(items[mid])<=value)low=mid+1;else high=mid;
  }
  return low-1;
}

class MidiImportError extends Error {}

function readScore(bytes, Parser){
  if(bytes.byteLength<14)throw new MidiImportError('This file is too short to contain a MIDI header.');
  const view=new DataView(bytes);
  if(view.getUint32(0)!==0x4d546864)throw new MidiImportError('This file does not contain a standard MIDI header.');
  if(view.getUint16(8)>1)throw new MidiImportError('This MIDI contains independent sequences. Export the song as MIDI format 0 or 1.');
  const division=view.getUint16(12);
  if(!division || division&0x8000)throw new MidiImportError('Export this MIDI with ticks-per-quarter-note timing to use it in Nocturne.');
  const midi=new Parser(bytes);
  const data=[],tracks=[];
  for(const [track,tr] of midi.tracks.entries()){
    if(tr.instrument.percussion || !tr.notes.length)continue;
    tracks.push([track,'Track '+(track+1)+' · '+(tr.name||tr.instrument.name)]);
    const spans=[];
    let start=null;
    for(const change of tr.controlChanges[64]||[]){
      if(change.value>=.5 && start===null)start=change.time;
      else if(change.value<.5 && start!==null){
        spans.push({start,end:change.time});start=null;
      }
    }
    if(start!==null)spans.push({start,end:Math.max(start,tr.duration)});
    for(const n of tr.notes){
      const time=n.time,keyDuration=n.duration;
      if(!Number.isFinite(time) || !Number.isFinite(keyDuration) || time<0 || keyDuration<0)continue;
      const end=time+keyDuration;
      const span=spans[atOrBefore(spans,end,s=>s.start)];
      const finish=span?Math.max(end,span.end):end;
      data.push({track,time,p:n.midi,keyDuration,d:Math.max(.04,finish-time),v:n.velocity});
    }
  }
  if(!data.length)throw new MidiImportError('This file contains no pitched notes.');
  return {data,tracks,header:midi.header};
}

if(typeof module!=='undefined' && module.exports)module.exports={makeBeatMap,readScore,MidiImportError};

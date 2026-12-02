'use strict';

const lessonCatalog = [
  {id:'scale',title:'Major scale',group:'Scales',detail:'One octave up and down, in even beats.',pattern:[0,2,4,5,7,9,11,12],mirror:true},
  {id:'minor',title:'Natural minor',group:'Scales',detail:'Hear the lowered third, sixth and seventh.',pattern:[0,2,3,5,7,8,10,12],mirror:true},
  {id:'harmonic',title:'Harmonic minor',group:'Scales',detail:'Practice the leap into the raised seventh.',pattern:[0,2,3,5,7,8,11,12],mirror:true},
  {id:'pentatonic',title:'Major pentatonic',group:'Scales',detail:'Five scale degrees across an octave.',pattern:[0,2,4,7,9,12],mirror:true},
  {id:'chromatic',title:'Chromatic scale',group:'Scales',detail:'Move by semitones through every key.',pattern:[0,1,2,3,4,5,6,7,8,9,10,11,12],mirror:true},
  {id:'arp',title:'Broken chords',group:'Harmony',detail:'Move between a major triad and its relative minor.',pattern:[0,4,7,12,7,4,-3,0,4,9,4,0]},
  {id:'chords',title:'Chord changes',group:'Harmony',detail:'Connect I, IV, V and I with close voicings.',pattern:[[0,4,7],[0,5,9],[-1,2,7],[0,4,7]],beats:2},
  {id:'inversions',title:'Triad inversions',group:'Harmony',detail:'Play the same chord in three positions.',pattern:[[0,4,7],[4,7,12],[7,12,16],[4,7,12],[0,4,7]],beats:2},
  {id:'offbeats',title:'Offbeat entries',group:'Rhythm',detail:'Enter between clicks and release before the next beat.',pattern:[null,0,null,4,null,7,null,4,null,2,null,5,null,7,null,0],beats:.5},
  {id:'durations',title:'Long and short',group:'Rhythm',detail:'Alternate sustained notes and short repeated attacks.',pattern:[0,2,2,4,5,5,7,4,0],lengths:[2,.5,.5,1,.5,.5,2,1,2]},
  {id:'thirds',title:'Scale in thirds',group:'Technique',detail:'Cross the scale in alternating thirds.',pattern:[0,4,2,5,4,7,5,9,7,11,9,12,11,14,12]},
  {id:'fivefinger',title:'Five-finger warmup',group:'Technique',detail:'Stay in one position and play each finger evenly.',pattern:[0,2,4,5,7],mirror:true}
];

function lessonNotes(lesson, tonic, hands) {
  let pattern = lesson.pattern;
  if (lesson.mirror) pattern = [...pattern,...pattern.slice(0,-1).reverse()];
  const notes = [];
  let time = .64;
  pattern.forEach((item,index) => {
    const beats = lesson.lengths?.[index] || lesson.beats || 1;
    if (item !== null) {
      for (const offset of Array.isArray(item) ? item : [item]) {
        const main = {time, d:.64*beats*.86, v:.72};
        if (hands !== 'left') notes.push({...main,p:60+tonic+offset,track:1});
        if (hands !== 'right') notes.push({...main,p:48+tonic+offset,track:0});
      }
    }
    time += .64*beats;
  });
  return notes;
}

function bindLessons() {
  const keys=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
  keys.forEach((name,index)=>$('lessonKey').add(new Option(name,index)));
  let group, list;
  for (const lesson of lessonCatalog) {
    if (group !== lesson.group) {
      group=lesson.group;
      const section=document.createElement('section');
      const heading=document.createElement('h3');heading.textContent=group;
      list=document.createElement('div');list.className='lessonGrid';
      section.append(heading,list);$('lessonList').append(section);
    }
    const button=document.createElement('button');
    button.dataset.drill=lesson.id;
    const title=document.createElement('strong');title.textContent=lesson.title;
    const detail=document.createElement('span');detail.textContent=lesson.detail;
    button.append(title,detail);
    button.onclick=()=>{
      const key=Number($('lessonKey').value),hands=$('lessonHands').value;
      const tracks=[];
      if(hands!=='right')tracks.push([0,'Left hand']);
      if(hands!=='left')tracks.push([1,'Right hand']);
      // Preserve journals and positions from the original three exercises in C.
      const legacy=!key && hands==='right' && ['scale','arp','chords'].includes(lesson.id);
      const id=legacy?'drill-'+lesson.id:'lesson-'+lesson.id+'-'+key+'-'+hands;
      install(keys[key]+' · '+lesson.title,lessonNotes(lesson,key,hands),'EXERCISE',id,null,tracks);
      if(modeName==='listen')mode('learn');
      $('drawer').close();
    };
    list.append(button);
  }
}

if(typeof module!=='undefined' && module.exports)module.exports={lessonCatalog,lessonNotes};

const options = [
  {group:'Falling notes', key:'style', label:'Note style', choices:{flat:'Flat glow', prism:'3D prisms'}, value:'flat'},
  {key:'bass', label:'Lower notes', type:'color', value:'#91daff'},
  {key:'treble', label:'Upper notes', type:'color', value:'#f2a2ff'},
  {key:'glow', label:'Note glow', min:0,max:28,value:14},
  {key:'particles', label:'Strike particles', type:'checkbox',value:true},
  {group:'Practice view',key:'lookAhead',label:'Look ahead',min:2,max:10,value:5,unit:' s'},
  {key:'keyHeight',label:'Keyboard height',min:12,max:36,value:22,unit:'%'},
  {key:'labels',label:'Key labels',choices:{octave:'Octave markers',all:'Every key',off:'Hidden'},value:'octave'},
  {key:'counter',label:'Notes played counter',type:'checkbox',value:true},
  {key:'overlay',label:'Song title',choices:{fade:'Until first play',hidden:'Hidden'},value:'fade'},
  {group:'Sound',key:'volume',label:'Piano volume',min:0,max:100,value:80,unit:'%'}
];
const prefs = {};
let stored = {};
try { stored = window.studioPrefs ? window.studioPrefs.load() : JSON.parse(localStorage.getItem('nocturne-settings')); } catch {}
function validated(item,value) {
  if(item.choices) return Object.hasOwn(item.choices,value) ? value : item.value;
  if(item.type==='color') return /^#[a-f\d]{6}$/i.test(value) ? value : item.value;
  if(item.type==='checkbox') return typeof value==='boolean' ? value : item.value;
  return Number.isFinite(value) ? Math.max(item.min,Math.min(value,item.max)) : item.value;
}
for (const item of options) prefs[item.key]=validated(item,stored?.[item.key]);
function savePreferences(){
  try {
    if(window.studioPrefs) window.studioPrefs.save(prefs);
    else localStorage.setItem('nocturne-settings',JSON.stringify(prefs));
  } catch {notice('Settings applied for this session. Could not save them.');}
}
let startedThisLaunch=false;
function revealTitle(){
  const title=document.querySelector('.stageTitle');
  title.classList.toggle('faded',startedThisLaunch || prefs.overlay==='hidden');
}
function buildSettings(){
  const panel=document.getElementById('controls');
  panel.replaceChildren();
  let section;
  for(const item of options){
    if(item.group){
      section=document.createElement('fieldset');
      const legend=document.createElement('legend'); legend.textContent=item.group;
      section.append(legend);panel.append(section);
    }
    const row=document.createElement('label');
    const caption=document.createElement('span');caption.textContent=item.label;row.append(caption);
    const control=document.createElement(item.choices?'select':'input');
    control.id='pref-'+item.key;
    if(item.choices){
      for(const [key,name] of Object.entries(item.choices))control.add(new Option(name,key));
    }else{
      control.type=item.type||'range';
      if(control.type==='range'){control.min=item.min;control.max=item.max;}
    }
    if(item.type==='checkbox')control.checked=prefs[item.key];else control.value=prefs[item.key];
    row.append(control);
    const value=document.createElement('output');
    if(control.type==='range'){value.textContent=control.value+(item.unit||'');row.append(value);}
    control.oninput=()=>{
      prefs[item.key]=control.type==='range'?control.valueAsNumber:control.type==='checkbox'?control.checked:control.value;
      value.textContent=control.value+(item.unit||'');
      if(item.key==='keyHeight')layout();
      if(item.key==='overlay')revealTitle();
      if(item.key==='volume' && master)master.gain.setTargetAtTime(prefs.volume/80,audio.currentTime,.02);
      if(item.key==='counter')$('count').hidden=!prefs.counter;
    };
    control.onchange=savePreferences;
    section.append(row);
  }
}

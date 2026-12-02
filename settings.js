const settingSections=['Notes','Piano roll','Practice','Sound','Input'];
let currentSection='Notes';
const options=[
  {group:'Notes',key:'style', label:'Note style', choices:noteStyles, value:'flat'},
  {key:'bass', label:'Lower notes', type:'color', value:'#91daff'},
  {key:'treble', label:'Upper notes', type:'color', value:'#f2a2ff'},
  {key:'glow', label:'Note glow', min:0,max:28,value:14},
  {key:'particles', label:'Strike particles', type:'checkbox',value:true},
  {key:'noteNames',label:'Names on falling notes',type:'checkbox',value:false},
  {group:'Piano roll',key:'viewRange',label:'Keyboard range',choices:{full:'Full piano',song:'Fit this song'},value:'full'},
  {key:'keyHeight',label:'Keyboard height',min:12,max:36,value:22,unit:'%'},
  {key:'labels',label:'Key labels',choices:{octave:'Octave markers',all:'Every key',off:'Hidden'},value:'octave'},
  {key:'grid',label:'Beat grid',choices:{bars:'Bar lines',beats:'Bars and beats',off:'Hidden'},value:'bars'},
  {key:'lookAhead',label:'Look ahead',min:2,max:10,value:5,unit:' s'},
  {key:'overlay',label:'Song title',choices:{fade:'Until first play',hidden:'Hidden'},value:'fade'},
  {key:'counter',label:'Notes played counter',type:'checkbox',value:true},
  {group:'Practice',key:'leadIn',label:'Practice count-in',choices:{off:'Off',one:'One bar',two:'Two bars'},value:'off'},
  {key:'timingOffset',label:'Input delay correction',min:0,max:180,value:0,unit:' ms'},
  {key:'typingHints',label:'Computer key hints',type:'checkbox',value:true},
  {group:'Sound',key:'volume',label:'Master volume',min:0,max:100,value:80,unit:'%'},
  {key:'backingVolume',label:'Playback & accompaniment',min:0,max:100,value:85,unit:'%'},
  {key:'clickVolume',label:'Metronome volume',min:0,max:100,value:65,unit:'%'}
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
function switchSection(name){
  currentSection=name;
  for(const button of $('settingNav').children)button.setAttribute('aria-pressed',button.textContent===name);
  for(const section of $('controls').children)section.hidden=section.dataset.section!==name;
  $('soundTools').hidden=name!=='Sound';$('inputTools').hidden=name!=='Input';
  $('deviceNotice').hidden=name!=='Input';document.querySelector('.settingsScroll').scrollTop=0;
}
function previewStyles(){
  for(const tile of document.querySelectorAll('.styleTile')){
    const canvas=tile.querySelector('canvas'),ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawNote(ctx,tile.dataset.style,30,22,12,29,prefs.bass,prefs.glow*.6);
    drawNote(ctx,tile.dataset.style,49,8,15,36,prefs.treble,prefs.glow*.6);
    drawNote(ctx,tile.dataset.style,70,17,10,17,prefs.treble,prefs.glow*.6);
    tile.setAttribute('aria-pressed',tile.dataset.style===prefs.style);
  }
}
function styleGallery(section){
  const gallery=document.createElement('div');gallery.className='styleGallery';
  gallery.setAttribute('role','group');gallery.setAttribute('aria-label','Note style');
  for(const [id,name] of Object.entries(noteStyles)){
    const tile=document.createElement('button');tile.type='button';tile.className='styleTile';tile.dataset.style=id;
    const canvas=document.createElement('canvas');canvas.width=110;canvas.height=56;canvas.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.textContent=name;tile.append(canvas,label);
    tile.onclick=()=>{prefs.style=id;previewStyles();savePreferences();paint();};
    gallery.append(tile);
  }
  section.append(gallery);
}
function buildSettings(){
  const panel=document.getElementById('controls');
  panel.replaceChildren();$('settingNav').replaceChildren();
  for(const name of settingSections){
    const button=document.createElement('button');button.textContent=name;
    button.onclick=()=>switchSection(name);$('settingNav').append(button);
  }
  let section;
  for(const item of options){
    if(item.group){
      section=document.createElement('fieldset');
      section.dataset.section=item.group;
      const legend=document.createElement('legend'); legend.textContent=item.group==='Notes'?'Note style':item.group;
      section.append(legend);panel.append(section);
    }
    if(item.key==='style'){styleGallery(section);continue;}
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
      if(['bass','treble','glow'].includes(item.key))previewStyles();
      if(['keyHeight','viewRange'].includes(item.key))layout();
      if(item.key==='overlay')revealTitle();
      if(item.key==='typingHints')showTarget();
      if(item.key==='volume' && master)master.gain.setTargetAtTime(prefs.volume/80,audio.currentTime,.02);
      if(item.key==='backingVolume' && backingGain)backingGain.gain.setTargetAtTime(prefs.backingVolume/85,audio.currentTime,.02);
      if(item.key==='counter')$('count').hidden=!prefs.counter;
    };
    control.onchange=savePreferences;
    section.append(row);
  }
  previewStyles();switchSection(currentSection);
}

'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const {Midi}=require('../vendor/midi.js');
let browser;
before(async()=>{
  const executablePath=process.env.NOCTURNE_TEST_BROWSER || [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium','/usr/bin/google-chrome'
  ].find(p=>fs.existsSync(p));
  browser=await chromium.launch({headless:true,executablePath,args:['--mute-audio']});
});
after(async()=>{await browser?.close();});
async function studio(t){
  const context=await browser.newContext();
  t.after(()=>context.close());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(pathToFileURL(path.join(process.env.NOCTURNE_TEST_ROOT || path.resolve(__dirname,'..'),'index.html')).href);
  await page.waitForFunction(()=>document.querySelector('#songName').textContent==='Afterglow');
  return page;
}
async function journal(page){await page.click('#openJournal');}
test('lessons, named loops and performance history survive a reload',async t=>{
  const page=await studio(t);
  async function lesson(){
    await page.click('#library');await page.click('#lessonsTab');
    await page.selectOption('#lessonKey','2');await page.selectOption('#lessonHands','left');
    await page.click('[data-drill=minor]');
  }
  await lesson();
  assert.deepEqual(await page.evaluate(()=>[notes[0].p,songKey,modeName]),[50,'lesson-minor-2-left','learn']);
  await page.evaluate(()=>{seek(.64);document.querySelector('#markA').click();seek(2.56);document.querySelector('#markB').click();});
  await journal(page);await page.fill('#passageName','Opening phrase');await page.click('#savePassage');
  assert.equal(await page.locator('#passageList strong').textContent(),'Opening phrase');
  await page.click('#journal .close');await page.click('#play');
  await page.waitForFunction(()=>pending?.has(50));
  await page.evaluate(()=>{press('practice',50);release('practice');});
  await journal(page);assert.match(await page.locator('#takeList').textContent(),/1 correct/);
  await page.reload();await lesson();await journal(page);
  assert.match(await page.locator('#takeList').textContent(),/Learn/);
  await page.getByRole('button',{name:'Go to Opening phrase'}).click();
  assert.deepEqual(await page.evaluate(()=>[pos,loopA,loopB,loopOn]),[.64,.64,2.56,true]);
});
test('count-in gates song time and scoring, cancels cleanly, and ordinary resume is immediate',async t=>{
  const page=await studio(t);
  await page.click('#rhythm');await page.click('#settingsBtn');await page.getByRole('button',{name:'Practice',exact:true}).click();await page.selectOption('#pref-leadIn','one');await page.click('#preferences .close');
  await page.click('#play');await page.waitForSelector('#countInCue');
  await page.keyboard.press('a');assert.deepEqual(await page.evaluate(()=>[pos,sessionStats.extra]),[0,0]);
  await page.click('#play');assert(await page.locator('#countInCue').isHidden());
  await page.click('#play');await page.waitForFunction(()=>pos>.04);assert(await page.locator('#countInCue').isHidden());
});
test('MIDI import keeps key release separate from pedal sustain and ignores drums',async t=>{
  const page=await studio(t),m=new Midi();const piano=m.addTrack();piano.addNote({midi:60,time:.2,duration:.25});
  piano.addCC({number:64,time:0,value:1});piano.addCC({number:64,time:1.5,value:0});
  const drums=m.addTrack();drums.channel=9;drums.addNote({midi:44,time:0,duration:.1});
  await page.click('#library');await page.locator('#file').setInputFiles({name:'Pedal.mid',mimeType:'audio/midi',buffer:Buffer.from(m.toArray())});
  await page.waitForFunction(()=>document.querySelector('#songName').textContent==='Pedal');
  const n=await page.evaluate(()=>({count:notes.length,...notes[0]}));
  assert.equal(n.count,1);assert(Math.abs(n.keyDuration-.25)<.002);assert(Math.abs(n.d-1.3)<.002);
});
test('controls fit the minimum desktop width and recorded practice never requires a hardware device',async t=>{
  const page=await studio(t);await page.setViewportSize({width:540,height:440});await page.click('#rhythm');
  await page.selectOption('#part','right');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await journal(page);assert(await page.locator('#savePassage').isVisible());await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>typeof midiAccess),'undefined');
});
test('unreadable SMF headers report import errors and a rejected import preserves the song',async t=>{
  const page=await studio(t);
  await page.click('#library');
  await page.locator('#file').setInputFiles({name:'bad.mid',mimeType:'audio/midi',buffer:Buffer.from('not midi data')});
  await page.waitForFunction(()=>document.querySelector('#libStatus').textContent.includes('header'));
  assert.equal(await page.textContent('#songName'),'Afterglow');
});
test('audio scheduling cancels paused notes, resumes sustained sound, and stops repainting at idle',async t=>{
  const p=await studio(t);
  await p.evaluate(()=>install('Held notes',[{time:0,p:60,v:.8,d:6},{time:.45,p:64,v:.7,d:.25}],'EXERCISE','drill-arp'));
  await p.click('#play');await p.waitForFunction(()=>pos>.2);await p.click('#play');
  assert.equal(await p.evaluate(()=>backing.size),0);await p.waitForFunction(()=>frameId===0);
  await p.evaluate(()=>seek(3));await p.click('#play');
  const peak=await p.evaluate(async()=>{
    const analyser=audio.createAnalyser();output.connect(analyser);
    await new Promise(resolve=>setTimeout(resolve,150));const samples=new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(samples);output.disconnect(analyser);
    return Math.max(...samples.map(Math.abs));
  });
  assert(peak>.0001);await p.click('#play');assert.equal(await p.evaluate(()=>backing.size),0);
});
test('correcting timing mistakes starts a slower drill and restores the original transport',async t=>{
  const page=await studio(t);
  await page.evaluate(()=>install('Coach',[{time:.2,p:60,v:.7,d:.4}],'EXERCISE','drill-arp'));
  await page.click('#rhythm');await page.click('#play');
  await page.waitForFunction(()=>!playing && sessionStats.miss===1);
  await page.click('#retryPhrase');assert.equal(await page.evaluate(()=>speed),.75);
  await page.click('#endCoach');assert.deepEqual(await page.evaluate(()=>[speed,loopOn,playing]),[1,false,false]);
});
test('folder, favorites and recents remain usable after a refresh with search active',async t=>{
  const page=await studio(t);
  await page.addInitScript(()=>{
    let entries=[{id:'test/song.mid',name:'Song.mid'}],stars=[];
    window.testFiles=entries;
    window.pianoLibrary={
      onLaunchFile(){},launchFile:async()=>null,file:async()=>null,folder:async()=>null,
      restore:async()=>({root:'test',files:entries}),collection:async()=>({stars,recent:[]}),
      edit:async(action,id)=>{stars=action==='star'?entries.filter(f=>f.id===id):[];return {stars,recent:[]};}
    };
  });
  await page.reload();await page.click('#library');
  await page.getByRole('button',{name:'Favorite Song.mid',exact:true}).click();
  await page.selectOption('#shelf','stars');assert.equal(await page.locator('.fileRow').count(),1);
  await page.getByRole('button',{name:'Unfavorite Song.mid',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.fileRow').length===0);
  await page.selectOption('#shelf','folder');await page.fill('#filter','New');
  await page.click('#drawer .close');await page.evaluate(()=>window.testFiles.push({id:'test/New.mid',name:'New.mid'}));
  await page.click('#library');await page.waitForSelector('.fileRow');assert.equal(await page.inputValue('#filter'),'New');assert.match(await page.locator('.fileRow').textContent(),/New.mid/);
});
test('typing sustain and octave hints release cleanly without MIDI access',async t=>{
  const page=await studio(t);await page.keyboard.down('Shift');await page.keyboard.press('a');
  assert.equal(await page.evaluate(()=>sustained.get('computer')?.length),1);
  await page.keyboard.up('Shift');assert.equal(await page.evaluate(()=>sustained.size),0);
  await page.evaluate(()=>install('Low register',[{p:36,time:0,d:.6,v:.8}],'EXERCISE','drill-arp'));
  await page.click('#learn');await page.click('#play');await page.waitForFunction(()=>pending!==null);
  await page.keyboard.press('Backslash');assert.equal(await page.evaluate(()=>octave),2);
  await page.keyboard.press('a');assert.equal(await page.evaluate(()=>sessionStats.hit),1);
});

test('scheduled metronome cancels when paused; the next attack is not duplicated after seeking',async t=>{
  const p=await studio(t);
  await p.evaluate(()=>install('Pulse',[{p:60,time:0,d:2,v:.7},{p:64,time:.9,d:.3,v:.7}],'EXERCISE','drill-arp'));
  await p.click('#settingsBtn');await p.getByRole('button',{name:'Sound',exact:true}).click();await p.click('#clickBeat');await p.click('#preferences .close');await p.click('#play');
  await p.waitForFunction(()=>pos>.1);
  await p.evaluate(()=>seek(.82));await p.waitForFunction(()=>audioCursor===2);
  assert.equal(await p.evaluate(()=>backing.size),2);
  await p.click('#play');assert.deepEqual(await p.evaluate(()=>[backing.size,plannedClicks.size]),[0,0]);
});
test('three clean coach passes raise tempo and three at target restore the previous session',async t=>{
  const page=await studio(t);
  await page.evaluate(()=>install('Adaptive loop',[{p:60,time:.25,v:.7,d:.45}],'EXERCISE','drill-chords'));
  await page.click('#rhythm');await page.click('#play');await page.waitForFunction(()=>!playing);
  await page.click('#retryPhrase');
  const result=await page.evaluate(()=>{
    const speeds=[];
    for(let pass=0;pass<6;pass++){
      // Advance the score and its audio anchor together without depending on test-host scheduling.
      advance(.25/speed);anchorScore=pos;anchorTime=audio.currentTime;press('script-key',60);
      advance(.45/speed);anchorScore=pos;anchorTime=audio.currentTime;release('script-key');
      advance((duration-pos+.01)/speed);speeds.push(speed);
    }
    return {speeds,coach,playing,loopOn,pos,duration};
  });
  assert.deepEqual(result.speeds,[.75,.75,1,1,1,1]);
  assert.equal(result.coach,null);assert.equal(result.playing,false);assert.equal(result.loopOn,false);
  assert.equal(result.pos,result.duration);
});
test('style gallery previews all eight renderers, applies them to the roll and persists the selection',async t=>{
  const page=await studio(t);
  await page.click('#settingsBtn');
  const tiles=page.locator('.styleTile');
  assert.equal(await tiles.count(),8);
  const previews=await tiles.locator('canvas').evaluateAll(canvases=>canvases.map(c=>c.toDataURL()));
  assert.equal(new Set(previews).size,8);
  const images=new Set();
  for(let index=0;index<8;index++){
    await tiles.nth(index).click();
    await page.waitForFunction(()=>frameId===0);
    images.add(await page.locator('#roll').evaluate(c=>c.toDataURL()));
  }
  assert.equal(images.size,8);
  await page.reload();await page.click('#settingsBtn');
  assert.equal(await page.locator('.styleTile[aria-pressed=true]').textContent(),'Wireframe');
  await page.click('#restore');assert.equal(await page.locator('.styleTile[aria-pressed=true]').textContent(),'Flat glow');
});
test('input setup and sound preferences are reachable from Settings at minimum window size',async t=>{
  const page=await studio(t);await page.setViewportSize({width:540,height:440});
  assert(await page.locator('#midi').isHidden());await page.click('#settingsBtn');
  await page.getByRole('button',{name:'Input',exact:true}).click();
  assert(await page.locator('#midi').isVisible());await page.click('#keys');assert(await page.locator('#help').isVisible());
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Sound',exact:true}).click();
  await page.check('#clickBeat');await page.click('#preferences .close');
  assert.equal(await page.evaluate(()=>clickOn),true);
});

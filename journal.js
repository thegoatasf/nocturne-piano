'use strict';

const maxPassages = 80;
const maxTakes = 40;
let passages = [];
let takes = [];
let currentTake = null;

function readJournal(saved) {
  passages = Array.isArray(saved.passages) ? saved.passages.filter(p =>
    p && typeof p.id === 'string' && typeof p.name === 'string' &&
    Number.isFinite(p.a) && p.a >= 0 && p.a <= duration &&
    (p.b === null || (Number.isFinite(p.b) && p.b > p.a && p.b <= duration + .001))
  ).slice(0, maxPassages) : [];
  takes = Array.isArray(saved.takes) ? saved.takes.filter(t =>
    t && Number.isFinite(t.date) && ['rhythm', 'learn'].includes(t.mode) &&
    [t.hit,t.miss,t.extra,t.timed,t.absMs,t.held,t.releaseCount].every(n => Number.isFinite(n) && n >= 0)
  ).slice(0, maxTakes) : [];
  currentTake = null;
}

function snapshotJournal() {
  const history = currentTake ? [currentTake, ...takes].slice(0, maxTakes) : takes;
  return { passages, takes: history };
}

function finishTake() {
  if (!currentTake) return;
  takes.unshift(currentTake);
  takes.length = Math.min(takes.length, maxTakes);
  currentTake = null;
}

function logPractice(kind, value = 0) {
  if (modeName === 'listen') return;
  if (!currentTake) {
    currentTake = {
      date: Date.now(), mode: modeName, part: $('part').selectedOptions[0]?.text || 'Both hands',
      speed, from: pos, to: pos, loop: loopOn, hit: 0, miss: 0, extra: 0,
      timed: 0, absMs: 0, held: 0, releaseCount: 0
    };
  }
  const take = currentTake;
  take.to = pos;
  if (kind === 'release') {
    take.releaseCount++;
    if (value) take.held++;
  } else {
    take[kind]++;
    if (kind === 'hit' && modeName === 'rhythm') {
      take.timed++;
      take.absMs += Math.abs(value);
    }
  }
}

function songPosition(seconds) {
  return clock(seconds) + '.' + Math.floor((seconds % 1) * 10);
}

function addPassage() {
  if (passages.length >= maxPassages) {
    $('journalStatus').textContent = 'Remove a saved passage before adding another.';
    return;
  }
  const a = loopOn ? loopA : pos;
  const name = $('passageName').value.trim() || (loopOn ? 'Loop at ' : 'Bookmark at ') + songPosition(a);
  passages.push({ id: crypto.randomUUID(), name, a, b: loopOn ? loopB : null, part, split: splitPitch, speed });
  $('passageName').value = '';
  saveSong();
  showJournal();
  $('journalStatus').textContent = 'Saved '+name+'.';
}

function openPassage(passage) {
  finishCoach();
  finishTake();
  part = [...$('part').options].some(option => option.value === passage.part) ? passage.part : 'all';
  splitPitch = Number.isInteger(passage.split) ? passage.split : 60;
  speed = speedSteps.includes(passage.speed) ? passage.speed : 1;
  loopOn = passage.b !== null;
  loopA = loopOn ? passage.a : 0;
  loopB = loopOn ? passage.b : duration;
  buildRhythmTargets();
  resetScore();
  seek(passage.a);
  updatePracticeUI();
  saveSong();
  $('journal').close();
}

function journalRow(title, detail) {
  const row = document.createElement('li');
  const text = document.createElement('div');
  const heading = document.createElement('strong');
  const meta = document.createElement('small');
  heading.textContent = title;
  meta.textContent = detail;
  text.append(heading,meta);
  row.append(text);
  return row;
}

function showJournal() {
  $('journalSong').textContent = $('title').textContent;
  $('savePassage').textContent = loopOn ? 'Save loop' : 'Save position';
  $('capturePosition').textContent = loopOn ? songPosition(loopA)+' to '+songPosition(loopB) : songPosition(pos);
  $('journalStatus').textContent = '';
  const bookmarks = $('passageList');
  bookmarks.replaceChildren();
  for (const p of [...passages].sort((x,y) => x.a-y.a)) {
    const row = journalRow(p.name, songPosition(p.a) + (p.b === null ? '' : ' – '+songPosition(p.b)));
    const open = document.createElement('button');
    open.textContent = 'Go';
    open.setAttribute('aria-label','Go to '+p.name);
    open.onclick = () => openPassage(p);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label','Remove '+p.name);
    remove.onclick = () => {
      passages = passages.filter(item => item.id !== p.id);
      saveSong();showJournal();
    };
    row.append(open,remove);
    bookmarks.append(row);
  }
  $('emptyPassages').hidden = passages.length > 0;
  const list = $('takeList');
  list.replaceChildren();
  for (const t of snapshotJournal().takes) {
    const total = t.hit+t.miss+t.extra;
    const percent = total ? Math.round(t.hit*100/total) : 0;
    const details = [new Date(t.date).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),t.part,Math.round(t.speed*100)+'% speed',t.hit+' correct',t.miss+' missed',t.extra+' off target'];
    if (t.timed) details.push(Math.round(t.absMs/t.timed)+' ms average timing error');
    if (t.releaseCount) details.push(t.held+'/'+t.releaseCount+' holds on time');
    list.append(journalRow((t.mode === 'rhythm' ? 'Rhythm' : 'Learn')+' • '+percent+'% note accuracy',details.join(' · ')));
  }
  $('emptyTakes').hidden = list.children.length > 0;
}

function bindJournal() {
  $('openJournal').onclick = () => {
    if (playing) toggle();
    showJournal();
    $('journal').showModal();
  };
  $('passageForm').onsubmit = event => {event.preventDefault();addPassage();};
}

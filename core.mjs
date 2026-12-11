// A leading, explicitly labelled thesis paragraph is a hint, not spoken text.
// Preserve subsequent prose and existing custom hints.
export function separateHint(text, hint='') {
  const raw=String(text??'').replace(/\r\n?/g,'\n');
  const match=raw.match(/^[\t \n]*(?:Теза|Thesis|Key point)[\t ]*:[\t ]*([^\n]*)(?:\n|$)/iu);
  if(!match) return {text:String(text??''),hint:String(hint??'')};
  const extracted=match[1].trim().replace(/[ \t]*\n[ \t]*/g,' ');
  if(!extracted) return {text:String(text??''),hint:String(hint??'')};
  const existing=String(hint??'').trim();
  const merged=existing===extracted||existing.split('\n').includes(extracted)?existing:[existing,extracted].filter(Boolean).join('\n');
  return {text:raw.slice(match[0].length).trimStart(),hint:merged};
}
export function migrateHints(project) {
  let changed=false;
  for(const b of project.blocks){
    const next=separateHint(b.text,b.hint);
    if(next.text===b.text)continue;
    Object.assign(b,next);
    // Previous word scores used a different reference. Retain status and masking level.
    b.score=null;b.attempts=0;b.history=[];
    changed=true;
  }
  return changed;
}
export function splitSpeech(raw) {
  const text = String(raw).replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const re = /^[\t ]*(?:Слайд|Slide)[\t ]+(\d+)[\t ]*[.:—–-]?[\t ]*(.*)$/gim;
  const hits = [...text.matchAll(re)];
  if (hits.length) {
    const result = hits.map((m,i)=>{const textBlock=text.slice(m.index+m[0].length,hits[i+1]?.index??text.length).trim();return withDuration({title:m[0].trim(),...separateHint(textBlock)});});
    const intro=text.slice(0,hits[0].index).trim();
    if(intro) result.unshift({title:'Вступ',...separateHint(intro)});
    return result;
  }
  const blocks=[];let pending='';
  for(const s of text.split(/\n\s*\n/).filter(s=>s.trim())){
    const part=separateHint(s.trim(),pending);
    if(!part.text&&part.hint){pending=part.hint;continue;}
    blocks.push({title:`Слайд ${blocks.length+1}`,...part});pending='';
  }
  if(pending)blocks.push({title:`Слайд ${blocks.length+1}`,text:'',hint:pending});
  return blocks;
}
export function hasSpeech(blocks) {
  return Array.isArray(blocks)&&blocks.some(b=>words(separateHint(b.text,b.hint).text).length>0);
}
export function requireSpeech(blocks) {
  if(!hasSpeech(blocks))throw Error('Додай текст доповіді: завантаж документ або введи текст вручну. Самої презентації, заголовків чи тез недостатньо.');
  return blocks;
}
export function maskIndices(text, percent, seed=0) {
  const words=String(text).match(/\S+/g)||[];
  const indices=words.map((_,i)=>i);
  let state=(seed+123456789)>>>0;
  for(let i=indices.length-1;i>0;i--){state=(Math.imul(state,1664525)+1013904223)>>>0;const j=state%(i+1);[indices[i],indices[j]]=[indices[j],indices[i]];}
  return new Set(indices.slice(0,Math.round(words.length*Math.max(0,Math.min(100,percent))/100)));
}
export function words(s){return String(s).normalize('NFC').toLocaleLowerCase().replace(/[’ʼ`]/g,"'").match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu)||[];}
export function compareText(reference, answer){
 const a=words(reference), b=words(answer);
 if((a.length+1)*(b.length+1)>2000000) throw Error('Текст завеликий для перевірки. Вибери коротший слайд.');
 const d=Array.from({length:a.length+1},()=>new Uint32Array(b.length+1));
 for(let i=0;i<=a.length;i++)d[i][0]=i;for(let j=0;j<=b.length;j++)d[0][j]=j;
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]!==b[j-1]));
 let i=a.length,j=b.length,changes=[];
 while(i||j){if(i&&j&&a[i-1]===b[j-1]&&d[i][j]===d[i-1][j-1]){i--;j--;continue;}if(i&&j&&d[i][j]===d[i-1][j-1]+1){changes.push(`Заміна: ${a[--i]} → ${b[--j]}`);}else if(i&&d[i][j]===d[i-1][j]+1){changes.push(`Пропущено: ${a[--i]}`);}else{changes.push(`Додано: ${b[--j]}`);}}
 return {score:a.length||b.length?Math.max(0,Math.round(100*(1-d[a.length][b.length]/Math.max(a.length,b.length)))):100,changes:changes.reverse()};
}
export function newProject(name, blocks){return {id:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,name,blocks:blocks.map(b=>({...withDuration({title:String(b.title),seconds:b.seconds}),...separateHint(b.text,b.hint),status:'new',level:0,score:null,attempts:0})),rehearsals:0,presentation:null,created:new Date().toISOString()};}
export function validateProject(p){if(!p||typeof p.name!=='string'||!Array.isArray(p.blocks)||!p.blocks.length||p.blocks.length>500||p.blocks.some(b=>typeof b.title!=='string'||typeof b.text!=='string'||b.text.length>100000))throw Error('Некоректний файл проєкту.');return p;}

// Match unchanged blocks once, including when they are reordered.
export function replaceSpeechBlocks(previous,next,deckCount=0){
 requireSpeech(next);
 const used=new Set();
 return next.map((raw,i)=>{
  const b={...withDuration({title:String(raw.title),seconds:raw.seconds}),...separateHint(raw.text,raw.hint)};
  const j=previous.findIndex((old,k)=>!used.has(k)&&old.title===b.title&&old.text===b.text);
  if(j>=0){used.add(j);const kept={...previous[j],...b,page:previous[j].page??(i<deckCount?i+1:0)};if(!b.seconds)delete kept.seconds;return kept;}
  return {...b,status:'new',level:0,score:null,attempts:0,history:[],page:i<deckCount?i+1:0};
 });
}

// Three-way merge of cloud workspaces at project level.
// base = last state known to be on the server, local = this tab, remote = fresh server state.
// Projects changed or created locally win; projects deleted locally are removed;
// everything else (incl. changes and deletions from other tabs/devices) comes from remote.
export function mergeWorkspace(base=[],local=[],remote=[]){
  const key=p=>JSON.stringify(p),baseMap=new Map(base.map(p=>[p.id,key(p)])),localMap=new Map(local.map(p=>[p.id,p]));
  const changed=new Set(local.filter(p=>baseMap.get(p.id)!==key(p)).map(p=>p.id));
  const deleted=new Set(base.filter(p=>!localMap.has(p.id)).map(p=>p.id));
  const remoteBase=new Map(remote.map(p=>[p.id,p]));
  const conflicts=[...changed].filter(id=>baseMap.has(id)&&remoteBase.has(id)&&key(remoteBase.get(id))!==baseMap.get(id));
  const data=remote.filter(p=>!deleted.has(p.id)).map(p=>changed.has(p.id)?localMap.get(p.id):p);
  for(const p of local)if(changed.has(p.id)&&!remoteBase.has(p.id))data.push(p);
  return {data,changed,conflicts};
}
// order: the slide order in use (the shuffled one in random mode); among equally urgent slides the next one in it wins.
export function nextForReview(blocks,current=-1,order=null){
  const rank={review:0,new:1,known:2},n=blocks.length;
  const pos=Array.isArray(order)&&order.length===n?i=>order.indexOf(i):i=>i,here=current<0?-1:pos(current);
  const pool=blocks.map((b,i)=>({b,i})).filter(x=>x.i!==current||n===1);
  // Slides whose spaced review is due come first, then slides marked for review, then new ones.
  const now=Date.now(),due=b=>isDue(b,now)?0:1;
  pool.sort((x,y)=>due(x.b)-due(y.b)||(rank[x.b.status]??1)-(rank[y.b.status]??1)||((pos(x.i)-here+n)%n)-((pos(y.i)-here+n)%n));
  return pool.length?pool[0].i:-1;
}

// ---- Full rehearsals ----
// Slide titles may carry a planned duration, e.g. "Слайд 3. Методи · 25 с" or "Вступ (1 хв 30 с)".
// The leading "Слайд N" / "Slide N" label is ignored so its number is never read as a duration.
export function slideSeconds(title){
  const t=String(title??'').replace(/^[\t ]*(?:Слайд|Slide)[\t ]+\d+/iu,'');
  const unit=(re)=>{const m=t.match(re);return m?Number(m[1].replace(',','.')):0;};
  const min=unit(/(\d+(?:[.,]\d+)?)[\t  ]*(?:хв(?:илин[аиу]?)?|min(?:utes?)?)\.?(?![\p{L}])/iu);
  const sec=unit(/(\d+)[\t  ]*(?:с(?:ек(?:унд[аиу]?)?)?|s(?:ec(?:onds?)?)?)\.?(?![\p{L}])/iu);
  return Math.round(min*60+sec);
}
// Planned length of the whole speech: a manual project target wins, otherwise the sum of slide durations.
export function targetSeconds(project){
  const manual=Number(project?.targetSeconds);
  if(Number.isFinite(manual)&&manual>0)return Math.round(manual);
  return (project?.blocks||[]).reduce((sum,b)=>sum+blockSeconds(b),0);
}
// A run shorter than this is treated as an accidental click, not a rehearsal.
export function rehearsalMinimum(target=0){return Math.max(30,Math.round((target||0)*0.25));}
export function formatClock(total){
  const s=Math.max(0,Math.floor(Number(total)||0)),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60,pad=n=>String(n).padStart(2,'0');
  return h?`${h}:${pad(m)}:${pad(r)}`:`${pad(m)}:${pad(r)}`;
}
export function formatTotal(total){
  const s=Math.max(0,Math.floor(Number(total)||0));
  if(s<60)return `${s} с`;
  if(s<3600){const m=Math.floor(s/60),r=s%60;return r&&m<10?`${m} хв ${r} с`:`${m} хв`;}
  return `${Math.floor(s/3600)} год ${Math.floor(s%3600/60)} хв`;
}
// How a run compares with the plan: within target, or over by N seconds.
export function rehearsalVerdict(seconds,target){
  if(!(target>0))return {state:'none',diff:0,text:''};
  const diff=Math.round(seconds-target);
  return diff>0?{state:'over',diff,text:`довше на ${formatClock(diff)}`}:{state:'ok',diff,text:diff<0?`запас ${formatClock(-diff)}`:'точно в регламент'};
}
// Record a finished run. Returns the entry (for undo) or null when the run is too short to count.
export function addRehearsal(project,seconds,source='timer',at=new Date().toISOString()){
  const sec=Math.max(0,Math.floor(Number(seconds)||0));
  if(sec<rehearsalMinimum(targetSeconds(project)))return null;
  const entry={at,seconds:sec,source};
  (project.rehearsalHistory??=[]).push(entry);
  project.rehearsalHistory=project.rehearsalHistory.slice(-100);
  project.rehearsals=(project.rehearsals||0)+1;
  return entry;
}
export function removeRehearsal(project,at){
  const list=project.rehearsalHistory||[],i=list.findIndex(x=>x.at===at);
  if(i<0)return false;
  list.splice(i,1);
  project.rehearsals=Math.max(0,(project.rehearsals||0)-1);
  return true;
}

// ---- Planned time per slide ----
// The plan lives in its own field (block.seconds). Older projects kept it in the heading
// ("Слайд 3. Методи · 25 с"); withDuration moves it out so the heading stays a plain name.
const UNIT_MIN=String.raw`(?:хв(?:илин[аиу]?)?|min(?:utes?)?)\.?`,UNIT_SEC=String.raw`(?:с(?:ек(?:унд[аиу]?)?)?|s(?:ec(?:onds?)?)?)\.?`;
const DUR=String.raw`(?:\d+(?:[.,]\d+)?[\t  ]*${UNIT_MIN}(?:[\t  ]*\d+[\t  ]*${UNIT_SEC})?|\d+[\t  ]*${UNIT_SEC})`;
const DUR_TAIL=new RegExp(String.raw`[\t  ]*(?:[·•|,;:—–-][\t  ]*)?(?:\([\t  ]*${DUR}[\t  ]*\)|${DUR})(?![\p{L}])[\t  ]*$`,'iu');
export function stripDuration(title){
  const t=String(title??'');
  if(!slideSeconds(t))return t;
  const label=t.match(/^[\t ]*(?:Слайд|Slide)[\t ]+\d+/iu)?.[0]||'';
  const rest=t.slice(label.length).replace(DUR_TAIL,'').replace(/[\t  ]*[·•|,;:—–-][\t  ]*$/u,'');
  return (label+rest).trim()||t.trim();
}
export function withDuration(b){
  const own=Math.round(Number(b.seconds)||0),fromTitle=slideSeconds(b.title),out={...b,title:fromTitle?stripDuration(b.title):String(b.title)};
  const seconds=own>0?own:fromTitle;
  if(seconds>0)out.seconds=Math.min(3600,seconds);else delete out.seconds;
  return out;
}
export function blockSeconds(b){const own=Number(b?.seconds);return own>0?Math.round(own):slideSeconds(b?.title);}
// Moves durations out of headings in an existing project. Returns true when something changed.
export function migrateDurations(project){
  let changed=false;
  for(const b of project.blocks||[]){if(!slideSeconds(b.title))continue;const next=withDuration(b);if(next.title!==b.title||next.seconds!==b.seconds){Object.assign(b,next);changed=true;}}
  return changed;
}
// Heading as it goes back into the plain-text speech, so the plan survives "edit all".
export function titleWithDuration(b){const s=blockSeconds(b);return s&&!slideSeconds(b.title)?`${b.title} · ${formatPlan(s)}`:b.title;}
export function formatPlan(sec){const s=Math.max(0,Math.round(Number(sec)||0)),m=Math.floor(s/60),r=s%60;return m?(r?`${m} хв ${r} с`:`${m} хв`):`${r} с`;}

// ---- Spaced review ----
// "Повторити" brings a slide back at once. Each confident "Вивчено" pushes the next review further:
// 20 min, 8 h (before sleep), 1 day, 3 days, 1 week, 2 weeks.
export const REVIEW_STEPS=[20*60,8*3600,86400,3*86400,7*86400,14*86400];
export function reviewDueAt(b){
  const at=Date.parse(b?.lastReview||'');
  if(!Number.isFinite(at))return null;
  if(b.status==='review')return at;
  if(b.status!=='known')return null;
  const step=REVIEW_STEPS[Math.min(REVIEW_STEPS.length,Math.max(1,b.streak||1))-1];
  return at+step*1000;
}
export function isDue(b,now=Date.now()){const at=reviewDueAt(b);return at!=null&&at<=now;}
export function dueBlocks(blocks,now=Date.now()){return (blocks||[]).map((b,i)=>isDue(b,now)?i:-1).filter(i=>i>=0);}
// Next time any slide of the project becomes due (null when nothing is scheduled).
export function nextDueAt(blocks){const t=(blocks||[]).map(reviewDueAt).filter(x=>x!=null);return t.length?Math.min(...t):null;}
// Applies a status mark. A repeated "Вивчено" before the slide is due does not advance the schedule.
export function markStatus(b,status,now=Date.now()){
  const due=isDue(b,now),again=status==='known'&&b.status==='known';
  // "Вивчено" again before the slide is due keeps the schedule as it is.
  if(again&&!due&&b.lastReview)return b;
  b.streak=status!=='known'?0:again?Math.max(1,b.streak||1)+1:1;
  b.status=status;b.lastReview=new Date(now).toISOString();
  return b;
}
export function formatWhen(ms,now=Date.now()){
  const d=Math.round((ms-now)/60000);
  if(d<=0)return 'зараз';
  if(d<60)return `через ${d} хв`;
  if(d<36*60)return `через ${Math.round(d/60)} год`;
  return `через ${Math.round(d/1440)} дн.`;
}

// ---- First-letter mode ----
// Each word shows only its first letter (and trailing punctuation); digits and symbols stay as they are.
export function firstLetters(token){
  const m=String(token).match(/^([^\p{L}]*)(\p{L})([\p{L}\p{M}'’ʼ-]*)(.*)$/u);
  if(!m)return null;
  return {lead:m[1],first:m[2],rest:m[3],tail:m[4]};
}

// ---- Per-slide split of a full rehearsal ----
// marks: seconds on the rehearsal clock when each next slide began; total: full run length.
export function splitDurations(marks,total){
  const points=[0,...(marks||[]).filter(x=>Number.isFinite(x)&&x>=0&&x<=total),total];
  const out=[];for(let i=1;i<points.length;i++)out.push(Math.max(0,Math.round(points[i]-points[i-1])));
  return out;
}

// ---- Practising slides in random order ----
// The order is a list of slide indices. It is kept with the project so it survives a reload,
// and repaired when slides are added or removed: known slides keep their places, new ones go to random spots.
export function shuffledOrder(n,random=Math.random){
  const order=[...Array(n).keys()];
  for(let i=n-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  return order;
}
export function fixOrder(order,n,random=Math.random){
  const seen=new Set(),kept=(Array.isArray(order)?order:[]).filter(i=>Number.isInteger(i)&&i>=0&&i<n&&!seen.has(i)&&seen.add(i));
  for(const i of shuffledOrder(n,random))if(!seen.has(i)){kept.splice(Math.floor(random()*(kept.length+1)),0,i);seen.add(i);}
  return kept;
}
// Neighbour of a slide in the given order (step -1 or 1); null at either end.
export function stepInOrder(order,index,step){const pos=order.indexOf(index),next=order[pos+step];return pos<0||next===undefined?null:next;}

// ---- Delivery: tempo and pauses of a full rehearsal ----
// Tempo is estimated from the words in the slide text, so it assumes the talk was told close to the text.
// Comfortable pace for a talk: about 110–150 words a minute; below 100 or above 160 is worth a look.
export const TEMPO = {min: 110, max: 150, slow: 100, fast: 160};
export function tempoVerdict(wpm){return wpm==null?null:wpm<TEMPO.slow?'slow':wpm>TEMPO.fast?'fast':'ok';}
export function deliveryReport(blocks,entry){
  const n=(blocks||[]).length,count=i=>words(blocks[i]?.text||'').length;
  const split=Array.isArray(entry?.slides)&&entry.slides.length?entry.slides:[entry?.seconds||0];
  const pauses=Array.isArray(entry?.delivery?.pauses)?entry.delivery.pauses:null;
  let start=0;
  const segments=split.map((seconds,i)=>{
    const last=i===split.length-1,w=last?Array.from({length:Math.max(0,n-i)},(_,k)=>count(i+k)).reduce((a,b)=>a+b,0):count(i);
    const end=start+seconds,inside=pauses?pauses.filter(p=>p.at>=start&&(p.at<end||last)).length:null;
    const wpm=seconds>=5&&w?Math.round(w*60/seconds):null;start=end;
    return {index:i,seconds,words:w,wpm,tempo:tempoVerdict(wpm),pauses:inside};
  });
  const total=Array.from({length:n},(_,i)=>count(i)).reduce((a,b)=>a+b,0),seconds=entry?.seconds||0;
  const wpm=seconds>=5&&total?Math.round(total*60/seconds):null;
  return {wpm,tempo:tempoVerdict(wpm),segments,pauses,speech:entry?.delivery?.speech??null};
}

// Pace of telling a slide: words of its text per minute (null for runs too short to judge).
export function paceOf(wordCount,seconds){return seconds>=5&&wordCount>0?Math.round(wordCount*60/seconds):null;}
// "1 довга пауза", "2 довгі паузи", "5 довгих пауз"
export function longPauses(n){const m10=n%10,m100=n%100;return `${n} ${m10===1&&m100!==11?'довга пауза':m10>=2&&m10<=4&&(m100<12||m100>14)?'довгі паузи':'довгих пауз'}`;}

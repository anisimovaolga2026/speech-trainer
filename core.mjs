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
    const result = hits.map((m,i)=>{const textBlock=text.slice(m.index+m[0].length,hits[i+1]?.index??text.length).trim();return {title:m[0].trim(),...separateHint(textBlock)};});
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
export function newProject(name, blocks){return {id:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,name,blocks:blocks.map(b=>({title:String(b.title),...separateHint(b.text,b.hint),status:'new',level:0,score:null,attempts:0})),rehearsals:0,presentation:null,created:new Date().toISOString()};}
export function validateProject(p){if(!p||typeof p.name!=='string'||!Array.isArray(p.blocks)||!p.blocks.length||p.blocks.length>500||p.blocks.some(b=>typeof b.title!=='string'||typeof b.text!=='string'||b.text.length>100000))throw Error('Некоректний файл проєкту.');return p;}

// Match unchanged blocks once, including when they are reordered.
export function replaceSpeechBlocks(previous,next,deckCount=0){
 requireSpeech(next);
 const used=new Set();
 return next.map((raw,i)=>{
  const b={title:String(raw.title),...separateHint(raw.text,raw.hint)};
  const j=previous.findIndex((old,k)=>!used.has(k)&&old.title===b.title&&old.text===b.text);
  if(j>=0){used.add(j);return {...previous[j],...b,page:previous[j].page??(i<deckCount?i+1:0)};}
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
export function nextForReview(blocks,current=-1){
  const rank={review:0,new:1,known:2},n=blocks.length;
  const pool=blocks.map((b,i)=>({b,i})).filter(x=>x.i!==current||n===1);
  pool.sort((x,y)=>(rank[x.b.status]??1)-(rank[y.b.status]??1)||((x.i-current+n)%n)-((y.i-current+n)%n));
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
  return (project?.blocks||[]).reduce((sum,b)=>sum+slideSeconds(b.title),0);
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

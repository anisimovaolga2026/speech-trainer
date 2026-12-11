// Audio stays in a separate origin-local IndexedDB, never in cloud workspace JSON.
// Two ways to record: a whole-speech recording driven by the rehearsal timer (scope 'full', linked),
// and a single-slide recording from the slide card (scope 'block').
import {stripDuration,blockSeconds,words,paceOf,tempoVerdict,longPauses} from './core.mjs';
import {pausesInRecording} from './delivery.mjs';
import {locale} from './i18n.mjs';
export function createRecorder({owner,project,block,notify,onSaved,onChange}){
 const $=id=>document.getElementById(id);
 let session=null,starting=null,epoch=0,urls=new Map(),rows=[],view=0;
 const supported=()=>!!(globalThis.MediaRecorder&&navigator.mediaDevices?.getUserMedia);
 const key=()=>[owner()||'local',project()?.id];
 const db=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('speechtrainer-audio',1);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('recordings',{keyPath:'id'});s.createIndex('ownerProject',['owner','project']);s.createIndex('owner','owner');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 async function transaction(mode,run){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('recordings',mode),s=t.objectStore('recordings');let result;try{result=run(s);}catch(e){t.abort();d.close();reject(e);return;}t.oncomplete=()=>{d.close();resolve(result?.result);};t.onabort=t.onerror=()=>{d.close();reject(t.error||Error('Помилка локального сховища.'));};});}
 const stamp=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const seconds=s=>Math.max(0,Math.floor((s.elapsed+(s.since?performance.now()-s.since:0))/1000));
 function clearView(){view++;for(const url of urls.values())URL.revokeObjectURL(url);urls=new Map();rows=[];$('audioHistory').replaceChildren();$('slideAudio').replaceChildren();}
 const urlOf=r=>{if(!urls.has(r.id))urls.set(r.id,URL.createObjectURL(r.blob));return urls.get(r.id);};
 // Records made before scope was stored: everything that is not a full rehearsal was a slide recording.
 const isBlock=r=>r.scope?r.scope==='block':r.label!=='Повна репетиція';
 async function remove(r){if(!confirm('Видалити цей аудіозапис?'))return;try{await transaction('readwrite',s=>s.delete(r.id));await refresh();}catch(e){notify(e.message);}}
 function row(r,{compact=false,plan=0,wordCount=0}={}){const el=document.createElement('div');el.className='audio-row'+(compact?' compact':'');const meta=document.createElement('p');meta.className='muted';meta.textContent=new Date(r.at).toLocaleString(locale)+' · '+stamp(r.seconds)+(plan?` з ${stamp(plan)}${r.seconds>plan?' — довше за план':''}`:'');if(compact&&wordCount)delivery(r,wordCount,meta);const player=document.createElement('audio');player.controls=true;player.preload='metadata';const url=urlOf(r);player.src=url;const link=document.createElement('a');link.className='filebtn';link.textContent='Завантажити';link.href=url;link.download='speechtrainer-'+r.id+(r.blob.type.includes('mp4')?'.m4a':r.blob.type.includes('ogg')?'.ogg':'.webm');const del=document.createElement('button');del.textContent='Видалити';del.className='danger';del.onclick=()=>remove(r);const actions=document.createElement('div');actions.className='line wrap';actions.append(link,del);if(!compact){const title=document.createElement('strong');title.textContent=r.label;el.append(title);}el.append(meta,player,actions);return el;}
 // Pace and long pauses of a slide recording. Pauses are found in the audio itself, on this device, once per recording.
 const found=new Map();
 function delivery(r,wordCount,meta){
  const pace=paceOf(wordCount,r.seconds),tempo=tempoVerdict(pace),base=meta.textContent;
  const show=p=>{meta.textContent=[base,pace!=null?`${pace} сл/хв`+(tempo==='fast'?', швидко':tempo==='slow'?', повільно':''):null,p==null?null:p?longPauses(p):'без довгих пауз'].filter(Boolean).join(' · ');};
  show(found.get(r.id)??null);
  if(found.has(r.id))return;
  pausesInRecording(r.blob).then(x=>{found.set(r.id,x.pauses.length);if(meta.isConnected)show(x.pauses.length);}).catch(()=>{});
 }
 // Recordings of the slide that is open now, shown next to the slide itself.
 function renderSlide(){const box=$('slideAudio');box.replaceChildren();const b=block();if(!b||!project())return;const name=stripDuration(b.title||'Слайд доповіді'),plan=blockSeconds(b),wordCount=words(b.text||'').length,mine=rows.filter(r=>isBlock(r)&&stripDuration(r.label)===name);if(!mine.length)return;const head=document.createElement('p');head.className='field-label';head.textContent=mine.length===1?'Запис цього слайда':`Записи цього слайда (${mine.length})`;box.append(head);for(const r of mine.slice(0,3))box.append(row(r,{compact:true,plan,wordCount}));if(mine.length>3){const more=document.createElement('p');more.className='muted';more.textContent=`Ще ${mine.length-3} — у вкладці «Повна репетиція» → «Аудіозаписи».`;box.append(more);}}

 // Everything the page shows about recording is derived here.
 function controls(){
  const s=session,ok=supported(),busy=!!s||!!starting;
  const blockRec=s?.scope==='block'||starting==='block';
  const rec=$('rehearsalRecord');
  rec.disabled=!ok||busy||!project();
  const state=$('audioState');
  state.textContent=!ok?'Запис голосу не підтримується цим браузером.':starting==='full'?'Очікуємо дозвіл мікрофона…':s?.scope==='full'?(s.stopping?'Збереження запису…':s.rec.state==='paused'?`Запис на паузі · ${stamp(seconds(s))}`:`● Йде запис · ${stamp(seconds(s))}`):blockRec?'Зараз записується слайд — спершу зупини його запис.':'';
  const btn=$('slideRecord');
  btn.disabled=!ok||!project()||(busy&&!blockRec)||!!s?.stopping||starting==='block';
  const plan=blockSeconds(block());btn.textContent=s?.scope==='block'?`■ Зупинити запис · ${stamp(seconds(s))}${plan?' / '+stamp(plan):''}`:'🎙 Записати цей слайд';
  btn.classList.toggle('recording',s?.scope==='block');
  $('slideRecordState').textContent=!ok?'Запис не підтримується цим браузером.':starting==='block'?'Очікуємо дозвіл мікрофона…':s?.scope==='block'&&s.stopping?'Збереження запису…':s?.scope==='full'?'Йде запис повної репетиції.':'';
  onChange?.();
 }
 async function refresh(){clearView();controls();const [o,p]=key(),v=view;if(!p)return;try{const found=await transaction('readonly',s=>s.index('ownerProject').getAll([o,p]));if(v!==view)return;rows=found.sort((a,b)=>b.at.localeCompare(a.at));renderSlide();if(!rows.length){$('audioHistory').textContent='Записів поки немає.';return;}for(const r of rows)$('audioHistory').append(row(r));}catch(e){if(v===view)$('audioHistory').textContent='Не вдалося відкрити локальні записи: '+e.message;}}

 // Resolves true when recording actually started.
 async function start(scope,{linked=false}={}){
  if(session||starting||!project()||!supported())return false;
  const [o,p]=key(),token=++epoch,label=scope==='block'?(block()?.title||'Слайд доповіді'):'Повна репетиція';
  starting=scope;controls();let stream;
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(token!==epoch||key()[0]!==o||key()[1]!==p){stream.getTracks().forEach(t=>t.stop());return false;}
   const rec=new MediaRecorder(stream);let resolveDone;const done=new Promise(r=>resolveDone=r);
   const s={rec,stream,owner:o,project:p,label,scope,linked,chunks:[],elapsed:0,since:performance.now(),done,resolveDone,stopping:false,discard:false};
   session=s;
   rec.ondataavailable=e=>{if(e.data.size)s.chunks.push(e.data);};
   rec.onerror=()=>{s.discard=true;notify('Помилка запису мікрофона.');finish(true);};
   rec.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());try{if(!s.discard&&s.chunks.length){const blob=new Blob(s.chunks,{type:rec.mimeType||s.chunks[0].type});const sec=seconds(s);await transaction('readwrite',store=>store.put({id:crypto.randomUUID(),owner:o,project:p,label,scope,at:new Date().toISOString(),seconds:sec,blob}));try{onSaved?.({owner:o,project:p,scope,linked,seconds:sec});}catch(e){notify(e.message);}}}catch(e){notify('Не вдалося зберегти аудіо: '+e.message);}finally{if(session===s)session=null;s.resolveDone();controls();if(key()[0]===o&&key()[1]===p)refresh();}};
   rec.start(1000);
   return true;
  }catch(e){stream?.getTracks().forEach(t=>t.stop());session=null;notify('Не вдалося почати запис. Перевір дозвіл мікрофона: '+e.message);return false;}
  finally{starting=null;controls();}
 }
 function pause(){const s=session;if(!s||s.stopping||s.rec.state!=='recording')return;s.rec.pause();s.elapsed+=performance.now()-s.since;s.since=0;controls();}
 function resume(){const s=session;if(!s||s.stopping||s.rec.state!=='paused')return;s.rec.resume();s.since=performance.now();controls();}
 function finish(discard=false){epoch++;const s=session;if(!s){controls();return Promise.resolve();}s.discard||=discard;if(!s.stopping){s.stopping=true;if(s.since){s.elapsed+=performance.now()-s.since;s.since=0;}if(s.rec.state!=='inactive')s.rec.stop();s.stream.getTracks().forEach(t=>t.stop());controls();}return s.done;}

 $('slideRecord').onclick=()=>{if(session?.scope==='block')finish();else start('block');};
 setInterval(()=>{if(session){controls();if(seconds(session)>=3600){notify('Досягнуто максимуму 60 хвилин — запис зупинено і збережено.');finish();}}},500);
 async function purge(o,p){await finish(true);await transaction('readwrite',s=>{const r=p?s.index('ownerProject').openCursor(IDBKeyRange.only([o,p])):s.index('owner').openCursor(IDBKeyRange.only(o));r.onsuccess=()=>{const c=r.result;if(c){c.delete();c.continue();}};return r;});clearView();}
 return {refresh,renderSlide,clearView,start,pause,resume,finish,purge,controls,
  active:()=>!!session||!!starting,
  linkedActive:()=>!!session?.linked||starting==='full',
  scope:()=>session?.scope||starting||null};
}

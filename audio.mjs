// Audio stays in a separate origin-local IndexedDB, never in cloud workspace JSON.
// Two ways to record: a whole-speech recording driven by the rehearsal timer (scope 'full', linked),
// and a single-slide recording from the slide card (scope 'block').
export function createRecorder({owner,project,block,notify,onSaved,onChange}){
 const $=id=>document.getElementById(id);
 let session=null,starting=null,epoch=0,urls=[],view=0;
 const supported=()=>!!(globalThis.MediaRecorder&&navigator.mediaDevices?.getUserMedia);
 const key=()=>[owner()||'local',project()?.id];
 const db=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('speechtrainer-audio',1);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('recordings',{keyPath:'id'});s.createIndex('ownerProject',['owner','project']);s.createIndex('owner','owner');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 async function transaction(mode,run){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('recordings',mode),s=t.objectStore('recordings');let result;try{result=run(s);}catch(e){t.abort();d.close();reject(e);return;}t.oncomplete=()=>{d.close();resolve(result?.result);};t.onabort=t.onerror=()=>{d.close();reject(t.error||Error('Помилка локального сховища.'));};});}
 const stamp=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const seconds=s=>Math.max(0,Math.floor((s.elapsed+(s.since?performance.now()-s.since:0))/1000));
 function clearView(){view++;for(const url of urls)URL.revokeObjectURL(url);urls=[];$('audioHistory').replaceChildren();}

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
  btn.textContent=s?.scope==='block'?`■ Зупинити запис · ${stamp(seconds(s))}`:'🎙 Записати цей слайд';
  btn.classList.toggle('recording',s?.scope==='block');
  $('slideRecordState').textContent=!ok?'Запис не підтримується цим браузером.':starting==='block'?'Очікуємо дозвіл мікрофона…':s?.scope==='block'&&s.stopping?'Збереження запису…':s?.scope==='full'?'Йде запис повної репетиції.':'';
  onChange?.();
 }
 async function refresh(){clearView();controls();const [o,p]=key(),v=view;if(!p)return;try{const rows=await transaction('readonly',s=>s.index('ownerProject').getAll([o,p]));if(v!==view)return;rows.sort((a,b)=>b.at.localeCompare(a.at));if(!rows.length){$('audioHistory').textContent='Записів поки немає.';return;}for(const r of rows){const row=document.createElement('div');row.className='audio-row';const title=document.createElement('strong');title.textContent=r.label;const meta=document.createElement('p');meta.className='muted';meta.textContent=new Date(r.at).toLocaleString('uk-UA')+' · '+stamp(r.seconds);const player=document.createElement('audio');player.controls=true;player.preload='none';const url=URL.createObjectURL(r.blob);urls.push(url);player.src=url;const link=document.createElement('a');link.className='filebtn';link.textContent='Завантажити';link.href=url;link.download='speechtrainer-'+r.id+(r.blob.type.includes('mp4')?'.m4a':r.blob.type.includes('ogg')?'.ogg':'.webm');const del=document.createElement('button');del.textContent='Видалити';del.className='danger';del.onclick=async()=>{if(!confirm('Видалити цей аудіозапис?'))return;try{await transaction('readwrite',s=>s.delete(r.id));await refresh();}catch(e){notify(e.message);}};const actions=document.createElement('div');actions.className='line wrap';actions.append(link,del);row.append(title,meta,player,actions);$('audioHistory').append(row);}}catch(e){if(v===view)$('audioHistory').textContent='Не вдалося відкрити локальні записи: '+e.message;}}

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
   rec.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());try{if(!s.discard&&s.chunks.length){const blob=new Blob(s.chunks,{type:rec.mimeType||s.chunks[0].type});const sec=seconds(s);await transaction('readwrite',store=>store.put({id:crypto.randomUUID(),owner:o,project:p,label,at:new Date().toISOString(),seconds:sec,blob}));try{onSaved?.({owner:o,project:p,scope,linked,seconds:sec});}catch(e){notify(e.message);}}}catch(e){notify('Не вдалося зберегти аудіо: '+e.message);}finally{if(session===s)session=null;s.resolveDone();controls();if(key()[0]===o&&key()[1]===p)refresh();}};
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
 return {refresh,clearView,start,pause,resume,finish,purge,controls,
  active:()=>!!session||!!starting,
  linkedActive:()=>!!session?.linked||starting==='full',
  scope:()=>session?.scope||starting||null};
}

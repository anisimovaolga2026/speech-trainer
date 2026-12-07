import {parseRoute,authHash,routeHash} from './router.mjs';
import {TEXT} from './ui-text.mjs';
import {createRecorder} from './audio.mjs';
import {configured,getClient,unwrap,loadWorkspace,writeWorkspace,cloudBlob} from './cloud.mjs';
import {splitSpeech,maskIndices,compareText,newProject,validateProject,separateHint,migrateHints,hasSpeech,requireSpeech,replaceSpeechBlocks,mergeWorkspace,nextForReview,targetSeconds,rehearsalMinimum,formatClock,formatTotal,rehearsalVerdict,addRehearsal,removeRehearsal} from './core.mjs';
const $=id=>document.getElementById(id), store='speechtrainer-v1';
// Name a control by its current visible label, so messages never go stale when a button is renamed.
const labelOf=id=>'«'+(document.getElementById(id)?.textContent||'').trim()+'»';
for(const el of document.querySelectorAll('[data-label-of]'))el.textContent=labelOf(el.dataset.labelOf);
let projects=[], current=null, index=0, para=0, seed=0, peek=false, timerStart=null, elapsed=0, renderVersion=0;
try{projects=JSON.parse(localStorage.getItem(store)||'[]');if(!Array.isArray(projects))projects=[];}catch{}
const clone=x=>JSON.parse(JSON.stringify(x));
let base=[], channel=null;
let cloud=null, uid=null, revision=0, pending=null, queue=Promise.resolve(), syncTimer=null, syncFailed=false, dirty=false;
// The account page shows the full status; the header badge shows a short version on every page.
function setSync(text,state='local'){const el=$('syncState');el.textContent=text;el.dataset.state=state;const b=$('syncBadge');b.textContent=TEXT.sync[state]||text;b.title=text;b.dataset.state=state;}
let noticeTimer,noticeId=0;
// One visible message at a time, pinned to the bottom of the screen so it is seen wherever the user has scrolled.
function notice(text,{action,onAction,timeout=0}={}){clearTimeout(noticeTimer);const box=$('notice'),id=++noticeId;box.replaceChildren();if(!text)return;const msg=element('span',text,'notice-text');box.append(msg);if(action){const b=element('button',action,'notice-action');b.onclick=()=>{if(id!==noticeId)return;notice('');onAction();};box.append(b);}const close=element('button','✕','notice-close');close.setAttribute('aria-label','Закрити повідомлення');close.onclick=()=>notice('');box.append(close);if(timeout)noticeTimer=setTimeout(()=>{if(id===noticeId)notice('');},timeout);}
const say=s=>notice(s||''),flash=s=>notice(s,{timeout:3000});const save=()=>{if(uid){dirty=true;pending=JSON.parse(JSON.stringify(projects));setSync('Очікує синхронізації…','pending');$('syncNow').hidden=true;clearTimeout(syncTimer);syncTimer=setTimeout(()=>flush().catch(e=>say(e.message)),500);return;}try{localStorage.setItem(store,JSON.stringify(projects));}catch(e){say('Не вдалося зберегти зміни: сховище заповнене або недоступне. Експортуй JSON.');}};
const recorder=createRecorder({owner:()=>uid,project:()=>current,block:()=>current?.blocks[index],notify:say,onSaved:onRecordingSaved});
const db=()=>new Promise((res,rej)=>{const r=indexedDB.open('speechtrainer-files',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
async function blobStore(mode,id,blob){if(uid)return cloudBlob(cloud,uid,mode,id,blob);return localBlob(mode,id,blob);}
async function localBlob(mode,id,blob){const d=await db();return new Promise((res,rej)=>{const t=d.transaction('files',mode==='get'?'readonly':'readwrite'),s=t.objectStore('files'),r=mode==='get'?s.get(id):mode==='delete'?s.delete(id):s.put(blob,id);t.oncomplete=()=>{d.close();res(r.result)};t.onerror=()=>{d.close();rej(t.error)};});}
let zipPromise,pdfPromise;async function zip(file){zipPromise??=import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');return (await zipPromise).default.loadAsync(await file.arrayBuffer());}
async function pdf(file){pdfPromise??=import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');const lib=await pdfPromise;lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';return lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;}
const xml=s=>new DOMParser().parseFromString(s,'application/xml');
const nodes=(doc,local)=>Array.from(doc.getElementsByTagNameNS('*',local));
function xmlParagraph(p){return Array.from(p.getElementsByTagName('*')).filter(n=>['t','tab','br','cr'].includes(n.localName)).map(n=>n.localName==='t'?n.textContent:n.localName==='tab'?'\t':'\n').join('');}
function fileLimit(f){if(f.size>30*1024*1024)throw Error('Максимальний розмір файла — 30 МБ.');}
async function readSpeech(f){fileLimit(f);const ext=f.name.split('.').pop().toLowerCase();if(ext==='txt')return f.text();if(ext==='docx'){const z=await zip(f),part=z.file('word/document.xml');if(!part)throw Error('Файл DOCX пошкоджено.');return nodes(xml(await part.async('string')),'p').map(xmlParagraph).join('\n\n');}if(ext==='pdf'){const d=await pdf(f);try{const pages=[];for(let i=1;i<=d.numPages;i++){const p=await d.getPage(i),t=await p.getTextContent();pages.push(t.items.map(x=>x.str+(x.hasEOL?'\n':' ')).join('').trim());}const out=pages.join('\n\n');if(!out.trim())throw Error('PDF не містить текстового шару; OCR не підтримується.');return out;}finally{await d.destroy();}}throw Error('Непідтримуваний формат доповіді.');}
async function parseDeck(f){fileLimit(f);const ext=f.name.split('.').pop().toLowerCase();if(ext==='pdf'){const d=await pdf(f);try{return {type:'pdf',count:d.numPages,name:f.name};}finally{await d.destroy();}}if(ext==='pptx'){const z=await zip(f);const pres=z.file('ppt/presentation.xml'),rels=z.file('ppt/_rels/presentation.xml.rels');if(!pres||!rels)throw Error('Файл PPTX пошкоджено.');const relmap=new Map(nodes(xml(await rels.async('string')),'Relationship').map(n=>[n.getAttribute('Id'),n.getAttribute('Target')]));const order=nodes(xml(await pres.async('string')),'sldId').map(n=>n.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));const slides=[];for(const id of order){const target=relmap.get(id);if(!target)throw Error('У презентації немає слайда з таким номером.');const path=target.startsWith('/')?target.slice(1):'ppt/'+target;const part=z.file(path);if(!part)throw Error('Не знайдено файл слайда.');slides.push(nodes(xml(await part.async('string')),'p').map(xmlParagraph).filter(Boolean).join('\n'));}if(!slides.length)throw Error('Презентація не містить слайдів.');return {type:'text',count:slides.length,name:f.name,slides};}throw Error('Підтримуються PDF та PPTX.');}
async function attach(p,f){const d=await parseDeck(f);if(d.type==='pdf')await blobStore('put',p.id,f);else if(p.presentation?.type==='pdf')await blobStore('delete',p.id);p.presentation=d;p.blocks.forEach((b,i)=>b.page=i<d.count?i+1:0);if(d.count!==p.blocks.length)say(`Увага: у доповіді слайдів ${p.blocks.length}, у презентації — ${d.count}. Встанови відповідність вручну.`);}
const block=()=>current.blocks[index], paragraphs=()=>block().text.split(/\n\s*\n/).filter(Boolean), practiceText=()=> $('paragraph').checked?(paragraphs()[para]||''):block().text;
function element(tag,text,cls){const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;}
// When each project was last opened in this browser (per viewer, not synced).
const openedKey='speech-trainer-opened';
function openedMap(){try{const v=JSON.parse(localStorage.getItem(openedKey)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}}
function rememberOpened(id){const m=openedMap();m[id]=new Date().toISOString();try{localStorage.setItem(openedKey,JSON.stringify(m));}catch{}}
function projectFacts(p){
  const n=p.blocks.length,known=p.blocks.filter(b=>b.status==='known').length,last=(p.rehearsalHistory||[]).at(-1),target=targetSeconds(p),opened=openedMap()[p.id];
  const parts=[`Вивчено ${known} з ${n} слайдів`,`репетицій: ${p.rehearsals||0}`];
  if(last){const v=rehearsalVerdict(last.seconds,target);parts.push(`остання ${formatClock(last.seconds)}${v.text?` (${v.text})`:''}`);}
  if(typeof opened==='string')parts.push(`відкрито ${new Date(opened).toLocaleDateString('uk-UA',{day:'2-digit',month:'2-digit'})}`);
  return {pct:n?Math.round(100*known/n):0,text:parts.join(' · ')};
}
function renderContinue(){
  const m=openedMap(),p=projects.filter(x=>typeof m[x.id]==='string').sort((a,b)=>m[b.id].localeCompare(m[a.id]))[0];
  $('continueCard').hidden=!p;if(!p)return;
  $('continueName').textContent=p.name;$('continueMeta').textContent=projectFacts(p).text;$('continueLink').href=routeHash('project',p.id);
}
function renderLibrary(){renderVersion++;const out=$('projects');out.replaceChildren();if(!projects.length){out.append(element('p','Поки немає проєктів. Створи власний або спробуй на вигаданому прикладі.','muted'));$('newProjectCard').open=true;}
for(const p of projects){const row=element('div',undefined,'project'),info=element('div',undefined,'project-info'),f=projectFacts(p),bar=element('progress',undefined,'mini');bar.max=100;bar.value=f.pct;bar.setAttribute('aria-label',`Вивчено ${f.pct}%`);info.append(element('strong',p.name),bar,element('div',f.text,'muted'));const btn=element('button','Відкрити');btn.onclick=()=>navigate('project',p.id);row.append(info,btn);out.append(row);}
if(uid){const local=localProjects().filter(p=>Array.isArray(p?.blocks)&&!projects.some(x=>x.id===p.id));if(local.length){const box=element('div',undefined,'local-import');box.append(element('p',`У цьому браузері є локальні проєкти, яких немає в акаунті: ${local.map(p=>'«'+p.name+'»').join(', ')}.`));const b=element('button','Перенести в акаунт','primary');b.onclick=()=>guarded(()=>moveLocal(local));box.append(b);out.prepend(box);}}
renderContinue();}
$('newProjectToggle').onclick=()=>{const d=$('newProjectCard');d.open=true;d.scrollIntoView({behavior:'smooth',block:'start'});$('name').focus({preventScroll:true});};
async function moveLocal(list){let moved=0;for(const p of list){if(projects.some(x=>x.id===p.id))continue;const copy=clone(p);if(copy.presentation?.type==='pdf'){const blob=await localBlob('get',copy.id).catch(()=>null);if(blob)await cloudBlob(cloud,uid,'put',copy.id,blob);else copy.presentation=null;}projects.push(copy);moved++;}save();await flush();renderLibrary();say(`Перенесено в акаунт: ${moved}. Локальні копії залишаються в цьому браузері; аудіозаписи не переносяться.`);}
function open(p){current=p;$('speechEditor').hidden=true;$('allSpeech').value='';if(migrateHints(p)){save();say('Тези перенесено в підказки. Статуси й рівні збережено; попередні оцінки збігу змінених слайдів скинуто.');}index=0;para=0;seed=0;peek=false;elapsed=timers.get(p.id)||0;timerStart=null;rememberOpened(p.id);$('projectSettings').open=false;setTab(tab);updateTimer();$('library').hidden=true;$('workspace').hidden=false;render();recorder.refresh();}
function refreshStats(){const known=current.blocks.filter(b=>b.status==='known').length, review=current.blocks.filter(b=>b.status==='review').length, scores=current.blocks.filter(b=>Number.isFinite(b.score)).map(b=>b.score);const pct=Math.round(100*known/current.blocks.length);const hist=current.rehearsalHistory||[],last=hist.at(-1),target=targetSeconds(current),verdict=last?rehearsalVerdict(last.seconds,target):null;$('stats').replaceChildren();for(const [n,v,tip,state] of [[`${TEXT.stats.known.name} (${known} з ${current.blocks.length})`,`${pct}%`,TEXT.stats.known.tip],[TEXT.stats.review.name,review,TEXT.stats.review.tip],[TEXT.stats.accuracy.name,scores.length?Math.round(scores.reduce((a,b)=>a+b,0)/scores.length)+'%':'—',`${TEXT.stats.accuracy.tip} (${labelOf('checkSummary')})`],[TEXT.stats.rehearsals.name,current.rehearsals||0,TEXT.stats.rehearsals.tip],[TEXT.stats.last.name,last?formatClock(last.seconds):'—',last?(verdict.text?`${verdict.text} (регламент ${formatClock(target)})`:TEXT.stats.last.noTarget):TEXT.stats.last.none,verdict?.state],[TEXT.stats.total.name,formatTotal(hist.reduce((a,b)=>a+b.seconds,0)),TEXT.stats.total.tip]]){const s=element('div',undefined,'stat');s.title=tip;if(state)s.dataset.state=state;s.append(element('strong',String(v)),element('small',n));$('stats').append(s);}renderRehearsals();renderSummary();$('progress').value=pct;$('nav').replaceChildren();current.blocks.forEach((b,i)=>{const x=element('button',`${i+1}${b.status==='known'?' ✓':b.status==='review'?' ↻':''}`,i===index?'active':b.status==='known'?'known':b.status==='review'?'review':'');x.title=`${b.title}\n${b.status==='known'?'Вивчено':b.status==='review'?'Треба повторити':'Ще не вивчено'} · приховано ${b.level||0}% · точність ${b.score==null?'не перевіряли':b.score+'%'}`;x.setAttribute('aria-label',`Слайд ${i+1}: ${b.status==='known'?'вивчено':b.status==='review'?'треба повторити':'ще не вивчено'}`);x.onclick=()=>go(i);$('nav').append(x);});}
function renderPractice(){const p=paragraphs();para=Math.min(para,Math.max(0,p.length-1));$('paraNav').hidden=!$('paragraph').checked;$('paraNum').textContent=`${para+1} / ${p.length||1}`;$('paraPrev').disabled=para===0;$('paraNext').disabled=para>=p.length-1;const value=block().level||0;$('range').value=value;$('percent').textContent=value+'%';$('peek').textContent=peek?TEXT.peek.hide:TEXT.peek.show;$('levels').replaceChildren();for(const l of [0,25,50,75,100]){const b=element('button',l+'%',value===l?'active':'');b.onclick=()=>setLevel(l);$('levels').append(b);}
const text=practiceText(),out=$('practice');out.replaceChildren();if(value===100&&!peek){out.textContent='Відтвори текст із пам’яті, дивлячись на презентацію.';return;}if(peek||value===0){out.textContent=text;return;}const hidden=maskIndices(text,value,seed);let i=0;for(const token of text.split(/(\s+)/)){if(!token)continue;if(/^\s+$/.test(token)){out.append(document.createTextNode(token));continue;}if(hidden.has(i++)){const b=element('button','_____','blank');b.setAttribute('aria-label','Відкрити приховане слово');b.onclick=()=>{b.textContent=token;b.classList.remove('blank');b.disabled=true;};out.append(b);}else out.append(document.createTextNode(token));}}
function setLevel(v){block().level=v;peek=false;save();renderPractice();refreshStats();}
let pdfCache=null;async function renderDeck(){const version=++renderVersion,d=current.presentation,b=block(),out=$('slideView');out.replaceChildren();$('page').value=b.page??(d?index+1:0);$('page').max=d?.count||1;$('page').disabled=!d;$('removeDeck').disabled=!d;$('deckHelp').hidden=!!d;$('deckInfo').textContent=d?`${d.name} · ${d.count} слайдів${d.type==='text'?' · лише текст. Для оригінального вигляду завантаж PDF.':''}`:'Презентацію не додано.';if(!d){out.textContent='Можна тренуватися лише за текстом.';return;}const page=Number($('page').value);if(page<1||page>d.count){out.textContent='Слайд не зіставлено з презентацією. Вкажи номер слайда в презентації.';return;}if(d.type==='text'){out.append(element('p','Це текстовий перегляд. Щоб бачити оригінальний слайд, збережи PowerPoint як PDF і додай його в '+labelOf('projectSettingsSummary')+' → «Матеріали».','muted'),element('div',d.slides[page-1]||'На слайді немає витягнутого тексту.'));return;}try{out.textContent='Завантаження слайда…';if(!pdfCache||pdfCache.id!==current.id){if(pdfCache)await pdfCache.doc.destroy();pdfCache=null;const id=current.id,blob=await blobStore('get',id);if(!blob)throw Error('PDF презентації не знайдено. Додай презентацію повторно.');const doc=await pdf(blob);if(version!==renderVersion){await doc.destroy();return;}pdfCache={id,doc};}const pg=await pdfCache.doc.getPage(page),vp=pg.getViewport({scale:Math.min(4,Math.max(2.5,1.6*(globalThis.devicePixelRatio||1)))}),c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);await pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;if(version===renderVersion)out.replaceChildren(c);}catch(e){if(version===renderVersion)out.textContent=e.message;}}
function render(){const active=hasSpeech(current.blocks);$('speechMaterial').textContent=active?`${current.blocks.length} слайдів доповіді`:'Доповідь не додано';$('presentationMaterial').textContent=current.presentation?`${current.presentation.name} · ${current.presentation.count} слайдів`:'Презентацію не додано';$('removeSpeech').disabled=!active;$('removeDeck').disabled=!current.presentation;$('noSpeech').hidden=active;$('trainingArea').hidden=!active;if(!active)$('projectSettings').open=true;renderSummary();$('renameProject').value=current.name;$('projectName').textContent=current.name;if(!active){renderVersion++;return;}const b=block();$('renameProject').value=current.name;$('projectName').textContent=current.name;$('blockTitle').textContent=b.title;$('hint').textContent=b.hint||'';$('hintBox').hidden=!b.hint;$('hintBox').open=false;$('prev').disabled=index===0;$('next').disabled=index===current.blocks.length-1;$('editTitle').value=b.title;$('editText').value=b.text;$('editHint').value=b.hint||'';$('answer').value='';$('result').textContent='';refreshStats();renderPractice();renderDeck();recorder.renderSlide();}
function go(i){if(i<0||i>=current.blocks.length)return;index=i;para=0;peek=false;seed=0;render();}
let working=false; async function guarded(fn){if(working)return;working=true;const sections=[$('library'),$('workspace'),$('account'),$('homePage')];sections.forEach(x=>x.inert=true);try{say('');await fn();}catch(e){say(e.message||String(e));}finally{working=false;sections.forEach(x=>x.inert=false);}}
function updateCreateAvailability(){const valid=hasSpeech(splitSpeech($('speech').value));$('create').disabled=!valid;$('speechRequired').hidden=valid;}
$('speech').addEventListener('input',updateCreateAvailability);
updateCreateAvailability();
$('speechFile').onchange=()=>guarded(async()=>{const f=$('speechFile').files[0];if(f){say('Читання документа…');$('speech').value=await readSpeech(f);updateCreateAvailability();say('Документ імпортовано. Перевір текст перед створенням.');}});
$('create').onclick=()=>guarded(async()=>{const name=$('name').value.trim()||'Новий проєкт',text=$('speech').value;const blocks=requireSpeech(splitSpeech(text)),f=$('deckFile').files[0];if(blocks.length>500)throw Error('Не більше 500 слайдів.');const p=newProject(name,blocks);if(f)await attach(p,f);projects.push(p);save();$('name').value='';$('speech').value='';updateCreateAvailability();$('speechFile').value='';$('deckFile').value='';$('newProjectCard').open=false;navigate('project',p.id);});
$('demo').onclick=()=>guarded(async()=>{const res=await fetch('./examples/demo.json');if(!res.ok)throw Error('Не вдалося завантажити приклад.');const demo=await res.json();const p=newProject(demo.name,requireSpeech(demo.blocks));p.presentation=demo.presentation;p.blocks.forEach((b,i)=>b.page=i+1);projects.push(p);save();navigate('project',p.id);});
$('homeDemo').onclick=()=>$('demo').click();$('prev').onclick=()=>go(index-1);$('next').onclick=()=>go(index+1);$('range').oninput=e=>setLevel(Number(e.target.value));$('peek').onclick=()=>{peek=!peek;renderPractice();};$('shuffle').onclick=()=>{seed++;peek=false;renderPractice();};$('paragraph').onchange=()=>{para=0;renderPractice();};$('paraPrev').onclick=()=>{para--;renderPractice();};$('paraNext').onclick=()=>{para++;renderPractice();};
for(const btn of document.querySelectorAll('[data-status]'))btn.onclick=()=>{block().status=btn.dataset.status;block().lastReview=new Date().toISOString();save();refreshStats();flash(btn.dataset.status==='new'?`«${block().title}»: статус скинуто`:`«${block().title}» позначено як «${btn.textContent}»`);};
$('review').onclick=()=>{const i=nextForReview(current.blocks,index);if(i<0)return;const b=current.blocks[i];go(i);if(b.status==='known')flash('Невивчених слайдів немає — відкрито наступний для закріплення');};
$('check').onclick=()=>guarded(()=>{if(!$('answer').value.trim())throw Error('Спочатку введи текст із пам’яті.');if(!practiceText().trim())throw Error('Спочатку додай текст доповіді.');const r=compareText(practiceText(),$('answer').value);$('result').textContent=`Збіг слів: ${r.score}%\n${r.changes.length?r.changes.join('\n'):'Відмінностей немає.'}`;if(!$('paragraph').checked){block().score=r.score;block().attempts=(block().attempts||0)+1;(block().history??=[]).push({score:r.score,at:new Date().toISOString()});block().history=block().history.slice(-100);block().lastReview=new Date().toISOString();save();refreshStats();}});
$('saveEdit').onclick=()=>{const b=block(),extracted=separateHint($('editText').value,$('editHint').value),t=extracted.text;if(t!==b.text){b.status='new';b.score=null;b.attempts=0;b.history=[];b.level=0;}b.title=$('editTitle').value.trim()||`Слайд ${index+1}`;b.text=t;b.hint=extracted.hint;para=0;save();render();};
$('addBlock').onclick=()=>{current.blocks.splice(index+1,0,{title:'Новий слайд',text:'',hint:'',level:0,status:'new',score:null,attempts:0,page:0});save();go(index+1);};$('removeBlock').onclick=()=>{if(current.blocks.length===1){say('Залиши хоча б один слайд.');return;}if(confirm('Видалити цей слайд і його прогрес?')){current.blocks.splice(index,1);save();go(Math.min(index,current.blocks.length-1));}};function move(delta){const j=index+delta;if(j<0||j>=current.blocks.length)return;[current.blocks[index],current.blocks[j]]=[current.blocks[j],current.blocks[index]];save();go(j);}$('moveUp').onclick=()=>move(-1);$('moveDown').onclick=()=>move(1);
$('replaceDeck').onchange=()=>guarded(async()=>{const f=$('replaceDeck').files[0];if(!f)return;await attach(current,f);if(pdfCache){await pdfCache.doc.destroy();pdfCache=null;}save();render();$('replaceDeck').value='';});$('removeDeck').onclick=()=>guarded(async()=>{if(!confirm('Видалити презентацію? Текст доповіді та прогрес залишаться.'))return;if(current.presentation?.type==='pdf')await blobStore('delete',current.id);if(pdfCache){await pdfCache.doc.destroy();pdfCache=null;}current.presentation=null;current.blocks.forEach(b=>b.page=0);save();render();});$('page').onchange=()=>{block().page=Number($('page').value);save();renderDeck();};
function speechAsText(blocks){return blocks.map((b,i)=>{const title=/^(?:Слайд|Slide)\s+\d+/i.test(b.title)?b.title:`Слайд ${i+1}. ${b.title}`;return [title,b.hint?'Теза: '+b.hint:'',b.text].filter(Boolean).join('\n\n');}).join('\n\n');}
function applySpeech(text){if(recorder.active())throw Error('Спочатку заверши аудіозапис.');const next=requireSpeech(splitSpeech(text));if(next.length>500)throw Error('Не більше 500 слайдів.');const unchanged=next.every((b,i)=>current.blocks[i]?.title===b.title&&current.blocks[i]?.text===b.text)&&next.length===current.blocks.length;if(!unchanged&&!confirm('Оновити доповідь? Прогрес незмінених слайдів залишиться, змінених — скинеться.'))return false;current.blocks=replaceSpeechBlocks(current.blocks,next,current.presentation?.count||0);resetTimer();index=0;para=0;peek=false;seed=0;$('speechEditor').hidden=true;$('allSpeech').value='';save();render();say('Доповідь оновлено.');return true;}
$('replaceSpeech').onchange=()=>guarded(async()=>{const f=$('replaceSpeech').files[0];try{if(f)applySpeech(await readSpeech(f));}finally{$('replaceSpeech').value='';}});
$('editSpeechAll').onclick=()=>{if(!$('speechEditor').hidden)return;$('allSpeech').value=hasSpeech(current.blocks)?speechAsText(current.blocks):'';$('speechEditor').hidden=false;$('allSpeech').focus();};
$('cancelSpeechAll').onclick=()=>{$('speechEditor').hidden=true;$('allSpeech').value='';};
$('saveSpeechAll').onclick=()=>guarded(()=>applySpeech($('allSpeech').value));
$('removeSpeech').onclick=()=>guarded(()=>{if(recorder.active())throw Error('Спочатку заверши аудіозапис.');if(!confirm('Видалити всю доповідь і прогрес її слайдів? Презентація та проєкт залишаться.'))return;current.blocks=[];current.rehearsals=0;current.rehearsalHistory=[];resetTimer();index=0;$('speechEditor').hidden=true;$('allSpeech').value='';save();render();say('Доповідь видалено. Додай новий текст для тренування.');});
// ---- Full rehearsal timer ----
// Time is kept per project for this tab, so leaving a project pauses the run instead of losing it.
const timers=new Map();
const timerSeconds=()=>Math.floor((elapsed+(timerStart?Date.now()-timerStart:0))/1000);
function stashTimer(){if(!current)return;if(timerStart){elapsed+=Date.now()-timerStart;timerStart=null;}if(elapsed)timers.set(current.id,elapsed);else timers.delete(current.id);}
function resetTimer(){timerStart=null;elapsed=0;if(current)timers.delete(current.id);updateTimer();}
function updateTimer(){
  if(!current)return;
  const t=timerSeconds(),target=targetSeconds(current);
  $('clock').value=formatClock(t);
  $('clock').classList.toggle('over',target>0&&t>target);
  $('clockTarget').textContent=target?`з ${formatClock(target)}`:'';
  $('timer').textContent=timerStart?TEXT.timer.pause:t?TEXT.timer.resume:TEXT.timer.start;
  $('rehearsal').disabled=!t;
  $('timerReset').disabled=!t;
  $('tabTimer').textContent=t?` · ${formatClock(t)}${timerStart?' ●':''}`:'';
}
setInterval(updateTimer,250);
// One control drives both the timer and, when switched on, the voice recording of the run.
$('timer').onclick=async()=>{
  if(timerStart){elapsed+=Date.now()-timerStart;timerStart=null;if(recorder.linkedActive())recorder.pause();updateTimer();return;}
  timerStart=Date.now();updateTimer();
  if(recorder.linkedActive()){recorder.resume();return;}
  if(!$('rehearsalRecord').checked||recorder.active())return;
  const project=current,ok=await recorder.start('full',{linked:true});
  if(!ok){$('rehearsalRecord').checked=false;recorder.controls();return;}
  if(!timerStart||current!==project)recorder.pause();
};
$('timerReset').onclick=()=>{
  const t=timerSeconds(),linked=recorder.linkedActive();
  if((t>=10||linked)&&!confirm(`Скинути таймер? ${formatClock(t)} не буде зараховано як репетицію.${linked?' Запис голосу цієї спроби теж не збережеться.':''}`))return;
  if(linked)recorder.finish(true);
  resetTimer();flash('Таймер скинуто.');
};
function rehearsalDone(project,entry,undo){
  const target=targetSeconds(project),v=rehearsalVerdict(entry.seconds,target);
  const text=`Репетицію зараховано: ${formatClock(entry.seconds)}`+(v.text?` — ${v.text} (регламент ${formatClock(target)}).`:'.');
  notice(text,{action:'Скасувати',timeout:10000,onAction:()=>{if(!removeRehearsal(project,entry.at))return;undo?.();save();if(current===project)refreshStats();flash('Репетицію скасовано.');}});
}
$('rehearsal').onclick=()=>{
  const t=timerSeconds(),min=rehearsalMinimum(targetSeconds(current));
  if(t<min){say(`Ще не зараховано: ${formatClock(t)} — менше мінімуму ${formatClock(min)}. Продовж таймер або натисни ${labelOf('timerReset')}.`);return;}
  const project=current,kept=elapsed+(timerStart?Date.now()-timerStart:0),linked=recorder.linkedActive(),entry=addRehearsal(project,t,linked?'audio':'timer');
  resetTimer();save();refreshStats();
  if(linked)recorder.finish();
  rehearsalDone(project,entry,()=>{if(current===project&&!timerSeconds()){elapsed=kept;updateTimer();}});
};
// Runs recorded together with the timer are counted by the timer itself.
// A standalone whole-speech recording (not started from the timer) still counts on its own.
function onRecordingSaved({owner,project:id,scope,linked,seconds}){
  if(owner!==(uid||'local'))return;
  if(scope==='block'){if(current?.id===id)notice(`Запис слайда збережено (${formatClock(seconds)}). Прослухати можна одразу під кнопкою запису.`,{timeout:4000});return;}
  if(scope!=='full'||linked)return;
  const project=projects.find(p=>p.id===id);if(!project)return;
  const entry=addRehearsal(project,seconds,'audio');
  if(!entry){say(`Запис збережено, але як репетицію не зараховано: ${formatClock(seconds)} — менше мінімуму ${formatClock(rehearsalMinimum(targetSeconds(project)))}.`);return;}
  save();if(current===project)refreshStats();rehearsalDone(project,entry);
}
function renderSummary(){
  if(!current)return;
  const d=current.presentation,t=targetSeconds(current),n=hasSpeech(current.blocks)?current.blocks.length:0;
  $('projectSummary').textContent=[n?`${n} слайдів`:'доповідь не додано',d?(d.type==='pdf'?'презентація PDF':'презентація PPTX (лише текст)'):'без презентації',t?`регламент ${formatClock(t)}`:'регламент не задано'].join(' · ');
}
// Two training modes: learning slide by slide, and a full run-through.
let tab='learn';
function setTab(name,focus=false){
  tab=name;
  for(const [t,panel,key] of [['tabLearn','learnPanel','learn'],['tabRehearse','rehearsePanel','rehearse']]){
    const on=key===name;$(t).setAttribute('aria-selected',String(on));$(t).tabIndex=on?0:-1;$(panel).hidden=!on;if(on&&focus)$(t).focus();
  }
}
$('tabLearn').onclick=()=>setTab('learn');$('tabRehearse').onclick=()=>setTab('rehearse');
$('modeTabs').onkeydown=e=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();setTab(e.key==='Home'?'learn':e.key==='End'?'rehearse':tab==='learn'?'rehearse':'learn',true);}};
function renderRehearsals(){
  if(!current)return;
  const hist=current.rehearsalHistory||[],target=targetSeconds(current),manual=Number(current.targetSeconds)>0;
  const sum=targetSeconds({blocks:current.blocks});
  $('targetInfo').textContent=target?`Регламент: ${formatClock(target)}`:'Регламент не задано';
  $('rehearsalSummary').textContent=`Історія репетицій і регламент (${hist.length})`;
  if(document.activeElement!==$('targetMinutes'))$('targetMinutes').value=manual?String(Math.round(current.targetSeconds/6)/10):'';
  $('targetMinutes').placeholder=sum?String(Math.round(sum/6)/10):'напр. 10';
  $('targetSource').textContent=manual?'Задано вручну. Очисти поле, щоб рахувати з тривалості слайдів.':sum?`Пораховано з тривалості слайдів у заголовках (${formatClock(sum)}). Можна вказати власне значення.`:'У заголовках слайдів немає тривалості (наприклад «· 25 с»). Вкажи регламент, щоб бачити, чи вкладаєшся в час.';
  const chart=$('rehearsalChart'),list=$('rehearsalList');chart.replaceChildren();list.replaceChildren();
  if(!hist.length){list.append(element('li','Ще немає зарахованих репетицій.','muted'));chart.hidden=true;return;}
  const shown=hist.slice(-12),top=Math.max(target,...shown.map(x=>x.seconds))*1.15||1;chart.hidden=false;
  if(target){const line=element('div',undefined,'target-line');line.style.bottom=(100*target/top)+'%';line.append(element('span','регламент'));chart.append(line);}
  for(const x of shown){const bar=element('div',undefined,'bar '+rehearsalVerdict(x.seconds,target).state);bar.style.height=Math.max(3,100*x.seconds/top)+'%';chart.append(bar);}
  const when=at=>new Date(at).toLocaleString('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  for(const x of hist.slice(-20).reverse()){
    const li=element('li'),v=rehearsalVerdict(x.seconds,target);
    li.append(element('span',when(x.at),'muted'),element('strong',formatClock(x.seconds)));
    if(v.text)li.append(element('span',v.text,'verdict '+v.state));
    li.append(element('span',x.source==='audio'?'запис голосу':'таймер','muted'));
    const del=element('button','Видалити','danger small');del.setAttribute('aria-label',`Видалити репетицію ${when(x.at)}`);
    del.onclick=()=>{if(!confirm(`Видалити репетицію ${when(x.at)} (${formatClock(x.seconds)})?`))return;removeRehearsal(current,x.at);save();refreshStats();};
    li.append(del);list.append(li);
  }
}
$('targetMinutes').onchange=()=>{const v=parseFloat(String($('targetMinutes').value).replace(',','.'));if(Number.isFinite(v)&&v>0)current.targetSeconds=Math.round(v*60);else delete current.targetSeconds;save();refreshStats();updateTimer();};
$('delete').onclick=()=>guarded(async()=>{if(!confirm('Видалити проєкт, презентацію, локальні аудіозаписи та весь прогрес?'))return;await recorder.purge(uid||'local',current.id);if(current.presentation?.type==='pdf')await blobStore('delete',current.id);projects=projects.filter(p=>p.id!==current.id);current=null;save();navigate('projects');});
$('export').onclick=()=>guarded(async()=>{const copy=JSON.parse(JSON.stringify(current));if(copy.presentation?.type==='pdf'){const blob=await blobStore('get',current.id);if(blob){const data=await new Promise((res,rej)=>{const reader=new FileReader();reader.onload=()=>res(reader.result);reader.onerror=rej;reader.readAsDataURL(blob);});copy.pdfData=data;}else copy.presentation=null;}const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,project:copy},null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`speechtrainer-${current.id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('import').onchange=()=>guarded(async()=>{const f=$('import').files[0];if(!f)return;if(f.size>50*1024*1024)throw Error('Резервна копія завелика.');const data=JSON.parse(await f.text()),old=validateProject(data.project),p=newProject(old.name,requireSpeech(old.blocks));p.rehearsals=Math.max(0,Number(old.rehearsals)||0);p.rehearsalHistory=Array.isArray(old.rehearsalHistory)?old.rehearsalHistory.filter(x=>x&&typeof x.at==='string'&&Number.isFinite(x.seconds)&&x.seconds>=0).map(x=>({at:x.at,seconds:Math.floor(x.seconds),source:x.source==='audio'?'audio':'timer'})).slice(-100):[];if(Number(old.targetSeconds)>0)p.targetSeconds=Math.min(10800,Math.round(Number(old.targetSeconds)));old.blocks.forEach((b,i)=>{Object.assign(p.blocks[i],{status:['known','review','new'].includes(b.status)?b.status:'new',level:Math.max(0,Math.min(100,Number(b.level)||0)),score:Number.isFinite(b.score)?Math.max(0,Math.min(100,b.score)):null,attempts:Math.max(0,Number(b.attempts)||0),page:Math.max(0,Number(b.page)||0),lastReview:typeof b.lastReview==='string'?b.lastReview:'',history:Array.isArray(b.history)?b.history.filter(x=>x&&typeof x.at==='string'&&Number.isFinite(x.score)&&x.score>=0&&x.score<=100).slice(-100):[]});});if(old.presentation?.type==='text'&&Array.isArray(old.presentation.slides)&&old.presentation.slides.every(x=>typeof x==='string'))p.presentation={type:'text',name:String(old.presentation.name),slides:old.presentation.slides,count:old.presentation.slides.length};if(old.presentation?.type==='pdf'&&typeof old.pdfData==='string'&&old.pdfData.startsWith('data:application/pdf;base64,')){const blob=await (await fetch(old.pdfData)).blob();await blobStore('put',p.id,blob);p.presentation={type:'pdf',name:String(old.presentation.name),count:Number(old.presentation.count)||0};}projects.push(p);save();$('import').value='';navigate('project',p.id);});
setSync($('syncState').textContent);renderLibrary();

let routingReady=false, routeQueue=Promise.resolve(), displayed='';
function navigate(page,id){const hash=routeHash(page,id);if(location.hash===hash)requestRoute();else location.hash=hash;}
function requestRoute(){if(!routingReady)return;routeQueue=routeQueue.catch(()=>{}).then(showRoute).catch(e=>say(e.message));}
async function showRoute(){if(authHash(location.hash))return;let route=parseRoute(location.hash);if(route.invalid){history.replaceState(null,'',routeHash('home'));route={page:'home'};}let target=route.page==='project'?projects.find(p=>p.id===route.id):null;if(route.page==='project'&&!target){history.replaceState(null,'',routeHash('projects'));route={page:'projects'};say('Проєкт не знайдено або недоступний.');}if(current&&current!==target){const t=timerSeconds();stashTimer();await recorder.finish();recorder.clearView();renderVersion++;if(t)flash(`Репетицію поставлено на паузу (${formatClock(t)}). Вона продовжиться, коли повернешся до проєкту.`);current=null;}for(const [page,id] of Object.entries({home:'homePage',projects:'library',account:'account',project:'workspace'}))$(id).hidden=route.page!==page;for(const a of document.querySelectorAll('[data-route]')){if(a.dataset.route===(route.page==='project'?'projects':route.page))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}if(target&&current!==target)open(target);else if(route.page==='projects'){$('newProjectCard').open=!projects.length;renderLibrary();}else if(route.page==='home')renderContinue();if(displayed!==location.hash){displayed=location.hash;window.scrollTo(0,0);}}
window.addEventListener('hashchange',requestRoute);
document.addEventListener('click',e=>{const a=e.target.closest?.('a[href^="#"]');if(a&&a.getAttribute('href')===location.hash){e.preventDefault();requestRoute();}});

const isConflict=e=>String(e?.message||'').startsWith('Конфлікт версій');
// Replace in-memory projects with merged/remote data. Ids in `keep` were changed in this tab and stay as they are.
function adoptRemote(data,keep=new Set(),oldBase=base){const live=new Map(projects.map(p=>[p.id,p])),known=new Set(data.map(p=>p.id)),wasSynced=new Set(oldBase.map(p=>p.id));const next=data.map(p=>keep.has(p.id)&&live.has(p.id)?live.get(p.id):clone(p));for(const p of projects)if(!known.has(p.id)&&!wasSynced.has(p.id))next.push(p);projects=next;if(current){const fresh=projects.find(p=>p.id===current.id);if(!fresh){if(recorder.active())projects.push(current);else{say('Цей проєкт видалено в іншій вкладці або на іншому пристрої.');navigate('projects');}}else if(fresh!==current){if(recorder.active())projects[projects.indexOf(fresh)]=current;else{current=fresh;index=Math.min(index,Math.max(0,current.blocks.length-1));render();}}}if(!$('library').hidden)renderLibrary();}
function flush(){clearTimeout(syncTimer);queue=queue.catch(()=>{}).then(async()=>{if(!uid||!pending)return;setSync('Синхронізація з хмарою…','pending');$('syncNow').hidden=true;let snapshot=pending;pending=null;const owner=uid;try{for(let attempt=0;;attempt++){try{revision=await writeWorkspace(cloud,owner,snapshot,revision);base=clone(snapshot);break;}catch(e){if(!isConflict(e)||attempt>=3)throw e;const remote=await loadWorkspace(cloud,owner);if(owner!==uid)throw e;const merged=mergeWorkspace(base,snapshot,remote.data),oldBase=base;revision=remote.revision;base=clone(remote.data);snapshot=merged.data;adoptRemote(merged.data,merged.changed,oldBase);if(merged.conflicts.length)say('Проєкт одночасно змінено в іншій вкладці або на іншому пристрої. Збережено версію з цієї вкладки.');}}dirty=Boolean(pending);setSync(dirty?'Очікує синхронізації…':'Синхронізовано з хмарою',dirty?'pending':'saved');$('syncNow').hidden=true;channel?.postMessage({uid:owner,revision});}catch(e){if(owner===uid){pending=pending||snapshot;dirty=true;setSync(isConflict(e)?'Конфлікт версій — натисни '+labelOf('syncNow'):'Помилка синхронізації','error');$('syncNow').hidden=false;}throw e;}});return queue;}
// Pick up changes saved by another tab/device when this tab has nothing unsaved.
function pull(){if(!uid||dirty||pending||working||recorder.active())return;const owner=uid;queue=queue.catch(()=>{}).then(async()=>{if(owner!==uid||dirty||pending)return;const ws=await loadWorkspace(cloud,owner);if(owner!==uid||dirty||pending||ws.revision===revision)return;const oldBase=base;revision=ws.revision;base=clone(ws.data);adoptRemote(ws.data,new Set(),oldBase);}).catch(()=>{});}
try{channel=new BroadcastChannel('speechtrainer-sync');channel.onmessage=e=>{if(e.data?.uid===uid&&e.data.revision!==revision)pull();};}catch{}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')pull();});window.addEventListener('focus',pull);
function localProjects(){try{const p=JSON.parse(localStorage.getItem(store)||'[]');return Array.isArray(p)?p:[];}catch{return [];}}
async function switchAccount(user){await recorder.finish();recorder.clearView();clearTimeout(syncTimer);await queue.catch(()=>{});renderVersion++;timerStart=null;elapsed=0;timers.clear();current=null;pdfCache=null;pending=null;dirty=false;syncFailed=false;uid=null;projects=[];base=[];renderLibrary();$('authForm').hidden=Boolean(user);$('accountActions').hidden=!user;for(const id of ['speech','name','allSpeech','answer','editText','editTitle','editHint','hint','practice','slideView','result','projectName','blockTitle']){const el=$(id);if('value' in el)el.value='';else el.textContent='';}for(const id of ['speechFile','deckFile','replaceDeck','replaceSpeech','import'])$(id).value='';updateCreateAvailability();if(user){setSync('Завантаження з хмари…','pending');const ws=await loadWorkspace(cloud,user.id);uid=user.id;projects=ws.data;revision=ws.revision;base=clone(ws.data);$('accountEmail').textContent=user.email;setSync('Синхронізовано з хмарою','saved');$('syncNow').hidden=true;}else{projects=localProjects();setSync('Локальний режим');$('syncNow').hidden=true;}renderLibrary();requestRoute();}
const busy=guarded;
const credentials=()=>{const email=$('email').value.trim(),password=$('password').value;if(!email||password.length<8)throw Error('Введи email і пароль від 8 символів.');return {email,password};};
const redirect=()=>location.origin+location.pathname;
async function initAccount(){if(!configured){$('authInfo').textContent='Хмарний режим ще не налаштовано. Можна працювати локально.';for(const id of ['email','password','signIn','signUp','resetPassword'])$(id).disabled=true;return;}cloud=await getClient();cloud.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){$('recovery').hidden=false;history.replaceState(null,'',routeHash('account'));requestRoute();}if(event==='SIGNED_OUT'&&uid){setSync('Сесію завершено','error');say('Сесію завершено. За потреби експортуй незбережений проєкт.');}});const session=unwrap(await cloud.auth.getSession()).session;if(session)await switchAccount(session.user);}
$('signIn').onclick=()=>busy(async()=>{const r=unwrap(await cloud.auth.signInWithPassword(credentials()));$('password').value='';await switchAccount(r.user);});
$('signUp').onclick=()=>busy(async()=>{const r=unwrap(await cloud.auth.signUp({...credentials(),options:{emailRedirectTo:redirect()}}));$('password').value='';if(r.session)await switchAccount(r.user);else say('Перевір пошту для підтвердження реєстрації.');});
$('resetPassword').onclick=()=>busy(async()=>{const email=$('email').value.trim();if(!email)throw Error('Введи email.');unwrap(await cloud.auth.resetPasswordForEmail(email,{redirectTo:redirect()}));say('Якщо акаунт існує, лист для відновлення буде надіслано.');});
$('changePassword').onclick=()=>busy(async()=>{const password=$('newPassword').value;if(password.length<8)throw Error('Мінімум 8 символів.');unwrap(await cloud.auth.updateUser({password}));$('newPassword').value='';$('recovery').hidden=true;say('Пароль змінено.');});
$('syncNow').onclick=()=>busy(flush);
$('signOut').onclick=()=>busy(async()=>{try{await flush();}catch(e){if(!confirm(e.message+' Вийти з акаунта без збереження незбережених змін?'))return;}unwrap(await cloud.auth.signOut({scope:'local'}));await switchAccount(null);});
$('deleteAccount').onclick=()=>busy(async()=>{if(!confirm('Назавжди видалити акаунт, усі хмарні проєкти, PDF та локальні аудіозаписи цього акаунта?'))return;await recorder.purge(uid);await flush();const bucket=cloud.storage.from('presentations');for(let i=0;i<100;i++){const files=unwrap(await bucket.list(uid,{limit:100}));if(!files.length)break;unwrap(await bucket.remove(files.map(f=>uid+'/'+f.name)));if(i===99)throw Error('Не вдалося завершити очищення файлів. Звернись до адміністратора.');}unwrap(await cloud.rpc('delete_my_account'));await cloud.auth.signOut({scope:'local'});await switchAccount(null);say('Акаунт видалено.');});
window.addEventListener('beforeunload',e=>{if((uid&&dirty)||recorder.active()||(current&&timerSeconds()>0)){e.preventDefault();e.returnValue='';}});
const initialHash=location.hash;
busy(async()=>{try{await initAccount();}finally{routingReady=true;if(authHash(initialHash)&&authHash(location.hash)){history.replaceState(null,'',routeHash('account'));}requestRoute();}});

$('saveName').onclick=()=>{const name=$('renameProject').value.trim();if(!name)return;current.name=name;save();$('projectName').textContent=name;say('Назву змінено.');};
$('duplicateProject').onclick=()=>guarded(async()=>{const old=current;requireSpeech(old.blocks);const p=JSON.parse(JSON.stringify(old));p.id=newProject('',[]).id;p.name=old.name+' — копія';p.blocks.forEach(b=>{b.status='new';b.level=0;b.score=null;b.attempts=0;b.history=[];delete b.lastReview;});p.rehearsals=0;p.rehearsalHistory=[];if(p.presentation?.type==='pdf'){const f=await blobStore('get',old.id);if(!f)throw Error('PDF презентації не знайдено. Додай презентацію повторно.');await blobStore('put',p.id,f);}projects.push(p);save();navigate('project',p.id);});
const layoutKey='speech-trainer-layout',layoutDefault={deck:55,text:100};
function applyLayout(v){const c=$('trainingColumns');c.style.setProperty('--deck-fr',v.deck+'fr');c.style.setProperty('--text-fr',(100-v.deck)+'fr');c.style.setProperty('--text-scale',v.text/100);$('deckWidth').value=v.deck;$('deckWidthOut').textContent=v.deck+'%';$('textScale').value=v.text;$('textScaleOut').textContent=v.text+'%';$('textSmaller').disabled=v.text<=80;$('textBigger').disabled=v.text>=130;try{localStorage.setItem(layoutKey,JSON.stringify(v));}catch{}}
function readLayout(){try{const v=JSON.parse(localStorage.getItem(layoutKey)||'{}');const deck=Number(v.deck),text=Number(v.text);return{deck:deck>=30&&deck<=75?deck:layoutDefault.deck,text:text>=80&&text<=130?text:layoutDefault.text};}catch{return{...layoutDefault};}}
$('deckWidth').oninput=()=>applyLayout({deck:Number($('deckWidth').value),text:Number($('textScale').value)});
$('textScale').oninput=()=>applyLayout({deck:Number($('deckWidth').value),text:Number($('textScale').value)});
$('layoutReset').onclick=()=>applyLayout({...layoutDefault});
const stepText=d=>applyLayout({deck:Number($('deckWidth').value),text:Math.min(130,Math.max(80,Number($('textScale').value)+d))});
$('textSmaller').onclick=()=>stepText(-5);$('textBigger').onclick=()=>stepText(5);
applyLayout(readLayout());

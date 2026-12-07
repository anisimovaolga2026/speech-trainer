import test from 'node:test';
import assert from 'node:assert/strict';
import {splitSpeech,maskIndices,compareText,newProject,validateProject,separateHint,migrateHints,hasSpeech,requireSpeech,replaceSpeechBlocks} from '../core.mjs';
test('numbered headings preserve speech text',()=>{const b=splitSpeech('Слайд 1. Вступ\nПривіт!\n\nДругий абзац.\nСлайд 2\nДякую.');assert.deepEqual(b.map(x=>x.text),['Привіт!\n\nДругий абзац.','Дякую.']);assert.equal(b[1].title,'Слайд 2');});
test('unstructured text and English headings',()=>{assert.equal(splitSpeech('One\n\nTwo').length,2);assert.equal(splitSpeech('Slide 1\nHello.')[0].text,'Hello.');assert.deepEqual(splitSpeech(' '),[]);});
test('leading prose retained',()=>assert.equal(splitSpeech('Вступний текст.\nСлайд 1\nДалі.')[0].text,'Вступний текст.'));
test('mask percentages deterministic and nested',()=>{const s='а б в г д е є ж';assert.equal(maskIndices(s,0).size,0);assert.equal(maskIndices(s,25).size,2);assert.equal(maskIndices(s,75).size,6);assert.equal(maskIndices(s,100).size,8);assert.deepEqual(maskIndices(s,50,3),maskIndices(s,50,3));for(const i of maskIndices(s,25,3))assert(maskIndices(s,50,3).has(i));});
test('identical words, apostrophe, case',()=>assert.equal(compareText('П’ять слів.','п\'ять слів').score,100));
test('missing, extra and replacement words',()=>{assert.equal(compareText('один два три','один три').score,67);assert.equal(compareText('один два','один три').score,50);assert.equal(compareText('один','один два').score,50);assert.match(compareText('один два','один').changes[0],/Пропущено/);});
test('empty and oversized comparison',()=>{assert.equal(compareText('','').score,100);assert.equal(compareText('one','').score,0);assert.throws(()=>compareText('a '.repeat(2000),'b '.repeat(2000)));});
test('new project and validation',()=>{const p=newProject('Demo',[{title:'One',text:'Text'}]);assert.equal(p.blocks[0].status,'new');assert.equal(p.blocks[0].score,null);assert.equal(validateProject(p),p);assert.throws(()=>validateProject({name:'x',blocks:[]}));});

test('leading thesis is excluded from reference and paragraph practice',()=>{
  const [b]=splitSpeech('Слайд 1. Вступ\n\nТеза: Коротка думка.\n\nПерше речення.\n\nДруге речення.');
  assert.equal(b.hint,'Коротка думка.');
  assert.equal(b.text,'Перше речення.\n\nДруге речення.');
  assert.equal(compareText(b.text,'Перше речення. Друге речення.').score,100);
});
test('one line label with no blank separator preserves next line',()=>{
  assert.deepEqual(separateHint('Теза: Коротко\nТекст виступу.'),{text:'Текст виступу.',hint:'Коротко'});
});
test('ordinary prose and explicit existing hints are preserved',()=>{
  assert.deepEqual(separateHint('Це теза: аргумент.','Власна підказка'),{text:'Це теза: аргумент.',hint:'Власна підказка'});
  assert.equal(separateHint('Теза: Думка\n\nТекст','Інша підказка').hint,'Інша підказка\nДумка');
});
test('legacy migration is idempotent and retains learning status and level',()=>{
  const p={blocks:[{text:'Теза: Коротко\n\nТекст.',hint:'',status:'known',level:75,score:80,attempts:2,history:[{score:80}]}]};
  assert.equal(migrateHints(p),true);
  assert.deepEqual(p.blocks[0],{text:'Текст.',hint:'Коротко',status:'known',level:75,score:null,attempts:0,history:[]});
  assert.equal(migrateHints(p),false);
});
test('unstructured thesis attaches to following block',()=>{
  assert.deepEqual(splitSpeech('Теза: Думка\n\nТекст.'),[{title:'Слайд 1',text:'Текст.',hint:'Думка'}]);
});

test('project creation rejects empty, whitespace and punctuation-only speech',()=>{
 for(const raw of ['', ' \n\t ', '... — !!!'])assert.throws(()=>requireSpeech(splitSpeech(raw)),/Додай текст доповіді/);
});
test('headings and thesis without spoken text are insufficient',()=>{
 for(const raw of ['Слайд 1. Вступ\nСлайд 2. Висновки','Слайд 1\nТеза: Основна думка','Теза: Думка'])assert.equal(hasSpeech(splitSpeech(raw)),false);
});
test('valid speech permits creation even when an individual slide is silent',()=>{
 const blocks=splitSpeech('Слайд 1. Титульний\nСлайд 2\nВітаю!');
 assert.equal(requireSpeech(blocks),blocks);
 assert.equal(blocks[0].text,'');
 assert.equal(hasSpeech(splitSpeech('Вітаю!')),true);
});
test('backup or duplicate containing no speech is rejected',()=>{
 assert.throws(()=>requireSpeech([{title:'Slide 1',text:'',hint:'Hint'}]),/Додай текст доповіді/);
 assert.throws(()=>requireSpeech([{title:'Slide 1',text:'Теза: Думка'}]),/Додай текст доповіді/);
});

test('replace speech keeps unchanged progress and resets changed blocks',()=>{const old=[{title:'Слайд 1',text:'Hello',status:'known',level:75,page:3},{title:'Слайд 2',text:'Old',status:'known',level:100}];const next=replaceSpeechBlocks(old,[{title:'Слайд 1',text:'Hello'},{title:'Слайд 2',text:'New'}],4);assert.equal(next[0].status,'known');assert.equal(next[0].page,3);assert.equal(next[1].status,'new');assert.equal(next[1].level,0);assert.equal(old[1].text,'Old');});
test('speech can be added again to empty existing project',()=>{assert.equal(replaceSpeechBlocks([], [{title:'Slide 1',text:'Hello'}],2)[0].page,1);assert.throws(()=>replaceSpeechBlocks([],[]));});

import {mergeWorkspace} from '../core.mjs';
test('workspace merge keeps changes from both tabs',()=>{
  const a={id:'a',name:'A'},b={id:'b',name:'B'},c={id:'c',name:'C'};
  const base=[a,b,c];
  const local=[a,{id:'b',name:'B local'},{id:'n',name:'New local'}];       // c deleted here, b edited, n created
  const remote=[{id:'a',name:'A remote'},b,c,{id:'r',name:'New remote'}]; // a edited, r created elsewhere
  const {data,conflicts}=mergeWorkspace(base,local,remote);
  assert.deepEqual(data.map(p=>p.name),['A remote','B local','New remote','New local']);
  assert.deepEqual(conflicts,[]);
});
test('workspace merge: local wins on same-project conflict, remote deletion of untouched project applies',()=>{
  const base=[{id:'a',v:1},{id:'b',v:1}];
  const {data,conflicts}=mergeWorkspace(base,[{id:'a',v:2},{id:'b',v:1}],[{id:'a',v:3}]);
  assert.deepEqual(data,[{id:'a',v:2}]);
  assert.deepEqual(conflicts,['a']);
});
test('workspace merge re-adds a project edited locally but deleted remotely',()=>{
  const {data}=mergeWorkspace([{id:'a',v:1}],[{id:'a',v:2}],[]);
  assert.deepEqual(data,[{id:'a',v:2}]);
});

test('next for review skips current block and walks forward',async()=>{
  const {nextForReview}=await import('../core.mjs');
  const b=s=>s.map(status=>({status,score:null}));
  assert.equal(nextForReview(b(['new','new','new','known']),0),1);
  assert.equal(nextForReview(b(['new','new','new','known']),2),0);
  assert.equal(nextForReview(b(['new','review','new','review']),1),3);
  assert.equal(nextForReview(b(['new','review','new','review']),3),1);
  assert.equal(nextForReview(b(['known','known']),0),1);
  assert.equal(nextForReview(b(['new']),0),0);
  const scored=b(['new','new','new','new']);scored[3].score=10;assert.equal(nextForReview(scored,0),1);
  assert.equal(nextForReview(b(['new','new','known','new']),3),0);
});

import {slideSeconds,targetSeconds,rehearsalMinimum,formatClock,formatTotal,rehearsalVerdict,addRehearsal,removeRehearsal} from '../core.mjs';
test('slide durations are read from titles, never from the slide number',()=>{
  assert.equal(slideSeconds('Слайд 1. Титульний · 25 с'),25);
  assert.equal(slideSeconds('Слайд 13. Наукова новизна · 45 с'),45);
  assert.equal(slideSeconds('Вступ (1 хв 30 с)'),90);
  assert.equal(slideSeconds('Висновки — 2 хв'),120);
  assert.equal(slideSeconds('Slide 2. Results 40 sec'),40);
  assert.equal(slideSeconds('Слайд 5'),0);
  assert.equal(slideSeconds('Слайд 4 стратегія'),0);
  assert.equal(slideSeconds('Слайд 3. 5 сценаріїв тестування'),0);
});
test('target is manual override or sum of slide durations',()=>{
  const p={blocks:[{title:'Слайд 1 · 25 с'},{title:'Слайд 2 · 1 хв'},{title:'Слайд 3'}]};
  assert.equal(targetSeconds(p),85);
  assert.equal(targetSeconds({...p,targetSeconds:600}),600);
  assert.equal(targetSeconds({blocks:[{title:'Слайд 1'}]}),0);
});
test('minimum rehearsal length guards against accidental clicks',()=>{
  assert.equal(rehearsalMinimum(0),30);
  assert.equal(rehearsalMinimum(100),30);
  assert.equal(rehearsalMinimum(600),150);
});
test('durations are formatted for people',()=>{
  assert.equal(formatClock(0),'00:00');assert.equal(formatClock(565),'09:25');assert.equal(formatClock(3725),'1:02:05');
  assert.equal(formatTotal(3),'3 с');assert.equal(formatTotal(200),'3 хв 20 с');assert.equal(formatTotal(1260),'21 хв');assert.equal(formatTotal(3900),'1 год 5 хв');
});
test('verdict compares a run with the target',()=>{
  assert.equal(rehearsalVerdict(500,570).state,'ok');
  assert.equal(rehearsalVerdict(665,570).text,'довше на 01:35');
  assert.equal(rehearsalVerdict(500,0).state,'none');
});
test('rehearsal can be added, rejected when too short, and undone',()=>{
  const p={blocks:[{title:'Слайд 1 · 2 хв'}],rehearsals:4,rehearsalHistory:[]};
  assert.equal(addRehearsal(p,5),null);
  assert.equal(p.rehearsals,4);
  const e=addRehearsal(p,130,'audio','2026-12-07T10:00:00.000Z');
  assert.deepEqual(e,{at:'2026-12-07T10:00:00.000Z',seconds:130,source:'audio'});
  assert.equal(p.rehearsals,5);
  assert.equal(removeRehearsal(p,e.at),true);
  assert.equal(p.rehearsals,4);assert.equal(p.rehearsalHistory.length,0);
  assert.equal(removeRehearsal(p,e.at),false);
});

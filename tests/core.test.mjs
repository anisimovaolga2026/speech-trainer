import test from 'node:test';
import assert from 'node:assert/strict';
import {splitSpeech,maskIndices,compareText,newProject,validateProject,separateHint,migrateHints} from '../core.mjs';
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
  assert.deepEqual(splitSpeech('Теза: Думка\n\nТекст.'),[{title:'Блок 1',text:'Текст.',hint:'Думка'}]);
});

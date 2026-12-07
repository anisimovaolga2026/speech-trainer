export function splitSpeech(raw) {
  const text = String(raw).replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const re = /^[\t ]*(?:Слайд|Slide)[\t ]+(\d+)[\t ]*[.:—–-]?[\t ]*(.*)$/gim;
  const hits = [...text.matchAll(re)];
  if (hits.length) {
    const result = hits.map((m,i)=>{const textBlock=text.slice(m.index+m[0].length,hits[i+1]?.index??text.length).trim();return {title:m[0].trim(),text:textBlock,hint:''};});
    const intro=text.slice(0,hits[0].index).trim();
    if(intro) result.unshift({title:'Вступ',text:intro,hint:''});
    return result;
  }
  return text.split(/\n\s*\n/).filter(s=>s.trim()).map((s,i)=>({title:`Блок ${i+1}`,text:s.trim(),hint:''}));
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
 if((a.length+1)*(b.length+1)>2000000) throw Error('Текст завеликий для перевірки. Вибери коротший блок.');
 const d=Array.from({length:a.length+1},()=>new Uint32Array(b.length+1));
 for(let i=0;i<=a.length;i++)d[i][0]=i;for(let j=0;j<=b.length;j++)d[0][j]=j;
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]!==b[j-1]));
 let i=a.length,j=b.length,changes=[];
 while(i||j){if(i&&j&&a[i-1]===b[j-1]&&d[i][j]===d[i-1][j-1]){i--;j--;continue;}if(i&&j&&d[i][j]===d[i-1][j-1]+1){changes.push(`Заміна: ${a[--i]} → ${b[--j]}`);}else if(i&&d[i][j]===d[i-1][j]+1){changes.push(`Пропущено: ${a[--i]}`);}else{changes.push(`Додано: ${b[--j]}`);}}
 return {score:a.length||b.length?Math.max(0,Math.round(100*(1-d[a.length][b.length]/Math.max(a.length,b.length)))):100,changes:changes.reverse()};
}
export function newProject(name, blocks){return {id:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,name,blocks:blocks.map(b=>({title:String(b.title),text:String(b.text),hint:String(b.hint||''),status:'new',level:0,score:null,attempts:0})),rehearsals:0,presentation:null,created:new Date().toISOString()};}
export function validateProject(p){if(!p||typeof p.name!=='string'||!Array.isArray(p.blocks)||!p.blocks.length||p.blocks.length>500||p.blocks.some(b=>typeof b.title!=='string'||typeof b.text!=='string'||b.text.length>100000))throw Error('Некоректний файл проєкту.');return p;}

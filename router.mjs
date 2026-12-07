// Hash routing is relative to the current static-site path.
export function parseRoute(hash=''){
  if(!hash||hash==='#home')return {page:'home'};
  if(hash==='#projects')return {page:'projects'};
  if(hash==='#account')return {page:'account'};
  const match=/^#project\/([a-zA-Z0-9-]+)$/.exec(hash);
  return match?{page:'project',id:match[1]}:{page:'home',invalid:true};
}
export function authHash(hash=''){
  const params=new URLSearchParams(hash.replace(/^#/, ''));
  return ['access_token','refresh_token','error','error_code','error_description','type','token_hash'].some(k=>params.has(k));
}
export function routeHash(page,id){
  if(page==='project'){
    if(!/^[a-zA-Z0-9-]+$/.test(id||''))throw Error('Некоректний ID проєкту.');
    return '#project/'+id;
  }
  if(!['home','projects','account'].includes(page))throw Error('Некоректний маршрут.');
  return '#'+page;
}

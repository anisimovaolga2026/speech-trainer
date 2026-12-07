import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRoute,routeHash,authHash} from '../router.mjs';
test('home default and explicit',()=>{for(const h of ['', '#home'])assert.deepEqual(parseRoute(h),{page:'home'});});
test('all named pages',()=>{for(const page of ['home','projects','account'])assert.deepEqual(parseRoute(routeHash(page)),{page});});
test('project route round trip',()=>assert.deepEqual(parseRoute(routeHash('project','abc-123')),{page:'project',id:'abc-123'}));
test('invalid paths',()=>{for(const h of ['#x','#project/','#project/a/b','#project/../x','#project/%2F'])assert.equal(parseRoute(h).invalid,true);});
test('invalid project ids rejected',()=>assert.throws(()=>routeHash('project','a/b')));
test('auth callbacks recognized',()=>{for(const h of ['#access_token=abc&type=recovery','#error=access_denied','#token_hash=x','#refresh_token=x'])assert.equal(authHash(h),true);assert.equal(authHash('#project/abc'),false);});

import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from './core.js';
import {restoreDraft} from './storage.js';
function fixture(){
  const state=example('receipt');
  state.background='background';state.music='music';state.people[0].avatar='avatar';
  const images=['sample-0','sample-1','sample-2','sample-3','background','avatar'];
  return {state,assets:[
    ...images.map(id=>({id,name:id+'.png',kind:'image',blob:new Blob(['image'],{type:'image/png'})})),
    {id:'music',name:'music.wav',kind:'audio',blob:new Blob(['music'],{type:'audio/wav'})},
  ]};
}
test('named draft restores every image, music, custom background and full configuration',()=>{
  const saved=fixture(),next=restoreDraft(saved);
  assert.deepEqual(next.state,saved.state);
  assert.equal(next.assets.size,7);
  for(const a of saved.assets)assert.equal(next.assets.get(a.id).blob,a.blob);
  next.state.people[0].name='改变后的名字';
  next.state.items[0].amount='999';
  assert.equal(saved.state.people[0].name,'我');
  assert.equal(saved.state.items[0].amount,'18');
});
test('draft restoration rejects missing or incorrectly typed referenced assets',()=>{
  for(const id of ['sample-0','music','background','avatar']){
    const saved=fixture();saved.assets=saved.assets.filter(a=>a.id!==id);
    assert.throws(()=>restoreDraft(saved),/缺少/);
  }
  const saved=fixture();saved.assets.find(a=>a.id==='music').kind='image';
  assert.throws(()=>restoreDraft(saved));
});
test('draft restoration rejects duplicate assets, unsupported records and invalid configuration',()=>{
  const duplicate=fixture();duplicate.assets.push(duplicate.assets[0]);
  assert.throws(()=>restoreDraft(duplicate));
  const invalid=fixture();invalid.assets[0].blob='not a blob';
  assert.throws(()=>restoreDraft(invalid));
  const badState=fixture();badState.state.items[0].amount='-1';
  assert.throws(()=>restoreDraft(badState));
  assert.throws(()=>restoreDraft(undefined));
});

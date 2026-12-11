import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from './core.js';
import {restoreDraft} from './storage.js';
import {decodeDraftImages} from './draft-images.js';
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
test('missing and invalid assets keep the rest of a draft and survive a second save',()=>{
  const saved=fixture();
  saved.assets=saved.assets.filter(a=>!['sample-0','background','music'].includes(a.id));
  saved.assets.find(a=>a.id==='avatar').blob='not a blob';
  saved.assets.push(saved.assets[0]); // A duplicate must not invalidate the valid copy.
  const restored=restoreDraft(saved);
  assert.deepEqual(restored.state,saved.state);
  assert.deepEqual([...restored.assets.keys()],['sample-1','sample-2','sample-3']);
  assert.deepEqual(restoreDraft({state:restored.state,assets:[...restored.assets.values()]}),restored);
  assert.deepEqual(restoreDraft({state:saved.state}).state,saved.state);
});
test('draft restoration still rejects invalid project settings',()=>{
  const badState=fixture();badState.state.items[0].amount='-1';
  assert.throws(()=>restoreDraft(badState));
  assert.throws(()=>restoreDraft(undefined));
});
test('image recovery skips unreadable files and decodes only referenced images at their needed size',async t=>{
  const saved=fixture();
  const broken=saved.assets.find(a=>a.id==='sample-0').blob;
  const calls=[],closed=[];
  for(let i=0;i<30;i++)saved.assets.push({id:'unused-'+i,kind:'image',blob:new Blob(['unused'],{type:'image/png'})});
  const original=globalThis.createImageBitmap;
  t.after(()=>{
    if(original===undefined)delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap=original;
  });
  globalThis.createImageBitmap=async (source,options)=>{
    calls.push({source,options});
    if(source===broken)throw Error('decode failed');
    return {width:options?.resizeWidth??1800,height:options?.resizeHeight??900,close(){closed.push(this);}};
  };
  const restored=restoreDraft(saved);
  const {images,unavailable}=await decodeDraftImages(restored.state,restored.assets);
  assert.equal(unavailable,1);
  assert.equal(images.size,5);
  assert.equal(images.get('sample-1').width,320);
  assert.equal(images.get('background').width,1400);
  assert.equal(images.get('avatar').width,240);
  assert.equal(closed.length,5);
  assert.equal(calls.length,11);
  assert.equal(restored.assets.size,37);
  assert.equal(restored.assets.get('sample-0').blob,broken);
});

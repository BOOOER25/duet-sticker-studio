import {normalize} from './core.js';
const request = req => new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
const complete = tx => new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('本地保存已取消'));});
export async function openStore(id) {
  const req=indexedDB.open(id,1);req.onupgradeneeded=()=>req.result.createObjectStore('data');
  const db=await request(req);
  db.onversionchange=()=>db.close();
  // A separate shelf preserves the old automatic draft and avoids an upgrade
  // being blocked by another open tab. Shelf failures do not disable autosave.
  let shelfPromise;
  const shelf=()=>shelfPromise??=(async()=>{
    try{
      const req=indexedDB.open(id+'-drafts',1);
      req.onupgradeneeded=()=>{for(const name of ['drafts','draftIndex'])req.result.createObjectStore(name);};
      const value=await request(req);value.onversionchange=()=>value.close();return value;
    }catch(e){shelfPromise=undefined;throw e;}
  })();
  return {
    async get() {return request(db.transaction('data').objectStore('data').get('draft'));},
    async put(state,assets) {
      const tx=db.transaction('data','readwrite');tx.objectStore('data').put({state,assets:[...assets.values()]},'draft');
      await complete(tx);
    },
    async listDrafts() {
      const db=await shelf(),rows=await request(db.transaction('draftIndex').objectStore('draftIndex').getAll());
      return rows.sort((a,b)=>b.savedAt-a.savedAt);
    },
    async saveNamedDraft({name,state,assets,preview,settings}) {
      name=String(name||'').trim();
      if(!name||name.length>40)throw new Error('请输入 1–40 个字的草稿名称');
      const value=restoreDraft({state,assets:[...assets.values()]});
      const id=crypto.randomUUID(),savedAt=Date.now();
      const meta={id,name,savedAt,orders:value.state.items.length,duration:value.state.duration,
        preview:typeof preview==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(preview)?preview:''};
      const db=await shelf(),tx=db.transaction(['drafts','draftIndex'],'readwrite'),done=complete(tx);
      try{
        tx.objectStore('drafts').put({state:value.state,assets:[...value.assets.values()],settings:{
          resolution:settings?.resolution==='1080'?'1080':'720',
          time:Number.isFinite(settings?.time)?Math.max(0,Math.min(value.state.duration,settings.time)):value.state.duration,
        }},id);
        tx.objectStore('draftIndex').put(meta,id);
      }catch(e){tx.abort();await done.catch(()=>{});throw e;}
      await done;return meta;
    },
    async getNamedDraft(id) {
      const db=await shelf();return request(db.transaction('drafts').objectStore('drafts').get(id));
    },
    async removeNamedDraft(id) {
      const db=await shelf(),tx=db.transaction(['drafts','draftIndex'],'readwrite'),done=complete(tx);
      tx.objectStore('drafts').delete(id);tx.objectStore('draftIndex').delete(id);await done;
    },
    async close() {db.close();if(shelfPromise)(await shelfPromise).close();},
  };
}
export function restoreDraft(saved) {
  const state=normalize(saved?.state),records=saved?.assets;
  if(!Array.isArray(records)||records.length>100)throw new Error('草稿素材列表无效，已保留当前内容');
  const assets=new Map();
  for(const a of records){
    if(!a||typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(a.id)||assets.has(a.id)||
      !(a.blob instanceof Blob)||a.blob.size>20*1024*1024||
      !['image','audio'].includes(a.kind)||!a.blob.type.startsWith(a.kind+'/'))throw new Error('草稿素材无效，已保留当前内容');
    assets.set(a.id,a);
  }
  const imageRefs=[state.background,...state.people.map(p=>p.avatar),...state.items.map(x=>x.asset)].filter(Boolean);
  if(imageRefs.some(id=>assets.get(id)?.kind!=='image')||(state.music&&assets.get(state.music)?.kind!=='audio'))
    throw new Error('草稿缺少使用中的图片或音乐，已保留当前内容');
  return {state,assets};
}
export async function pack(state, assets) {
  const records=await Promise.all([...assets.values()].map(async a=>({
    id:a.id,name:a.name,kind:a.kind,
    data:await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(a.blob);}),
  })));
  return new Blob([JSON.stringify({format:'duet-studio',state,assets:records})],{type:'application/json'});
}
export async function unpack(file) {
  if(file.size>80*1024*1024)throw new Error('项目文件不能超过 80 MB');
  const raw=JSON.parse(await file.text());
  if(raw.format!=='duet-studio'||!Array.isArray(raw.assets)||raw.assets.length>100)throw new Error('不是有效的双人素材项目文件');
  const state=normalize(raw.state),assets=new Map();
  for(const a of raw.assets) {
    if(typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(a.id)||assets.has(a.id))throw new Error('素材编号无效或重复');
    if(typeof a.data!=='string'||!/^data:(image\/(?:png|jpeg|webp)|audio\/(?:mpeg|mp3|wav|x-wav|ogg|mp4|webm|aac));base64,[A-Za-z0-9+/=]+$/.test(a.data))throw new Error('素材格式无效，仅支持图片和音频');
    const blob=await(await fetch(a.data)).blob();
    if(blob.size>20*1024*1024)throw new Error('素材超过 20 MB');
    assets.set(a.id,{id:a.id,name:String(a.name||'素材').slice(0,80),kind:blob.type.startsWith('image/')?'image':'audio',blob});
  }
  const refs=[state.background,state.music,...state.people.map(p=>p.avatar),...state.items.map(x=>x.asset)].filter(Boolean);
  if(refs.some(id=>!assets.has(id)))throw new Error('项目文件缺少引用的素材');
  if(state.music&&assets.get(state.music).kind!=='audio')throw new Error('背景音乐格式无效');
  if([state.background,...state.people.map(p=>p.avatar),...state.items.map(x=>x.asset)].filter(Boolean).some(id=>assets.get(id).kind!=='image'))throw new Error('图片素材格式无效');
  return {state,assets};
}

const $=s=>document.querySelector(s);
const savedTime=value=>new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function el(tag,className,text){
  const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;
}
function storageError(error){
  return error?.name==='QuotaExceededError'?'本机存储空间不足，保存未完成。请删除不需要的草稿后重试。':'草稿操作失败，请重试。'+(error?.message||'');
}
export function createDraftBox({getStore,snapshot,load,beforeOpen,canUse,toast}){
  const box=$('#draft-dialog'),save=$('#draft-save-dialog'),form=$('#draft-save-form'),name=$('#draft-name');
  const confirmation=el('dialog','draft-dialog'),heading=el('h2'),message=el('p','note');
  heading.id='draft-confirm-title';confirmation.setAttribute('aria-labelledby',heading.id);
  const actions=el('div','draft-form-actions'),cancel=el('button','','取消'),proceed=el('button','primary');
  cancel.type=proceed.type='button';actions.append(cancel,proceed);confirmation.append(heading,message,actions);document.body.append(confirmation);
  let pendingConfirmation;
  function finishConfirmation(value){
    const resolve=pendingConfirmation;pendingConfirmation=undefined;confirmation.close();resolve?.(value);
  }
  cancel.addEventListener('click',()=>finishConfirmation(false));
  proceed.addEventListener('click',()=>finishConfirmation(true));
  confirmation.addEventListener('cancel',event=>{event.preventDefault();finishConfirmation(false);});
  function ask(title,text,button){
    if(pendingConfirmation)return Promise.resolve(false);
    heading.textContent=title;message.textContent=text;proceed.textContent=button;
    return new Promise(resolve=>{pendingConfirmation=resolve;confirmation.showModal();cancel.focus();});
  }
  let busy=false;
  function available(){if(!getStore()){toast('本机存储尚未就绪，请稍后重试');return false;}return true;}
  function setBusy(value){
    busy=value;
    for(const b of box.querySelectorAll('button'))b.disabled=value;
    for(const b of save.querySelectorAll('button'))b.disabled=value;
    name.disabled=value;
    if(value){$('#draft-error').textContent='';$('#draft-save-error').textContent='';}
  }
  async function refresh(){
    const rows=await getStore().listDrafts(),list=$('#draft-list');
    $('#draft-count').textContent=rows.length?` (${rows.length})`:'';
    list.replaceChildren();
    $('#draft-empty').hidden=rows.length>0;
    for(const row of rows){
      const card=el('article','draft-card'),info=el('div','draft-info'),actions=el('div','draft-actions');
      if(row.preview){const img=el('img','draft-preview');img.src=row.preview;img.alt='';card.append(img);}
      const title=el('h3','',row.name),date=el('time','',`保存于 ${savedTime(row.savedAt)}`);
      date.dateTime=new Date(row.savedAt).toISOString();
      info.append(title,date,el('p','note',`${row.orders} 笔明细 · ${row.duration} 秒`));
      const use=el('button','primary','使用草稿'),remove=el('button','quiet','删除');
      use.type=remove.type='button';use.setAttribute('aria-label',`使用草稿 ${row.name}`);remove.setAttribute('aria-label',`删除草稿 ${row.name}`);
      use.addEventListener('click',async()=>{
        if(busy||!canUse())return;
        if(!await ask('使用草稿',`使用「${row.name}」将替换当前编辑内容。需要保留当前内容时，请先保存到草稿箱。`,'确认使用'))return;
        setBusy(true);
        try{
          const value=await getStore().getNamedDraft(row.id);
          if(!value)throw new Error('这份草稿已不存在，请关闭后重新打开草稿箱');
          const warning=await load(value);
          box.close();toast(`已载入草稿「${row.name}」${warning?'，'+warning:''}`);
        }catch(e){$('#draft-error').textContent=storageError(e);}
        finally{setBusy(false);}
      });
      remove.addEventListener('click',async()=>{
        if(busy||!await ask('删除草稿',`删除本机草稿「${row.name}」？当前正在编辑的内容不受影响。`,'确认删除'))return;
        setBusy(true);
        try{await getStore().removeNamedDraft(row.id);await refresh();toast('草稿已删除');}
        catch(e){$('#draft-error').textContent=storageError(e);}
        finally{setBusy(false);}
      });
      actions.append(use,remove);card.append(info,actions);list.append(card);
    }
  }
  $('#save-draft').addEventListener('click',()=>{
    if(busy||!available()||!canUse())return;
    beforeOpen();name.value='';$('#draft-save-error').textContent='';save.showModal();name.focus();
  });
  $('#open-drafts').addEventListener('click',async()=>{
    if(busy||!available()||!canUse())return;
    beforeOpen();$('#draft-error').textContent='';box.showModal();setBusy(true);
    try{await refresh();}catch(e){$('#draft-error').textContent=storageError(e);}finally{setBusy(false);}
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!available()||!canUse())return;
    const value=name.value.trim();if(!value){$('#draft-save-error').textContent='请先填写草稿名称';name.focus();return;}
    setBusy(true);
    try{
      const current=snapshot();
      await getStore().saveNamedDraft({name:value,...current});
      save.close();toast(`已保存到草稿箱「${value}」`);
    }catch(e){$('#draft-save-error').textContent=storageError(e);return;}
    finally{setBusy(false);}
    // A failed list read must not claim that a successfully stored draft failed.
    try{await refresh();}catch{toast('草稿已保存，列表暂时无法刷新，请稍后重新打开草稿箱');}
  });
  for(const [dialog,button] of [[box,$('#close-drafts')],[save,$('#cancel-save-draft')]]){
    button.addEventListener('click',()=>{if(!busy)dialog.close();});
    dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  }
  return {refresh};
}

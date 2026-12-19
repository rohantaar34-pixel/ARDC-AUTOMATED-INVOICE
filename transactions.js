'use strict';

function setupTransactions({form,receiptFields,render,save,money,formatDate}) {
  const el=id=>document.getElementById(id);
  const dialog=el('historyDialog');
  const id=el('transactionId');
  const key=el('transactionKey');
  const service='ardc-receipts-v2';
  const reconnect='Please reopen ARDC Receipts to save or find transactions.';
  const openDesktop='Open the ARDC Receipts desktop app to save or find transactions.';
  let printOnly=location.hostname!=='127.0.0.1';
  let offlineMessage=printOnly ? openDesktop : 'Opening transactions…';
  let connected=false, saving=false, editing=false, editSnapshot=null;
  let page=1, searchTimer, searchVersion=0;

  function message(text,error=false) {
    el('recordStatus').textContent=text;
    el('recordStatus').classList.toggle('error',error);
  }

  async function api(path,body,method=body?'POST':'GET') {
    let result, data;
    try {
      result=await fetch('/api/'+path,{
        method,
        headers:{'X-Receipt-App':service,'Content-Type':'application/json'},
        body:body?JSON.stringify(body):undefined,
        cache:'no-store'
      });
      // A static preview server has no transaction API. Never fall back to
      // printing an unsaved receipt after a failed save or lost connection.
      if (path==='status' && result.status===404) return {printOnly:true};
      data=await result.json();
    } catch {
      throw new Error(reconnect);
    }
    if (!result.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  }

  function syncControls() {
    const saved=Boolean(id.value);
    const locked=saved && !editing;
    const testing=el('printGuides').checked;
    for (const name of ReceiptData.fields) form.elements[name].disabled=locked || saving;
    el('printGuides').disabled=saving || editing;
    el('printButton').disabled=saving || (!connected && (!saved || editing) && !testing && !printOnly);
    el('printButton').textContent=saving?'Saving…':testing?'Print test with guides':
      editing?'Save & Print':saved?'Reprint':printOnly?'Print only':'Save & Print';
    el('editButton').hidden=!saved || editing;
    el('editButton').disabled=saving || !connected;
    el('saveEditButton').hidden=!editing;
    el('saveEditButton').disabled=saving || !connected;
    el('cancelEditButton').hidden=!editing;
    el('cancelEditButton').disabled=saving;
    el('resetButton').hidden=editing;
    el('resetButton').disabled=saving;
    el('resetButton').textContent=saved?'New receipt':'Clear form';
    el('historyButton').disabled=!connected || saving;
    el('saveStatus').hidden=saved;
  }
  function showStatus() {
    syncControls();
    if (el('printGuides').checked) message('Alignment tests print without saving a transaction.');
    else if (editing) message('Editing transaction #'+id.value+'. Save changes to update this record, or cancel to discard.');
    else if (id.value) message('Transaction #'+id.value+' saved on this computer. Select Edit to make changes, or Reprint.');
    else if (!connected) message(offlineMessage);
    else message('Your transaction stays saved even if you cancel printing.');
  }
  form.addEventListener('input',event=>{
    if (event.target===el('printGuides') || el('recordStatus').classList.contains('error')) showStatus();
  });
  function newDraft() {
    editing=false;
    editSnapshot=null;
    id.value='';
    key.value='';
    showStatus();
  }
  function openRecord(record,statusText='') {
    editing=false;
    editSnapshot=null;
    for (const name of ReceiptData.fields) form.elements[name].value=record.receipt[name] || '';
    id.value=record.id;
    key.value='';
    el('printGuides').checked=false;
    render();
    save();
    showStatus();
    if (statusText) message(statusText);
  }
  function validateCurrent() {
    const receipt=receiptFields();
    const invalid=ReceiptData.fields.find(name=>!form.elements[name].validity.valid);
    const problem=invalid ? [invalid,form.elements[invalid].validationMessage] : ReceiptData.validate(receipt);
    if (problem) {
      const control=form.elements[problem[0]];
      document.querySelector('[data-tab="'+control.closest('section').id+'"]').click();
      control.focus();
      message(problem[1],true);
      return null;
    }
    if (receipt.paymentMethod==='cash') receipt.bank=receipt.checkNo='';
    return receipt;
  }
  async function saveEdits() {
    if (saving || !editing || !connected) return false;
    const receipt=validateCurrent();
    if (!receipt) return false;
    saving=true;
    syncControls();
    message('Saving changes…');
    try {
      const result=await api('transactions/'+id.value,{receipt},'PUT');
      if (!Number.isSafeInteger(result?.id) || result.id<1) throw new Error('Changes could not be confirmed. Try again.');
      openRecord({id:result.id,receipt},'Transaction #'+result.id+' updated.');
      return true;
    } catch (error) {
      message(error.message,true);
      return false;
    } finally {
      saving=false;
      syncControls();
    }
  }

  async function preparePrint() {
    if (saving) return false;
    if (editing) return saveEdits();
    if (id.value || el('printGuides').checked || printOnly) return true;
    if (!connected) return false;
    const receipt=validateCurrent();
    if (!receipt) return false;
    // Persist the retry key before sending so a lost response cannot double-book.
    if (!key.value) key.value=crypto.randomUUID();
    save();
    saving=true;
    syncControls();
    message('Saving transaction…');
    try {
      const result=await api('transactions',{key:key.value,receipt});
      if (!Number.isSafeInteger(result?.id) || result.id<1) throw new Error('Save could not be confirmed. Try again.');
      openRecord({id:result.id,receipt});
      return true;
    } catch (error) {
      message(error.message,true);
      return false;
    } finally {
      saving=false;
      syncControls();
    }
  }

  el('editButton').addEventListener('click',()=>{
    if (saving || !id.value || !connected) return;
    editSnapshot={id:id.value,receipt:receiptFields()};
    editing=true;
    el('printGuides').checked=false;
    showStatus();
    const activeInput=document.querySelector('.section.active input:not([disabled]), .section.active select:not([disabled])');
    activeInput?.focus();
  });
  el('saveEditButton').addEventListener('click',()=>{saveEdits();});
  el('cancelEditButton').addEventListener('click',()=>{
    if (saving || !editing) return;
    const snapshot=editSnapshot;
    if (snapshot) openRecord(snapshot);
    else {editing=false;showStatus();}
  });

  async function restore(recordId) {
    const draft=receiptFields();
    const hasDraft=ReceiptData.fields.some(name=>!['receiptDate','paymentMethod'].includes(name) && draft[name]);
    if (editing && !confirm('Discard your unsaved changes to transaction #'+id.value+' and open transaction #'+recordId+'?')) return;
    if (!id.value && hasDraft && !confirm('Replace your current unsaved draft with transaction #'+recordId+'?')) return;
    try {
      const record=await api('transactions/'+recordId);
      if (!dialog.open) return;
      openRecord(record);
      dialog.close();
      document.querySelector('[data-tab="details"]').click();
      el('printButton').focus();
    } catch (error) {
      el('historyStatus').textContent=error.message;
    }
  }

  function historyRow(record) {
    const row=document.createElement('div');
    row.className='history-row';
    const info=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=record.customer;
    const meta=document.createElement('small');
    const number=record.receiptNo?' · Receipt '+record.receiptNo:'';
    meta.textContent='#'+record.id+number+' · '+formatDate(record.receiptDate)+' · '+(record.method==='check'?'Check':'Cash');
    info.append(name,meta);
    const amount=document.createElement('strong');
    amount.textContent='₱'+money(record.cents/100);
    const open=document.createElement('button');
    open.className='btn';
    open.type='button';
    open.textContent='Open';
    open.setAttribute('aria-label','Open transaction '+record.id);
    open.addEventListener('click',()=>restore(record.id));
    row.append(info,amount,open);
    return row;
  }
  async function list(nextPage) {
    const version=++searchVersion;
    const search=el('historySearch').value.trim();
    const status=el('historyStatus');
    const results=el('historyList');
    results.replaceChildren();
    status.textContent='Loading…';
    el('historyPages').hidden=true;
    try {
      const data=await api('transactions?'+new URLSearchParams({page:nextPage,q:search}));
      if (version!==searchVersion) return;
      page=nextPage;
      results.replaceChildren(...data.rows.map(historyRow));
      status.textContent=data.rows.length?'Open a saved receipt to review or reprint it.':
        search?'No matching transactions.':'No transactions yet. Use Save & Print to record the first receipt.';
      el('historyPages').hidden=page===1 && !data.more;
      el('previousPage').disabled=page===1;
      el('nextPage').disabled=!data.more;
      el('pageLabel').textContent='Page '+page;
    } catch (error) {
      if (version===searchVersion) status.textContent=error.message;
    }
  }
  el('historyButton').addEventListener('click',()=>{
    el('historySearch').value='';
    dialog.showModal();
    list(1);
  });
  el('historySearch').addEventListener('input',()=>{
    searchVersion++;
    clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>list(1),180);
  });
  el('previousPage').addEventListener('click',()=>list(page-1));
  el('nextPage').addEventListener('click',()=>list(page+1));
  el('closeHistory').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{
    searchVersion++;
    clearTimeout(searchTimer);
  });

  function watchWindow() {
    const stream=new EventSource('/api/window');
    stream.onopen=()=>{
      if (connected) return;
      connected=true;
      showStatus();
    };
    stream.onerror=()=>{
      connected=false;
      offlineMessage=reconnect;
      showStatus();
    };
    window.addEventListener('pagehide',()=>stream.close(),{once:true});
  }

  showStatus();
  if (location.hostname==='127.0.0.1') {
    api('status').then(status=>{
      connected=status.service===service;
      printOnly=status.printOnly===true;
      offlineMessage=printOnly ? openDesktop : reconnect;
      if (connected && status.desktop) {
        watchWindow();
        window.addEventListener('pageshow',event=>{if (event.persisted) watchWindow();});
      }
      showStatus();
    }).catch(()=>{
      offlineMessage=openDesktop;
      showStatus();
    });
  }
  return {newDraft,preparePrint};
}

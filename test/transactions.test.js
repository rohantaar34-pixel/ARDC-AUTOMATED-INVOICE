'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createServer}=require('../server');

const receipt={
  receiptNo:'00042',receiptDate:'2026-12-17',receivedFrom:"O'Neil & Sons",
  paymentMethod:'check',bank:'Bank',checkNo:'000123',totalSales:'21,005,624.64',
  vatExempt:'21005624.64',withholding:'375100',amountDue:'1,234.05'
};
const headers={'X-Receipt-App':'ardc-receipts-v2','Content-Type':'application/json'};

async function start(t,options) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ardc-test-'));
  const file=path.join(folder,'transactions.sqlite');
  let server;
  const stop=()=>new Promise(resolve=>server.close(resolve));
  const launch=async ()=>{
    server=createServer(file,options);
    await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve));
  };
  await launch();
  t.after(async ()=>{
    await stop();
    fs.unlinkSync(file);
    fs.rmdirSync(folder);
  });
  const request=(pathname,options={})=>fetch('http://127.0.0.1:'+server.address().port+pathname,{headers,...options});
  const post=(receipt,key=randomUUID())=>request('/api/transactions',{method:'POST',body:JSON.stringify({receipt,key})});
  const read=async (suffix='')=>(await request('/api/transactions'+suffix)).json();
  return {request,post,read,server,restart:async()=>{await stop();await launch();}};
}

test('the desktop service survives reloads and closes after its last window',async t=>{
  const {request,server}=await start(t,{desktop:true,startupMs:1500,graceMs:100});
  const status=await (await request('/api/status')).json();
  assert.equal(status.desktop,true);
  const open=async()=>{
    const window=await request('/api/window',{headers:{Accept:'text/event-stream'}});
    assert.equal(window.status,200);
    return window.body;
  };
  const first=await open();
  const second=await open();
  await first.cancel();
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.ok(server.listening);
  await second.cancel();
  const reload=await open();
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.ok(server.listening);
  const closed=new Promise(resolve=>server.once('close',resolve));
  await reload.cancel();
  await closed;
  assert.equal(server.listening,false);
});

test('the desktop service exits when no form opens',async t=>{
  const {server}=await start(t,{desktop:true,startupMs:50});
  await new Promise(resolve=>server.once('close',resolve));
  assert.equal(server.listening,false);
});

test('a receipt survives restart, retries and duplicate preprinted numbers',async t=>{
  const {request,post,read,restart}=await start(t);
  assert.deepEqual((await read()).rows,[]);
  const key=randomUUID();
  const attempts=await Promise.all([post(receipt,key),post(receipt,key)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,201]);
  assert.deepEqual(await attempts[0].json(),{id:1});
  assert.equal((await post(receipt)).status,409);
  assert.equal((await post({...receipt,receiptNo:'other'},key)).status,409);
  await restart();
  const {rows}=await read('?q=neil');
  assert.equal(rows.length,1);
  assert.equal(rows[0].cents,123405);
  assert.equal(rows[0].receiptNo,'00042');
  const saved=(await read('/1')).receipt;
  for (const [field,value] of Object.entries(receipt)) assert.equal(saved[field],value);
  for (const field of ['vatAmount','netSales','discount','totalDue','vatableSales','zeroRated',
    'vatBottom','salesBottom','amountNumeric','amountWords']) assert.equal(saved[field],'');
  assert.equal((await read('?q=00042')).rows.length,1);
  assert.equal((await request('/api/transactions/2')).status,404);
});

test('invalid receipts and foreign requests never change history',async t=>{
  const {request,post,read}=await start(t);
  for (const invalid of [{receivedFrom:''},{receiptDate:'2026-02-30'},{paymentMethod:'invalid'},
    {amountDue:''},{amountDue:'0'},{totalSales:'0.003'},{salesBottom:'10,00'},
    {zeroRated:'-5'},{vatAmount:'NaN'},{amountNumeric:'1.111'}]) {
    assert.equal((await post({...receipt,...invalid})).status,400);
  }
  assert.equal((await request('/api/transactions',{headers:{}})).status,403);
  assert.equal((await request('/api/transactions',{headers:{...headers,Origin:'https://example.org'}})).status,403);
  for (const route of ['/server.js','/receipts.sqlite','/../receipts.sqlite']) {
    assert.equal((await request(route)).status,404);
  }
  assert.equal((await read()).rows.length,0);
});

test('every amount is independent, including explicit zeros, words and both totals',async t=>{
  const {post,read}=await start(t);
  const inputs={...receipt,vatAmount:'0',netSales:'99',discount:'1500',totalDue:'15.41',
    vatableSales:'3.00',zeroRated:'.02',vatBottom:'124.25',salesBottom:'44.99',
    amountNumeric:'77.88',amountWords:'Seventy seven and 88/100'};
  assert.equal((await post(inputs)).status,201);
  const saved=(await read('/1')).receipt;
  for (const [field,value] of Object.entries(inputs)) assert.equal(saved[field],value);
  assert.equal((await read()).rows[0].cents,123405);
});

test('cash receipts omit stale check details and paginate',async t=>{
  const {post,read}=await start(t);
  for (let i=0;i<21;i++) {
    assert.equal((await post({...receipt,receiptNo:'',paymentMethod:'cash',amountDue:'0.01'})).status,201);
  }
  const page=await read();
  assert.equal(page.more,true);
  assert.equal(page.rows.length,20);
  assert.equal(page.rows[0].id,21);
  assert.equal(page.rows[0].cents,1);
  assert.equal((await read('?page=2')).rows.length,1);
  const saved=(await read('/1')).receipt;
  assert.equal(saved.bank,'');
  assert.equal(saved.checkNo,'');
  assert.equal(saved.amountDue,'0.01');
});

test('a saved receipt can be edited in place without changing its transaction ID',async t=>{
  const {request,post,read,restart}=await start(t);
  assert.equal((await post(receipt)).status,201);
  assert.equal((await post({...receipt,receiptNo:'00043',receivedFrom:'Second Customer'})).status,201);

  const put=(recordId,data,options={})=>request('/api/transactions/'+recordId,
    {method:'PUT',body:JSON.stringify({receipt:data}),...options});

  const updated={...receipt,receivedFrom:'Updated Customer',cashier:'Jane Doe',
    paymentMethod:'cash',amountDue:'2,500.50'};
  const res=await put(1,updated);
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{id:1});

  // Duplicate receipt number belonging to another transaction is rejected, while keeping own number succeeds.
  assert.equal((await put(1,{...updated,receiptNo:'00043'})).status,409);
  assert.equal((await put(999,updated)).status,404);
  assert.equal((await put(1,{...updated,amountDue:'0'})).status,400);
  assert.equal((await put(1,updated,{headers:{}})).status,403);

  await restart();
  const saved=(await read('/1')).receipt;
  assert.equal(saved.receivedFrom,'Updated Customer');
  assert.equal(saved.cashier,'Jane Doe');
  assert.equal(saved.receiptNo,'00042');
  assert.equal(saved.paymentMethod,'cash');
  assert.equal(saved.bank,'');
  assert.equal(saved.checkNo,'');
  assert.equal(saved.amountDue,'2,500.50');
  const {rows}=await read('?q=Updated');
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,1);
  assert.equal(rows[0].cents,250050);
});

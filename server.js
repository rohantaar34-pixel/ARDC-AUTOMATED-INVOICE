'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {DatabaseSync} = require('node:sqlite');
const ReceiptData = require('./receipt-data');

const host = '127.0.0.1';
const port = 43127;
const service = 'ardc-receipts-v2';
const files = new Map([
  ['/GENERATE.html','text/html'], ['/style.css','text/css'], ['/receipt-guide.svg','image/svg+xml'],
  ['/app.js','text/javascript'], ['/receipt-data.js','text/javascript'], ['/transactions.js','text/javascript']
]);

function openLedger(filename) {
  fs.mkdirSync(path.dirname(filename), {recursive:true, mode:0o700});
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      receipt_no TEXT COLLATE NOCASE UNIQUE,
      receipt_date TEXT NOT NULL,
      customer TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK(payment_method IN ('cash','check')),
      amount_centavos INTEGER NOT NULL CHECK(amount_centavos>0),
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
  `);
  return db;
}

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

async function readRecord(req,{requireKey=true}={}) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415,'Send JSON.');
  const chunks=[];
  let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>65536) fail(413,'The receipt is too large to save.');
    chunks.push(chunk);
  }
  let body;
  try { body=JSON.parse(Buffer.concat(chunks).toString()); }
  catch { fail(400,'Invalid JSON.'); }
  if (requireKey && (typeof body?.key!=='string' || !/^[a-f0-9-]{36}$/i.test(body.key))) fail(400,'Invalid transaction key.');
  const data={};
  for (const field of ReceiptData.fields) {
    const value=body.receipt?.[field] ?? '';
    if (typeof value!=='string' || value.length>2000) fail(400,'Invalid or oversized field: '+field);
    data[field]=value.trim();
  }
  const problem=ReceiptData.validate(data);
  if (problem) fail(400,problem[1]);
  if (data.paymentMethod==='cash') data.bank=data.checkNo='';
  return {key:body.key,data};
}

function record(db,{key,data}) {
  const snapshot=JSON.stringify(data);
  const amount=ReceiptData.dueCentavos(data);
  const result=db.prepare(`
    INSERT INTO transactions
      (request_id,receipt_no,receipt_date,customer,payment_method,amount_centavos,details_json)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
  `).run(key,data.receiptNo || null,data.receiptDate,data.receivedFrom,data.paymentMethod,amount,snapshot);
  // A repeated request after a lost response must return the same transaction.
  const row=db.prepare('SELECT id,details_json FROM transactions WHERE request_id=?').get(key);
  if (!row) fail(409,'That receipt number is already recorded. Check transaction history.');
  if (row.details_json!==snapshot) fail(409,'This draft was already saved. Open History to review it or start a new receipt.');
  return {id:row.id,created:result.changes===1};
}

function updateRecord(db,recordId,data) {
  const existing=db.prepare('SELECT id FROM transactions WHERE id=?').get(recordId);
  if (!existing) fail(404,'Transaction not found.');
  if (data.receiptNo) {
    const duplicate=db.prepare('SELECT id FROM transactions WHERE receipt_no=? AND id<>?').get(data.receiptNo,recordId);
    if (duplicate) fail(409,'That receipt number is already recorded. Check transaction history.');
  }
  const snapshot=JSON.stringify(data);
  const amount=ReceiptData.dueCentavos(data);
  try {
    db.prepare(`
      UPDATE transactions
      SET receipt_no=?, receipt_date=?, customer=?, payment_method=?, amount_centavos=?, details_json=?
      WHERE id=?
    `).run(data.receiptNo || null,data.receiptDate,data.receivedFrom,data.paymentMethod,amount,snapshot,recordId);
  } catch (err) {
    if (err.errcode===2067 || /UNIQUE constraint/i.test(err.message)) {
      fail(409,'That receipt number is already recorded. Check transaction history.');
    }
    throw err;
  }
  return {id:existing.id};
}

function list(db,query) {
  const term=query.get('q')?.trim() || '';
  const page=Number(query.get('page') || 1);
  if (term.length>200 || !Number.isInteger(page) || page<1 || page>1000000) fail(400,'Invalid search.');
  const rows=db.prepare(`
    SELECT id,receipt_no AS receiptNo,receipt_date AS receiptDate,customer,
           payment_method AS method,amount_centavos AS cents
    FROM transactions
    WHERE ?='' OR instr(lower(customer),lower(?)) OR instr(lower(receipt_no),lower(?))
          OR instr(receipt_date,?) OR CAST(id AS TEXT)=?
    ORDER BY id DESC LIMIT 21 OFFSET ?
  `).all(term,term,term,term,term,(page-1)*20);
  return {rows:rows.slice(0,20),more:rows.length>20};
}

function createServer(filename,{desktop=false,startupMs=90000,graceMs=10000}={}) {
  const db=openLedger(filename);
  // One local event stream per window. A minimized or idle form can stay open
  // all day without having to keep a browser timer running.
  let windows=0, shutdown;
  function closeWhenIdle(delay) {
    clearTimeout(shutdown);
    if (desktop && !windows) shutdown=setTimeout(()=>server.close(),delay);
  }
  const server=http.createServer(async (req,res)=>{
    function reply(status,data) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    }
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    try {
      const authority=host+':'+req.socket.localPort;
      const origin='http://'+authority;
      if (req.headers.host!==authority || (req.headers.origin && req.headers.origin!==origin)) fail(403,'Local access only.');
      const url=new URL(req.url,origin);
      const route=url.pathname;
      const get=req.method==='GET';
      if (get && (route==='/' || route==='/index.html')) {
        res.writeHead(302,{Location:'/GENERATE.html'});
        return res.end();
      }
      if (get && files.has(route)) {
        const contents=fs.readFileSync(path.join(__dirname,route.slice(1)));
        res.writeHead(200,{'Content-Type':files.get(route)+'; charset=utf-8'});
        return res.end(contents);
      }
      if (get && route==='/api/status') {
        closeWhenIdle(startupMs);
        return reply(200,{service,desktop});
      }
      if (desktop && get && route==='/api/window' && req.headers.accept==='text/event-stream') {
        clearTimeout(shutdown);
        windows++;
        res.once('close',()=>{
          windows--;
          closeWhenIdle(graceMs);
        });
        res.writeHead(200,{'Content-Type':'text/event-stream'});
        res.write(': connected\n\n');
        return;
      }
      if (!route.startsWith('/api/')) fail(404,'Not found.');
      if (req.headers['x-receipt-app']!==service) fail(403,'Open the local receipt application.');
      if (route==='/api/transactions') {
        if (get) return reply(200,list(db,url.searchParams));
        if (req.method==='POST') {
          const result=record(db,await readRecord(req));
          return reply(result.created ? 201 : 200,{id:result.id});
        }
      }
      if (/^\/api\/transactions\/[1-9]\d*$/.test(route)) {
        const recordId=Number(route.split('/').pop());
        if (get) {
          const row=db.prepare('SELECT id,details_json,amount_centavos FROM transactions WHERE id=?').get(recordId);
          if (row) return reply(200,{id:row.id,receipt:ReceiptData.manualFields(JSON.parse(row.details_json),row.amount_centavos)});
        }
        if (req.method==='PUT') {
          const {data}=await readRecord(req,{requireKey:false});
          return reply(200,updateRecord(db,recordId,data));
        }
      }
      fail(404,'Transaction not found.');
    } catch (err) {
      if (!err.status) console.error('Receipt service error',err.code || err.name);
      reply(err.status || 500,{error:err.status ? err.message : 'SQLite could not complete the request. Check disk space and file access.'});
    }
  });
  server.once('listening',()=>closeWhenIdle(startupMs));
  server.once('close',()=>{
    clearTimeout(shutdown);
    db.close();
  });
  return server;
}

if (require.main===module) {
  const base=process.env.LOCALAPPDATA || path.join(os.homedir(),'.local','share');
  const filename=path.join(base,'ARDC Receipts','receipts.sqlite');
  const url='http://'+host+':'+port;
  const desktop=process.argv.includes('--desktop');
  function openApp() {
    if (desktop) {
      // The desktop launcher waits for this before opening the receipt window.
      console.log(port);
      return;
    }
    console.log('Open '+url+'/GENERATE.html');
    if (process.argv.includes('--open') && process.platform==='win32') {
      const browser=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url+'/GENERATE.html'],{stdio:'ignore',windowsHide:true});
      browser.on('error',()=>console.error('Open the address above in Chrome.'));
      browser.unref();
    }
  }
  const server=createServer(filename,{desktop});
  server.on('error',async err=>{
    server.close();
    if (err.code==='EADDRINUSE') {
      try {
        const res=await fetch(url+'/api/status',{signal:AbortSignal.timeout(2000),redirect:'error'});
        if ((await res.json()).service===service) return openApp();
      } catch {}
    }
    if (desktop) console.log('UNAVAILABLE');
    console.error('Unable to start the local receipt service.',err.code);
    process.exitCode=1;
  });
  server.listen(port,host,()=>{
    if (!desktop) {
      console.log('ARDC Receipts | Keep this window open while using the form.');
      console.log('SQLite file: '+filename);
    }
    openApp();
  });
}

module.exports={createServer};

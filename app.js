(() => {
  'use strict';
  const form = document.getElementById('receipt-form');
  const $ = id => document.getElementById(id);
  const storageKey = 'ardc-receipt-form-v1';
  // The earlier layout saved offsets by array index against a different grid.
  const positionStorageKey = 'ardc-receipt-positions-v2';
  const printProfileStorageKey = 'ardc-receipt-print-profiles-v1';
  let fieldPositions = {};
  let printProfiles = {};
  let activeCalibration = 'original';
  let scanUrl = null;
  const money = n => Number.isFinite(n) ? n.toLocaleString('en-PH', {minimumFractionDigits:2,maximumFractionDigits:2}) : '0.00';
  const number = name => Math.max(0, Number(form.elements[name].value) || 0);
  const get = name => String(form.elements[name]?.value || '').trim();

  // Full sheet in the supplied photo. Convert each axis separately to paper mm.
  const photo = { width:1647, height:1105 };
  // The first L3250 test landed 0.85 mm low at row 1 (33.9 mm) and
  // 3.6 mm low at row 12 (101.6 mm). The right column drifted right
  // by about 2% of its distance from the left edge. Keep the paper,
  // manual offsets and test ruler in physical mm.
  // Both payment boxes are level, 106.06 mm below the map origin.
  // The follow-up print was uniformly 2 mm low, including the payment boxes.
  const epsonMap = {width:196, height:134.4, top:0.48-2, paymentBoxY:106.06};
  const field = (id,label,left,right,centerY,type='text',height=26) =>
    ({id,label,left,right,centerY,type,height});
  // The thin rule inside Amount separates whole pesos from centavos.
  function row(id,label,centerY,divider) {
    return {...field(id,label,divider-145,divider+58,centerY,'money'),divider};
  }
  const layout = [
    row('totalSales','Total Sales (top)',267.5,437),
    row('vatAmount','Less VAT',304,437.5),
    row('netSales','Total after VAT',344,438),
    row('discount','SC/PWD Discount',379.5,438),
    row('totalDue','Total Due',419.5,438.5),
    row('withholding','Withholding Tax',468.5,439),
    row('amountDue','Amount Due',517,439),
    // Two unlabeled rows on the paper are intentionally empty.
    row('vatableSales','Vatable Sales',663,439.5),
    row('vatExempt','VAT Exempt Sales',703,439.5),
    row('zeroRated','Zero Rated Sales',734.5,440),
    row('vatBottom','VAT Amount (bottom)',766,440),
    row('salesBottom','Total Sales (bottom)',802,440),
    field('checkCheck','Check checkbox',27,43,869,'check',16),
    field('cashCheck','Cash checkbox',255,271,874,'check',16),
    field('bank','Bank',76,246,905),
    field('checkNo','Check No.',351,499,911),
    field('receiptDate','Date',1370,1626,362,'center',31),
    field('receivedFrom','Received From',692,1626,414,'text',31),
    field('customerTin','Customer TIN',628,1626,453,'text',29),
    field('address','Address',695,1480,489,'text',28),
    field('businessStyle','Business Style',718,1513,523.5),
    field('amountWords','Amount in Words',540,1558,556.5),
    field('amountNumeric','Amount in Figures',552,717,590,'center'),
    field('paymentFor','Payment For',1002,1623,591),
    field('seniorTin','Senior Citizen TIN',538,908,696,'text',32),
    field('oscaId','OSCA/PWD ID',537,721,773,'text',32),
    field('cashier','Cashier',1216,1607,718,'center',31),
    field('invoiceStrike','Strike through OFFICIAL RECEIPT',514,869,336.5,'invoiceLine',36),
    field('invoiceWord','INVOICE word',883,1025,336.5,'invoiceWord',36)
  ];


  function formatDate(value) {
    if (!value) return '';
    const [year,month,day] = value.split('-');
    return [month,day,year].join('/');
  }
  function receiptFields() {
    return Object.fromEntries(ReceiptData.fields.map(key=>[key,get(key)]));
  }
  function values() {
    const data=receiptFields();
    data.receiptDate=formatDate(data.receiptDate);
    for (const name of ReceiptData.amounts) data[name]=ReceiptData.formatAmount(data[name]);
    if (data.paymentMethod!=='check') data.bank=data.checkNo='';
    data.cashCheck=data.paymentMethod==='cash';
    data.checkCheck=data.paymentMethod==='check';
    return data;
  }
  const mmPerPoint = 25.4 / 72;
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = '100px Arial, sans-serif';

  function svg(tag,attributes) {
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [name,value] of Object.entries(attributes)) node.setAttribute(name,value);
    return node;
  }
  function limitOffset(value) {
    return Math.max(-25,Math.min(25,Number(value)||0));
  }
  function paperSize() {
    const dimension = (name,fallback) => form.elements[name].validity.valid ? number(name) : fallback;
    return {width:dimension('paperWidth',200),height:dimension('paperHeight',140)};
  }
  // A known distance makes printer scaling visible before adjusting offsets.
  function testRuler(width) {
    const ruler=svg('g',{transform:'translate('+((width-100)/2)+' 12)'});
    const label=svg('text',{x:50,y:-3,'font-size':3,'text-anchor':'middle'});
    label.textContent='Alignment test · 100 mm between marks';
    ruler.append(label,svg('path',{d:'M0 -2V2 M0 0H100 M100 -2V2',stroke:'currentColor','stroke-width':0.2}));
    return ruler;
  }
  function makeContent(data,width,height) {
    preview.setAttribute('viewBox','0 0 '+width+' '+height);
    const calibrated=get('calibration')==='epson' && width===200 && height===140;
    const map=calibrated ? epsonMap : {width,height,top:0};
    const sx=map.width/photo.width, sy=map.height/photo.height;
    const paper=$('previewPaper');
    paper.style.backgroundSize=map.width+'mm '+map.height+'mm';
    paper.style.backgroundPosition='0 '+map.top+'mm';
    const source=scanUrl ? 'Photo' : 'Traced outline';
    $('previewSource').textContent=source+' · '+(calibrated?'Epson L3250 · raised 2 mm':'Original spacing')+' · Preview only';
    const dx=limitOffset(get('offsetX')), dy=limitOffset(get('offsetY'));
    const textScale=Number(get('fontScale'))||1;
    const warnings=[];
    const layer=svg('g',{transform:'translate('+dx+' '+dy+')'});

    for (const {id,label,left,right,centerY,type,divider,height:boxHeight} of layout) {
      if ((type==='invoiceLine' || type==='invoiceWord') && get('headingMode')==='plain') continue;
      const shift=fieldPositions[id] || {};
      const x=left*sx+limitOffset(shift.x);
      const baseY=calibrated && type==='check' ? map.paymentBoxY : centerY*sy;
      const y=map.top+baseY+limitOffset(shift.y);
      const w=(right-left)*sx, h=boxHeight*sy;
      const group=svg('g',{'data-field':id,transform:'translate('+x+' '+y+')'});
      const guide=svg('rect',{class:id===$('alignField').value?'guide selected':'guide',
        x:0,y:-h/2,width:w,height:h});
      const title=svg('title',{});
      title.textContent=label;
      guide.append(title);
      group.append(guide);
      layer.append(group);
      function checkBounds(start,end) {
        if (x+dx+start<0 || x+dx+end>width || y+dy-h/2<0 || y+dy+h/2>height) {
          warnings.push(label+' extends beyond the paper.');
        }
      }
      if (type==='invoiceLine') {
        // The black title is preprinted. Let the strike line be calibrated
        // independently because different printers can shift it vertically.
        group.append(svg('path',{d:'M0 0 H'+w,stroke:'#1266b4','stroke-width':8*sy}));
        checkBounds(0,w);
        continue;
      }
      if (type==='invoiceWord') {
        const word=svg('text',{x:0,y:(350-centerY)*sy,fill:'#1266b4',
          'font-size':h,'font-weight':700,textLength:w,lengthAdjust:'spacingAndGlyphs'});
        word.textContent='INVOICE';
        group.append(word);
        checkBounds(0,w);
        continue;
      }
      const value=data[id];
      if (!value) continue;
      if (type==='check') {
        checkBounds(0,w);
        group.append(svg('path',{d:'M0 0 L'+w*0.35+' '+h*0.4+' L'+w+' '+(-h*0.45),
          stroke:'currentColor','stroke-width':0.32,fill:'none'}));
        continue;
      }

      // In this SVG, one user unit is one printed millimeter. Keep entries on
      // their single ruled lines, including descriptions pasted with line breaks.
      const parts=type==='money' ? value.split('.') : [value.replace(/\s+/g,' ')];
      const span=type==='money' ? (divider-left-8)*sx : w;
      const naturalWidth=measure.measureText(parts[0]).width/100;
      const normalSize=(type==='money'?9:10)*mmPerPoint*textScale;
      // Reserve space below the baseline for descenders on the closely ruled lines.
      const maxSize=type==='money'?h*1.06:h;
      const size=Math.min(normalSize,maxSize,span/naturalWidth);
      const baseline=size*(type==='money'?0.31:0.25);
      const textWidth=naturalWidth*size;
      const start=type==='center'?(w-textWidth)/2:0;
      if (type==='money') checkBounds(span-textWidth,(divider-left+33)*sx+size*0.56);
      else checkBounds(start,start+textWidth);
      if (size<6.5*mmPerPoint) warnings.push(label+' is very small. Shorten the entry if possible.');
      function addText(content,at,anchor) {
        const text=svg('text',{x:at,y:baseline,'font-size':size,'text-anchor':anchor});
        text.textContent=content;
        group.append(text);
      }
      if (type==='money') {
        addText(parts[0],span,'end');
        addText(parts[1],(divider-left+33)*sx,'middle');
      } else if (type==='center') addText(parts[0],w/2,'middle');
      else addText(parts[0],0,'start');
    }
    preview.replaceChildren(layer);
    paper.classList.toggle('guides-visible',$('showGuides').checked);
    const invalid=ReceiptData.amountError(receiptFields());
    if (invalid) warnings.unshift($(invalid[0]).labels[0].textContent+' — '+invalid[1]);
    $('placementWarning').textContent=warnings.join(' ');
    // Share the entries and blue heading marks, leaving the traced form on screen.
    document.querySelectorAll('.print-sheet .paper').forEach(paper=>{
      const copy=preview.cloneNode(true);
      copy.removeAttribute('id');
      if ($('printGuides').checked && width>=110 && height>=80) copy.append(testRuler(width));
      paper.replaceChildren(copy);
    });
  }
  function fitPreview() {
    const holder=$('paperHolder'),paper=$('previewPaper');
    const scale=Math.min(1,(holder.clientWidth||paper.offsetWidth)/paper.offsetWidth);
    paper.style.transform='scale('+scale+')';
    holder.style.height=Math.ceil(paper.offsetHeight*scale)+'px';
  }
  function render() {
    const {width,height}=paperSize();
    const size=width+'mm '+height+'mm';
    document.documentElement.style.setProperty('--paper-width',width+'mm');
    document.documentElement.style.setProperty('--paper-height',height+'mm');
    $('pageSize').textContent='@page { size: '+size+'; margin: 0; }';
    $('previewSize').textContent=width+' × '+height+' mm';
    makeContent(values(),width,height);
    document.body.classList.remove('print-original','print-duplicate','print-both');
    document.body.classList.add('print-'+get('copies'));
    document.body.classList.toggle('print-guides',$('printGuides').checked);
    $('previewCopy').textContent={both:'Original + Duplicate',original:'Original only',duplicate:'Duplicate only'}[get('copies')];
    fitPreview();
  }
  function save() {
    const data={};
    [...form.elements].forEach(el => {if(el.name)data[el.name]=el.value;});
    try {localStorage.setItem(storageKey,JSON.stringify(data));$('saveStatus').textContent=data.transactionId?'':'Draft in this browser';}
    catch {$('saveStatus').textContent='Local saving unavailable';}
    savePrintProfile();
  }
  function savePrintProfile(name=activeCalibration) {
    printProfiles[name]={offsetX:$('offsetX').value,offsetY:$('offsetY').value,
      fontScale:$('fontScale').value,fieldPositions:{...fieldPositions}};
    try {localStorage.setItem(printProfileStorageKey,JSON.stringify(printProfiles));} catch {}
  }
  function savePositions() {
    savePrintProfile();
  }
  function applyPrintProfile(name) {
    const profile=printProfiles[name] || {};
    $('offsetX').value=profile.offsetX ?? '0';
    $('offsetY').value=profile.offsetY ?? '0';
    $('fontScale').value=profile.fontScale ?? '1';
    fieldPositions={...(profile.fieldPositions || {})};
  }
  function selectField() {
    const shift=fieldPositions[$('alignField').value]||{x:0,y:0};
    $('fieldOffsetX').value=shift.x;
    $('fieldOffsetY').value=shift.y;
    render();
  }
  function changeFieldPosition() {
    fieldPositions[$('alignField').value]={
      x:limitOffset($('fieldOffsetX').value),
      y:limitOffset($('fieldOffsetY').value)
    };
    savePositions();render();
  }
  function setToday() {
    const now=new Date(),local=new Date(now.getTime()-now.getTimezoneOffset()*60000);
    form.elements.receiptDate.value=local.toISOString().slice(0,10);
  }
  function load() {
    try {
      const data=ReceiptData.manualFields(JSON.parse(localStorage.getItem(storageKey)||'{}'));
      Object.entries(data).forEach(([name,value]) => {if(form.elements[name])form.elements[name].value=value;});
    } catch {}
    try {fieldPositions=JSON.parse(localStorage.getItem(positionStorageKey)) || {};} catch {fieldPositions={};}
    try {printProfiles=JSON.parse(localStorage.getItem(printProfileStorageKey)) || {};} catch {printProfiles={};}
    activeCalibration=get('calibration')==='epson'?'epson':'original';
    const normalizePositions=positions=>{
      const normalized={...(positions || {})};
      // Keep adjustments made with the older combined heading control.
      if (normalized.invoiceHeading) {
        normalized.invoiceStrike ||= {...normalized.invoiceHeading};
        normalized.invoiceWord ||= {...normalized.invoiceHeading};
        delete normalized.invoiceHeading;
      }
      return normalized;
    };
    for (const profile of Object.values(printProfiles)) profile.fieldPositions=normalizePositions(profile.fieldPositions);
    // Move the existing printer settings into its matching profile.
    if (!printProfiles[activeCalibration]) {
      printProfiles[activeCalibration]={offsetX:$('offsetX').value,offsetY:$('offsetY').value,
        fontScale:$('fontScale').value,fieldPositions:normalizePositions(fieldPositions)};
    }
    printProfiles.original ||= {offsetX:'0',offsetY:'0',fontScale:'1',fieldPositions:{}};
    printProfiles.epson ||= {offsetX:'0',offsetY:'0',fontScale:'1',fieldPositions:{}};
    applyPrintProfile(activeCalibration);
    savePrintProfile();
    if (!get('receiptDate')) setToday();
  }
  document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click',() => {
    document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b===button));
    document.querySelectorAll('.section').forEach(s=>s.classList.toggle('active',s.id===button.dataset.tab));
  }));
  layout.forEach(({label,id})=>$('alignField').append(new Option(label,id)));
  $('alignField').value='receiptDate';
  $('alignField').addEventListener('change',selectField);
  $('resetField').addEventListener('click',() => {delete fieldPositions[$('alignField').value];savePositions();selectField();});
  const preview=$('previewContent');
  let drag=null;
  preview.addEventListener('pointerdown',event=>{
    const group=event.target.closest('[data-field]');
    if (!group || !$('showGuides').checked || event.button!==0 || drag) return;
    event.preventDefault();
    preview.setPointerCapture(event.pointerId);
    $('alignField').value=group.dataset.field;
    selectField();
    // Invert the preview transform so dragging works at any browser width.
    const inverse=preview.getScreenCTM().inverse();
    const start=new DOMPoint(event.clientX,event.clientY).matrixTransform(inverse);
    drag={pointerId:event.pointerId,inverse,start,x:Number($('fieldOffsetX').value),y:Number($('fieldOffsetY').value)};
  });
  preview.addEventListener('pointermove',event=>{
    if (drag?.pointerId!==event.pointerId) return;
    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(drag.inverse);
    const tenth=value=>Math.round(limitOffset(value)*10)/10;
    fieldPositions[$('alignField').value]={
      x:tenth(drag.x+point.x-drag.start.x),y:tenth(drag.y+point.y-drag.start.y)
    };
    selectField();
  });
  preview.addEventListener('lostpointercapture',()=>{
    drag=null;
    savePositions();
  });
  function setScan(file) {
    if (scanUrl) URL.revokeObjectURL(scanUrl);
    scanUrl=file ? URL.createObjectURL(file) : null;
    $('previewPaper').style.backgroundImage=scanUrl ? 'url("'+scanUrl+'")' : '';
    $('removeScan').hidden=!scanUrl;
    if (scanUrl) $('showGuides').checked=true;
    render();
  }
  $('scanUpload').addEventListener('change',event=>setScan(event.target.files[0]));
  $('removeScan').addEventListener('click',()=>{
    $('scanUpload').value='';
    setScan(null);
  });
  $('alignDetails').addEventListener('toggle',()=>{
    if ($('alignDetails').open) $('showGuides').checked=true;
    render();
  });
  form.addEventListener('input',event=>{
    if (event.target===$('fieldOffsetX') || event.target===$('fieldOffsetY')) return changeFieldPosition();
    render();
    if (event.target.name) save();
  });
  $('calibration').addEventListener('change',()=>{
    const next=get('calibration')==='epson'?'epson':'original';
    if (next===activeCalibration) return;
    savePrintProfile(activeCalibration);
    activeCalibration=next;
    applyPrintProfile(activeCalibration);
    selectField();
    render();
    save();
  });
  form.addEventListener('submit',event=>event.preventDefault());
  $('showGuides').addEventListener('change',()=>{
    if ($('showGuides').checked) {
      document.querySelector('[data-tab="print"]').click();
      $('alignDetails').open=true;
    }
    render();
  });
  $('printButton').addEventListener('click',async ()=>{
    const problem=ReceiptData.amountError(receiptFields());
    if (problem) {
      document.querySelector('[data-tab="amounts"]').click();
      $(problem[0]).focus();
      return;
    }
    const invalid=document.querySelector('#print input:invalid');
    if (invalid) {
      document.querySelector('[data-tab="print"]').click();
      invalid.closest('details')?.setAttribute('open','');
      invalid.reportValidity();
      return;
    }
    if (!await transactions.preparePrint()) return;
    render();
    window.print();
  });
  $('resetButton').addEventListener('click',() => {
    if (!get('transactionId') && !confirm('Clear this draft? Saved transactions and print settings will be kept.')) return;
    form.querySelectorAll('#details input, #amounts input').forEach(input=>input.value='');
    $('paymentMethod').value='';
    $('printGuides').checked=false;
    setToday();
    transactions.newDraft();
    document.querySelector('[data-tab="details"]').click();
    render();save();
  });
  window.addEventListener('resize',fitPreview);
  window.addEventListener('beforeprint',render);
  load();selectField();
  const transactions=setupTransactions({form,receiptFields,render,save,money,formatDate});
})();

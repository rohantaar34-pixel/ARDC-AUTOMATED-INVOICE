// Manual amount fields in the same order as the preprinted form.
const ReceiptData = (() => {
  'use strict';
  const amounts = [
    'totalSales','vatAmount','netSales','discount','totalDue','withholding','amountDue',
    'vatableSales','vatExempt','zeroRated','vatBottom','salesBottom','amountNumeric'
  ];
  const fields = [
    'receiptNo','receiptDate','receivedFrom','customerTin','businessStyle','address',
    'paymentFor','cashier','seniorTin','oscaId','paymentMethod','bank','checkNo',
    ...amounts,'amountWords'
  ];

  // Only format the digits of a single entry for the peso and centavo columns.
  // Empty fields and an explicit zero have different meanings on the paper.
  function formatAmount(value) {
    if (!value || !/^(?:(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return '';
    const [pesos,centavos='']=value.replaceAll(',','').split('.');
    const whole=(pesos || '0').replace(/\B(?=(\d{3})+(?!\d))/g,',');
    return whole+'.'+centavos.padEnd(2,'0');
  }

  function amountError(data) {
    for (const key of amounts) {
      if (data[key] && !formatAmount(data[key])) {
        return [key,'Enter a nonnegative amount with up to 12 digits and 2 decimal places.'];
      }
    }
    return null;
  }

  // The existing SQLite ledger stores the manually entered Amount Due in centavos.
  function dueCentavos(data) {
    return Number(formatAmount(data.amountDue).replace(/[,.]/g,''));
  }

  function manualFields(data,storedCents) {
    if (!Object.hasOwn(data,'taxableGross')) return data;
    // Carry forward only actual inputs from a previous draft or stored receipt.
    return {...data,totalSales:data.taxableGross,vatAmount:data.vatOverride || '',
      amountDue:storedCents ? (storedCents/100).toFixed(2) : ''};
  }

  function validate(data) {
    const date = new Date(data.receiptDate);
    if (!/^\d{4}-\d\d-\d\d$/.test(data.receiptDate) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0,10)!==data.receiptDate) return ['receiptDate','Enter a valid receipt date.'];
    if (!data.receivedFrom) return ['receivedFrom','Enter the customer or company name.'];
    if (data.receiptNo.length>64) return ['receiptNo','Receipt numbers can have up to 64 characters.'];
    if (!['cash','check'].includes(data.paymentMethod)) return ['paymentMethod','Choose cash or check.'];
    const problem=amountError(data);
    if (problem) return problem;
    if (!dueCentavos(data)) return ['amountDue','Enter a positive Amount Due to save the transaction.'];
    return null;
  }
  return {fields,amounts,formatAmount,amountError,dueCentavos,manualFields,validate};
})();

if (typeof module!=='undefined') module.exports=ReceiptData;

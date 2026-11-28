import {invoiceOfferings,offeringsHeading,offeringsText} from './invoice-offerings.js';
import {totalRecordedWeight,weightInvoiceDetails} from './measured-weight.js';
import {panRicoHeight,panRicoLettering} from './invoice-logo.js';
export const invoiceBrand='Emporia cakes and bakery';
export const invoiceMark='Pan Rico';
export const invoiceMarkRed='#a71926';
export const invoiceIssuerContact=Object.freeze({address:'301 Market Drive, Suite M, Emporia, VA 23847',phones:Object.freeze(['(571) 404-2274','(571) 431-9598'])});
// PostgREST and the secretary RPC return text so even 64-bit numbers stay exact.
export function invoiceNumber(value) {
 const text=typeof value==='string'?value:(Number.isSafeInteger(value)?String(value):'');
 return /^[1-9]\d{0,18}$/.test(text)&&BigInt(text)<=9223372036854775807n?text:'';
}
const words={es:{heading:'Factura',number:'Factura n.º',orderReference:'Pedido n.º',date:'Fecha de emisión',dueDate:'Vencimiento',details:'Datos de la factura',customer:'Facturar a',state:'Estado del pedido',delivery:'Tipo de entrega',description:'Producto',qty:'Cantidad',price:'Precio unitario',amount:'Importe',subtotal:'Subtotal',discount:'Descuento',credit:'Créditos de productos',total:'Total facturado',balance:'Saldo y pagos',canceled:'FACTURA CANCELADA',cancelDetail:'Esta factura no solicita ningún pago.',page:'Página',thanks:'Gracias por preferirnos',print:'Imprimir / Guardar como PDF'},en:{heading:'Invoice',number:'Invoice no.',orderReference:'Order no.',date:'Issue date',dueDate:'Due date',details:'Invoice details',customer:'Bill to',state:'Order status',delivery:'Delivery method',description:'Product',qty:'Quantity',price:'Unit price',amount:'Amount',subtotal:'Subtotal',discount:'Discount',credit:'Product credits',total:'Invoiced total',balance:'Balance and payments',canceled:'CANCELED INVOICE',cancelDetail:'No payment is due on this invoice.',page:'Page',thanks:'Thank you for choosing us',print:'Print / Save as PDF'}};
export const invoiceLabels=invoice=>words[invoice.lang==='en'?'en':'es'];
export function invoiceBuyerDetails(invoice) {
 const clean=value=>typeof value==='string'?value.replace(/[^\S\r\n]+/g,' ').trim():'';
 const address=clean(invoice.customerAddress).split(/\r\n|\n|\r/).map(line=>line.trim()).filter(Boolean);
 const phone=clean(invoice.customerPhone).replace(/\s+/g,' ');
 return [...address,...(phone?[(invoice.lang==='en'?'Phone: ':'Tel.: ')+phone]:[])];
}
export function invoiceMarkNode(doc){
 const frame=doc.createElement('span');
 frame.className='invoice-mark';
 if(!doc.createElementNS){frame.append(doc.createTextNode(invoiceMark));return frame;}
 const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'), path=doc.createElementNS('http://www.w3.org/2000/svg','path');
 svg.setAttribute('viewBox','0 0 100 '+panRicoHeight);
 svg.setAttribute('role','img');svg.setAttribute('aria-label',invoiceMark);
 path.setAttribute('d',panRicoLettering.map(points=>points.map(([x,y],i)=>(i?'L':'M')+x+' '+y).join(' ')+'Z').join(' '));
 path.setAttribute('fill',invoiceMarkRed);path.setAttribute('fill-rule','evenodd');
 svg.append(path);frame.append(svg);return frame;
}
const colors={accent:'#000',ink:'#000',muted:'#000',rule:'#b9b9b9',paper:'#fff'};
export const invoicePrintCSS=`
*{box-sizing:border-box}
body{margin:0;color:${colors.ink};font:13px/1.38 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#fff}
.sheet{max-width:8.5in;margin:16px auto;padding:30px 36px 38px;background:#fff;border-top:2px solid ${colors.accent}}
.mast{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;padding-bottom:18px;border-bottom:1px solid ${colors.rule}}
.mast-issuer{display:flex;align-items:center;gap:14px}
.brand{color:${colors.ink};font-size:21px;font-weight:760;letter-spacing:-.5px;line-height:1.2}
.invoice-mark{display:grid;place-items:center;flex:0 0 auto;width:2in;height:1in;border:1.4px solid ${invoiceMarkRed};border-radius:50%;color:${invoiceMarkRed};font-size:22px;font-weight:800;letter-spacing:-.3px;white-space:nowrap}
.invoice-mark svg{display:block;width:1.35in;height:auto}
.issuer-contact{font-size:11px;line-height:1.45;color:${colors.muted};margin-top:8px;overflow-wrap:anywhere}.issuer-contact p{margin:0}
.mast-title{text-align:right;overflow-wrap:anywhere}.mast-title h1{margin:0;color:${colors.accent};font-size:23px;font-weight:730;line-height:1.15}
.invoice-number{display:block;color:${colors.ink};font-size:14px;font-weight:700;margin-top:4px;font-variant-numeric:tabular-nums}
.metadata{display:grid;grid-template-columns:1fr minmax(210px,1.1fr);gap:12px;margin:15px 0}
.meta-card{border:1px solid ${colors.rule};padding:10px 14px;overflow-wrap:anywhere}
.metadata h2,.payment h2{margin:0 0 6px;color:${colors.accent};font-size:10px;text-transform:uppercase;letter-spacing:1.15px;font-weight:800}
.buyer strong{font-size:15px;font-weight:700}.buyer-contact{margin:3px 0 0;font-size:11px;line-height:1.35}.metadata dl{margin:0}
.meta-field{display:grid;grid-template-columns:1fr minmax(0,1fr);gap:8px;margin:2px 0;font-size:11px}
.meta-field dt{color:${colors.muted}}.meta-field dd{margin:0;text-align:right;font-weight:650;font-variant-numeric:tabular-nums}
.canceled{border:1px solid ${colors.accent};color:${colors.accent};padding:7px 12px;margin:0 0 10px;font-weight:bold}
.canceled span{display:block;color:${colors.ink};font-weight:400}
.items{width:100%;border-collapse:collapse;table-layout:fixed}
.items col:nth-child(1){width:44%}.items col:nth-child(2){width:16%}.items col:nth-child(3){width:19%}.items col:nth-child(4){width:21%}
.items th,.items td{padding:6px 8px;border-bottom:1px solid ${colors.rule};overflow-wrap:anywhere;vertical-align:top;text-align:right;font-variant-numeric:tabular-nums}
.items th{border-top:1px solid #000;border-bottom:1px solid #000;color:#000;font-size:10px;font-weight:760}
.items th:not(:last-child),.items td:not(:last-child){border-right:1px solid ${colors.rule}}
.items td:first-child,.items th:first-child{text-align:left}.items .weight-detail-total{font-weight:650;font-size:10px}
.summary{margin:17px 0 0;display:grid;grid-template-columns:1fr minmax(210px,1.1fr);gap:12px;align-items:start;break-inside:avoid}
.sum{grid-column:2}.payment{padding:10px 14px;border:1px solid ${colors.rule};overflow-wrap:anywhere}
.payment p{margin:2px 0;color:${colors.muted};font-size:11px}.payment p.emphasis{margin-top:7px;color:${colors.ink};font-weight:750}
.total-line{display:flex;justify-content:space-between;gap:10px;padding:5px 10px;border-bottom:1px solid ${colors.rule};font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.weight-sum{border-top:1px solid #000}.grand{margin-top:5px;padding-block:7px;color:#000;font-weight:800;border:1px solid #000}
.invoice-offerings{margin-top:14px;padding:8px 11px;border:1px solid #b9b9b9;break-inside:avoid;overflow-wrap:anywhere}.invoice-offerings h2{margin:0 0 3px;font-size:10px}.invoice-offerings p{margin:0;font-size:10px}
.invoice-footer{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:21px;border-top:1px solid ${colors.rule};padding-top:8px;font-size:10px;color:${colors.muted};break-inside:avoid}
.invoice-thanks{font-weight:700;color:${colors.accent}}
.tools{max-width:8.5in;margin:12px auto;padding-inline:10px}.tools button{border:1px solid #000;border-radius:5px;padding:9px 15px;color:#000;background:#fff;font:600 14px system-ui;cursor:pointer}
@media screen and (max-width:550px){.sheet{padding:16px 12px 24px}.mast{gap:10px}.mast-issuer{gap:7px}.brand{font-size:17px}.invoice-mark{width:1.05in;height:.525in;font-size:13px}.invoice-mark svg{width:.72in}.mast-title h1{font-size:19px}.metadata,.summary{grid-template-columns:1fr}.sum{grid-column:1}.items th,.items td{padding-inline:3px;font-size:10px}}
@page{size:letter;margin:13mm}
@media print{body{background:#fff}.sheet{max-width:none;margin:0;padding:14px 0 0}.tools{display:none}thead{display:table-header-group}tr,.mast,.metadata,.canceled{break-inside:avoid}.sheet{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`;

export function populateInvoiceDocument(doc,invoice,printAction,offerings=invoiceOfferings){
 if(!invoiceNumber(invoice.number))throw new Error('Invoice number unavailable');
 const l=invoiceLabels(invoice);
 doc.documentElement.lang=invoice.lang==='en'?'en':'es';doc.title=invoice.title;
 const el=(tag,cls,...children)=>{const n=doc.createElement(tag);if(cls)n.className=cls;for(const c of children){if(typeof c==='string')n.append(doc.createTextNode(c));else if(c)n.append(c);}return n;};
 const style=el('style','',invoicePrintCSS);doc.head.append(style);
 const button=el('button','',l.print);button.type='button';button.addEventListener('click',printAction);
 const field=(label,value)=>el('div','meta-field',el('dt','',label),el('dd','',String(value??'—')));
 const row=(kind,...entries)=>el('tr','',...entries.map(value=>el(kind,'',String(value))));
 const due=invoice.canceled||!invoice.balance.length?null:el('section','payment',el('h2','',l.balance),
   ...invoice.balance.map((line,i)=>el('p',i===invoice.balance.length-1?'emphasis':'',line)));
 const weight=totalRecordedWeight(invoice.items.map(item=>item.measuredWeights),invoice.lang);
 const summary=el('div','summary',due,
   el('section','sum',weight?el('div','total-line weight-sum',el('span','',weight.label),el('strong','',weight.value)):null,...[[l.subtotal,invoice.subtotal],[l.discount,invoice.discount],...(invoice.creditTotal?[[l.credit,invoice.creditTotal]]:[]),[l.total,invoice.total]].map(([label,value],i)=>
      el('div',label===l.total?'total-line grand':'total-line',el('span','',label),el('strong','',value)))));
 doc.body.append(el('div','tools',button),el('main','sheet',
  el('header','mast',el('div','mast-issuer',invoiceMarkNode(doc),el('div','',el('div','brand',invoiceBrand),
    el('div','issuer-contact',el('p','',invoiceIssuerContact.address),el('p','',(invoice.lang==='en'?'Phone: ':'Tel.: ')+invoiceIssuerContact.phones.join(' · '))))),
    el('div','mast-title',el('h1','',l.heading),el('span','invoice-number','#'+invoiceNumber(invoice.number)))),
  el('section','metadata',el('div','meta-card buyer',el('h2','',l.customer),el('strong','',invoice.customer),...invoiceBuyerDetails(invoice).map(line=>el('p','buyer-contact',line))),
    el('div','meta-card',el('h2','',l.details),el('dl','',field(l.date,invoice.date),invoice.dueDate?field(l.dueDate,invoice.dueDate):null,
      field(l.state,invoice.status),invoice.deliveryMode?field(l.delivery,invoice.deliveryMode):null,field(l.orderReference,'#'+invoice.id)))),
  invoice.canceled?el('div','canceled',l.canceled,el('span','',l.cancelDetail)):null,
  el('table','items',el('colgroup','',...Array.from({length:4},()=>el('col'))),el('thead','',row('th',l.description,l.qty,l.price,l.amount)),
    el('tbody','',...[...invoice.items,...(invoice.credits??[])].flatMap(item=>[
      row('td',item.name,item.qty,item.price,item.amount),
      ...weightInvoiceDetails(item.measuredWeights,invoice.lang).map((line,i)=>el('tr','',el('td',i===0?'weight-detail-total':'',line),el('td',''),el('td',''),el('td','')))
    ]))),
  summary,offerings.length?el('section','invoice-offerings',el('h2','',offeringsHeading(invoice.lang)),el('p','',offeringsText(offerings))):null,el('footer','invoice-footer',el('span','',invoiceBrand),el('span','invoice-thanks',l.thanks))));

}

export function printInvoice(invoice,runtime=globalThis,offerings=invoiceOfferings){
 const popup=runtime.open('','_blank','popup,width=760,height=850');
 if(!popup)throw new Error(invoice.lang==='en'?'Allow pop-ups to print the invoice.':'Permite ventanas emergentes para imprimir la factura.');
 popup.opener=null;
 populateInvoiceDocument(popup.document,invoice,()=>popup.print(),offerings);
 try{popup.setTimeout(()=>popup.print(),100);}catch{}
}

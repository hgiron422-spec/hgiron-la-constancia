import {invoiceOfferings,offeringsHeading,offeringsText} from './invoice-offerings.js';
import {totalRecordedWeight,weightInvoiceDetails} from './measured-weight.js';
import {panRicoHeight,panRicoLettering} from './invoice-logo.js';
export const invoiceBrand='Emporia Cakes and Bakery';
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
const colors={accent:'#9b1c35',accentDark:'#6e1226',gold:'#b08d3e',goldSoft:'#f7f0e1',ink:'#1d1518',muted:'#6d5d63',rule:'#e6dadd',soft:'#fbf6f7',paper:'#fff'};
export const invoicePrintCSS=`
*{box-sizing:border-box}
body{margin:0;color:${colors.ink};font:12.5px/1.45 "Inter",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#efe9ea;-webkit-font-smoothing:antialiased}
.sheet{position:relative;max-width:8.5in;margin:18px auto;padding:0 0 26px;background:${colors.paper};box-shadow:0 12px 40px rgba(60,10,20,.14);border-radius:6px;overflow:hidden}
.band{height:10px;background:linear-gradient(90deg,${colors.accentDark},${colors.accent} 55%,${colors.gold})}
.inner{padding:26px 34px 0}
.mast{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:20px;border-bottom:2px solid ${colors.ink}}
.mast-issuer{display:flex;align-items:center;gap:16px;min-width:0}
.brand{color:${colors.ink};font-size:22px;font-weight:800;letter-spacing:-.4px;line-height:1.15;}
.brand-sub{color:${colors.gold};font-size:9.5px;font-weight:800;letter-spacing:2.2px;text-transform:uppercase;margin-top:3px}
.invoice-mark{display:grid;place-items:center;flex:0 0 auto;width:1.7in;height:.85in;border:1.6px solid ${invoiceMarkRed};border-radius:50%;color:${invoiceMarkRed};font-size:20px;font-weight:800;white-space:nowrap;box-shadow:0 0 0 4px #fff,0 0 0 5px ${colors.goldSoft}}
.invoice-mark svg{display:block;width:1.15in;height:auto}
.issuer-contact{font-size:10.5px;line-height:1.5;color:${colors.muted};margin-top:7px;overflow-wrap:anywhere}.issuer-contact p{margin:0}
.mast-title{text-align:right;flex:none}
.mast-title h1{margin:0;color:${colors.accent};font-size:30px;font-weight:800;letter-spacing:3px;line-height:1;text-transform:uppercase}
.invoice-number{display:block;color:${colors.ink};font-size:15px;font-weight:800;margin-top:8px;font-variant-numeric:tabular-nums}
.invoice-number small{display:block;color:${colors.muted};font-size:9.5px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase}
.state-pill{display:inline-block;margin-top:9px;padding:4px 11px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;border:1.5px solid ${colors.gold};color:#7d6224;background:${colors.goldSoft}}
.state-pill.paid{border-color:#2d7a4a;color:#1f6b3a;background:#e8f4ec}
.state-pill.void{border-color:${colors.accent};color:${colors.accent};background:#fbe9ed}
.metadata{display:grid;grid-template-columns:1.15fr 1fr;gap:14px;margin:20px 0 18px}
.meta-card{border:1px solid ${colors.rule};border-radius:10px;padding:13px 16px;background:${colors.soft};overflow-wrap:anywhere;position:relative}
.meta-card::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:3px;border-radius:0 3px 3px 0;background:${colors.gold}}
.metadata h2,.payment h2,.terms h2{margin:0 0 7px;color:${colors.accent};font-size:9.5px;text-transform:uppercase;letter-spacing:1.6px;font-weight:800}
.buyer strong{display:block;font-size:16px;font-weight:800;margin-bottom:2px}
.buyer-contact{margin:2px 0 0;font-size:11px;line-height:1.4;color:${colors.muted}}
.metadata dl{margin:0}
.meta-field{display:grid;grid-template-columns:1fr minmax(0,1fr);gap:8px;padding:3px 0;font-size:11px;border-bottom:1px dashed ${colors.rule}}
.meta-field:last-child{border-bottom:0}
.meta-field dt{color:${colors.muted}}.meta-field dd{margin:0;text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.meta-field.due dd{color:${colors.accent}}
.canceled{border:2px solid ${colors.accent};border-radius:10px;color:${colors.accent};padding:10px 14px;margin:0 0 14px;font-weight:800;letter-spacing:1px;text-align:center;background:#fbe9ed}
.canceled span{display:block;color:${colors.ink};font-weight:500;letter-spacing:0}
.items{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;border:1px solid ${colors.rule};border-radius:10px;overflow:hidden}
.items col:nth-child(1){width:6%}.items col:nth-child(2){width:42%}.items col:nth-child(3){width:15%}.items col:nth-child(4){width:17%}.items col:nth-child(5){width:20%}
.items th,.items td{padding:8px 10px;overflow-wrap:anywhere;vertical-align:top;text-align:right;font-variant-numeric:tabular-nums}
.items th{background:${colors.ink};color:#fff;font-size:9.5px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase}
.items td{border-top:1px solid ${colors.rule}}
.items tbody tr.line:nth-of-type(even) td{background:${colors.soft}}
.items td:nth-child(2),.items th:nth-child(2){text-align:left}
.items td:first-child,.items th:first-child{text-align:center;color:${colors.muted}}
.items td.product{font-weight:700}
.items tr.credit td{color:${colors.accent};font-style:italic}
.items tr.weight td{border-top:0;padding-top:0;font-size:10px;color:${colors.muted}}
.items .weight-detail-total{font-weight:700}
.counts{display:flex;gap:16px;justify-content:flex-end;margin:7px 2px 0;font-size:10.5px;color:${colors.muted}}
.counts b{color:${colors.ink}}
.summary{margin:18px 0 0;display:grid;grid-template-columns:1fr minmax(240px,.95fr);gap:16px;align-items:start;break-inside:avoid}
.payment,.terms{padding:13px 16px;border:1px solid ${colors.rule};border-radius:10px;overflow-wrap:anywhere}
.payment p{margin:2px 0;color:${colors.muted};font-size:11px}.payment p.emphasis{margin-top:8px;color:${colors.ink};font-weight:800}
.terms{margin-top:12px;background:${colors.goldSoft};border-color:#eadcb8}
.terms p{margin:0;font-size:10.5px;color:#5d4a1c}
.sum{border:1px solid ${colors.rule};border-radius:10px;overflow:hidden}
.total-line{display:flex;justify-content:space-between;gap:10px;padding:7px 14px;border-bottom:1px solid ${colors.rule};font-variant-numeric:tabular-nums;font-size:12px}
.total-line span{color:${colors.muted}}
.total-line.minus strong{color:${colors.accent}}
.weight-sum{background:${colors.soft}}
.grand{border-bottom:0;background:linear-gradient(90deg,${colors.accentDark},${colors.accent});color:#fff;padding:11px 14px;font-size:15px;font-weight:800}
.grand span{color:#fff}
.due-box{margin-top:10px;padding:11px 14px;border:2px solid ${colors.gold};border-radius:10px;display:flex;justify-content:space-between;align-items:center;background:${colors.goldSoft}}
.due-box span{font-size:10px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:#7d6224}
.due-box strong{font-size:17px;font-variant-numeric:tabular-nums}
.signatures{display:grid;grid-template-columns:1fr 1fr;gap:34px;margin:34px 0 0;break-inside:avoid}
.signatures div{border-top:1.4px solid ${colors.ink};padding-top:5px;font-size:10px;color:${colors.muted};text-align:center}
.invoice-offerings{margin-top:20px;padding:10px 14px;border-radius:10px;background:${colors.soft};border:1px dashed ${colors.rule};break-inside:avoid;overflow-wrap:anywhere}
.invoice-offerings h2{margin:0 0 4px;font-size:9.5px;letter-spacing:1.4px;text-transform:uppercase;color:${colors.gold}}
.invoice-offerings p{margin:0;font-size:10.5px}
.invoice-footer{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:20px 34px 0;border-top:1px solid ${colors.rule};padding-top:10px;font-size:10px;color:${colors.muted};break-inside:avoid}
.invoice-thanks{font-weight:800;color:${colors.accent};font-size:12px;font-style:italic}
.distributor{color:${colors.gold};font-weight:700;letter-spacing:.4px}
.watermark{position:absolute;inset:40% 0 auto;text-align:center;font-size:90px;font-weight:900;color:rgba(155,28,53,.07);transform:rotate(-18deg);pointer-events:none;letter-spacing:8px}
.tools{max-width:8.5in;margin:14px auto 0;padding-inline:10px;display:flex;gap:8px}
.tools button{border:0;border-radius:8px;padding:10px 18px;color:#fff;background:${colors.accent};font:700 14px system-ui;cursor:pointer;box-shadow:0 4px 14px rgba(155,28,53,.25)}
@media screen and (max-width:600px){.inner{padding:18px 14px 0}.mast{flex-direction:column-reverse;gap:14px}.mast-title{text-align:left}.mast-title h1{font-size:24px}.mast-issuer{gap:10px}.brand{font-size:17px}.invoice-mark{width:1.1in;height:.55in}.invoice-mark svg{width:.75in}.metadata,.summary,.signatures{grid-template-columns:1fr}.items th,.items td{padding:6px 4px;font-size:10.5px}.items th{font-size:8px;letter-spacing:.2px}.items col:nth-child(2){width:34%}.items col:nth-child(3){width:16%}.items col:nth-child(4){width:20%}.items col:nth-child(5){width:22%}.items col:nth-child(1){width:8%}.invoice-footer{margin-inline:14px}}
@page{size:letter;margin:7mm 8mm}
@media print{
 body{background:#fff;font-size:11px;line-height:1.32}
 .sheet{max-width:none;margin:0;box-shadow:none;border-radius:0;padding-bottom:0}
 .band{height:6px}.inner{padding:12px 16px 0}
 .tools,.watermark{display:none}
 .mast{padding-bottom:10px;gap:14px}.invoice-mark{width:1.35in;height:.68in}.invoice-mark svg{width:.95in}
 .brand{font-size:19px}.mast-title h1{font-size:25px}.invoice-number{margin-top:4px}.state-pill{margin-top:5px;padding:3px 9px}
 .metadata{margin:10px 0;gap:10px}.meta-card{padding:8px 12px}.meta-field{padding:1px 0}.buyer strong{font-size:14px}
 .items th,.items td{padding:4px 8px}.counts{margin-top:4px}
 .summary{margin-top:10px;gap:10px}.payment,.terms{padding:8px 12px}.terms{margin-top:8px}
 .total-line{padding:4px 12px}.grand{padding:7px 12px;font-size:14px}.due-box{margin-top:6px;padding:7px 12px}.due-box strong{font-size:15px}
 .signatures{margin-top:22px;gap:24px}
 .invoice-offerings{margin-top:10px;padding:6px 12px}
 .invoice-footer{margin:10px 16px 0;padding-top:6px}
 thead{display:table-header-group}tr,.mast,.metadata,.canceled,.summary,.signatures,.invoice-footer{break-inside:avoid}
 *{print-color-adjust:exact;-webkit-print-color-adjust:exact}
}
`;

export function populateInvoiceDocument(doc,invoice,printAction,offerings=invoiceOfferings){
 if(!invoiceNumber(invoice.number))throw new Error('Invoice number unavailable');
 const l=invoiceLabels(invoice), en=invoice.lang==='en';
 const x=(es,enText)=>en?enText:es;
 doc.documentElement.lang=en?'en':'es';doc.title=invoice.title+' #'+invoiceNumber(invoice.number);
 const el=(tag,cls,...children)=>{const n=doc.createElement(tag);if(cls)n.className=cls;for(const c of children){if(typeof c==='string')n.append(doc.createTextNode(c));else if(c)n.append(c);}return n;};
 const meta=doc.createElement('meta');meta.name='viewport';meta.content='width=device-width,initial-scale=1';doc.head.append(meta);
 doc.head.append(el('style','',invoicePrintCSS));
 const button=el('button','',l.print);button.type='button';button.addEventListener('click',printAction);
 const field=(label,value,cls='')=>el('div','meta-field '+cls,el('dt','',label),el('dd','',String(value??'—')));
 const pretty=iso=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(String(iso??'')))return iso||'—';const d=new Date(iso+'T12:00:00Z');return new Intl.DateTimeFormat(en?'en-US':'es-US',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(d);};
 const termsDays=(/^\d{4}-\d{2}-\d{2}$/.test(String(invoice.date))&&/^\d{4}-\d{2}-\d{2}$/.test(String(invoice.dueDate)))?Math.round((Date.parse(invoice.dueDate)-Date.parse(invoice.date))/864e5):null;
 const balanceText=(invoice.balance??[]).join(' ');
 const settled=/pagad|paid|sin saldo|no balance|liquidad|settled/i.test(balanceText);
 const pill=invoice.canceled?el('span','state-pill void',x('Cancelada','Canceled')):settled?el('span','state-pill paid',x('Pagada','Paid')):el('span','state-pill',x('Pendiente de pago','Payment due'));
 // Product rows, numbered, with measured-weight details and product credits.
 const body=el('tbody','');let n=0,units=0;
 for(const item of invoice.items??[]){
   n++;const q=Number(String(item.qty).replace(',','.'));if(Number.isFinite(q))units+=q;
   body.append(el('tr','line',el('td','',String(n)),el('td','product',item.name),el('td','',String(item.qty)),el('td','',String(item.price)),el('td','',String(item.amount))));
   for(const [i,line] of weightInvoiceDetails(item.measuredWeights,invoice.lang).entries())
     body.append(el('tr','weight',el('td',''),el('td',i===0?'weight-detail-total':'',line),el('td',''),el('td',''),el('td','')));
 }
 for(const item of invoice.credits??[])body.append(el('tr','credit',el('td','','↺'),el('td','',item.name),el('td','',String(item.qty)),el('td','',String(item.price)),el('td','',String(item.amount))));
 const weight=totalRecordedWeight((invoice.items??[]).map(item=>item.measuredWeights),invoice.lang);
 const zero=v=>/^\D*0(?:[.,]0+)?\D*$/.test(String(v??''));
 const lines=[[l.subtotal,invoice.subtotal,''],...(zero(invoice.discount)?[]:[[l.discount,'−'+String(invoice.discount).replace(/^-/,''),'minus']]),...(invoice.creditTotal?[[l.credit,invoice.creditTotal,'minus']]:[])];
 const due=invoice.canceled||!(invoice.balance??[]).length?null:el('section','payment',el('h2','',l.balance),
   ...invoice.balance.map((line,i)=>el('p',i===invoice.balance.length-1?'emphasis':'',line)));
 const terms=termsDays!=null&&!invoice.canceled?el('section','terms',el('h2','',x('Condiciones de pago','Payment terms')),
   el('p','',x('Crédito a '+termsDays+' días. Fecha límite de pago: '+pretty(invoice.dueDate)+'. Pagos en efectivo, cheque o Zelle; incluya el número de factura #'+invoiceNumber(invoice.number)+' como referencia.',
     termsDays+'-day credit. Payment due by '+pretty(invoice.dueDate)+'. Cash, check or Zelle accepted; please reference invoice #'+invoiceNumber(invoice.number)+'.'))):null;
 const summary=el('div','summary',el('div','',due,terms),
   el('div','',el('section','sum',weight?el('div','total-line weight-sum',el('span','',weight.label),el('strong','',weight.value)):null,
      ...lines.map(([label,value,cls])=>el('div','total-line '+cls,el('span','',label),el('strong','',String(value)))),
      el('div','total-line grand',el('span','',l.total),el('strong','',String(invoice.total)))),
     !invoice.canceled&&!settled&&(invoice.balance??[]).length?el('div','due-box',el('span','',x('Saldo pendiente','Balance due')),el('strong','',String(invoice.balance[invoice.balance.length-1]).replace(/^[^$\d-]*(?=[$\d-])/,'').trim()||String(invoice.total))):null));
 doc.body.append(el('div','tools',button),el('main','sheet',
  el('div','band'),
  invoice.canceled?el('div','watermark',x('CANCELADA','VOID')):null,
  el('div','inner',
   el('header','mast',
    el('div','mast-issuer',invoiceMarkNode(doc),el('div','',el('div','brand',invoiceBrand),el('div','brand-sub',x('Panadería y repostería','Bakery & pastries')),
      el('div','issuer-contact',el('p','',invoiceIssuerContact.address),el('p','',(en?'Phone: ':'Tel.: ')+invoiceIssuerContact.phones.join(' · '))))),
    el('div','mast-title',el('h1','',l.heading),el('span','invoice-number',el('small','',l.number),'#'+invoiceNumber(invoice.number)),pill)),
   el('section','metadata',
    el('div','meta-card buyer',el('h2','',l.customer),el('strong','',invoice.customer),...invoiceBuyerDetails(invoice).map(line=>el('p','buyer-contact',line))),
    el('div','meta-card',el('h2','',l.details),el('dl','',field(l.date,pretty(invoice.date)),invoice.dueDate?field(l.dueDate,pretty(invoice.dueDate),'due'):null,
      termsDays!=null?field(x('Condiciones','Terms'),x('Crédito '+termsDays+' días',termsDays+'-day credit')):null,
      field(l.state,invoice.status),invoice.deliveryMode?field(l.delivery,invoice.deliveryMode):null,field(l.orderReference,'#'+invoice.id)))),
   invoice.canceled?el('div','canceled',l.canceled,el('span','',l.cancelDetail)):null,
   el('table','items',el('colgroup','',...Array.from({length:5},()=>el('col'))),
     el('thead','',el('tr','',...['#',l.description,l.qty,l.price,l.amount].map(h=>el('th','',h)))),body),
   el('div','counts',el('span','',x('Productos: ','Line items: '),el('b','',String(n)))),
   summary,
   invoice.canceled?null:el('div','signatures',el('div','',x('Entregado por','Delivered by')),el('div','',x('Recibí conforme · nombre y firma del cliente','Received in good condition · customer name & signature'))),
   offerings.length?el('section','invoice-offerings',el('h2','',offeringsHeading(invoice.lang)),el('p','',offeringsText(offerings))):null),
  el('footer','invoice-footer',el('span','',invoiceBrand),el('span','distributor',x('Distribuido por La Constancia','Distributed by La Constancia')),el('span','invoice-thanks',l.thanks))));
}

export function printInvoice(invoice,runtime=globalThis,offerings=invoiceOfferings){
 const popup=runtime.open('','_blank','popup,width=760,height=850');
 if(!popup)throw new Error(invoice.lang==='en'?'Allow pop-ups to print the invoice.':'Permite ventanas emergentes para imprimir la factura.');
 popup.opener=null;
 populateInvoiceDocument(popup.document,invoice,()=>popup.print(),offerings);
 try{popup.setTimeout(()=>popup.print(),100);}catch{}
}

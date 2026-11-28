import {invoiceOfferings,offeringsHeading,offeringsText} from './invoice-offerings.js';
import {totalRecordedWeight,validMeasuredWeights,weightInvoiceDetails} from './measured-weight.js';
import {panRicoHeight,panRicoLettering} from './invoice-logo.js';
import {invoiceFonts} from './invoice-fonts.js';
import {orderLineCents} from './quantities.js';
import {invoiceLabels,invoiceBrand,invoiceIssuerContact,invoiceNumber,invoiceMark,invoiceMarkRed,invoiceBuyerDetails} from './invoice-layout.js';
// Invoice PDF generated entirely in the browser; no network, SDK, or third-party assets.
const extras = new Map([...('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ')].map((c,i)=>[c,[128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159][i]]));
function hexText(text) {
  let encoded='';
  for (const char of text.normalize('NFC')) {
    const scalar=char.codePointAt(0);
    const value=scalar>=32&&scalar<=126||scalar>=160&&scalar<=255?scalar:extras.get(char);
    if(value===undefined) throw Object.assign(new Error('Text requires Unicode printing'),{code:'invoice_unicode'});
    encoded+=value.toString(16).padStart(2,'0');
  }
  return '<'+encoded+'>';
}
function wrap(text,width=57) {
  const words=String(text).normalize('NFC').trim().split(/[\s\u00a0]+/u).filter(Boolean);
  const output=[];let line='';
  for (const word of words){
    if(word.length>width){
      if(line){output.push(line);line='';}
      let part=word;
      while(part.length>width){output.push(part.slice(0,width));part=part.slice(width);}
      line=part;continue;
    }
    const next=line?line+' '+word:word;
    if(next.length>width){output.push(line);line=word;}else line=next;
  }
  return output.concat(line||output.length?line?[line]:[]:['']);
}
const PAGE_LINES=37;
const color='0.608 0.110 0.208';
const gold='0.690 0.553 0.243';
const fill=(x,y,w,h,rgb)=>`q ${rgb} rg ${x} ${y} ${w} ${h} re f Q\n`;
const textAt=(text,x,y,{font='F1',size=11,ink='0 0 0'}={})=>`BT /${font} ${size} Tf ${ink} rg 1 0 0 1 ${x} ${y} Tm ${hexText(text)} Tj ET\n`;

const ink='0.114 0.082 0.094', muted='0.427 0.365 0.388', stroke='0.86 0.80 0.82';
const box=(x,y,w,h,{shade=stroke,width=0.55}={})=>shade+` RG ${width} w ${x} ${y} ${w} ${h} re S\n`;
const rule=(y,x=44,right=568,{shade=stroke,width=0.55}={})=>shade+` RG ${width} w ${x} ${y} m ${right} ${y} l S\n`;
// 144 x 72 points outside the stroke: two inches wide and one inch high on a 100% print.
const logoRGB=invoiceMarkRed.slice(1).match(/../g).map(x=>(parseInt(x,16)/255).toFixed(3)).join(' ');
const loyaltyOval=()=>{
  const k=.5522847498, width=1.1, x=116, y=710, rx=72-width/2, ry=36-width/2;
  const pts=[x+rx,y,'m', x+rx,y+k*ry,x+k*rx,y+ry,x,y+ry,'c', x-k*rx,y+ry,x-rx,y+k*ry,x-rx,y,'c',
    x-rx,y-k*ry,x-k*rx,y-ry,x,y-ry,'c', x+k*rx,y-ry,x+rx,y-k*ry,x+rx,y,'c h S'];
  const scale=.96, textLeft=x-50*scale,textTop=y+panRicoHeight*scale/2;
  const letters=panRicoLettering.map(points=>points.map(([px,py],i)=>
    `${Math.round((textLeft+px*scale)*100)/100} ${Math.round((textTop-py*scale)*100)/100} ${i?'l':'m'}`).join(' ')+' h').join('\n');
  return `q\n${logoRGB} RG ${width} w ${pts.map(v=>typeof v==='number'?Math.round(v*100)/100:v).join(' ')}\n/Span << /ActualText ${hexText(invoiceMark)} >> BDC\n${logoRGB} rg\n${letters}\nf*\nEMC\nQ\n`;
};
const textWidth=(value,size,font='F1')=>{
  const widths=invoiceFonts[font].widths;
  return [...value.normalize('NFC')].reduce((n,c)=>{
    const code=c.codePointAt(0), glyph=code<=126||code>=160&&code<=255?code:extras.get(c);
    return n+(widths[glyph-32]??0)*size/1000;
  },0);
};
const rightText=(value,x,y,{size=10,ink:shade=ink,font='F1'}={})=>
  textAt(value,Math.round((x-textWidth(value,size,font))*10)/10,y,{size,ink:shade,font});

// Use glyph measures instead of a character count when the description could
// enter the next column, including long words with individually wide letters.
function wrapByWidth(value,maxWidth,size,font='F1'){
  const words=String(value).normalize('NFC').trim().split(/[\s\u00a0]+/u).filter(Boolean);
  let line='';
  const output=[];
  for(const word of words){
    const joined=line?line+' '+word:word;
    if(textWidth(joined,size,font)<=maxWidth){line=joined;continue;}
    if(line)output.push(line);
    line='';
    for(const char of word){
      if(line&&textWidth(line+char,size,font)>maxWidth){output.push(line);line='';}
      line+=char;
    }
  }
  if(line||!output.length)output.push(line);
  return output;
}
const tableDividers=[276,361,464];
const tableVertical=(x,bottom,top)=>`${stroke} RG 0.5 w ${x} ${bottom} m ${x} ${top} l S\n`;
function structuredPages(invoice,offerings){
  const number=invoiceNumber(invoice.number);
  if(!number)throw new Error('Invoice number unavailable');
  const l=invoiceLabels(invoice), styles={font:'F2',size:8,ink:color};
  const rowFontSize=9.5;
  const rows=[...invoice.items,...(invoice.credits??[])].map(item=>({...item,wrapped:[...wrapByWidth(item.name,tableDividers[0]-54-9,rowFontSize),...weightInvoiceDetails(item.measuredWeights,invoice.lang).flatMap(detail=>wrapByWidth(detail,tableDividers[0]-54-9,rowFontSize))]}));
  const buyer=wrapByWidth(invoice.customer||'—',228,11,'F2');
  const contact=invoiceBuyerDetails(invoice);
  let buyerContact=contact.flatMap(line=>wrapByWidth(line,228,9));
  // Imported addresses can contain excessive manual breaks; reflow them before
  // the repeated address card could crowd the invoice rows off the page.
  if(buyerContact.length>16)buyerContact=wrapByWidth(contact.join(' '),228,9);
  if(buyer.length+buyerContact.length>25)throw new Error('Customer contact exceeds direct PDF layout');
  const buyerLines=[...buyer.map(line=>({line,font:'F2',size:11})),...buyerContact.map(line=>({line,font:'F1',size:9}))];
  const details=[
    [l.date,invoice.date],
    ...(invoice.dueDate?[[l.dueDate,invoice.dueDate]]:[]),
    [l.state,invoice.status],
    ...(invoice.deliveryMode?[[l.delivery,invoice.deliveryMode]]:[]),
    [l.orderReference,'#'+invoice.id]
  ];
  const metaTop=646, rowLeading=11.5, rowPadding=offerings.length?5:8, rowMinimum=offerings.length?17:20;
  const metaHeight=Math.max(38+buyerLines.length*12,34+details.length*12);
  const metaBottom=metaTop-metaHeight;
  const tableTop=metaBottom-(invoice.canceled?49:14);
  const rowStart=tableTop-22;
  const rowHeight=row=>Math.max(rowMinimum,row.wrapped.length*rowLeading+rowPadding);
  const chunks=[];let batch=[], y=rowStart;
  const maxLines=Math.max(1,Math.floor((rowStart-83-rowPadding)/rowLeading));
  for(const row of rows){
    const parts=Array.from({length:Math.ceil(row.wrapped.length/maxLines)},(_,i)=>row.wrapped.slice(i*maxLines,(i+1)*maxLines));
    parts.forEach((part,index)=>{
      const fragment={...row,wrapped:part,...(index?{qty:'',price:'',amount:''}:{})};
      const height=rowHeight(fragment);
      if(batch.length&&y-height<83){chunks.push(batch);batch=[];y=rowStart;}
      batch.push(fragment);y-=height;
    });
  }
  chunks.push(batch);
  const summary=invoice.canceled?[]:invoice.balance.map(line=>wrap(line,40));
  const summaryLineCount=summary.reduce((n,lines)=>n+lines.length,0);
  const weight=totalRecordedWeight(invoice.items.map(item=>item.measuredWeights),invoice.lang);
  const sumHeight=Math.max(89+(weight?22:0)+(invoice.creditTotal?22:0),42+summaryLineCount*12+summary.length*3);
  const offeredLines=offerings.length?wrapByWidth(offeringsText(offerings),500,9):[];
  const offeredHeight=offeredLines.length?32+offeredLines.length*12:0;
  if(y-sumHeight-offeredHeight<62)chunks.push([]);
  return chunks.map((rows,index)=>{
    let stream=fill(0,782,612,10,color)+fill(408,782,204,10,gold)+rule(751,44,568,{shade:ink,width:1.4});
    stream+=loyaltyOval();
    stream+=textAt(invoiceBrand,204,717,{font:'F2',size:18});
    stream+=rightText(l.heading.toUpperCase(),568,715,{font:'F2',size:21,ink:color});
    stream+=rightText('#'+number,568,697,{font:'F2',size:12});
    stream+=textAt(invoiceIssuerContact.address,204,693,{size:9,ink:muted});
    stream+=textAt((invoice.lang==='en'?'Phone: ':'Tel.: ')+invoiceIssuerContact.phones.join(' · '),204,680,{size:9,ink:muted});
    stream+=rule(659);
    stream+=box(44,metaBottom,252,metaHeight)+box(307,metaBottom,261,metaHeight);
    stream+=textAt(l.customer.toUpperCase(),56,metaTop-17,styles)+textAt(l.details.toUpperCase(),319,metaTop-17,styles);
    buyerLines.forEach(({line,font,size},i)=>{stream+=textAt(line,56,metaTop-33-i*12,{font,size});});
    details.forEach(([label,value],i)=>{
      const y=metaTop-32-i*12;
      stream+=textAt(label,319,y,{size:9,ink:muted});
      stream+=rightText(String(value??'—'),556,y,{font:'F2',size:9});
    });
    if(invoice.canceled){
      const y=metaBottom-34;
      stream+=box(44,y,524,23,{shade:ink,width:0.8})
        +textAt(l.canceled,54,y+8,styles)+textAt(l.cancelDetail,207,y+8,{size:9,ink:muted});
    }
    if(rows.length){
      const header={font:'F2',size:8,ink};
      stream+=rule(rowStart+21,44,568,{shade:ink,width:.8})+rule(rowStart,44,568,{shade:ink,width:.8});
      stream+=textAt(l.description.toUpperCase(),54,rowStart+7,header);
      stream+=rightText(l.qty.toUpperCase(),352,rowStart+7,header);
      stream+=rightText(l.price.toUpperCase(),455,rowStart+7,header);
      stream+=rightText(l.amount.toUpperCase(),558,rowStart+7,header);
    }
    let top=rows.length?rowStart:tableTop;
    for(const row of rows){
      row.wrapped.forEach((line,j)=>{stream+=textAt(line,54,top-13-j*rowLeading,{size:rowFontSize});});
      stream+=rightText(row.qty,352,top-13,{size:9.5})+rightText(row.price,455,top-13,{size:9.5})+rightText(row.amount,558,top-13,{font:'F2',size:9.5});
      top-=rowHeight(row);stream+=rule(top);
    }
    if(rows.length)for(const x of tableDividers)stream+=tableVertical(x,top,rowStart+21);
    if(index===chunks.length-1){
      const summaryTop=top-15;
      if(summary.length){
        stream+=box(44,summaryTop-(29+summaryLineCount*12+summary.length*3),252,29+summaryLineCount*12+summary.length*3);
        stream+=textAt(l.balance.toUpperCase(),56,summaryTop-16,styles);
        let sy=summaryTop-30;
        summary.forEach((lines,i)=>{
          const style=i===summary.length-1?{font:'F2',size:9,ink}:{size:9,ink:muted};
          lines.forEach(line=>{stream+=textAt(line,56,sy,style);sy-=12;});
          sy-=3;
        });
      }
      if(weight){
        stream+=rule(summaryTop+1,307)+rule(summaryTop-20,307);
        stream+=textAt(weight.label,319,summaryTop-13,{size:10})+rightText(weight.value,556,summaryTop-13,{size:9.5,font:'F2'});
      }
      [[l.subtotal,invoice.subtotal],[l.discount,invoice.discount],...(invoice.creditTotal?[[l.credit,invoice.creditTotal]]:[]),[l.total,invoice.total]].forEach(([key,value],i)=>{
        const at=summaryTop-13-(i+(weight?1:0))*22, grand=key===l.total;
        if(grand)stream+=fill(307,at-7,261,24,color);else stream+=rule(at-7,307);
        stream+=textAt(key,319,at,{size:grand?11:10,font:grand?'F2':'F1',ink:grand?'1 1 1':ink});
        stream+=rightText(value,556,at,{size:grand?12:9.5,font:'F2',ink:grand?'1 1 1':ink});
      });
      if(offeredLines.length){
        const offeredTop=top-sumHeight-7;
        stream+=box(44,offeredTop-offeredHeight+8,524,offeredHeight-8);
        stream+=textAt(offeringsHeading(invoice.lang),56,offeredTop-13,{font:'F2',size:9});
        offeredLines.forEach((line,i)=>{stream+=textAt(line,56,offeredTop-27-i*12,{size:9});});
      }
    }
    stream+=rule(48);
    stream+=textAt(invoiceBrand+(invoice.lang==='en'?' · Distributed by La Constancia':' · Distribuido por La Constancia'),44,32,{size:8,ink:muted});
    if(index===chunks.length-1)stream+=textAt(l.thanks,330,32,{size:9,font:'F2',ink:color});
    stream+=rightText(l.page+' '+(index+1)+' / '+chunks.length,568,32,{size:8,ink:muted});
    return stream;
  });
}

export function invoicePDF(invoice,offerings=invoiceOfferings){
  const {title,lines,lang='es'}=invoice;
  const body=Array.isArray(invoice.items)?null:lines.flatMap(line=>wrap(line));
  const chunks=[];
  if(body)for(let i=0;i<Math.max(1,body.length);i+=PAGE_LINES)chunks.push(body.slice(i,i+PAGE_LINES));
  const professional=body?null:structuredPages(invoice,offerings);
  const objects=[];
  const add=value=>{objects.push(value);return objects.length;};
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  const addEmbeddedFont=font=>{
    const fontData=font.dataHex+'>';
    const program=add('<< /Length '+fontData.length+' /Length1 '+font.size+' /Filter /ASCIIHexDecode >>\nstream\n'+fontData+'\nendstream');
    const descriptor=add('<< /Type /FontDescriptor /FontName /'+font.name+' /Flags 32 /FontBBox ['+font.bbox.join(' ')+'] /ItalicAngle 0 /Ascent '+font.ascent+' /Descent '+font.descent+' /CapHeight '+font.capHeight+' /StemV '+(font.name.endsWith('Bold')?120:85)+' /FontFile2 '+program+' 0 R >>');
    return add('<< /Type /Font /Subtype /TrueType /BaseFont /'+font.name+' /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths ['+font.widths.join(' ')+'] /FontDescriptor '+descriptor+' 0 R >>');
  };
  const regular=addEmbeddedFont(invoiceFonts.F1), bold=addEmbeddedFont(invoiceFonts.F2);
  const pages=[];
  for(const [index,part] of (professional||chunks).entries()){
    let stream;
    if(professional){stream=part;}else{stream=rule(727,44,568,{shade:ink,width:1.0});
    stream+=textAt(title,44,742,{font:'F2',size:21,ink:color});
    part.forEach((line,i)=>{
      const emph=/^(Total facturado|Invoiced total|Saldo pendiente|Balance due):/.test(line);
      stream+=textAt(line,44,694-i*17,emph?{font:'F2',ink:color}:{});
    });
    stream+='0.77 0.77 0.77 RG 44 48 m 568 48 l S\n';
    stream+=textAt((lang==='en'?'Page ':'Página ')+(index+1)+' / '+chunks.length,44,30,{size:9,ink:'0 0 0'});
    }
    const streamId=add('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    pages.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${streamId} 0 R >>`));
  }
  objects[1]=`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(id=>id+' 0 R').join(' ')}] >>`;
  let file='%PDF-1.4\n% '+(professional?invoiceBrand:'La Constancia')+'\n';
  const offsets=[0];
  objects.forEach((value,i)=>{offsets.push(file.length);file+=(i+1)+' 0 obj\n'+value+'\nendobj\n';});
  const start=file.length;
  file+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n';
  for(const byte of offsets.slice(1))file+=String(byte).padStart(10,'0')+' 00000 n \n';
  file+='trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
  return new Uint8Array([...file].map(char=>char.charCodeAt(0)));
}

const invoiceName=(id,lang)=>(lang==='en'?'La-Constancia-Invoice-':'La-Constancia-Factura-')+(/^\d{1,19}$/.test(String(id))?id:'pedido')+'.pdf';

export async function shareInvoice(invoice, runtime=globalThis,offerings=invoiceOfferings) {
  const bytes=invoicePDF(invoice,offerings);
  const name=Array.isArray(invoice.items)?invoiceName(invoiceNumber(invoice.number),invoice.lang).replace('La-Constancia-','Emporia-cakes-and-bakery-'):invoiceName(invoice.id,invoice.lang);
  const share=runtime.navigator;
  if(typeof runtime.File==='function'&&typeof share?.share==='function'&&typeof share?.canShare==='function'){
    const file=new runtime.File([bytes],name,{type:'application/pdf'});
    const files=[file];
    try {
      if(share.canShare({files})){
        await share.share({files,title:invoice.title});
        return 'shared';
      }
    }catch(error){
      if(error?.name==='AbortError')return 'cancelled';
    }
  }
  const url=runtime.URL.createObjectURL(new runtime.Blob([bytes],{type:'application/pdf'}));
  const link=runtime.document.createElement('a');
  link.href=url;link.download=name;
  try{runtime.document.body.append(link);link.click();}
  finally{link.remove();runtime.setTimeout(()=>runtime.URL.revokeObjectURL(url),60_000);}
  return 'downloaded';
}

const positiveId=value=>!(typeof value==='number'&&!Number.isSafeInteger(value))&&/^[1-9]\d{0,18}$/.test(String(value));
export async function loadCompleteInvoiceLines(db,ids){
  const unique=[...new Set(ids.filter(positiveId).map(String))];
  const results=new Map(unique.map(id=>[id,[]]));
  const groups=[];
  for(let i=0;i<unique.length;i+=50)groups.push(unique.slice(i,i+50));
  await Promise.all(groups.map(async group=>{
    const scope=new Set(group);
    const seen=new Set();
    let offset=0;
    try{
      for(let page=0;page<200;page++){
        const rows=await db.list('lc_order_items',{select:'order_id,product_id,product_name,quantity,unit_price,measured_weights',order_id:'in.('+group.join(',')+')',order:'order_id.asc,product_id.asc',limit:'100',offset:String(offset)});
        if(!Array.isArray(rows)||rows.length>100)throw new Error('Unexpected invoice item response');
        if(!rows.length)return;
        for(const row of rows){
          const orderId=String(row.order_id);
          const pair=orderId+':'+row.product_id;
          if(!scope.has(orderId)||!positiveId(row.product_id)||seen.has(pair))throw new Error('Invoice line scope or page could not be verified');
          seen.add(pair);
          results.get(orderId).push(row);
        }
        offset+=rows.length;
      }
      throw new Error('Invoice history exceeds supported pagination');
    }catch{
      for(const id of scope)results.set(id,null);
    }
  }));
  return results;
}

export function trustedInvoiceLines(order,lines) {
  if(!Array.isArray(lines)||!lines.length||order?.subtotal===undefined||order?.subtotal===null)return false;
  const toCents=value=>Math.round(Number(value)*100);
  let accumulated=0;
  for(const line of lines){
    const amount=orderLineCents(line.quantity,line.unit_price);
    if(amount===null||!validMeasuredWeights(line.measured_weights)||typeof line.product_name!=='string'||!line.product_name.trim())return false;
    accumulated+=amount;
  }
  const subtotal=toCents(order.subtotal);
  return Number.isSafeInteger(accumulated)&&Number.isSafeInteger(subtotal)&&subtotal>=0&&accumulated===subtotal;
}

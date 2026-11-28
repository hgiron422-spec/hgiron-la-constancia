import {orderLineCents,quantityMilli} from './quantities.js';
const units=['lb','piece','box'];
const reasons=['spoilage','return'];
const validId=x=>/^[1-9]\d{0,17}$/.test(String(x));
const amountCents=x=>{const s=String(x??'');return /^\d{1,12}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;};
export function checkedCredits(lines,expected){
 if(lines==null&&expected==null)return [];
 if(!Array.isArray(lines)||lines.length>25)return null;
 let sum=0;
 for(const r of lines){
  if(!r||!validId(r.product_id)||typeof r.name!=='string'||!r.name.trim()||!units.includes(r.unit)||!reasons.includes(r.reason))return null;
  const qty=quantityMilli(r.quantity),rate=amountCents(r.rate),amount=amountCents(r.amount);
  if(qty===null||(r.unit!=='lb'&&qty%1000)||rate===null||rate<=0||amount===null||amount<=0||orderLineCents(r.quantity,r.rate)!==amount)return null;
  sum+=amount;
 }
 if(!Number.isSafeInteger(sum)||(expected!=null&&amountCents(expected)!==sum))return null;
 return lines;
}
export function orderCreditLines(order){
 const lines=checkedCredits(order.product_credit_lines,order.product_credit);
 if(!lines)return null;
 if(lines.length&&(!Number.isSafeInteger(amountCents(order.total))||amountCents(order.subtotal)-amountCents(order.discount??0)-amountCents(order.product_credit)!==amountCents(order.total)))return null;
 return lines;
}
const unitLabel=(unit,lang)=>unit==='lb'?'lb':lang==='en'?(unit==='box'?'box':'pc'):(unit==='box'?'caja':'pieza');
export function creditInvoiceItems(lines,lang,cash){
 return lines.map(r=>({name:(lang==='en'?(r.reason==='spoilage'?'Spoilage credit':'Return credit'):(r.reason==='spoilage'?'Crédito por producto arruinado':'Crédito por devolución'))+' · '+r.name,
 qty:'-'+String(r.quantity)+' '+unitLabel(r.unit,lang),price:cash(r.rate),amount:cash(-Number(r.amount))}));
}
export const creditCents=lines=>lines.reduce((sum,row)=>sum+amountCents(row.amount),0);
export function creditForm(ctx,u,products){
 const {el}=ctx,{t,node,pick,field}=u;
 const lines=[], area=el('div',{class:'ops-items'});
 const instructions=el('p',{class:'muted'},t('Se descuenta de esta factura. Usa el precio original de la misma unidad. No cambia el inventario.','Applied to this invoice. Use the original price for the same unit. Inventory does not change.'));
 const add=el('button',{type:'button'},t('+ Crédito de producto','+ Product credit'));
 const limits=t('Indica producto, unidad, cantidad válida y el precio original del crédito. Usa hasta 3 decimales en libras.','Enter a product, unit, valid quantity, and original credit price. Use up to 3 decimals for pounds.');
 function addLine(saved={}){
  if(lines.length>=25)return;
  const product=pick(products.map(x=>[x.id,x.name]),{placeholder:t('Elegir producto','Choose product')});product.value=saved.product_id??'';
  const qty=node('text',{inputmode:'decimal',value:String(saved.quantity??''),maxlength:'10'});
  const rate=node('text',{inputmode:'decimal',value:String(saved.rate??''),maxlength:'13'});
  const unit=pick([['lb',t('Libras','Pounds')],['piece',t('Piezas','Pieces')],['box',t('Cajas','Boxes')]],{placeholder:t('Elegir unidad','Choose unit')});unit.value=saved.unit??'';
  const reason=pick([['spoilage',t('Producto arruinado','Spoiled product')],['return',t('Devolución','Return')]],{});reason.value=saved.reason??'spoilage';
  const remove=el('button',{type:'button'},t('Quitar crédito','Remove credit'));
  const row=el('div',{class:'ops-item'},field(t('Producto del crédito','Credit product'),product),field(t('Unidad del crédito','Credit unit'),unit),
    field(t('Cantidad del crédito','Credit quantity'),qty),field(t('Precio original USD por esa unidad','Original USD price per that unit'),rate),
    field(t('Motivo del crédito','Credit reason'),reason),remove);
  const record={product,qty,rate,unit,reason};lines.push(record);area.append(row);
  remove.addEventListener('click',()=>{lines.splice(lines.indexOf(record),1);row.remove();});
 }
 add.addEventListener('click',()=>addLine());
 return {editor:el('section',{class:'ops-credit-editor'},instructions,area,add),
  restore(saved=[]){lines.length=0;area.replaceChildren();saved.forEach(addLine);},
  values(){return lines.map(x=>{
    const q=quantityMilli(x.qty.value),r=amountCents(String(x.rate.value).trim().replace(',','.'));
    if(!validId(x.product.value)||q===null||r===null||r<=0||orderLineCents(q/1000,r/100)<=0||!units.includes(x.unit.value)||
      !reasons.includes(x.reason.value)||(x.unit.value!=='lb'&&q%1000))throw new Error(limits);
    return {product_id:x.product.value,quantity:q/1000,rate:r/100,unit:x.unit.value,reason:x.reason.value};
  });}};
}

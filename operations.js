import {mountSellerSales} from './seller-sales.js';
import {checkedCredits,orderCreditLines,creditInvoiceItems,creditCents,creditForm} from './product-credit.js';
import {makeWeightEditor,showRecordedWeight,weightInvoiceDetails,totalRecordedWeight} from './measured-weight.js';
import {customerNumberSelection,customerNumber,customerNumberLabel,customerIdArg,filterCustomers,customerSearchText} from './customer-number.js';
import {parseVoice,voiceButton,productQuickBar,productAddBar} from './order-quick.js';
import {canEditOrders,makeOrderEditor} from './order-edit.js';
import {deliveryModeLabel,isDirectOrder,warehouseOrdersQuery,warehouseReadyOrders} from './delivery-mode.js';
import {quantityMilli,orderLineCents,availableQuantity} from './quantities.js';
import {orderFailureReason} from './offline.js';
import {mountFinance} from './finance.js';
import {printInvoice,invoiceBrand,invoiceNumber,populateInvoiceDocument} from './invoice-layout.js';
import {loadCompleteInvoiceLines,trustedInvoiceLines,shareInvoice} from './invoice-pdf.js';
import {loadPaymentEvidence,orderPaymentState,paymentFilter,recordRemainingPayment} from './payment-status.js';
const customerColumns = 'id,Nombre_cliente,Direccion_cliente,Dia_visita,Vendedor_id,'+customerNumberSelection;
const customerTable = 'Clientes';
const uuid = () => globalThis.crypto.randomUUID();
const today = () => {
  const date=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/New_York'}).formatToParts(new Date());
  return ['year','month','day'].map(type=>date.find(part=>part.type===type).value).join('-');
};
const tomorrow = () => {
  const day = new Date(today()+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()+1);
  return day.toISOString().slice(0,10);
};
const directionsURL = destination => {
  const url=new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api','1');
  url.searchParams.set('destination',destination);
  return url.href;
};
const cents = value => Math.round(Number(value) * 100);
const idEq = (a, b) => String(a) === String(b);
const customerName = (rows, id) => rows.find(row => idEq(row.id,id))?.Nombre_cliente ?? ('#' + id);
const productName = (rows, id) => rows.find(row => idEq(row.id,id))?.name ?? ('#' + id);
const byDate = {select:'*', order:'id.desc', limit:'150'};
const ordersQuery = {select:'*', order:'id.desc',limit:'150'};

const validCostInput = value => /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) && Number(value)<10000000000;
const optionalAmount = (value,cash) => value === null || value === undefined || value === '' ||
  !Number.isFinite(Number(value)) ? '—' : cash(value);

function ui(ctx) {
  const {lang, el} = ctx;
  const t = ctx.t2 ?? ((es,en) => lang === 'en' ? en : es);
  const cash = value => new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US',{style:'currency',currency:'USD'}).format(Number(value)||0);
  const field = (label,input) => el('label',{class:'ops-field'},el('span',{},label),input);
  const node = (type,attrs={}) => el('input',{type,...attrs});
  const pick = (options,{placeholder=null,...attrs}={}) => {
    const out = el('select', attrs);
    if (placeholder) out.append(el('option',{value:''},placeholder));
    for (const [value,label] of options) out.append(el('option',{value:String(value)},String(label)));
    return out;
  };
  const table = (headers, rows) => {
    if (!rows.length) return el('p',{class:'ops-empty'},t('No hay registros para mostrar.','No records to show.'));
    const body=el('tbody',{});
    rows.forEach(row=>body.append(el('tr',{},...row.map(value=>el('td',{},value ?? '')))));
    return el('div',{class:'ops-scroll',tabindex:'0',role:'region','aria-label':t('Tabla de registros','Records table')},
      el('table',{class:'ops-table'},el('thead',{},el('tr',{},...headers.map(h=>el('th',{scope:'col'},h)))),body));
  };
  const run = async (control, perform, {refresh=true}={}) => {
    if (control.disabled) return;
    control.disabled=true;
    try {
      const response=await perform();
      if (refresh && !response?.cancelled) {
        const queued=response?.queued===true;
        ctx.notify(queued ? t('Guardado en este dispositivo. Pendiente de sincronizar.','Saved on this device. Sync pending.') : t('Cambios guardados.','Changes saved.'));
        await ctx.refresh();
      }
      return response;
    } catch (err) {
      ctx.notify(err?.message || t('No se pudo completar la operación.','The operation could not be completed.'),{error:true});
      return undefined;
    } finally {
      control.disabled=false;
    }
  };
  const button = (label,handler,{className='',refresh=true}={}) => {
    const control=el('button',{type:'button',class:className},label);
    control.addEventListener('click',()=>run(control,handler,{refresh}));
    return control;
  };
  const form = (fields,label,handler,{refresh=true}={}) => {
    const control=el('button',{type:'submit',class:'ops-primary'},label);
    const out=el('form',{class:'ops-form'},...fields,el('div',{class:'ops-actions'},control));
    out.addEventListener('submit',event=>{
      event.preventDefault();
      if(out.reportValidity()) { void run(control,handler,{refresh}); return; }
      // A hidden or folded field cannot show the browser bubble: say what is missing instead of doing nothing.
      const bad=[...out.elements].find(e=>e.willValidate&&!e.checkValidity());
      if(bad&&(bad.hidden||bad.offsetParent===null)){
        const label=bad.closest('label')?.querySelector('span')?.textContent||bad.getAttribute('aria-label')||'';
        ctx.notify((label?label+': ':'')+(bad.validationMessage||t('Falta completar un dato.','A field is missing.')),{error:true});
        bad.closest('details')?.setAttribute('open','');
      }
    });
    return out;
  };
  const panel = (heading,...children) => el('section',{class:'ops-panel'},el('h2',{},heading),...children);
  const fold = (heading,note,...children) => el('details',{class:'ops-panel fold'},el('summary',{},el('span',{},heading),note?el('span',{class:'fold-note'},note):null),...children);
  const orderLabel = row => '#'+row.id+' · '+cash(total(row));
  const choice = rows=>rows.map(r=>[r.id,r.name]);
  const status = value => ({
    pending:t('Pendiente','Pending'), approved:t('Aprobado','Approved'), rejected:t('Rechazado','Rejected'),
    received:t('Recibido','Received'), confirmed:t('Confirmado','Confirmed'), draft:t('Borrador','Draft'),
    canceled:t('Cancelado','Cancelled'), scheduled:t('Programado','Scheduled'), dispatched:t('En reparto','Dispatched'), delivered:t('Entregado','Delivered'),
    cancelled:t('Cancelado','Cancelled'), verified:t('Verificado','Verified'), receive:t('Recepción','Receipt'), transfer:t('Traslado','Transfer'), dispatch:t('Entrega','Delivery'), created:t('Creado','Created'),
    cash:t('Efectivo','Cash'),check:t('Cheque','Check'),zelle:'Zelle',
  })[value] ?? value ?? '—';
  return {t, field,node,pick,table,run,button,form,panel,fold,cash,choice,status,orderLabel};
}
const total = row => row.total ?? row.net_total ?? (Number(row.subtotal ?? row.gross_total)||0)-(Number(row.discount_amount ?? row.discount)||0);
function remainingPaymentForm(ctx,u,row,state){
  const {db,el}=ctx;
  const {t,pick,node,field,cash}=u;
  const method=pick([['cash',t('Efectivo','Cash')],['check',t('Cheque','Check')],['zelle','Zelle']],
    {required:true,placeholder:t('Selecciona el método recibido','Select the method received')});
  const reference=node('text',{maxlength:'120'});
  const refField=field(t('Referencia de cheque o Zelle','Check or Zelle reference'),reference);
  refField.hidden=true;
  const bankInput=node('text',{maxlength:'80'});
  const bankField=field(t('Banco del cheque','Check bank'),bankInput);bankField.hidden=true;
  const hint=el('p',{class:'muted'},t('Úsalo solo si recibiste el saldo completo.','Use this only if you received the entire balance.'));
  const message=el('p',{class:'notice',role:'status',hidden:true});
  const submit=el('button',{type:'submit',class:'ops-primary'},t('Registrar ','Record ')+cash(state.remaining/100));
  const statusText=(text,error=false)=>{
    message.hidden=false;message.className='notice'+(error?' error':'');message.textContent=text;
  };
  method.addEventListener('change',()=>{
    reference.required=method.value==='check'||method.value==='zelle';
    refField.hidden=!reference.required;
    if(!reference.required)reference.value='';
    bankInput.required=method.value==='check';bankField.hidden=!bankInput.required;if(!bankInput.required)bankInput.value='';
  });
  let fingerprint=null,requestId=null,busy=false,ambiguous=false;
  const editor=el('form',{class:'ops-payment-editor stack'},hint,field(t('Método recibido','Method received'),method),refField,bankField,submit,message);
  editor.addEventListener('submit',async evt=>{
    evt.preventDefault();
    if(busy||!editor.reportValidity()||!['cash','check','zelle'].includes(method.value))return;
    const ref=reference.value.trim();
    if(method.value!=='cash'&&!ref){statusText(t('Escribe la referencia.','Enter the reference.'),true);reference.focus();return;}
    const attempt=JSON.stringify([method.value,ref]);
    if(attempt!==fingerprint){
      if(ambiguous){statusText(t('Verifica primero el resultado del intento anterior o reintenta con los mismos datos.','Verify the previous attempt first, or retry with the same details.'),true);return;}
      requestId=uuid();fingerprint=attempt;
    }
    const noncash=method.value!=='cash';
    const confirmed=globalThis.confirm?.(t(
      '¿Confirmas que recibiste '+cash(state.remaining/100)+' para el pedido #'+row.id+'?'+(noncash?' El cobro quedará por verificar.':''),
      'Confirm that you received '+cash(state.remaining/100)+' for order #'+row.id+'?'+(noncash?' Payment will await verification.':'')
    ));
    if(!confirmed)return;
    busy=true;submit.disabled=true;method.disabled=true;reference.disabled=true;
    let canRetry=true;
    try{
      await recordRemainingPayment(db,{orderId:row.id,expectedCents:state.remaining,method:method.value,reference:ref,requestId,bank:method.value==='check'?bankInput.value.trim():''});
      canRetry=false;
      const success=noncash?t('Cobro registrado. Ahora falta verificarlo en Cobros.','Payment recorded. It still needs verification in Payments.'):t('Pago registrado.','Payment recorded.');
      statusText(success);ctx.notify(success);ctx.refresh();
    }catch(error){
      const messages={
        offline:t('Conéctate para registrar este pago.','Connect to record this payment.'),
        invalid:t('Revisa el método y la referencia.','Check the method and reference.'),
        changed:t('El saldo cambió. Recarga Pedidos antes de registrar otro cobro.','The balance changed. Reload Orders before recording another payment.'),
        review:t('Ya hay un cobro por verificar. Revísalo en Cobros. No registré otro pago.','A payment is already awaiting verification. Review it in Payments. No additional payment was recorded.'),
        unknown:t('No se pudo comprobar el saldo. Recarga antes de continuar.','Could not verify the balance. Reload before continuing.')
      };
      if(!messages[error?.reason])ambiguous=true;
      statusText(messages[error?.reason]??t('No pude comprobar el resultado. Revisa Cobros o reintenta con el mismo método y referencia.','Could not confirm the outcome. Review Payments or retry with the same method and reference.'),true);
    }finally{busy=false;submit.disabled=!canRetry;method.disabled=!canRetry;reference.disabled=!canRetry;}
  });
  return el('details',{class:'ops-payment-disclosure'},el('summary',{},t('Marcar pagado','Mark paid')),editor);
}

function decimalQuantityInput(node,attrs={}){
  return node('text',{required:true,inputmode:'decimal',maxlength:'10',...attrs});
}
function readDecimalQuantity(raw,t){
  const milli=quantityMilli(raw);
  if(milli===null)throw new Error(t('Ingresa una cantidad de 0,001 a 999999,999, con hasta 3 decimales.','Enter a quantity from 0.001 to 999999.999 with up to 3 decimal places.'));
  return milli/1000;
}
const normalizeSearch=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function searchableChoice(ctx,u,entries,{searchLabel,label,placeholder,noMatches,missingSelection,searchPlaceholder,filterRows}){
  const {el}=ctx,{t,field,node,pick}=u;
  const search=node('search',{placeholder:searchPlaceholder??t('Escribe el nombre','Type the name'),autocomplete:'off'});
  const select=pick(entries.map(c=>[c.id,c.label]),{required:true,placeholder});
  const feedback=el('p',{class:'muted',role:'status','aria-live':'polite'});
  function filter(){
    const previous=select.value,term=normalizeSearch(search.value);
    const matches=filterRows?filterRows(entries,term):entries.filter(row=>!term||normalizeSearch(row.name).includes(term));
    select.replaceChildren(el('option',{value:''},placeholder),...matches.map(c=>el('option',{value:c.id},c.label)));
    const kept=matches.some(c=>c.id===previous);
    select.value=kept?previous:'';
    if(!kept&&previous)select.dispatchEvent?.(new Event('change'));
    feedback.textContent=previous&&!kept?missingSelection:
      !term?'':matches.length?matches.length+' '+t('coincidencias. Elige en la lista.','matches. Choose from the list.'):noMatches;
  }
  search.addEventListener('input',filter);
  search.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();select.focus?.();}});
  return {select,node:el('div',{class:'ops-customer-picker'},field(searchLabel,search),field(label,select),feedback),
    clear(){select.value='';search.value='';filter();}};
}
// Fast customer picker: instant tappable results, recent customers, search by name, number, address or phone.
function searchableCustomer(ctx,u,customers){
  const {el}=ctx,{t,pick}=u;
  const entries=customers.map(c=>({id:customerNumber(c),name:c.Nombre_cliente??customerNumberLabel(c,t),
    address:c.Direccion_cliente?.trim()??'',phone:c.Telefono_cliente?.trim()??''})).filter(c=>c.id);
  const byId=new Map(entries.map(c=>[c.id,c]));
  const select=pick(entries.map(c=>[c.id,c.name]),{required:true,placeholder:t('Seleccionar cliente','Select customer')});
  select.hidden=true;select.tabIndex=-1;select.required=false;
  const recentKey='lc.recentCustomers';
  const recent=()=>{try{return (JSON.parse(localStorage.getItem(recentKey)||'[]')).filter(id=>byId.has(id)).slice(0,6);}catch{return [];}};
  const remember=id=>{try{localStorage.setItem(recentKey,JSON.stringify([id,...recent().filter(x=>x!==id)].slice(0,12)));}catch{}};
  const search=el('input',{type:'search',autocomplete:'off',enterkeyhint:'search',placeholder:t('Nombre, #, dirección o teléfono','Name, #, address or phone'),'aria-label':t('Buscar cliente','Find customer')});
  const results=el('div',{class:'cust-results',role:'listbox'});
  const chosen=el('div',{class:'cust-chosen',hidden:true});
  const hint=el('p',{class:'muted cust-hint',role:'status','aria-live':'polite'});
  const rank=(row,q)=>{const n=customerSearchText(row.name);return n.startsWith(q)?0:n.split(/\s+/).some(w=>w.startsWith(q))?1:2;};
  const choose=id=>{
    select.value=id||'';select.dispatchEvent(new Event('change'));
    const c=byId.get(id);
    if(c){remember(id);search.value='';results.replaceChildren();hint.textContent='';
      const change=el('button',{type:'button',class:'small'},t('Cambiar','Change'));
      change.addEventListener('click',()=>{choose('');search.focus();});
      chosen.replaceChildren(el('div',{},el('strong',{},c.name),el('span',{class:'muted'},[customerNumberLabel(c.id,t),c.address].filter(Boolean).join(' · '))),change);
      chosen.hidden=false;search.parentElement.hidden=true;
    }else{chosen.hidden=true;search.parentElement.hidden=false;draw();}
  };
  const row=c=>{const b=el('button',{type:'button',class:'cust-row',role:'option'},el('strong',{},c.name),el('span',{class:'muted'},[customerNumberLabel(c.id,t),c.address,c.phone].filter(Boolean).join(' · ')));
    b.addEventListener('click',()=>choose(c.id));return b;};
  function draw(){
    const q=customerSearchText(search.value);
    if(!q){const r=recent().map(id=>byId.get(id));
      results.replaceChildren(...(r.length?[el('p',{class:'cust-label'},t('Recientes','Recent')),...r.map(row)]:[]));
      hint.textContent=r.length?'':t('Escribe 2 o 3 letras del nombre, el número, la dirección o el teléfono.','Type 2–3 letters of the name, the number, the address or the phone.');return;}
    const matches=filterCustomers(entries,search.value,c=>c.name+' '+c.address+' '+c.phone)
      .sort((a,b)=>rank(a,q)-rank(b,q)||a.name.localeCompare(b.name,ctx.lang));
    results.replaceChildren(...matches.slice(0,8).map(row));
    hint.textContent=!matches.length?t('No hay clientes con eso. Prueba con otra parte del nombre o el teléfono.','No customers match. Try another part of the name or the phone.')
      :matches.length>8?t('Mostrando 8 de ','Showing 8 of ')+matches.length+t('. Escribe un poco más.','. Type a bit more.'):'';
  }
  search.addEventListener('input',draw);
  search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();results.querySelector('.cust-row')?.click();}});
  draw();
  const node=el('div',{class:'ops-customer-picker'},el('span',{class:'cust-title'},t('Cliente','Customer')),chosen,el('div',{class:'cust-search'},search),results,hint,select);
  return {select,node,clear(){choose('');search.value='';draw();},set(id){if(byId.has(String(id)))choose(String(id));}};
}
// Fast order picker: search by customer, order # or invoice #; tap to choose. Keeps the original <select> (hidden).
function fastOrderPicker(ctx,u,select,orders,customers,title){
  const {el}=ctx,{t,cash}=u;
  const byId=new Map(orders.map(o=>[String(o.id),o]));
  select.hidden=true;select.tabIndex=-1;select.required=false;
  const nameOf=o=>customers.find(c=>idEq(c.id,o.customer_id))?.Nombre_cliente??('#'+o.customer_id);
  const invOf=o=>invoiceNumber(o.invoice_number_text);
  const text=o=>customerSearchText([nameOf(o),'#'+o.id,invOf(o)?t('factura ','invoice ')+invOf(o):''].join(' '));
  const search=el('input',{type:'search',autocomplete:'off',enterkeyhint:'search',placeholder:t('Cliente, # de pedido o factura','Customer, order # or invoice'),'aria-label':title});
  const results=el('div',{class:'cust-results',role:'listbox'}), chosen=el('div',{class:'cust-chosen',hidden:true}), hint=el('p',{class:'muted cust-hint',role:'status'});
  const box=el('div',{class:'cust-search'},search);
  const label=o=>[nameOf(o),'#'+o.id+(invOf(o)?' · '+t('Factura ','Invoice ')+invOf(o):''),cash(total(o))];
  const choose=id=>{
    select.value=id||'';select.dispatchEvent(new Event('change'));
    const o=byId.get(String(id));
    if(o){const [n,meta,amt]=label(o);const change=el('button',{type:'button',class:'small'},t('Cambiar','Change'));
      change.addEventListener('click',()=>{choose('');search.focus();});
      chosen.replaceChildren(el('div',{},el('strong',{},n),el('span',{class:'muted'},meta+' · '+amt)),change);
      chosen.hidden=false;box.hidden=true;results.replaceChildren();hint.textContent='';search.value='';}
    else{chosen.hidden=true;box.hidden=false;draw();}
  };
  const row=o=>{const [n,meta,amt]=label(o);const b=el('button',{type:'button',class:'cust-row',role:'option'},
      el('strong',{},n),el('span',{class:'muted'},meta+' · '+amt));b.addEventListener('click',()=>choose(String(o.id)));return b;};
  function draw(){
    const q=customerSearchText(search.value), options=[...select.options].map(op=>byId.get(op.value)).filter(Boolean);
    if(!q){const r=options.slice(0,5);results.replaceChildren(...(r.length?[el('p',{class:'cust-label'},t('Más recientes','Most recent')),...r.map(row)]:[]));
      hint.textContent=options.length?'':t('No hay pedidos disponibles aquí.','No orders available here.');return;}
    const digits=q.replace(/\D/g,'');
    const m=options.filter(o=>text(o).includes(q)||(digits&&(String(o.id)===digits||invOf(o)===digits)));
    results.replaceChildren(...m.slice(0,8).map(row));
    hint.textContent=!m.length?t('No hay pedidos con eso.','No matching orders.'):m.length>8?t('Mostrando 8 de ','Showing 8 of ')+m.length+t('. Escribe un poco más.','. Type a bit more.'):'';
  }
  search.addEventListener('input',draw);
  search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();results.querySelector('.cust-row')?.click();}});
  queueMicrotask(()=>select.form?.addEventListener('reset',()=>setTimeout(()=>choose(''),0)));
  draw();
  return el('div',{class:'ops-customer-picker'},el('span',{class:'cust-title'},title),chosen,box,results,hint,select);
}
function searchableProduct(ctx,u,products){
  const {t}=u;
  return searchableChoice(ctx,u,products.map(p=>({id:String(p.id),name:p.name,label:p.name})),{
    searchLabel:t('Buscar producto por nombre','Find product by name'),label:t('Producto','Product'),
    placeholder:t('Seleccionar producto','Select product'),noMatches:t('No hay productos con ese nombre.','No products with that name.'),
    missingSelection:t('La selección se quitó. Elige otro producto de la lista.','Selection cleared. Choose another product from the list.')
  });
}
async function orders(ctx,host,u) {
  const {db,el,role}=ctx;
  const {t,field,node,pick,table,panel,form,button,cash,status,choice,orderLabel}=u;
  const fold=u.fold;
  const selling=role==='admin'||role==='vendedor';
  const [customers,products,prices,rows,discounts,returns,ownerCanEdit]=await Promise.all([
    db.list(customerTable,{select:customerColumns+(selling?',Telefono_cliente':''),order:'Nombre_cliente.asc',limit:'500'}),
    db.list('lc_products',{select:'*',order:'name.asc',limit:'500'}),
    db.list('lc_customer_prices',{select:'*',limit:'1000'}),
    db.list('lc_orders',{...ordersQuery,select:'*,invoice_number_text:invoice_number::text,customer_id_text:customer_id::text'}), db.list('lc_discount_requests',byDate), db.list('lc_returns',byDate),
    role==='admin'?canEditOrders(db):false
  ]);
  const [evidence,invoiceItems]=await Promise.all([
    selling?loadPaymentEvidence(db,rows.map(row=>row.id)):Promise.resolve(new Map()),
    selling?loadCompleteInvoiceLines(db,rows.map(row=>row.id)):Promise.resolve(new Map())
  ]);
  const orderItems=[...invoiceItems.values()].flatMap(items=>items??[]);
  const customerPicker=searchableCustomer(ctx,u,customers);
  const cust=customerPicker.select;
  if(ctx.sectionOptions?.customerId)queueMicrotask(()=>{customerPicker.set(ctx.sectionOptions.customerId);customerPicker.node.closest('details')?.setAttribute('open','');customerPicker.node.scrollIntoView({behavior:'smooth',block:'center'});});
  const notes = node('text',{maxlength:'400'});
  const mode=pick(['same_day','warehouse'].map(value=>[value,deliveryModeLabel(value,t)]),{required:true,placeholder:t('Seleccionar opción','Select an option'),'aria-describedby':'order-delivery-help'});
  const modeHelp=el('p',{id:'order-delivery-help',class:'muted'},t('Entrega hoy: el vendedor lleva el producto. Enviar a bodega: la bodega prepara y despacha el pedido.','Deliver today: the seller has the product. Send to warehouse: warehouse staff prepare and dispatch the order.'));
  const itemArea=el('div',{class:'ops-items'});
  const preview=el('p',{class:'ops-estimate','aria-live':'polite'});
  const lines=[];
  const weightPreview=el('p',{class:'ops-estimate ops-weight-total','aria-live':'polite'});
  const updateWeight=()=>showRecordedWeight(weightPreview,lines,ctx.lang);
  const activeProducts=products.filter(p=>p.active!==false);
  const archivedOrderError=()=>new Error(t('Ese producto está archivado. Actualiza Pedidos y elige un producto activo.','That product is archived. Refresh Orders and select an active product.'));
  const unitPriceOf=id=>{const p=products.find(row=>idEq(row.id,id));const custom=prices.find(row=>idEq(row.product_id,id)&&idEq(row.customer_id,cust.value));return custom?.price ?? p?.price ?? p?.base_price ?? 0;};
  let persistInvoice=()=>{}, forgetInvoice=()=>{};
  const totalBar=el('div',{class:'order-totalbar'});
  const estimate=()=>{
    let value=0;
    for(const line of lines){
      const cents=orderLineCents(line.quantity.value,unitPriceOf(line.product.value));
      value+=cents??0;
      line.priceLabel.textContent=cash(unitPriceOf(line.product.value))+' c/u';
      line.totalLabel.textContent=cents==null?'—':cash(cents/100);
    }
    preview.textContent=t('Subtotal estimado: ','Estimated subtotal: ')+cash(value/100);
    totalBar.replaceChildren(el('span',{},lines.length+' '+(lines.length===1?t('producto','product'):t('productos','products'))),el('strong',{},cash(value/100)));
    emptyLines.hidden=lines.length>0;
    persistInvoice();
  };
  const emptyLines=el('p',{class:'muted lines-empty'},t('Agrega productos con el buscador, con los atajos o dictando por voz 🎤.','Add products with the search, the shortcuts or by voice 🎤.'));
  const addLine=(saved=null)=>{
    const product=pick(choice(activeProducts),{required:true,placeholder:t('Elegir producto','Choose product')});
    product.hidden=true;product.required=false;
    const quantity=decimalQuantityInput(node,{value:saved?String(saved.quantity):'1','aria-label':t('Cantidad','Quantity')});
    quantity.classList.add('qty-input');
    if(saved)product.value=String(saved.product_id);
    const name=el('strong',{class:'line-name'},products.find(p=>idEq(p.id,product.value))?.name??t('Producto','Product'));
    const priceLabel=el('span',{class:'muted line-price'});
    const totalLabel=el('strong',{class:'line-total'});
    const step=d=>{const cur=Number(String(quantity.value).replace(',','.'))||0;const next=Math.max(0,Math.round((cur+d)*1000)/1000);quantity.value=String(next||1);estimate();};
    const minus=el('button',{type:'button',class:'step-btn','aria-label':t('Menos','Less')},'−');
    const plus=el('button',{type:'button',class:'step-btn','aria-label':t('Más','More')},'+');
    minus.addEventListener('click',()=>step(-1));plus.addEventListener('click',()=>step(1));
    const remove=el('button',{type:'button',class:'line-remove','aria-label':t('Quitar','Remove')},'✕');
    let weight=null;
    // When weights are entered (typed or dictated), the quantity becomes their total in pounds.
    const onWeights=()=>{
      try{const v=weight?.read();if(v&&v.milli.length){quantity.value=String(Math.round(v.milli.reduce((a,b)=>a+b,0))/1000);quantity.readOnly=true;quantity.title=t('Suma de los pesos','Sum of the weights');}else{quantity.readOnly=false;quantity.title='';}}catch{}
      estimate();updateWeight();
    };
    weight=makeWeightEditor(ctx,u,id=>products.find(p=>idEq(p.id,id))?.name,id=>saved&&String(saved.product_id)===id?saved.measured_weights:null,onWeights);
    weight.setProduct(product.value);
    const row=el('div',{class:'line-row'},
      el('div',{class:'line-info'},name,priceLabel),
      el('div',{class:'stepper-box'},minus,quantity,plus),
      totalLabel,remove,product,(()=>{
        const box=el('details',{class:'line-weight'},el('summary',{},'⚖️ '+t('Pesos por pieza (opcional)','Weights per piece (optional)')),weight.region);
        if(saved?.measured_weights)box.open=true;
        return box;
      })());
    const line={product,quantity,row,remove,weight,priceLabel,totalLabel};
    lines.push(line);
    if(saved&&saved.__top)itemArea.prepend(row);else itemArea.append(row);
    product.addEventListener('change',()=>{weight.setProduct(product.value);estimate();updateWeight();});
    quantity.addEventListener('input',estimate);
    remove.addEventListener('click',()=>{lines.splice(lines.indexOf(line),1);row.remove();estimate();updateWeight();});
    estimate();updateWeight();
    return line;
  };
  // Add a product, or add to its quantity when it is already in the order.
  const addProduct=(p,qty=1)=>{
    const found=lines.find(l=>idEq(l.product.value,p.id));
    if(found){const cur=Number(String(found.quantity.value).replace(',','.'))||0;found.quantity.value=String(Math.round((cur+qty)*1000)/1000);estimate();found.row.classList.remove('flash');void found.row.offsetWidth;found.row.classList.add('flash');return found;}
    const line=addLine({product_id:p.id,quantity:qty,__top:true});line.row.classList.add('flash');return line;
  };
  cust.addEventListener('change',estimate);
  const counts=new Map();for(const it of orderItems)counts.set(String(it.product_id),(counts.get(String(it.product_id))??0)+1);
  const favorites=[...activeProducts].sort((a,b)=>(counts.get(String(b.id))??0)-(counts.get(String(a.id))??0)).slice(0,8);
  const quick=productAddBar(ctx,activeProducts,favorites,(p,q)=>{const line=addProduct(p,q);line?.row?.scrollIntoView?.({block:'nearest'});});
  const modeBox=el('div',{class:'mode-toggle',role:'group','aria-label':t('Tipo de entrega','Delivery method')},
    ...['same_day','warehouse'].map(v=>{const b=el('button',{type:'button','data-mode':v},v==='same_day'?'🚚 '+t('Entrega hoy','Deliver today'):'🏬 '+t('Enviar a bodega','Send to warehouse'));
      b.addEventListener('click',()=>{mode.value=v;paintMode();});return b;}));
  const paintMode=()=>modeBox.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.mode===mode.value));
  mode.hidden=true;mode.required=false;mode.addEventListener('change',paintMode);
  if(!mode.value){mode.value='same_day';}
  paintMode();
  // The invoice in progress lives on the phone (shared with the Catalog) until it is saved.
  let persistOn=false, persistTimer=null, catalogMod=null, applyCart=null;
  const workingInvoice=()=>({
    customerId:cust.value||null, mode:mode.value||'same_day', notes:notes.value||'',
    // When the form is editing a saved draft, the cart already contains that draft's lines.
    baseDraft:draft&&!create.hidden?{id:draft.id,revision:draft.revision}:null,
    items:lines.filter(l=>l.product.value).map(l=>{
      let w=null;try{w=l.weight.read();}catch{}
      const q=Number(String(l.quantity.value).replace(',','.'))||0;
      return {product_id:String(l.product.value),quantity:q,...(w&&w.milli.length?{weights:w.milli.map(n=>n/1000)}:{})};
    })
  });
  persistInvoice=()=>{
    if(!persistOn||!catalogMod)return;
    clearTimeout(persistTimer);
    persistTimer=setTimeout(()=>{const w=workingInvoice();if(w.items.length||w.customerId)catalogMod.writeCart(ctx,w);else catalogMod.clearCart(ctx);},150);
  };
  forgetInvoice=()=>{clearTimeout(persistTimer);catalogMod?.clearCart(ctx);};
  if(selling){
    catalogMod=await import('./catalog.js');
    const cart=catalogMod.readCart(ctx);
    applyCart=()=>{
      const putLine=(p,it,merge)=>{
        const q=Number(it.quantity)||1, existing=lines.find(l=>idEq(l.product.value,p.id));
        if(Array.isArray(it.weights)&&it.weights.length){
          const line=existing??addLine({product_id:p.id,quantity:q});
          if(!line.weight.addWeights(it.weights)){if(existing&&merge)addProduct(p,q);else line.quantity.value=String(q);}
          line.row.classList.add('flash');
        }else if(existing&&merge)addProduct(p,q);
        else{const line=existing??addLine({product_id:p.id,quantity:q});line.quantity.value=String(q);}
      };
      if(cart.items?.length&&(!create.hidden||draft)){
        let merged=false;
        if(draft&&create.hidden){
          const same=cart.baseDraft&&cart.baseDraft.id===draft.id&&cart.baseDraft.revision===draft.revision;
          restoreDraft();
          if(same)resetLineItems([]);else merged=true;
        }
        for(const it of cart.items){const p=activeProducts.find(x=>idEq(x.id,it.product_id));if(p)putLine(p,it,merged);}
        if(cart.customerId&&!ctx.sectionOptions?.customerId&&!merged)customerPicker.set(cart.customerId);
        if(cart.mode&&!merged){mode.value=cart.mode;paintMode();}
        if(cart.notes&&!notes.value)notes.value=cart.notes;
        estimate();
        const f=itemArea.closest('details');if(f)f.open=true;
        ctx.notify(merged
          ?t('Se agregaron los productos del catálogo a tu borrador. Toca "Guardar y revisar factura" para actualizarlo.','Catalog products were added to your draft. Tap "Save and review invoice" to update it.')
          :t('Tu factura en formación sigue aquí. Elige el cliente y guárdala cuando esté lista.','Your invoice in progress is still here. Choose the customer and save it when ready.'));
        itemArea.scrollIntoView({behavior:'smooth',block:'center'});
      }
      persistOn=true;persistInvoice();
    };
    cust.addEventListener('change',()=>persistInvoice());
    mode.addEventListener('change',()=>persistInvoice());
    notes.addEventListener('input',()=>persistInvoice());
  }
  const voiceCustomers=customers.map(c=>({id:customerNumber(c),name:c.Nombre_cliente??''})).filter(c=>c.id);
  const voice=voiceButton(ctx,(text,live)=>{
    const r=parseVoice(text,voiceCustomers,activeProducts);
    if(r.customer)customerPicker.set(r.customer.id);
    for(const it of r.items){
      if(it.weights?.length){
        const existing=lines.find(l=>idEq(l.product.value,it.product.id));
        if(existing){if(!existing.weight.addWeights(it.weights))addProduct(it.product,it.quantity);else existing.row.classList.add('flash');}
        else{const line=addLine({product_id:it.product.id,quantity:it.quantity});line.weight.addWeights(it.weights);line.row.classList.add('flash');}
      }else addProduct(it.product,it.quantity);
    }
    if(r.mode){mode.value=r.mode;paintMode();}
    const parts=[];
    if(r.customer)parts.push('👤 '+r.customer.name);
    if(r.items.length)parts.push('🧾 '+r.items.map(i=>i.quantity+(i.weights?.length?' lb':'')+' '+i.product.name+(i.weights?.length?' ('+i.weights.join(' + ')+')':'')).join(', '));
    if(r.mode)parts.push(r.mode==='same_day'?'🚚 '+t('Entrega hoy','Deliver today'):'🏬 '+t('Bodega','Warehouse'));
    live.textContent=(parts.length?t('Entendí: ','Got it: ')+parts.join(' · '):t('No entendí el pedido. Intenta otra vez, despacio.','I did not understand. Try again, slowly.'))
      +(r.unknown.length?' — '+t('No encontré: ','Not found: ')+r.unknown.join(', '):'');
  });
  const credits=role==='admin'?creditForm(ctx,u,products):null;
  let createKey=uuid(),draft=null,busyDraft=false,finalizeUnconfirmed=false;
  const reviewBox=el('div',{'aria-live':'polite'});
  const isOnline=()=>globalThis.navigator?.onLine!==false;
  const noConnection=()=>new Error(t('Conéctate para guardar o finalizar el borrador.','Connect to save or finalize the draft.'));
  function resetLineItems(items=[]){
    itemArea.replaceChildren();lines.length=0;
    items.forEach(item=>addLine(item));estimate();
  }
  function restoreDraft(){
    customerPicker.set(draft.customer_id);mode.value=draft.mode;mode.dispatchEvent(new Event('change'));notes.value=draft.notes??'';
    resetLineItems(draft.items);credits?.restore(draft.credits??[]);estimate();updateWeight();reviewBox.replaceChildren();create.hidden=false;
  }
  function saveArgs(values){
    return {p_draft_id:draft?.id??createKey,p_expected_revision:draft?.revision??0,
      p_customer_id:values.customerId,p_mode:values.mode,p_items:values.items,p_notes:values.notes};
  }
  const rawCredit=line=>({product_id:String(line.product_id),quantity:line.quantity,rate:line.rate,unit:line.unit,reason:line.reason});
  function saveDraft(values){
    const args=saveArgs(values);
    return credits&&(values.credits?.length||draft?.credits?.length)?
      db.rpc('lc_save_order_draft_credits',{...args,p_credits:(values.credits??[]).map(rawCredit)}):db.rpc('lc_save_order_draft',args);
  }
  function validateDraft(row){
    if(!row||typeof row.id!=='string'||!/^[\da-f-]{36}$/i.test(row.id)||!Number.isInteger(row.revision)||row.revision<1)
      throw new Error(t('No se confirmó el borrador. Vuelve a abrir Pedidos para comprobarlo.','The draft was not confirmed. Reopen Orders to check it.'));
    if(row.unavailable)return row;
    if(!Array.isArray(row.items)||!row.items.length||!Array.isArray(row.quote)||row.items.length!==row.quote.length||
      !row.items.every((item,i)=>String(item.product_id)===String(row.quote[i]?.product_id)&&
          orderLineCents(item.quantity,row.quote[i]?.price)===Math.round(Number(row.quote[i]?.amount)*100))||
      row.quote.reduce((sum,item)=>sum+Math.round(Number(item.amount)*100),0)!==Math.round(Number(row.subtotal)*100))
      throw new Error(t('No se pudo comprobar el total del borrador.','Could not verify the draft total.'));
    const reviewCredits=checkedCredits(row.credits??[]);
    if(!reviewCredits||creditCents(reviewCredits)>Math.round(Number(row.subtotal)*100))throw new Error(t('No se pudieron comprobar los créditos.','Could not verify credits.'));
    return row;
  }
  function showDraft(){
    // Never leave a saved draft hidden inside the folded "Nuevo pedido" panel.
    setTimeout(()=>{const f=reviewBox.closest('details');if(f){f.open=true;f.classList.add('has-draft');}reviewBox.scrollIntoView({behavior:'smooth',block:'start'});},0);
    create.hidden=true;
    const discard=button(t('Descartar borrador','Discard draft'),async()=>{
      if(busyDraft||finalizeUnconfirmed||!globalThis.confirm?.(t('¿Descartar este borrador? No se creará una factura.','Discard this draft? No invoice will be created.')))return;
      if(!isOnline())throw noConnection();
      await db.rpc('lc_discard_order_draft',{p_draft_id:draft.id,p_expected_revision:draft.revision});
      draft=null;createKey=uuid();customerPicker.clear();mode.value='same_day';mode.dispatchEvent(new Event('change'));notes.value='';resetLineItems();credits?.restore();reviewBox.replaceChildren();create.hidden=false;
    },{refresh:false});
    if(draft.unavailable){
      reviewBox.replaceChildren(el('p',{},t('Ya no tienes acceso al cliente de este borrador. Puedes descartarlo sin crear una factura.','You no longer have access to this draft’s customer. You can discard it without creating an invoice.')),discard);
      return;
    }
    const weightTotal=totalRecordedWeight(draft.items.map(item=>item.measured_weights),ctx.lang);
    const linesView=draft.items.map((item,i)=>[el('div',{},draft.quote[i].name,...weightInvoiceDetails(item.measured_weights,ctx.lang).map(x=>el('div',{class:'muted'},x))),String(item.quantity),cash(draft.quote[i].price),cash(draft.quote[i].amount)]);
    const savedCredits=draft.credits??[],creditTotal=creditCents(savedCredits);
    linesView.push(...creditInvoiceItems(savedCredits,ctx.lang,cash).map(x=>[x.name,x.qty,x.price,x.amount]));
    const change=button(t('Volver a editar','Back to edit'),()=>{if(!finalizeUnconfirmed&&!busyDraft)restoreDraft();},{refresh:false});
    const requote=button(t('Actualizar precios para revisar','Refresh prices for review'),async()=>{
      if(!isOnline())throw noConnection();if(busyDraft||finalizeUnconfirmed)return;
      busyDraft=true;
      try{
       draft=validateDraft(await saveDraft({customerId:draft.customer_id,mode:draft.mode,items:draft.items,notes:draft.notes,credits:savedCredits}));
       showDraft();
      }finally{busyDraft=false;}
    },{refresh:false});
    const doFinalize=async(printWin)=>{
      if(!isOnline())throw noConnection();if(busyDraft)return;
      busyDraft=true;
      try{
        const base={p_draft_id:draft.id,p_expected_revision:draft.revision};
        const result=creditTotal?await db.rpc('lc_finalize_order_draft_credit',{...base,p_reviewed_credit:creditTotal/100}):
          await db.rpc('lc_finalize_order_draft',base);
        if(!invoiceNumber(result?.invoice_number))throw new Error('unconfirmed_invoice');
        draft=null;createKey=uuid();finalizeUnconfirmed=false;
        customerPicker.clear();mode.value='same_day';mode.dispatchEvent(new Event('change'));notes.value='';resetLineItems();credits?.restore();
        reviewBox.replaceChildren(el('p',{class:'notice'},t('Factura creada: #','Invoice created: #')+result.invoice_number));
        ctx.notify(t('Factura creada: #','Invoice created: #')+result.invoice_number);
        create.hidden=false;
        try{sessionStorage.setItem('lc.lastInvoice',JSON.stringify({orderId:String(result.order_id),number:String(result.invoice_number),at:Date.now()}));}catch{}
        if(printWin){try{await printNewInvoice(result.order_id,printWin);}catch(e){printWin?.close?.();ctx.notify(t('La factura se creó, pero no se pudo abrir para imprimir. Usa "🖨 Imprimir" arriba.','The invoice was created, but could not open to print. Use "🖨 Print" above.'),{error:true});}}
        await ctx.refresh();
      }catch(error){
        if(error.code==='P0014')throw new Error(t('Cambió un precio. No se creó ninguna factura. Actualiza los precios y vuelve a revisar antes de finalizar.','A price changed. No invoice was created. Refresh prices and review before finalizing.'));
        if(error.code==='P0030')throw new Error(t('No alcanza el producto en tu camión: ','Not enough product on your truck: ')+(error.details||'')+t('. No se creó la factura. Pide a la oficina más carga o elige "Enviar a bodega".','. No invoice was created. Ask the office for more stock or choose "Send to warehouse".'));
        if(error.code==='P0031')throw new Error(t('Tu día del camión ya está cerrado. No se creó la factura.','Your truck day is already closed. No invoice was created.'));
        if(error.code==='P0020')throw new Error(t('El cliente tiene facturas vencidas. No se creó la factura: cobra lo vencido o pide al administrador que haga la venta.','The customer has overdue invoices. No invoice was created: collect the overdue balance or ask the administrator to make the sale.'));
        if(error.code==='P0021')throw new Error(t('El pedido pasa el límite de crédito del cliente. No se creó la factura.','The order exceeds the customer\'s credit limit. No invoice was created.'));
        if(error.code==='40001')throw new Error(t('El borrador cambió. Vuelve a abrir Pedidos para revisar la última versión.','The draft changed. Reopen Orders to review the latest version.'));
        if(!error.status||error.status>=500||[408,429].includes(error.status)){
          finalizeUnconfirmed=true;change.disabled=requote.disabled=discard.disabled=true;
          throw new Error(t('No se confirmó el resultado. Reintenta Finalizar este mismo borrador para comprobarlo sin duplicar la factura.','No result confirmed. Retry finalizing this same draft to check without duplicating the invoice.'));
        }
        throw error;
      }finally{busyDraft=false;}
    };
    const finalize=button(t('Finalizar y crear factura','Finalize and create invoice'),()=>doFinalize(null),{refresh:false});
    const finalizePrint=button('🖨 '+t('Finalizar e imprimir','Finalize and print'),()=>{
      // Open the print window right away (inside the tap) so the phone does not block it.
      const w=window.open('','_blank','popup,width=760,height=850');
      try{if(w){w.document.title=t('Preparando factura…','Preparing invoice…');w.document.body.textContent=t('Preparando factura…','Preparing invoice…');}}catch{}
      return doFinalize(w).catch(e=>{try{w?.close();}catch{}throw e;});
    },{refresh:false,className:'ops-primary finalize-print'});
    const creditLine=el('p',{class:'muted'});
    import('./receivables.js').then(m=>m.creditSummary(ctx,draft.customer_id)).then(info=>{
      if(!info)return;creditLine.textContent=info.text;
      if(info.warning){creditLine.className='notice error';creditLine.textContent=info.text+' — '+info.warning;}
    }).catch(()=>{});
    reviewBox.replaceChildren(panel(t('Revisar borrador guardado','Review saved draft'),
      el('p',{},t('Todavía no es un pedido ni una factura. Puedes editarlo antes de finalizar.','This is not an order or invoice yet. You can edit it before finalizing.')),
      el('p',{},t('Cliente: ','Customer: ')+(customers.find(c=>customerNumber(c)===String(draft.customer_id))?.Nombre_cliente??'#'+draft.customer_id)+' · '+deliveryModeLabel(draft.mode,t)),
      creditLine,
      ...(draft.notes?[el('p',{},t('Nota: ','Note: ')+draft.notes)]:[]),
      table([t('Producto','Product'),t('Cantidad','Quantity'),t('Precio unitario','Unit price'),t('Importe','Amount')],linesView),
      ...(weightTotal?[el('p',{},weightTotal.label+': '+weightTotal.value)]:[]),
      el('p',{class:'ops-estimate'},t('Total para revisar: ','Total to review: ')+cash((Math.round(Number(draft.subtotal)*100)-creditTotal)/100)),
      el('div',{class:'ops-actions'},finalizePrint,finalize,change,requote,discard)));
  }
  const create=form([voice.node,customerPicker.node,
      el('div',{class:'lines-block'},el('span',{class:'cust-title'},t('Agregar productos','Add products')),quick.node,el('span',{class:'cust-title lines-title'},t('Factura','Invoice')),itemArea,emptyLines),
      ...(credits?[credits.editor]:[]),weightPreview,
      el('div',{class:'mode-block'},el('span',{class:'cust-title'},t('Tipo de entrega','Delivery method')),modeBox,mode,modeHelp),
      field(t('Nota (opcional)','Note (optional)'),notes),totalBar],t('Guardar y revisar factura','Save and review invoice'),async()=>{
    if(!customers.some(c=>customerNumber(c)===cust.value))throw new Error(t('Selecciona un cliente de la lista.','Select a customer from the list.'));
    if(!lines.length)throw new Error(t('Agrega al menos un producto.','Add at least one product.'));
    if(!['same_day','warehouse'].includes(mode.value))throw new Error(t('Selecciona el tipo de entrega.','Select a delivery method.'));
    if(create.hidden||busyDraft)throw new Error(t('Hay un borrador abierto o guardándose. Revisa el borrador de abajo (Cambiar, Volver a cotizar o Descartar) antes de crear otro.','A draft is open or being saved. Review the draft below (Change, Requote or Discard) before creating another.'));
    const payload={p_customer_id:customerIdArg(cust.value),p_delivery_mode:mode.value,p_items:lines.map(({product,quantity,weight})=>{
      weight.setProduct(product.value);
      const measured=weight.read();
      return {product_id:Number(product.value),quantity:readDecimalQuantity(quantity.value,t),...(measured?{measured_weights:measured}:{})};
    }),p_notes:notes.value.trim()||null,p_request_id:createKey};
    if(payload.p_items.some(item=>products.some(p=>p.active===false&&idEq(p.id,item.product_id))))throw archivedOrderError();
    if(!isOnline()){
      if(!ctx.submitQueued||(credits&&credits.values().length))throw noConnection();
      const res=await ctx.submitQueued('lc_create_order',payload);
      if(!res?.queued)throw noConnection();
      forgetInvoice();
      createKey=uuid();customerPicker.clear();mode.value='same_day';mode.dispatchEvent(new Event('change'));notes.value='';resetLineItems();
      reviewBox.replaceChildren(el('p',{class:'notice'},'📴 '+t('Pedido guardado en el teléfono. Se enviará y se creará la factura solo cuando vuelva la señal.','Order saved on the phone. It will be sent and invoiced automatically when the signal returns.')));
      ctx.notify(t('Pedido guardado sin conexión.','Order saved offline.'));
      return;
    }
    try{
      draft=validateDraft(await saveDraft({customerId:payload.p_customer_id,mode:payload.p_delivery_mode,items:payload.p_items,notes:payload.p_notes,credits:credits?.values()}));
      forgetInvoice();
    }catch(error){
      if(orderFailureReason(error)==='product-archived')throw archivedOrderError();
      if(error.code==='40001')throw new Error(t('Ya existe un borrador guardado o cambió en otra pantalla. Vuelve a abrir Pedidos para revisarlo.','A draft already exists or changed on another screen. Reopen Orders to review it.'));
      throw error;
    }
    showDraft();
  },{refresh:false});
  if(selling){
    try{
      const existing=await db.rpc('lc_get_order_draft',{});
      if(existing!=null){draft=validateDraft(existing);showDraft();}
    }catch{
      reviewBox.replaceChildren(el('p',{class:'muted'},t('No se pudo recuperar el borrador guardado. Si ya tienes uno, vuelve a abrir Pedidos cuando tengas conexión.','Could not load the saved draft. If you already have one, reopen Orders when connected.')));
    }
  }
  const dOrder=pick(rows.filter(o=>o.status==='pending').map(o=>[o.id,orderLabel(o)]),{required:true,placeholder:t('Seleccionar pedido','Select order')});
  const dAmount=node('number',{required:true,min:'.01',step:'.01',inputmode:'decimal'});
  const dReason=node('text',{required:true,maxlength:'300'});
  const myLimit=role==='vendedor'?(await db.list('lc_seller_discount_limits',{select:'max_percent,max_amount'}).catch(()=>[]))?.[0]:null;
  const limitNote=role==='vendedor'?el('p',{class:'muted'},myLimit&&Number(myLimit.max_percent)>0
    ?t('Tu límite: hasta ','Your limit: up to ')+Number(myLimit.max_percent)+'%'+(myLimit.max_amount!=null?t(' y máximo ',' and at most ')+cash(myLimit.max_amount):'')+t(' por pedido. Dentro del límite se aprueba solo; si pides más, lo aprueba el administrador.',' per order. Within the limit it is approved automatically; above it, the administrator approves.')
    :t('Todos tus descuentos los aprueba el administrador.','All your discounts are approved by the administrator.')):null;
  const discountForm=form([...(limitNote?[limitNote]:[]),fastOrderPicker(ctx,u,dOrder,rows,customers,t('Pedido','Order')),field(t('Descuento USD','Discount USD'),dAmount),field(t('Motivo','Reason'),dReason)],t('Solicitar descuento','Request discount'),()=>db.rpc('lc_request_discount',{p_order_id:Number(dOrder.value),p_amount:Number(dAmount.value),p_reason:dReason.value.trim()}));
  const review=discounts.map(d=>[
    '#'+d.order_id,cash(d.amount),d.reason,status(d.status),
    role==='admin'&&d.status==='pending' ? el('div',{class:'ops-actions'},
      button(t('Aprobar','Approve'),()=>db.rpc('lc_review_discount',{p_request_id:d.id,p_approve:true})),
      button(t('Rechazar','Reject'),()=>db.rpc('lc_review_discount',{p_request_id:d.id,p_approve:false}))) : ''
  ]);
  const returnedOrder=pick(rows.filter(o=>o.status==='delivered').map(o=>[o.id,orderLabel(o)]),{required:true,placeholder:t('Pedido entregado','Delivered order')});
  const returnedProduct=pick([],{required:true,placeholder:t('Primero elige el pedido','Choose the order first')});
  returnedOrder.addEventListener('change',()=>{
    const listed=orderItems.filter(item=>idEq(item.order_id,returnedOrder.value));
    returnedProduct.replaceChildren(el('option',{value:''},t('Seleccionar producto','Select product')));
    for(const item of listed) returnedProduct.append(el('option',{value:String(item.product_id)},item.product_name??productName(products,item.product_id)));
  });
  const returnedQty=decimalQuantityInput(node,{placeholder:'1.5'});
  const returnedResolution=pick([['exchange',t('Cambio','Exchange')],['credit',t('Crédito a factura','Invoice credit')]],{required:true});
  const returnedReason=node('text',{required:true,maxlength:'800'});
  const returnLabel=k=>k==='exchange'?t('Cambio','Exchange'):t('Crédito a factura','Invoice credit');
  const returnForm=form([fastOrderPicker(ctx,u,returnedOrder,rows,customers,t('Pedido entregado','Delivered order')),field(t('Producto','Product'),returnedProduct),field(t('Cantidad devuelta','Quantity returned'),returnedQty),field(t('Resolución','Resolution'),returnedResolution),field(t('Motivo','Reason'),returnedReason)],t('Registrar devolución','Record return'),()=>db.rpc('lc_record_return',{p_order_id:Number(returnedOrder.value),p_product_id:Number(returnedProduct.value),p_quantity:readDecimalQuantity(returnedQty.value,t),p_resolution:returnedResolution.value,p_reason:returnedReason.value.trim()}));
  const stateFor=row=>orderPaymentState(row,evidence.get(String(row.id)));
  const invoiceEvidence=row=>{
    if(['cancelled','canceled'].includes(row.status))return [t('Pedido cancelado. Esta factura no solicita un pago.','Canceled order. This invoice does not request payment.')];
    const figures=evidence.get(String(row.id));
    if(!figures)return [t('No se pudo comprobar el saldo. Consulta Cobros.','Balance could not be verified. See Payments.')];
    const remaining=cents(total(row))-figures.credits-figures.verified;
    return [t('Créditos por devolución: ','Return credits: ')+cash(figures.credits/100),
      t('Total neto tras créditos: ','Net total after credits: ')+cash((cents(total(row))-figures.credits)/100),
      t('Pagos verificados: ','Verified payments: ')+cash(figures.verified/100),
      ...(figures.pending?[t('Pagos por verificar: ','Payments awaiting verification: ')+cash(figures.pending/100)]:[]),
      remaining<0?t('Saldo a favor (requiere revisión): ','Credit balance (review required): ')+cash(-remaining/100):
        t('Saldo pendiente: ','Balance due: ')+cash(remaining/100)];
  };
  function paymentCell(row) {
    const state=stateFor(row);
    const labels={
      paid:t('Pagado','Paid'),pending:t('Pendiente','Pending'),
      review:t('Por verificar','Awaiting verification'),canceled:t('Cancelado','Canceled'),
      creditSettled:t('Liquidado por crédito','Settled by credit'),noBalance:t('Sin saldo','No balance'),
      creditBalance:t('Saldo a favor','Credit balance'),unknown:t('Sin determinar','Undetermined'),
    };
    const pill=el('span',{class:'pill ops-payment-pill '+state.kind},labels[state.kind]);
    const details=state.kind==='pending'?t('Saldo: ','Balance: ')+cash(state.remaining/100)+(state.verified?' · '+t('Abonado: ','Paid: ')+cash(state.verified/100):''):
      state.kind==='review'?t('Por verificar: ','Awaiting verification: ')+cash(state.pending/100)+(state.remaining>state.pending?' · '+t('Sin registrar: ','Not recorded: ')+cash((state.remaining-state.pending)/100):''):
      state.kind==='creditBalance'?t('Requiere revisión: ','Needs review: ')+cash(-state.remaining/100):
      state.kind==='unknown'?t('No se pudo comprobar el saldo.','Could not verify balance.'):null;
    const reviewAction=state.kind==='review'?el('button',{type:'button',class:'small',onClick:()=>ctx.go?.('payments',{orderId:String(row.id)})},t('Revisar en Cobros','Review in Payments')):null;
    const controls=state.kind==='pending'?remainingPaymentForm(ctx,u,row,state):null;
    return el('div',{class:'ops-payment-cell'},pill,details&&el('div',{class:'muted'},details),reviewAction,controls);
  }
  const buyerId=order=>customerNumber(order.customer_id_text??order.customer_id);
  const invoiceCustomers=new Map(customers.filter(c=>c.Nombre_cliente?.trim()&&customerNumber(c)).map(c=>[customerNumber(c),c]));
  const missingInvoiceCustomers=selling?[...new Set(rows.map(buyerId)
    .filter(id=>/^[1-9]\d{0,18}$/.test(id)&&!invoiceCustomers.has(id)))]:[];
  const missingBuyerQueries=[];
  for(let i=0;i<missingInvoiceCustomers.length;i+=40){
    const ids=missingInvoiceCustomers.slice(i,i+40);
    missingBuyerQueries.push(db.list(customerTable,{select:'id,Nombre_cliente,Direccion_cliente,Telefono_cliente,'+customerNumberSelection,id:'in.('+ids.join(',')+')',limit:String(ids.length)}).then(result=>{
      for(const customer of result??[]){
        const id=customerNumber(customer);
        if(ids.includes(id)&&customer.Nombre_cliente?.trim())invoiceCustomers.set(id,customer);
      }
    }).catch(()=>{}));
  }
  await Promise.all(missingBuyerQueries);
  // Builds the printable invoice for an order (also used by "Finalizar e imprimir").
  function buildInvoice(order){
    const items=invoiceItems.get(String(order.id));
    const buyer=invoiceCustomers.get(buyerId(order));
    const number=invoiceNumber(order.invoice_number_text);
    if(!number)return {error:t('Factura no disponible: no se pudo comprobar su número.','Invoice unavailable: its number could not be verified.')};
    if(!buyer)return {error:t('Factura no disponible: no se pudo comprobar el nombre del cliente.','Invoice unavailable: the customer name could not be verified.')};
    const invoiceCredits=orderCreditLines(order);
    if(!invoiceCredits||!trustedInvoiceLines(order,items))return {error:t('Factura no disponible: faltan líneas verificadas.','Invoice unavailable: verified lines are missing.')};
    const invoice={id:order.id,number,title:invoiceBrand+' · '+t('Factura','Invoice'),lang:ctx.lang,
      customer:buyer.Nombre_cliente.trim(),customerAddress:buyer.Direccion_cliente,customerPhone:buyer.Telefono_cliente,date:(()=>{const d=new Date(order.created_at??'');return Number.isNaN(d.getTime())?'—':new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(d);})(),dueDate:/^\d{4}-\d{2}-\d{2}$/.test(order.due_date??'')?order.due_date:'', status:status(order.status),deliveryMode:deliveryModeLabel(order.delivery_mode,t),
      canceled:['canceled','cancelled'].includes(order.status),
      items:items.map(item=>({name:item.product_name,measuredWeights:item.measured_weights,qty:String(item.quantity),price:cash(item.unit_price),amount:cash(orderLineCents(item.quantity,item.unit_price)/100)})),
      credits:creditInvoiceItems(invoiceCredits,ctx.lang,cash),creditTotal:invoiceCredits.length?cash(-Number(order.product_credit)):null,
      subtotal:cash(order.subtotal),discount:cash(order.discount??0),total:cash(total(order)),balance:invoiceEvidence(order)
    };
    return {invoice};
  }
  async function printNewInvoice(orderId,win){
    const id=String(orderId);
    const [fresh,lines,ev]=await Promise.all([
      db.list('lc_orders',{select:'*,invoice_number_text:invoice_number::text,customer_id_text:customer_id::text',id:'eq.'+id,limit:'1'}),
      loadCompleteInvoiceLines(db,[id]),loadPaymentEvidence(db,[id])]);
    const order=fresh?.[0];if(!order)throw new Error('order');
    invoiceItems.set(id,lines.get(id));if(ev.get(id))evidence.set(id,ev.get(id));
    const built=buildInvoice(order);if(built.error)throw new Error(built.error);
    const target=win&&!win.closed?win:window.open('','_blank','popup,width=760,height=850');
    if(!target)throw new Error(t('Permite ventanas emergentes para imprimir la factura.','Allow pop-ups to print the invoice.'));
    target.document.head.replaceChildren();target.document.body.replaceChildren();
    populateInvoiceDocument(target.document,built.invoice,()=>target.print());
    setTimeout(()=>{try{target.focus();target.print();}catch{}},300);
  }
  function invoiceActions(order){
    const built=buildInvoice(order);
    if(built.error)return [el('span',{class:'muted'},built.error)];
    const invoice=built.invoice;
    const print=button(t('Imprimir factura','Print invoice'),()=>printInvoice(invoice),{refresh:false});
    const share=button(t('Compartir factura','Share invoice'),async()=>{
      try{
        const result=await shareInvoice(invoice);
        if(result==='downloaded')ctx.notify(t('Se preparó la descarga del PDF. Puedes adjuntarlo en el canal que elijas.','The PDF download was started. Attach it in the channel you choose.'));
        return {cancelled:result==='cancelled'};
      }catch(error){
        if(error?.code==='invoice_unicode'){
          ctx.notify(t('Esta factura contiene texto que el PDF directo no puede mostrar. Usa Imprimir factura y elige Guardar como PDF para conservarlo.','This invoice contains text that the direct PDF cannot show. Use Print invoice and choose Save as PDF to preserve it.'),{error:true});
          return {cancelled:true};
        }
        throw new Error(t('No pude preparar el PDF. Puedes intentar imprimir la factura.','Could not prepare the PDF. You can try printing the invoice.'));
      }
    },{refresh:false});
    return [print,share];
  }
  const paymentSelect=pick([
    ['pending',t('Pendientes','Pending')],['paid',t('Pagados','Paid')],['review',t('Por verificar','Awaiting verification')],
    ['settled',t('Pagados o liquidados','Paid or settled')],['outstanding',t('Pendientes o por verificar','Pending or awaiting verification')],
    ['canceled',t('Cancelados','Canceled')],['unknown',t('Sin determinar','Undetermined')]
  ],{placeholder:t('Todos','All')});
  const orderResults=el('div',{});
  const orderEditor=ownerCanEdit?makeOrderEditor(ctx,u,products):null;
  let showCount=8;
  // One compact card per order (used by today's list and by the archive).
  const orderCard=r=>{
      const canDeliver=r.status==='pending'&&r.delivery_mode==='same_day'&&(role==='admin'||(role==='vendedor'&&String(r.created_by)===String(ctx.profile?.id)));
      const actions=[
        ...(canDeliver?[button('✅ '+t('Entregado','Delivered'),()=>{
          if(!window.confirm(t('¿Confirmas que ya entregaste el producto a ','Confirm you delivered the product to ')+customerName(customers,r.customer_id)+'?'))return {cancelled:true};
          return db.rpc('lc_mark_delivered',{p_order_id:r.id}).then(()=>ctx.notify(t('Pedido marcado como entregado.','Order marked as delivered.')));
        },{className:'deliver-btn'})]:[]),
        ...(orderEditor&&r.status==='pending'?[button(t('Editar','Edit'),()=>orderEditor.open(r.id),{refresh:false})]:[]),
        ...(['admin','bodega'].includes(role)&&r.status==='pending'&&!isDirectOrder(r) ? [button(t('Confirmar y reservar','Confirm and reserve'),()=>db.rpc('lc_confirm_order',{p_order_id:r.id}))] : []),
        ...(role==='admin'&&['pending','confirmed'].includes(r.status) ? [button(t('Cancelar','Cancel'),()=>{
          if(!window.confirm(t('¿Cancelar este pedido? Se liberará cualquier reserva.','Cancel this order? Any reservation will be released.')))return {cancelled:true};
          return db.rpc('lc_cancel_order',{p_order_id:r.id});
        })] : []),
        ...(selling?invoiceActions(r):[])];
      const inv=selling?invoiceNumber(r.invoice_number_text):'';
      return el('article',{class:'order-card'+(r.status==='delivered'?' delivered':'')},
        el('div',{class:'order-top'},
          el('div',{class:'order-id'},el('strong',{},customerName(customers,r.customer_id)),
            el('span',{class:'muted'},'#'+r.id+(inv?' · '+t('Factura ','Invoice ')+inv:''))),
          el('strong',{class:'order-total'},cash(total(r)))),
        el('div',{class:'order-tags'},el('span',{class:'muted'},status(r.status)+(r.delivery_mode?' · '+deliveryModeLabel(r.delivery_mode,t):'')),
          role==='admin'&&el('div',{class:'order-pay'},paymentCell(r))),
        actions.length&&el('div',{class:'order-actions'},...actions));
  };
  const nyDay=v=>{const d=new Date(v??'');return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(d);};
  const todayIso=today();
  const archiveList=el('div',{});
  const archiveSearch=el('input',{type:'search',autocomplete:'off',placeholder:t('Buscar cliente, # de pedido o factura…','Search customer, order # or invoice…')});
  let archiveDays=5;
  const longDay=iso=>{const s=new Intl.DateTimeFormat(ctx.lang==='en'?'en-US':'es-US',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));return s.charAt(0).toUpperCase()+s.slice(1);};
  function renderArchive(base){
    const q=normalizeSearch(archiveSearch.value);
    const old=base.filter(r=>nyDay(r.created_at)!==todayIso).filter(r=>!q||normalizeSearch(customerName(customers,r.customer_id)+' #'+r.id+' '+(invoiceNumber(r.invoice_number_text)||'')).includes(q));
    const byDay=new Map();for(const r of old){const d=nyDay(r.created_at)||'—';if(!byDay.has(d))byDay.set(d,[]);byDay.get(d).push(r);}
    const days=[...byDay.keys()].sort().reverse();
    archiveList.replaceChildren(...days.slice(0,q?days.length:archiveDays).map(d=>{
      const list=byDay.get(d);const sum=list.filter(r=>!['cancelled','canceled'].includes(r.status)).reduce((a,r)=>a+Number(total(r)||0),0);
      return el('details',{class:'archive-day'},el('summary',{},el('span',{},(d==='—'?'—':longDay(d))+' · '+list.length+' '+(list.length===1?t('pedido','order'):t('pedidos','orders'))),el('strong',{},cash(sum))),
        el('div',{class:'order-list'},...list.map(orderCard)));
    }),...(old.length?[]:[el('p',{class:'ops-empty'},t('No hay pedidos archivados con ese filtro.','No archived orders match this filter.'))]));
    if(!q&&days.length>archiveDays){const more=el('button',{type:'button',class:'order-more'},t('Ver días anteriores','Show earlier days')+' ('+(days.length-archiveDays)+')');more.addEventListener('click',()=>{archiveDays+=7;renderArchive(base);});archiveList.append(more);}
    archiveFold.querySelector('.fold-note').textContent=String(old.length||'');
  }
  const archiveFold=fold('🗄️ '+t('Archivo de pedidos (días anteriores)','Order archive (earlier days)'),' ',
    el('p',{class:'muted'},t('Aquí quedan guardados los pedidos de días anteriores, agrupados por día. Toca un día para verlos, imprimirlos o cobrarlos.','Orders from earlier days are kept here, grouped by day. Tap a day to view, print or collect them.')),
    el('div',{class:'cust-search'},archiveSearch),archiveList);
  function renderRecentOrders(){
    const base=role==='admin'?rows.filter(row=>paymentFilter(stateFor(row),paymentSelect.value)):rows;
    const all=base.filter(r=>nyDay(r.created_at)===todayIso);
    const visible=all.slice(0,showCount);
    orderResults.replaceChildren(visible.length?el('div',{class:'order-list'},...visible.map(orderCard))
      :el('p',{class:'ops-empty'},t('Todavía no hay pedidos hoy. Los de días anteriores están en el Archivo de pedidos.','No orders yet today. Earlier days are in the Order archive.')));
    if(all.length>visible.length){
      const more=el('button',{type:'button',class:'order-more'},t('Ver más pedidos','Show more orders')+' ('+(all.length-visible.length)+')');
      more.addEventListener('click',()=>{showCount+=8;renderRecentOrders();});
      orderResults.append(more);
    }
    renderArchive(base);
  }
  archiveSearch.addEventListener('input',()=>renderRecentOrders());
  paymentSelect.addEventListener('change',()=>{showCount=8;renderRecentOrders();});
  renderRecentOrders();
  let lastInvoiceBanner=null;
  try{
    const last=JSON.parse(sessionStorage.getItem('lc.lastInvoice')||'null');
    if(selling&&last?.orderId&&Date.now()-last.at<30*60*1000){
      const pr=el('button',{type:'button',class:'primary'},'🖨 '+t('Imprimir','Print'));
      pr.addEventListener('click',()=>{const w=window.open('','_blank','popup,width=760,height=850');printNewInvoice(last.orderId,w).catch(e=>{try{w?.close();}catch{}ctx.notify(e?.message||t('No se pudo abrir la factura.','Could not open the invoice.'),{error:true});});});
      const x=el('button',{type:'button',class:'small','aria-label':t('Cerrar','Close')},'✕');
      lastInvoiceBanner=el('div',{class:'last-invoice'},el('span',{},'✅ '+t('Factura #','Invoice #')+last.number+' '+t('creada','created')),pr,x);
      x.addEventListener('click',()=>{try{sessionStorage.removeItem('lc.lastInvoice');}catch{}lastInvoiceBanner.remove();});
    }
  }catch{}
  const newOrder=selling?fold('＋ '+t('Nuevo pedido','New order'),'',create,reviewBox):null;
  if(newOrder&&draft){newOrder.open=true;}
  if(newOrder&&role==='vendedor')newOrder.open=true;
  host.append(...(lastInvoiceBanner?[lastInvoiceBanner]:[]),...(newOrder?[newOrder]:[]),
    ...(orderEditor?[orderEditor.host]:[]),
    panel('📅 '+t('Pedidos de hoy','Today’s orders'),
      ...(role==='admin'?[el('div',{class:'ops-payment-filter'},field(t('Filtrar por estado de pago','Filter by payment status'),paymentSelect))]:[]),orderResults),
    archiveFold,
    ...(selling?[fold(t('Descuentos','Discounts'),discounts.filter(d=>d.status==='pending').length?discounts.filter(d=>d.status==='pending').length+t(' por aprobar',' pending'):'',discountForm,table([t('Pedido','Order'),t('Monto','Amount'),t('Motivo','Reason'),t('Estado','Status'),t('Acción','Action')],review)),
    fold(t('Devoluciones y créditos','Returns and credits'),returns.length?String(returns.length):'',...(role==='admin'?[returnForm]:[]),table([t('Pedido','Order'),t('Producto','Product'),t('Cantidad','Quantity'),t('Resolución','Resolution'),t('Crédito','Credit')],returns.map(r=>['#'+r.order_id,productName(products,r.product_id),r.quantity,returnLabel(r.resolution),cash(r.credit_amount??r.credit??0)])))]:[]));

  // Load the invoice in progress only after the saved draft (if any) is known and the panel is on screen.
  if(applyCart)setTimeout(applyCart,0);
}

function productCostEditor(ctx,u,products,pEdit,onCostsChanged) {
  const {db,el}=ctx;
  const {t,field,node,cash}=u;
  const cost=node('number',{min:'0',max:'9999999999.99',step:'.01',inputmode:'decimal',placeholder:t('Sin costo registrado','No cost recorded')});
  const output=el('p',{class:'muted',role:'status'});
  let costs=null;
  let saving=false;
  let failed=false;
  const selected=()=>products.find(p=>idEq(p.id,pEdit.value));
  const current=()=>costs?.get(String(pEdit.value));
  const persist=async(clear)=>{
    const product=selected();
    if(!costs || !product || saving)return;
    if(!clear && !validCostInput(cost.value)){
      ctx.notify(t('Ingresa un costo de 0 o más, con hasta dos decimales.','Enter a cost of 0 or more, with up to two decimal places.'),{error:true});
      return;
    }
    const value=clear?null:Number(cost.value);
    saving=true;
    controls();
    try{
      await db.rpc('lc_set_product_cost',{p_product_id:product.id,p_unit_cost:value});
      if(clear) costs.delete(String(product.id));
      else costs.set(String(product.id),value);
      onCostsChanged(costs,false);
      ctx.notify(clear?t('Costo retirado para ventas futuras.','Cost removed for future sales.'):t('Costo unitario guardado para ventas futuras.','Unit cost saved for future sales.'));
      repaint();
    }catch{
      ctx.notify(t('No se pudo guardar el cambio de costo.','The cost change could not be saved.'),{error:true});
    }finally{
      saving=false;
      controls();
    }
  };
  const save=el('button',{type:'button',class:'ops-primary'},t('Guardar costo','Save cost'));
  const remove=el('button',{type:'button'},t('Quitar costo','Remove cost'));
  save.addEventListener('click',()=>void persist(false));
  remove.addEventListener('click',()=>{if(!remove.disabled)void persist(true);});
  const controls=()=>{
    cost.disabled=save.disabled=!costs||!selected()||saving;
    remove.disabled=cost.disabled||current()==null;
  };
  const repaint=()=>{
    const stored=current();
    cost.value=stored??'';
    output.textContent=failed?t('No se pudieron consultar los costos. Los precios de venta se pueden editar normalmente.','Costs could not be loaded. Selling prices can still be edited.') :
      !costs?t('Consultando costos…','Loading costs…') :
      !selected()?t('Guarda el producto primero y luego selecciónalo arriba para registrar el costo.','Save the product first, then select it above to record its cost.') :
      stored==null?t('Este producto no tiene costo registrado.','This product has no recorded cost.') :
      t('Costo registrado: ','Recorded cost: ')+cash(stored);
    controls();
  };
  pEdit.addEventListener('change',repaint);
  repaint();
  void Promise.resolve().then(()=>db.rpc('lc_list_product_costs',{})).then(rows=>{
    if(!Array.isArray(rows))throw new Error('Invalid costs response');
    const next=new Map();
    for(const row of rows){
      const id=String(row?.product_id);
      if(!/^[1-9]\d*$/.test(id)||next.has(id)||(typeof row.product_id==='number'&&!Number.isSafeInteger(row.product_id))||
        row.unit_cost==null||!validCostInput(String(row.unit_cost)))throw new Error('Invalid costs response');
      next.set(id,row.unit_cost);
    }
    costs=next;
  }).catch(()=>{failed=true;}).then(()=>{repaint();onCostsChanged(costs,failed);});
  return el('section',{class:'ops-cost-editor','aria-label':t('Costo del producto','Product cost')},
    el('h3',{},t('Costo del producto','Product cost')),
    el('p',{},t('El costo y el precio de venta se guardan por separado. Guardar o quitar el costo solo cambia las ventas futuras. Usa 0 solo si el costo real es cero.','Cost and selling price are saved separately. Saving or removing a cost only affects future sales. Use 0 only if the actual cost is zero.')),
    el('div',{class:'ops-form'},field(t('Costo unitario USD','Unit cost USD'),cost),el('div',{class:'ops-actions'},save,remove)),
    output);
}

async function inventory(ctx,host,u) {
  const {db,role,el}=ctx;
  const {t,field,node,pick,table,panel,form,cash,choice,status,button,fold}=u;
  const [products,lots,moves,customers,prices]=await Promise.all([
    db.list('lc_products',{select:'*',order:'name.asc',limit:'500'}),
    db.list('lc_lots',byDate),db.list('lc_inventory_movements',byDate),
    db.list(customerTable,{select:customerColumns,order:'Nombre_cliente.asc',limit:'500'}),db.list('lc_customer_prices',{select:'*',limit:'500'})
  ]);
  const productOptions = choice(products);
  const pEdit = pick(productOptions,{placeholder:t('Nuevo producto','New product')});
  const pName=node('text',{required:true,maxlength:'120'});
  const pOrigin=pick([['own',t('Fabricado','Made in-house')],['third_party',t('De terceros','Third-party')]],{required:true});
  const pPrice=node('number',{required:true,min:'0',step:'.01',inputmode:'decimal'});
  pEdit.addEventListener('change',()=>{
    const current=products.find(p=>idEq(p.id,pEdit.value));
    pName.value=current?.name ?? '';
    pOrigin.value=current?.origin ?? 'own';
    pPrice.value=current?.price ?? current?.base_price ?? '';
  });
  const productsForm=form([field(t('Editar producto','Edit product'),pEdit),field(t('Nombre','Name'),pName),field(t('Origen','Origin'),pOrigin),field(t('Precio base USD','Base price USD'),pPrice)],t('Guardar producto','Save product'),()=>db.rpc('lc_save_product',{p_product_id:pEdit.value?Number(pEdit.value):null,p_name:pName.value.trim(),p_origin:pOrigin.value,p_price:Number(pPrice.value)}));
  const originOptions=products.filter(p=>['own','third_party'].includes(p.origin)&&(role==='admin'||(role==='bodega'&&p.origin==='third_party')||(role==='produccion'&&p.origin==='own')));
  const lotProductPicker=searchableProduct(ctx,u,originOptions);
  const lotP=lotProductPicker.select;
  const lotQty=node('number',{required:true,min:'1',max:'1000000',step:'1',inputmode:'numeric'});
  const lotCode=node('text',{required:true,maxlength:'80'});
  const made=node('date',{required:true,max:today()});
  const expires=node('date',{required:true,min:today()});
  const locationName = val => ({production:t('Producción','Production'),dispatch:t('Despacho','Dispatch')})[val]??val??'—';
  const stockLocation=node('text',{readonly:true,value:t('Selecciona un producto','Select a product')});
  const eligibleProduct=()=>originOptions.find(p=>idEq(p.id,lotP.value));
  const locationFor=product=>product.origin==='own'?'production':'dispatch';
  const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  const shelfDays=id=>{try{const v=Number(localStorage.getItem('lc.shelf.'+id));return v>0&&v<4000?v:30;}catch{return 30;}};
  const initials=name=>String(name??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/\s+/).filter(w=>w.length>2||/^[A-Z]/i.test(w)).map(w=>w[0].toUpperCase()).join('').slice(0,4)||'LT';
  made.value=today();
  let autoCode=true;lotCode.addEventListener('input',()=>{autoCode=!lotCode.value?true:false;});
  lotP.addEventListener('change',()=>{
    const product=eligibleProduct();
    stockLocation.value=product?locationName(locationFor(product)):t('Selecciona un producto','Select a product');
    if(product){
      if(autoCode||!lotCode.value){lotCode.value=initials(product.name)+'-'+today().replaceAll('-','');autoCode=true;}
      if(!made.value)made.value=today();
      expires.value=addDays(made.value||today(),shelfDays(product.id));
    }
  });
  made.addEventListener('change',()=>{const product=eligibleProduct();if(product&&/^\d{4}-\d{2}-\d{2}$/.test(made.value))expires.value=addDays(made.value,shelfDays(product.id));});
  const lotForm=form([
    lotProductPicker.node,field(t('Cantidad que entra','Incoming quantity'),lotQty),
    field(t('Código de lote','Lot code'),lotCode),field(t('Fecha de elaboración','Production date'),made),
    field(t('Vencimiento','Expiration date'),expires),field(t('Destino de la entrada','Intake destination'),stockLocation)
  ],t('Registrar entrada','Record intake'),async()=>{
    if(globalThis.navigator?.onLine===false)throw new Error(t('Conéctate para registrar la entrada.','Connect to record this intake.'));
    const product=eligibleProduct(), quantity=Number(lotQty.value), code=lotCode.value.trim(), day=today();
    if(!product)throw new Error(t('Selecciona un producto que puedas recibir.','Select an eligible product.'));
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)throw new Error(t('Ingresa una cantidad entera entre 1 y 1.000.000.','Enter a whole quantity from 1 to 1,000,000.'));
    if(!code||code.length>80)throw new Error(t('Ingresa el código real del lote.','Enter the actual lot code.'));
    const date=/^\d{4}-\d{2}-\d{2}$/;
    if(!date.test(made.value)||!date.test(expires.value)||made.value>day||expires.value<day||expires.value<made.value)
      throw new Error(t('Revisa las fechas reales de elaboración y vencimiento.','Check the actual production and expiration dates.'));
    const destination=locationFor(product);
    try{
      await db.rpc('lc_receive_lot',{p_product_id:Number(product.id),p_lot_code:code,p_produced_on:made.value,p_expires_on:expires.value,p_quantity:quantity,p_location:destination});
    }catch(error){
      if(error?.code==='23505')throw new Error(t('Ese lote ya existe para este producto. No se agregó otra entrada. Revisa Lotes y vencimientos.','That lot already exists for this product. No additional intake was added. Check Lots and expiration.'));
      throw error;
    }
    try{const days=Math.round((Date.parse(expires.value)-Date.parse(made.value))/864e5);if(days>0)localStorage.setItem('lc.shelf.'+product.id,String(days));}catch{}
    ctx.notify(t('Entrada registrada: ','Intake recorded: ')+quantity+' · '+product.name+' · '+locationName(destination)+'.');
    await ctx.refresh();
  },{refresh:false});
  const productLabel = row=>productName(products,row.product_id);
  const code = row=>row.lot_code??row.code??('#'+row.id);
  const lotQtyAt = (lot, location)=>{
    if(location==='production' && (lot.production_quantity??lot.production_qty)!=null) return lot.production_quantity??lot.production_qty;
    if(location==='dispatch' && (lot.dispatch_quantity??lot.dispatch_qty)!=null) return lot.dispatch_quantity??lot.dispatch_qty;
    if(lot.location===location) return lot.quantity??lot.qty??0;
    return 0;
  };
  function stockWriteOff(){
    const options=lots.flatMap(lot=>['production','dispatch'].flatMap(location=>{
      const available=availableQuantity(lotQtyAt(lot,location),location==='production'?0:lot.reserved_qty);
      if(available===null||available<=0)return [];
      return [{lot,location,available,key:String(lot.id)+':'+location}];
    }));
    const lot=pick(options.map(({lot,location,available,key})=>[key,
      productLabel(lot)+' · '+code(lot)+' · '+locationName(location)+' · '+available+' '+t('disponibles','available')+
      (lot.expires_on&&lot.expires_on<today()?' · '+t('Vencido','Expired'):'')]),
      {required:true,placeholder:t('Selecciona lote y ubicación','Select batch and location')});
    const quantity=decimalQuantityInput(node,{placeholder:'1.5'});
    const reason=el('textarea',{required:true,maxlength:'500',rows:'2'});
    const available=el('p',{class:'muted',role:'status'});
    let pending=null;
    const fields=[field(t('Lote y ubicación','Batch and location'),lot),field(t('Unidades a retirar','Units to remove'),quantity),field(t('Motivo de la baja','Write-off reason'),reason)];
    function selection(){
      const chosen=options.find(x=>x.key===lot.value);
      quantity.max=String(chosen?.available??0);
      available.textContent=chosen?t('Disponibles para retirar: ','Available to remove: ')+chosen.available:'';
      return chosen;
    }
    lot.addEventListener('change',selection);
    const editor=form(fields,t('Dar de baja','Write off'),async()=>{
      if(globalThis.navigator?.onLine===false)throw new Error(t('Conéctate para dar de baja existencias.','Connect to write off stock.'));
      if(!pending){
        const chosen=selection(),qty=readDecimalQuantity(quantity.value,t),why=reason.value.trim();
        if(!chosen||qty>chosen.available||!why||why.length>500)
          throw new Error(t('Elige un lote, una cantidad disponible y escribe el motivo.','Choose a batch, an available quantity, and enter the reason.'));
        if(!globalThis.confirm(t('¿Retirar ','Remove ')+qty+' '+t('unidades de ','units from ')+code(chosen.lot)+' · '+locationName(chosen.location)+
          t('? La baja se registrará en el historial.','? This write-off will appear in the movement history.')))return {cancelled:true};
        pending={p_lot_id:chosen.lot.id,p_location:chosen.location,p_quantity:qty,p_reason:why,p_request_id:uuid()};
      }
      lot.disabled=quantity.disabled=reason.disabled=true;
      try{
        await db.rpc('lc_write_off_stock',pending);
      }catch(error){
        if(!error.status||error.status>=500||Number(error.status)===408){
          throw new Error(t('No se confirmó la baja. Reintenta sin cambiar los datos o revisa Historial de movimientos antes de volver a registrarla.','The write-off was not confirmed. Retry with the same details or check Stock movement history before entering it again.'));
        }
        pending=null;lot.disabled=quantity.disabled=reason.disabled=false;
        throw new Error(t('No se guardó la baja. Actualiza Inventario y revisa la cantidad disponible.','The write-off was not saved. Refresh Inventory and check the available quantity.'));
      }
      const removed=pending.p_quantity;
      pending=null;lot.value=quantity.value=reason.value='';lot.disabled=quantity.disabled=reason.disabled=false;selection();
      ctx.notify(t('Baja registrada: ','Write-off recorded: ')+removed+' '+t('unidades.','units.'));
      await ctx.refresh();
    },{refresh:false});
    return panel(t('Dar de baja existencias','Write off stock'),
      el('p',{},t('Retira unidades dañadas, vencidas o no utilizables. Las unidades reservadas para pedidos no se pueden retirar.','Remove damaged, expired, or unusable units. Units reserved for orders cannot be removed.')),
      options.length?editor:el('p',{class:'muted'},t('No hay existencias libres para retirar en los lotes mostrados.','No unreserved stock is available in the displayed batches.')),available);
  }
  const moveLot=pick(lots.filter(l=>Number(lotQtyAt(l,'production'))>0&&l.expires_on>=today()).map(l=>[l.id,productLabel(l)+' · '+code(l)+' ('+lotQtyAt(l,'production')+')']),{required:true,placeholder:t('Seleccionar lote','Select lot')});
  const moveQty=decimalQuantityInput(node,{placeholder:'1.5'});
  const moveForm=form([field(t('Lote en producción','Production lot'),moveLot),field(t('Cantidad a mover','Quantity to move'),moveQty)],t('Transferir a despacho','Transfer to dispatch'),()=>db.rpc('lc_transfer_inventory',{p_lot_id:Number(moveLot.value),p_quantity:readDecimalQuantity(moveQty.value,t)}));
  const priceCustomerPicker=searchableCustomer(ctx,u,customers);
  const priceCustomer=priceCustomerPicker.select;
  const priceProductPicker=searchableProduct(ctx,u,products);
  const priceProduct=priceProductPicker.select;
  const agreedPrice=node('number',{required:true,min:'0',step:'.01',inputmode:'decimal'});
  const priceForm=form([priceCustomerPicker.node,priceProductPicker.node,field(t('Precio acordado USD','Agreed price USD'),agreedPrice)],t('Guardar precio','Save price'),()=>db.rpc('lc_set_customer_price',{p_customer_id:customerIdArg(priceCustomer.value),p_product_id:Number(priceProduct.value),p_price:Number(agreedPrice.value)}));
  const quickPrice=node('number',{required:true,min:'0',max:'9999999999.99',step:'.01',inputmode:'decimal'});
  let quickProduct=null;
  const quickHeading=el('h3',{},t('Editar precio base','Edit base price'));
  const priceSave=form([field(t('Nuevo precio base (USD)','New base price (USD)'),quickPrice)],t('Guardar precio base','Save base price'),()=>{
    if(!quickProduct||!validCostInput(quickPrice.value))throw new Error(t('Escribe un precio de 0 o más, con hasta dos decimales.','Enter a price of 0 or more, with at most two decimal places.'));
    return db.rpc('lc_set_product_price',{p_product_id:quickProduct.id,p_price:Number(quickPrice.value)});
  });
  const quickEditor=el('section',{class:'ops-cost-editor',hidden:true},quickHeading,
    el('p',{},t('Afecta los pedidos futuros. No cambia costos, precios especiales por cliente ni pedidos anteriores.','Applies to future orders. It does not change costs, special customer prices, or earlier orders.')),
    priceSave);
  const quickAction=product=>{
    const action=el('button',{type:'button'},t('Editar precio','Edit price'));
    action.addEventListener('click',()=>{
      quickProduct=product;quickEditor.hidden=false;quickHeading.textContent=t('Precio base: ','Base price: ')+product.name;
      quickPrice.value=product.price??product.base_price??'';quickPrice.focus?.();
    });
    return action;
  };
  const statusAvailable=products.some(p=>typeof p.active==='boolean');
  const statusControl=product=>{
    const current=product.active;
    if(typeof current!=='boolean')return '—';
    const label=current?t('Activo','Active'):t('Archivado','Archived');
    if(role!=='admin')return label;
    return ctx.el('div',{class:'ops-actions'},ctx.el('span',{class:'pill'},label),
      button(current?t('Archivar','Archive'):t('Reactivar','Reactivate'),()=>{
        const prompt=current?
          t('¿Archivar «','Archive “')+product.name+t('»? No se podrá elegir en pedidos nuevos. No se borrarán existencias ni historial.','”? It will not be available for new orders. Stock and history will not be deleted.') :
          t('¿Reactivar «','Reactivate “')+product.name+t('» para pedidos nuevos?','” for new orders?');
        if(!globalThis.confirm(prompt))return {cancelled:true};
        return db.rpc('lc_set_product_active',{p_product_id:product.id,p_active:!current});
      }));
  };
  const originLabel = val=>val==='own'?t('Fabricado','Made in-house'):t('De terceros','Third-party');
  const adminCosts=role==='admin';
  const catalogTable=ctx.el('div',{'aria-live':'polite'});
  const catalogSearch=node('search',{placeholder:t('Escribe el nombre','Type the name')});
  const costFilter=adminCosts?pick([['all',t('Todos','All')],['with',t('Con costo','With cost')],['without',t('Sin costo','Without cost')]]):null;
  let catalogCosts=null,catalogCostsFailed=false;
  function renderCatalog(){
    if(costFilter)costFilter.disabled=!catalogCosts;
    const term=normalizeSearch(catalogSearch.value);
    const visibleProducts=products.filter(product=>{
      if(term&&!normalizeSearch(product.name).includes(term))return false;
      if(!catalogCosts||!costFilter||!['with','without'].includes(costFilter.value))return true;
      const present=catalogCosts.has(String(product.id));
      return costFilter.value==='with'?present:!present;
    });
    const costOf=product=>{
      if(catalogCostsFailed)return t('No disponible','Unavailable');
      if(!catalogCosts)return t('Consultando…','Loading…');
      const id=String(product.id);
      return catalogCosts.has(id)?cash(catalogCosts.get(id)):t('Sin costo','No cost');
    };
    catalogTable.replaceChildren(table([t('Producto','Product'),t('Origen','Origin'),t('Precio base','Base price'),
      ...(adminCosts?[t('Costo (USD)','Cost (USD)')]:[]),...(statusAvailable?[t('Estado en ventas','Sales status')]:[]),...(adminCosts?[t('Acciones','Actions')]:[])],
      visibleProducts.map(p=>[p.name,originLabel(p.origin),cash(p.price??p.base_price),
        ...(adminCosts?[costOf(p)]:[]),...(statusAvailable?[statusControl(p)]:[]),...(adminCosts?[quickAction(p)]:[])])));
  }
  costFilter?.addEventListener('change',renderCatalog);
  catalogSearch.addEventListener('input',renderCatalog);
  const editor=adminCosts?productCostEditor(ctx,u,products,pEdit,(byId,failed)=>{
    catalogCosts=byId;catalogCostsFailed=failed;renderCatalog();
  }):null;
  renderCatalog();
  const lotSearch=node('search',{placeholder:t('Escribe el producto o el lote','Type the product or batch')});
  const lotsTable=el('div',{'aria-live':'polite'});
  function renderLots(){
    const term=normalizeSearch(lotSearch.value);
    const matched=lots.filter(lot=>!term||normalizeSearch(productLabel(lot)+' '+code(lot)).includes(term));
    lotsTable.replaceChildren(table([t('Producto','Product'),t('Lote','Lot'),t('Elaborado','Made'),t('Vence','Expires'),
      t('Producción','Production'),t('Despacho','Dispatch'),t('Reservado','Reserved'),t('Disponible en despacho','Available for dispatch')],
      matched.map(l=>[productLabel(l),code(l),l.produced_on,l.expires_on,lotQtyAt(l,'production'),lotQtyAt(l,'dispatch'),l.reserved_qty??0,
        availableQuantity(lotQtyAt(l,'dispatch'),l.reserved_qty??0)??'—'])));
  }
  lotSearch.addEventListener('input',renderLots);renderLots();
  // ===== Tablero de productos =====
  const todayIso=today();
  const stockOf=new Map();
  for(const l of lots){
    const id=String(l.product_id),cur=stockOf.get(id)??{ready:0,production:0,expired:0,next:null};
    const expired=l.expires_on&&l.expires_on<todayIso;
    const disp=Number(lotQtyAt(l,'dispatch'))-Number(l.reserved_qty??0),prod=Number(lotQtyAt(l,'production'));
    if(expired)cur.expired+=Math.max(0,disp)+Math.max(0,prod);
    else{cur.ready+=Math.max(0,disp);cur.production+=Math.max(0,prod);if((disp>0||prod>0)&&(!cur.next||l.expires_on<cur.next))cur.next=l.expires_on;}
    stockOf.set(id,cur);
  }
  const canReceive=p=>originOptions.some(o=>idEq(o.id,p.id));
  const intakeFold=fold('📥 '+t('Entrada de producto (lote nuevo)','Product intake (new lot)'),'',ctx.el('p',{},t('Registra cuántas unidades recibiste. Si ya registraste el lote en Compras, no lo vuelvas a ingresar aquí. Esta entrada suma existencias y es solo para lotes nuevos. Usa el código y las fechas reales del lote.','Enter how many units you received. If you recorded the batch in Purchases, do not enter it again here. This adds to stock and is for new lots only. Use the actual lot code and dates.')),originOptions.length?lotForm:ctx.el('p',{class:'muted'},t('Todavía no hay productos que puedas recibir.','There are no eligible products to receive yet.')));
  const productFold=adminCosts?fold('🏷️ '+t('Crear o editar producto','Create or edit product'),'',productsForm,editor,quickEditor):null;
  const openIntake=p=>{lotP.value=String(p.id);lotP.dispatchEvent(new Event('change'));intakeFold.open=true;intakeFold.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>lotQty.focus(),350);};
  const openEdit=p=>{if(!productFold)return;pEdit.value=p?String(p.id):'';pEdit.dispatchEvent(new Event('change'));productFold.open=true;productFold.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>pName.focus(),350);};
  const boardSearch=node('search',{placeholder:t('Buscar producto…','Search product…')});
  const boardFilter=pick([['all',t('Todos','All')],['low',t('Sin existencia','Out of stock')],['soon',t('Vencen pronto (7 días)','Expiring soon (7 days)')],['archived',t('Archivados','Archived')]]);
  const board=el('div',{class:'stock-grid'});
  const fmtQty=v=>new Intl.NumberFormat(ctx.lang==='en'?'en-US':'es-US',{maximumFractionDigits:3}).format(v);
  const daysTo=iso=>Math.round((Date.parse(iso)-Date.parse(todayIso))/864e5);
  function renderBoard(){
    const q=normalizeSearch(boardSearch.value);
    const shown=products.filter(p=>{
      if(q&&!normalizeSearch(p.name).includes(q))return false;
      const st=stockOf.get(String(p.id));
      if(boardFilter.value==='archived')return p.active===false;
      if(p.active===false&&boardFilter.value!=='all')return false;
      if(boardFilter.value==='low')return st&&st.ready+st.production<=0;
      if(boardFilter.value==='soon')return st?.next&&daysTo(st.next)<=7;
      return true;
    });
    board.replaceChildren(...shown.map(p=>{
      const st=stockOf.get(String(p.id));
      const tracked=Boolean(st);
      const total=tracked?st.ready+st.production:0;
      const days=st?.next?daysTo(st.next):null;
      const cls='card stock-card'+(p.active===false?' archived':'')+(tracked&&total<=0?' empty':'');
      const actions=[];
      if(canReceive(p)&&p.active!==false){const b=el('button',{type:'button',class:'soft-primary'},'＋ '+t('Entrada','Intake'));b.addEventListener('click',()=>openIntake(p));actions.push(b);}
      if(productFold){const b=el('button',{type:'button'},'✏️ '+t('Editar','Edit'));b.addEventListener('click',()=>openEdit(p));actions.push(b);}
      if(role==='admin')actions.push(statusControl(p));
      return el('article',{class:cls},
        el('div',{class:'stock-top'},el('h3',{},p.name),el('span',{class:'tag'},originLabel(p.origin))),
        el('div',{class:'stock-main'},
          tracked?el('div',{},el('strong',{class:'stock-qty'},fmtQty(st.ready)),el('span',{class:'muted'},t('listos en bodega','ready in warehouse'))):
            el('div',{},el('strong',{class:'stock-qty muted'},'—'),el('span',{class:'muted'},t('sin control de existencia','stock not tracked'))),
          el('div',{class:'stock-price'},el('strong',{},cash(p.price??p.base_price)),el('span',{class:'muted'},t('precio base','base price')))),
        el('div',{class:'stop-tags'},
          st?.production>0&&el('span',{class:'tag'},'🏭 '+t('En producción: ','In production: ')+fmtQty(st.production)),
          days!=null&&el('span',{class:'tag '+(days<=3?'tag-danger':days<=7?'tag-gold':'')},'⏳ '+(days<0?t('Vencido','Expired'):days===0?t('Vence hoy','Expires today'):t('Vence en ','Expires in ')+days+t(' días',' days'))),
          st?.expired>0&&el('span',{class:'tag tag-danger'},'⚠️ '+t('Vencido: ','Expired: ')+fmtQty(st.expired)),
          p.active===false&&el('span',{class:'tag'},t('Archivado','Archived'))),
        actions.length&&el('div',{class:'stock-actions'},...actions));
    }));
    if(!shown.length)board.append(el('p',{class:'muted'},t('No hay productos con ese filtro.','No products match this filter.')));
  }
  boardSearch.addEventListener('input',renderBoard);boardFilter.addEventListener('change',renderBoard);renderBoard();
  const totals=[...stockOf.values()];
  const summary=el('div',{class:'kpis'},
    ...[[t('Productos','Products'),String(products.filter(p=>p.active!==false).length)],
        [t('Con existencia','In stock'),String(totals.filter(x=>x.ready+x.production>0).length)],
        [t('Vencen en 7 días','Expiring in 7 days'),String(totals.filter(x=>x.next&&daysTo(x.next)<=7).length)],
        [t('Unidades vencidas','Expired units'),fmtQty(totals.reduce((a,x)=>a+x.expired,0))]]
      .map(([l,v])=>el('div',{class:'kpi'},el('div',{class:'kpi-text'},el('span',{class:'kpi-label'},l),el('strong',{class:'kpi-value'},v)))));
  const newBtn=productFold?el('button',{type:'button',class:'primary'},'＋ '+t('Nuevo producto','New product')):null;
  newBtn?.addEventListener('click',()=>openEdit(null));
  if(['bodega','produccion'].includes(role))intakeFold.open=true;
  host.append(
    summary,
    panel(t('Productos y existencias','Products and stock'),
      el('div',{class:'toolbar'},el('div',{class:'filters'},field(t('Buscar','Search'),boardSearch),field(t('Mostrar','Show'),boardFilter)),newBtn),
      board),
    ...(['admin','produccion','bodega'].includes(role)?[intakeFold]:[]),
    ...(productFold?[productFold]:[]),
    ...(adminCosts?[fold('📋 '+t('Lista con costos','List with costs'),'',field(t('Filtrar por costo','Filter by cost'),costFilter),field(t('Buscar producto por nombre','Find product by name'),catalogSearch),catalogTable)]:[]),
    fold('📦 '+t('Lotes y vencimientos','Lots and expiration'),String(lots.length||''),field(t('Buscar por producto o lote','Find by product or batch'),lotSearch),lotsTable),
    ...(role==='admin'?[(()=>{const w=stockWriteOff();const f=fold('🗑️ '+t('Dar de baja existencias','Write off stock'),'');f.append(...[...w.childNodes].slice(1));return f;})()]:[]),
    fold('🔁 '+t('Transferir de producción a despacho','Transfer production to dispatch'),'',moveForm),
    fold(t('Historial de movimientos','Stock movement history'),'',table([t('Registro','Record'),t('Lote','Lot'),t('Cantidad','Quantity'),t('Origen','From'),t('Destino','To'),t('Fecha','Date')],moves.map(m=>[m.reason==='write_off'?el('div',{},t('Baja de existencias','Stock write-off'),m.write_off_reason&&el('p',{class:'muted'},m.write_off_reason)):status(m.reason??m.kind??m.type),code(lots.find(l=>idEq(l.id,m.lot_id))??{id:m.lot_id}),Math.abs(m.quantity??m.production_delta??m.dispatch_delta??0) || Math.abs(m.dispatch_delta??0),locationName(m.from_location??(m.production_delta<0?'production':m.dispatch_delta<0?'dispatch':null)),locationName(m.to_location??(m.production_delta>0?'production':m.dispatch_delta>0?'dispatch':null)),(m.recorded_at??m.created_at??'').slice(0,10)]))),
    ...(role==='admin'?[(()=>{const go=el('button',{type:'button',class:'primary'},'📁 '+t('Abrir carpetas de precios por cliente','Open customer price folders'));go.addEventListener('click',()=>ctx.go('precios'));return el('section',{class:'ops-panel'},el('h2',{},t('Precios especiales por cliente','Special customer prices')),el('p',{class:'muted'},t('Cada cliente tiene su carpeta con todos los productos y su precio.','Each customer has a folder with every product and its price.')),go);})()]:[])
  );
}

async function deliveries(ctx,host,u) {
  const {db,el,role}=ctx;
  const {t,field,node,pick,table,panel,form,button,status,orderLabel}=u;
  const [orders,deliveries,customers,lineItems,waitForWarehouse]=await (role==='chofer'
    ? Promise.all([Promise.resolve([]), db.rpc('lc_my_deliveries',{}),Promise.resolve([]),Promise.resolve([]),Promise.resolve([])])
    : Promise.all([db.list('lc_orders',ordersQuery),db.list('lc_deliveries',{select:'*',order:'delivery_date.desc,stop.asc',limit:'150'}),
      db.list(customerTable,{select:customerColumns,order:'Nombre_cliente.asc',limit:'500'}), db.list('lc_order_items',{select:'*',limit:'1000'}),db.list('lc_orders',warehouseOrdersQuery)]));
  const driverNames=new Map();
  const warehouseOrders=warehouseReadyOrders(waitForWarehouse);
  if(role==='admin'||role==='bodega') {
    let drivers=[];
    try {
      drivers=await db.rpc('lc_list_staff',{p_role:'chofer'});
    } catch (error) {
      if (!/function|PGRST202|schema cache/i.test(String(error?.message))) throw error;
    }
    if (Array.isArray(drivers)) for(const d of drivers) driverNames.set(String(d.id),d.label??d.name??d.display_name??d.email??('#'+d.id));
    const selectedOrder=pick(warehouseOrders.map(o=>[o.id,orderLabel(o)+' · '+customerName(customers,o.customer_id)]),{required:true,placeholder:t('Seleccionar pedido','Select order')});
    const driver=pick([...driverNames],{required:true,placeholder:t('Seleccionar chofer','Select driver')});
    const date=node('date',{required:true,value:tomorrow(),min:tomorrow()});
    const stop=node('number',{required:true,min:'1',step:'1',value:'1',inputmode:'numeric'});
    const plan=form([field(t('Pedido','Order'),selectedOrder),field(t('Chofer','Driver'),driver),field(t('Fecha de entrega','Delivery date'),date),field(t('Número de parada','Stop number'),stop)],t('Programar entrega','Schedule delivery'),()=>db.rpc('lc_schedule_delivery',{p_order_id:Number(selectedOrder.value),p_driver_id:Number(driver.value),p_delivery_date:date.value,p_stop:Number(stop.value)}));
    host.append(panel(t('Programar reparto','Plan deliveries'),...(driverNames.size?[plan]:[el('p',{},t('Primero asigna el rol de chofer a alguien en Equipo.', 'First assign someone the driver role in Staff.'))])));
  }
  const rows=(deliveries??[]).slice().sort((a,b)=>String(a.delivery_date).localeCompare(String(b.delivery_date))||Number(a.stop??a.stop_number)-Number(b.stop??b.stop_number));
  if(role==='admin'||role==='bodega') {
    host.append(panel(t('Pedidos para bodega','Warehouse orders'),table([t('Pedido','Order'),t('Cliente','Customer'),t('Estado','Status')],warehouseOrders.map(o=>['#'+o.id,customerName(customers,o.customer_id),status(o.status)]))));
    const next=rows.filter(d=>d.delivery_date===tomorrow()&&!d.delivered_at&&warehouseOrders.some(o=>idEq(o.id,d.order_id)));
    host.append(panel(t('Preparación para mañana','Staging for tomorrow'),table([t('Pedido','Order'),t('Parada','Stop'),t('Productos','Products'),t('Acción','Action')],next.map(d=>{
      const o=warehouseOrders.find(o=>idEq(o.id,d.order_id));
      const items=lineItems.filter(item=>idEq(item.order_id,d.order_id)).map(item=>item.quantity+' × '+item.product_name).join(' · ');
      return ['#'+d.order_id,d.stop,items,o?.status==='pending'?button(t('Confirmar y reservar','Confirm and reserve'),()=>db.rpc('lc_confirm_order',{p_order_id:d.order_id})):status(o?.status)];
    }))));
  }
  host.append(panel(t('Hoja de reparto','Delivery worklist'),table([t('Fecha','Date'),t('Parada','Stop'),t('Pedido','Order'),t('Cliente','Customer'),t('Dirección','Address'),t('Chofer','Driver'),t('Estado','Status'),t('Acción','Action')],rows.map(d=>{
    const order=orders.find(o=>idEq(o.id,d.order_id));
    const customer=customers.find(c=>idEq(c.id,order?.customer_id??d.customer_id));
    const deliveryStatus=d.delivered_at?'delivered':d.dispatched_at?'dispatched':d.status==='pending'||d.status==='confirmed'||!d.status?'scheduled':d.status;
    const action=['admin','bodega'].includes(role)&&deliveryStatus==='scheduled'&&order?.status==='confirmed' ? button(t('Despachar','Dispatch'),()=>db.rpc('lc_dispatch_order',{p_order_id:d.order_id})) :
      ['admin','bodega','chofer'].includes(role)&&deliveryStatus==='dispatched' ? button(t('Marcar entregado','Mark delivered'),()=>db.rpc('lc_complete_delivery',{p_order_id:d.order_id})) : '';
    const address=customer?.Direccion_cliente??d.delivery_address??d.address;
    const map=['chofer'].includes(role)&&address ? el('a',{class:'ops-button',target:'_blank',rel:'noopener noreferrer',href:directionsURL(d.latitude!=null&&d.longitude!=null?d.latitude+','+d.longitude:address)},t('Cómo llegar','Get directions')) : '';
    if(map)map.addEventListener('click',event=>{if(!window.confirm(t('¿Enviar el destino a Google Maps?','Send this destination to Google Maps?')))event.preventDefault();});
    return [d.delivery_date,d.stop??d.stop_number,'#'+d.order_id,customer?.Nombre_cliente??d.customer_name??'—',address??'—',driverNames.get(String(d.driver_id))??(d.driver_id?'#'+d.driver_id:'—'),status(deliveryStatus),el('div',{class:'ops-actions'},action,map)];
  }))));
}

function printReceipt({title,lines,lang,printNow=false}) {
  const popup=window.open('','_blank','popup,width=540,height=720');
  if(!popup) throw new Error(lang==='en'?'Allow pop-ups to print the receipt.':'Permite ventanas emergentes para imprimir el comprobante.');
  popup.opener=null;
  const doc=popup.document;
  doc.documentElement.lang=lang==='en'?'en':'es';
  doc.title=title;
  const style=doc.createElement('style');
  style.textContent='body{font:16px system-ui;margin:2rem;color:#1f1919}h1{color:#a8182b}p{padding:.5rem 0;border-bottom:1px solid #ddd;overflow-wrap:anywhere;break-inside:avoid}@media print{button{display:none}}';
  doc.head.append(style);
  const h=doc.createElement('h1');h.textContent=title;doc.body.append(h);
  for(const line of lines){const p=doc.createElement('p');p.textContent=line;doc.body.append(p);}
  const print=doc.createElement('button');print.textContent=lang==='en'?'Print / Save as PDF':'Imprimir / Guardar como PDF';print.onclick=()=>popup.print();doc.body.append(print);
  if(printNow){try{popup.print();}catch{}}
}
async function payments(ctx,host,u) {
  const {db,el,role,lang}=ctx;
  const {t,field,node,pick,table,panel,form,button,status,cash,orderLabel}=u;
  const focus=role==='admin'&&/^\d{1,19}$/.test(ctx.sectionOptions?.orderId??'') ?ctx.sectionOptions.orderId:null;
  const [orders,rows,customers,closes]=await Promise.all([
    db.list('lc_orders',focus?{select:'*',id:'eq.'+focus,limit:'1'}:ordersQuery),
    db.list('lc_payments',{select:'*',order:focus?'status.asc,id.desc':'id.desc',limit:'150',...(focus?{order_id:'eq.'+focus,status:'eq.pending'}:{})}),
    db.list(customerTable,{select:customerColumns,order:'Nombre_cliente.asc',limit:'500'}),
    db.list('lc_daily_closes',{select:'*',order:'business_day.desc,closed_at.desc',limit:'150'})
  ]);
  const evidence=await loadPaymentEvidence(db,orders.map(item=>item.id));
  const balanceData=o=>{
    const figures=evidence.get(String(o.id));
    if(!figures)return null;
    return {...figures,afterVerified:cents(total(o))-figures.credits-figures.verified};
  };
  const order=pick(orders.filter(o=>!['cancelled','canceled'].includes(o.status)).map(o=>[o.id,orderLabel(o)+' · '+customerName(customers,o.customer_id)]),{required:true,placeholder:t('Seleccionar pedido','Select order')});
  const amount=node('number',{required:true,min:'.01',step:'.01',inputmode:'decimal'});
  const method=pick(['cash','check','zelle'].map(k=>[k,status(k)]),{required:true});
  const ref=node('text',{maxlength:'120'});
  const bank=node('text',{maxlength:'80'});
  const refLabelField=field(t('Referencia de cheque o Zelle','Check or Zelle reference'),ref);
  const bankField=field(t('Banco del cheque','Check bank'),bank);bankField.hidden=true;
  method.addEventListener('change',()=>{
    ref.required=method.value!=='cash';bank.required=method.value==='check';bankField.hidden=!bank.required;if(!bank.required)bank.value='';
    const label=refLabelField.querySelector('label,span');if(label&&label.firstChild)label.firstChild.textContent=method.value==='check'?t('Número de cheque','Check number'):method.value==='zelle'?t('Referencia de Zelle','Zelle reference'):t('Referencia de cheque o Zelle','Check or Zelle reference');
  });
  const balance=el('p',{class:'ops-estimate','aria-live':'polite'});
  order.addEventListener('change',()=>{
    const selected=orders.find(o=>idEq(o.id,order.value));
    if(!selected){balance.textContent='';if(amount.value===order.dataset.filled)amount.value='';return;}
    const data=balanceData(selected);
    if(!data){balance.textContent=t('No se pudo comprobar el saldo.','Could not verify the balance.');return;}
    const payable=data.afterVerified-data.pending;
    if(!amount.value||amount.value===order.dataset.filled){amount.value=payable>0?(payable/100).toFixed(2):'';order.dataset.filled=amount.value;}
    balance.textContent=t('Créditos: ','Credits: ')+cash(data.credits/100)+' · '+t('Pagos pendientes: ','Pending payments: ')+cash(data.pending/100)+' · '+
      (data.afterVerified<0?t('Saldo a favor (requiere revisión): ','Credit balance (review required): ')+cash(-data.afterVerified/100):
        t('Saldo tras pagos verificados: ','Balance after verified payments: ')+cash(data.afterVerified/100));
  });
  let payKey=uuid();
  const receiptMod=await import('./receipts.js');
  const photo=receiptMod.photoInput(ctx);photo.node.hidden=true;
  method.addEventListener('change',()=>{photo.node.hidden=!['check','zelle'].includes(method.value);if(photo.node.hidden)photo.clear();});
  const save=form([fastOrderPicker(ctx,u,order,orders,customers,t('Pedido','Order')),balance,field(t('Monto USD','Amount USD'),amount),field(t('Forma de pago','Payment method'),method),refLabelField,bankField,photo.node],t('Registrar cobro','Record payment'),async()=>{
    const payArgs={p_order_id:Number(order.value),p_amount:Number(amount.value),p_method:method.value,p_reference:ref.value.trim()||'',p_request_id:payKey,p_bank:method.value==='check'?bank.value.trim():''};
    if(typeof navigator!=='undefined'&&navigator.onLine===false){
      if(!ctx.submitQueued)throw new Error(t('Conéctate para registrar cobros.','Connect to record payments.'));
      const res=await ctx.submitQueued('lc_record_payment',payArgs);
      if(!res?.queued)throw new Error(t('Conéctate para registrar cobros.','Connect to record payments.'));
      payKey=uuid();
      ctx.notify(t('Cobro guardado en el teléfono; se enviará solo al volver la señal.','Payment saved on the phone; it will be sent when the signal returns.')+(photo.file()?' '+t('Sube la foto del comprobante cuando tengas señal.','Upload the receipt photo once you have signal.'):''));
      photo.clear();order.form?.reset();return {cancelled:true};
    }
    const r=await db.rpc('lc_record_payment',{p_order_id:Number(order.value),p_amount:Number(amount.value),p_method:method.value,p_reference:ref.value.trim()||null,p_request_id:payKey,p_bank:method.value==='check'?bank.value.trim():''});
    payKey=uuid();
    const file=photo.file();
    if(file&&r){
      try{await receiptMod.uploadReceipt(ctx,r,file);photo.clear();}
      catch{ctx.notify(t('El cobro se guardó, pero la foto no se pudo subir. Súbela desde la lista de cobros con "📷 Subir foto".','The payment was saved, but the photo could not be uploaded. Upload it from the payments list with "📷 Upload photo".'),{error:true});}
    }
    return r;
  });
  const paymentDate = p => (p.recorded_at??p.created_at??'').slice(0,10);
  const receiptTitle = t('La Constancia · Comprobante','La Constancia · Receipt');
  const receipt = p => {
    const o=orders.find(orderRow=>idEq(orderRow.id,p.order_id));
    return [
      t('Comprobante n.º ','Receipt no. ')+p.id,
      t('Pedido n.º ','Order no. ')+p.order_id,
      ...(o ? [t('Cliente: ','Customer: ')+customerName(customers,o.customer_id)] : []),
      t('Fecha: ','Date: ')+paymentDate(p),
      t('Método: ','Method: ')+status(p.method),
      t('Monto: ','Amount: ')+cash(p.amount),
      t('Estado: ','Status: ')+status(p.status)
    ];
  };
  const myId=String(ctx.profile?.id??'');
  const actions = p => {
    const items=[];
    if(p.receipt_path){
      items.push(button('📷 '+t('Ver comprobante','View receipt'),()=>receiptMod.openReceipt(ctx,p.receipt_path),{refresh:false}));
    }else if(['check','zelle'].includes(p.method)&&p.status!=='rejected'&&(role==='admin'||String(p.recorded_by)===myId)){
      const pickFile=el('input',{type:'file',accept:'image/*',capture:'environment',hidden:true});
      const up=button('📷 '+t('Subir foto','Upload photo'),()=>{pickFile.click();return {cancelled:true};},{refresh:false});
      pickFile.addEventListener('change',async()=>{
        const f=pickFile.files?.[0];if(!f)return;up.disabled=true;
        try{await receiptMod.uploadReceipt(ctx,p.id,f);ctx.notify(t('Foto del comprobante guardada.','Receipt photo saved.'));ctx.refresh();}
        catch{ctx.notify(t('No se pudo subir la foto. Revisa la conexión e inténtalo otra vez.','Could not upload the photo. Check your connection and try again.'),{error:true});up.disabled=false;}
      });
      items.push(up,pickFile);
    }
    if(role==='admin'&&p.status==='pending') {
      items.push(button(t('Verificar','Verify'),()=>db.rpc('lc_verify_payment',{p_payment_id:p.id,p_approve:true})),
        button(t('Rechazar','Reject'),()=>db.rpc('lc_verify_payment',{p_payment_id:p.id,p_approve:false})));
    }
    if(p.status==='verified'){
      items.push(button(t('Imprimir','Print'),()=>printReceipt({title:receiptTitle,lines:receipt(p),lang}),{refresh:false}));
      if(typeof navigator.share==='function') items.push(button(t('Compartir','Share'),async()=>{
        try{await navigator.share({title:receiptTitle,text:receipt(p).join('\n')});}
        catch(error){if(error?.name!=='AbortError')throw error;}
      },{refresh:false}));
    }
    return el('div',{class:'ops-actions'},...items);
  };
  const day=node('date',{required:true,value:today(),max:today()});
  const countedCash=node('number',{required:true,min:'0',step:'.01',inputmode:'decimal'});
  const countedChecks=node('number',{required:true,min:'0',step:'.01',inputmode:'decimal'});
  const dayNotes=node('text',{maxlength:'1000'});
  const closeForm=form([field(t('Día de ventas (hora del Este)','Sales day (Eastern time)'),day),field(t('Efectivo contado USD','Cash counted USD'),countedCash),field(t('Cheques contados USD','Checks counted USD'),countedChecks),field(t('Notas de conciliación','Reconciliation notes'),dayNotes)],t('Cerrar ventas del día','Close sales day'),()=>{
    if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new Error(t('Conéctate para cerrar el día.','Connect to close the day.'));
    if(!window.confirm(t('¿Cerrar este día? Verifica antes que estén registrados tus cobros. El cierre no se puede editar.','Close this day? Verify your payments have been recorded first. The close cannot be edited.')))return {cancelled:true};
    return db.rpc('lc_close_sales_day',{p_day:day.value,p_cash_counted:Number(countedCash.value),p_check_counted:Number(countedChecks.value),p_notes:dayNotes.value.trim()});
  });
  const returnAll=el('button',{type:'button'},t('Ver todos los cobros','See all payments'));
  returnAll.addEventListener('click',()=>ctx.go?.('payments'));
  const focusHeading=focus?panel(t('Cobros por verificar en el pedido #','Payments awaiting verification for order #')+focus,returnAll):null;
  host.append(...(focus?[focusHeading]:[]),...(focus?[]:[panel(t('Registrar cobro','Record payment'),el('p',{},t('Los cheques y Zelle quedan pendientes hasta que administración confirme el pago.','Checks and Zelle stay pending until an administrator verifies payment.')),save)]),
    panel(focus?t('Cobros por verificar','Payments awaiting verification'):t('Historial de cobros','Payment history'),table([t('Pedido','Order'),t('Fecha','Date'),t('Método','Method'),t('Monto','Amount'),t('Estado','Status'),t('Acciones','Actions')],rows.slice(0,150).map(p=>['#'+p.order_id,paymentDate(p),status(p.method),cash(p.amount),status(p.status),actions(p)]))),
    ...(focus?[]:[panel(t('Cierre diario de vendedores','Daily sales close'),...(role==='vendedor'?[el('p',{},t('Cierra la jornada después de registrar los cobros. El efectivo y los cheques se concilian por separado de Zelle.','Close the day after recording payments. Cash and checks are reconciled separately from Zelle.')),closeForm]:[]),
      table([t('Día','Day'),t('Vendedor','Salesperson'),t('Efectivo esperado / contado','Cash expected / counted'),t('Cheques esperados / contados','Checks expected / counted'),t('Zelle registrado','Zelle recorded')],closes.map(r=>[r.business_day,'#'+r.seller_id,cash(r.cash_expected)+' / '+cash(r.cash_counted),cash(r.check_expected)+' / '+cash(r.check_counted),cash(r.zelle_reported)])))]));

}
function grossProfitReport(ctx,u) {
  const {db,el}=ctx;
  const {t,field,node,pick,table,panel,form,cash}=u;
  const week=node('date',{required:true,value:today()});
  const period=pick([['week',t('Semanal','Weekly')],['day',t('Diario','Daily')]],{required:true});
  period.value='week';
  const result=el('div',{'aria-live':'polite'});
  const amount=value=>optionalAmount(value,cash);
  const reportForm=form([field(t('Período','Period'),period),field(t('Fecha a consultar','Report date'),week)],
    t('Ver ganancia bruta','View gross profit'),async()=>{
      const requested=week.value;
      const selectedPeriod=period.value;
      result.replaceChildren(el('p',{},t('Consultando…','Loading…')));
      try{
        const data=await db.rpc('lc_gross_profit',{p_day:requested,p_period:selectedPeriod});
        if(data?.period!==selectedPeriod||!data?.period_start||!data?.period_end_exclusive||!Array.isArray(data.by_product)||!data.totals)
          throw new Error('Invalid gross profit report');
        const totals=data.totals;
        const exchangeLoss=t('Costo estimado de reemplazos','Estimated replacement cost');
        const isZero=value=>value===0||value==='0';
        const complete=r=>isZero(r.unknown_cost_units)&&isZero(r.unknown_exchange_cost_units);
        const profit=r=>complete(r)?amount(r.gross_profit_usd):'—';
        const headers=[t('Producto','Product'),t('Vendidas','Sold'),t('Devueltas','Returned'),
          t('Ventas después de descuentos','Sales after discounts'),t('Pérdida por créditos de devolución','Loss from return credits'),
          exchangeLoss,t('Costo conocido de lo vendido','Known cost of goods sold'),
          t('Unidades vendidas sin costo','Sold units without cost'),
          t('Reemplazos sin costo','Replacements without cost'),t('Ganancia bruta','Gross profit')];
        const row=(name,r)=>[name,r.units_sold??'—',r.units_returned??'—',amount(r.sales_usd),
          amount(r.credits_usd),amount(r.exchange_loss_usd),amount(r.known_cost_usd),
          r.unknown_cost_units??'—',r.unknown_exchange_cost_units??'—',profit(r)];
        result.replaceChildren(
          el('p',{class:'muted'},t('Desde ','From ')+data.period_start+t(' hasta (sin incluir) ',' through (excluding) ')+data.period_end_exclusive),
          el('div',{class:'ops-report'},
            el('div',{class:'ops-stat'},el('span',{},t('Ganancia bruta total','Total gross profit')),el('strong',{},profit(totals))),
            el('div',{class:'ops-stat'},el('span',{},t('Pérdida por créditos de devolución','Loss from return credits')),el('strong',{},amount(totals.credits_usd))),
            el('div',{class:'ops-stat'},el('span',{},exchangeLoss),el('strong',{},amount(totals.exchange_loss_usd)))),
          ...(!complete(totals)?[el('p',{class:'notice'},t('No se puede calcular la ganancia total: faltan costos históricos de ventas o reemplazos. Los costos mostrados son parciales.','Total profit cannot be calculated: historical costs are missing for sales or replacements. Costs shown are partial.'))]:[]),
          ...(data.by_product.length?[]:[el('p',{class:'ops-empty'},t('Sin actividad para este período.','No activity in this period.'))]),
          table(headers,[...data.by_product.map(r=>row(r.product_name,r)),row(t('Total del período','Period total'),totals)]));
      }catch{
        result.replaceChildren(el('p',{class:'notice error'},t('No se pudo cargar la ganancia bruta. El resumen semanal sigue disponible por separado.','Gross profit could not be loaded. The weekly summary is still available separately.')));
      }
    },{refresh:false});
  return panel(t('Ganancia bruta diaria o semanal','Daily or weekly gross profit'),
    el('p',{},t('No es ganancia neta: no descuenta los gastos generales. Cuenta los pedidos entregados en el período, después de descuentos, con el costo registrado al crear el pedido. En el período de la devolución se restan por separado los créditos reales y el costo estimado de los reemplazos (según el costo del pedido original). Las devoluciones no revierten el costo de la venta original.','This is not net profit: it does not deduct overhead. It counts orders delivered in the period after discounts, using the cost recorded when each order was created. Actual credits and the estimated cost of replacements (using the original order cost) are deducted separately in the return period. Returns do not reverse the original sale cost.')),
    reportForm,result);
}
async function reports(ctx,host,u) {
  if(ctx.role==='vendedor')return mountSellerSales(ctx,host,u,today);
  if(ctx.role!=='admin')return;
  const {db,el}=ctx;
  const {t,field,node,table,panel,form,cash}=u;
  const week=node('date',{required:true,value:today()});
  const result=el('div',{class:'ops-report','aria-live':'polite'});
  const labels={
    week:t('Semana','Week'), week_start:t('Inicio de semana','Week starts'), week_end:t('Fin de semana','Week ends'), week_end_exclusive:t('Hasta (no incluido)','Through (exclusive)'),
    orders:t('Pedidos','Orders'),orders_count:t('Total de pedidos','Order count'),order_count:t('Pedidos','Orders'),
    sales_usd:t('Ventas USD','Sales USD'),verified_usd:t('Pagos verificados USD','Verified payments USD'),pending_usd:t('Pagos pendientes USD','Pending payments USD'),returns_credits_usd:t('Créditos por devoluciones','Return credits'),daily_closes:t('Cierres diarios','Daily closes'),visits:t('Visitas','Visits'),total_sales:t('Ventas totales','Total sales'),sales:t('Ventas','Sales'), verified_payments:t('Pagos verificados','Verified payments'),
    cash:t('Efectivo','Cash'),check:t('Cheque','Check'),zelle:'Zelle',
    pending_payments:t('Pagos pendientes','Pending payments'),outstanding:t('Saldo pendiente','Outstanding balance'),
    deliveries:t('Entregas','Deliveries'), delivered:t('Entregados','Delivered'),seller:t('Vendedor','Salesperson'), seller_id:t('ID vendedor','Salesperson ID'),
    vendor:t('Vendedor','Salesperson'), vendor_id:t('ID vendedor','Salesperson ID'),
    total:t('Total','Total'),amount:t('Monto','Amount'),count:t('Cantidad','Count'), by_seller:t('Por vendedor','By salesperson'),
    by_vendor:t('Por vendedor','By salesperson'),by_method:t('Por forma de pago','By payment method'), method:t('Método','Method'),
  };
  const numericMoney=/amount|sales|paid|revenue|balance|total$|subtotal|discount|outstanding|_usd$/i;
  const label=k=>labels[k] ?? k.replaceAll('_',' ');
  const value=(k,v) => v==null?'—':typeof v==='number'&&numericMoney.test(k)?cash(v):String(v);
  const show=(key,val)=>{
    if(Array.isArray(val)){
      const objectRows=val.filter(v=>v&&typeof v==='object'&&!Array.isArray(v));
      if(!objectRows.length) return panel(label(key),el('p',{},val.length?val.join(' · '):t('Sin actividad.','No activity.')));
      const columns=[...new Set(objectRows.flatMap(row=>Object.keys(row)))];
      return panel(label(key),table(columns.map(label),objectRows.map(row=>columns.map(k=>value(k,row[k])))));
    }
    if(val&&typeof val==='object'){
      return panel(label(key),...Object.entries(val).map(([k,v])=>show(k,v)));
    }
    return el('div',{class:'ops-stat'},el('strong',{},value(key,val)),el('span',{},label(key)));
  };
  const reportForm=form([field(t('Día de la semana a consultar','Date in report week'),week)],t('Ver resumen','View report'),async()=>{
    const data=await db.rpc('lc_weekly_report',{p_week:week.value});
    const normalized=Array.isArray(data)&&data.length===1?data[0]:data;
    result.replaceChildren(...(normalized&&Object.keys(normalized).length ? Object.entries(normalized).map(([k,v])=>show(k,v)) :
      [el('p',{},t('Sin actividad para esta semana.','No activity this week.'))]));
  },{refresh:false});
  host.append(panel(t('Resumen semanal','Weekly summary'),reportForm,result),...(ctx.role==='admin'?[grossProfitReport(ctx,u)]:[]));
}

const sections={orders,inventory,deliveries,payments,reports};
export async function mountOperations(section,ctx,host) {
  if(['resultados','empleados','compras'].includes(section))return mountFinance(section,ctx,host,ui(ctx),today);
  const render=sections[section];
  if(!render)throw new Error('Unknown operations section: '+section);
  return render(ctx,host,ui(ctx));
}

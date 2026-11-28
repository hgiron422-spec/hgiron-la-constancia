import {orderCreditLines,creditInvoiceItems} from './product-credit.js';
import {orderLineCents} from './quantities.js';
import {deliveryModeLabel} from './delivery-mode.js';
import {invoiceBrand,printInvoice,invoiceNumber} from './invoice-layout.js';
import {trustedInvoiceLines} from './invoice-pdf.js';

const idOf=value=>/^[1-9]\d{0,18}$/.test(String(value))&&(typeof value!=='number'||Number.isSafeInteger(value))?String(value):null;
const parseMoney=value=>{
  if(value==null||!/^\d+(?:\.\d{1,2})?$/.test(String(value)))return null;
  const cents=Math.round(Number(value)*100);
  return Number.isSafeInteger(cents)?cents:null;
};
export function invoiceBalance(row){
  const total=parseMoney(row.total),credits=parseMoney(row.credits),verified=parseMoney(row.paid_verified),pending=parseMoney(row.paid_pending);
  if([total,credits,verified,pending].some(v=>v===null)||credits>total)return null;
  return {total,credits,verified,pending,due:total-credits-verified,available:Math.max(0,total-credits-verified-pending)};
}
const canceled=row=>['canceled','cancelled'].includes(row.status);
const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const dateOf=value=>{
  const raw=String(value??'');
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;
  if(!/^\d{4}-\d{2}-\d{2}T/.test(raw))return '—';
  const when=new Date(raw);
  return Number.isNaN(when.getTime())?raw.slice(0,10):localDate.format(when);
};
export async function mountSecretary(ctx,host){
  if(!['secretaria','admin'].includes(ctx.role))return;
  const {db,el}=ctx,t=ctx.t2??((es,en)=>ctx.lang==='en'?en:es);
  const usd=new Intl.NumberFormat(ctx.lang==='en'?'en-US':'es-US',{style:'currency',currency:'USD'});
  const money=cents=>cents==null?'—':usd.format(cents/100);
  const text=(value,cls='muted')=>el('p',{class:cls},value);
  const msg=(value,error=false)=>el('p',{role:'status',class:'notice'+(error?' error':'')},value);
  const button=(label,fn,attrs={})=>el('button',{type:'button',...attrs,onClick:fn},label);
  const panel=(title,...children)=>el('section',{class:'ops-panel'},el('h2',{},title),...children);
  const field=(name,input)=>el('label',{class:'ops-field'},el('span',{},name),input);
  const status=value=>({
    pending:t('Pendiente','Pending'),confirmed:t('Confirmado','Confirmed'),scheduled:t('Programado','Scheduled'),
    dispatched:t('En reparto','Out for delivery'),delivered:t('Entregado','Delivered'),
    cancelled:t('Cancelado','Canceled'),canceled:t('Cancelado','Canceled'),
  })[value]??'—';
  const methods={cash:t('Efectivo','Cash'),check:t('Cheque','Check'),zelle:'Zelle'};
  function paymentSummary(row,b){
    if(canceled(row))return t('Cancelada','Canceled');
    if(!b)return t('Saldo sin verificar','Balance unverified');
    if(b.pending>0)return t('Pago por verificar: ','Payment awaiting verification: ')+money(b.pending)+' · '+t('Saldo pendiente: ','Balance due: ')+money(Math.max(0,b.due));
    if(b.due<0)return t('Saldo a favor: ','Credit balance: ')+money(-b.due);
    if(b.due>0)return t('Pendiente: ','Due: ')+money(b.due);
    if(b.verified>0)return t('Pagada','Paid');
    if(b.credits>0)return t('Liquidada por crédito','Settled by credit');
    return t('Sin saldo','No balance');
  }
  const ledger=el('div',{'aria-live':'polite'}), detail=el('div',{'aria-live':'polite',tabindex:'-1'});
  const cardSummary=new Map();
  let last=null,listing=false,detailVersion=0,writesInProgress=false,ambiguousSave=false;
  function locked(){return writesInProgress||ambiguousSave;}
  const pageSize=50;
  const openError=t('No se pudo comprobar esta factura. Intenta de nuevo.','This invoice could not be verified. Try again.');
  const userError=t('No se pudieron cargar las facturas. Comprueba tu conexión o consulta a Administración.','Invoices could not be loaded. Check your connection or contact Administration.');
  function invoiceNotes(row,b){
    if(canceled(row))return [];
    if(!b)return [t('No se pudo comprobar el saldo.','Balance could not be verified.')];
    return [
      t('Créditos aplicados: ','Applied credits: ')+money(b.credits),
      t('Pagos verificados: ','Verified payments: ')+money(b.verified),
      ...(b.pending?[t('Pagos por verificar: ','Payments awaiting verification: ')+money(b.pending)]:[]),
      b.due<0?t('Saldo a favor, revisar: ','Credit balance, review: ')+money(-b.due):t('Saldo pendiente: ','Balance due: ')+money(b.due),
    ];
  }
  async function getOne(key,byNumber){
    const out=byNumber?await db.rpc('lc_secretary_invoice_by_number',{p_invoice_number:key}):
      await db.rpc('lc_secretary_invoices',{p_order_id:key,p_before_id:null,p_limit:1});
    if(!Array.isArray(out)||out.length!==1||!idOf(out[0]?.id)||
       (byNumber?invoiceNumber(out[0]?.invoice_number)!==key:idOf(out[0]?.id)!==key)||
       typeof out[0]?.customer_name!=='string'||!out[0].customer_name.trim())throw new Error(openError);
    return out[0];
  }
  function paymentForm(row,b){
    if(!b||canceled(row)||b.available<=0)return null;
    const input=el('input',{type:'number',step:'.01',min:'.01',max:(b.available/100).toFixed(2),inputmode:'decimal',required:true});
    const method=el('select',{required:true},el('option',{value:''},t('Selecciona un método','Select a method')),
      ...Object.entries(methods).map(([value,label])=>el('option',{value},label)));
    const ref=el('input',{type:'text',maxlength:'120'});
    const refBox=field(t('Referencia de cheque o Zelle','Check or Zelle reference'),ref);refBox.hidden=true;
    const showRef=()=>{const needed=method.value==='check'||method.value==='zelle';ref.required=needed;refBox.hidden=!needed;if(!needed)ref.value='';};
    method.addEventListener('change',showRef);
    const submit=el('button',{type:'submit',class:'ops-primary'},t('Registrar pago','Record payment'));
    const outcome=el('div',{'aria-live':'polite'});
    const form=el('form',{class:'ops-form'},field(t('Monto recibido (USD)','Amount received (USD)'),input),
      field(t('Método recibido','Method received'),method),refBox,el('div',{class:'ops-actions'},submit));
    let attempted=null;
    const unlock=()=>{input.disabled=method.disabled=ref.disabled=submit.disabled=false;};
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(writesInProgress||!form.reportValidity())return;
      if(globalThis.navigator?.onLine===false){outcome.replaceChildren(msg(t('Conéctate para registrar un pago.','Connect to record a payment.'),true));return;}
      if(!attempted){
        const entered=parseMoney(input.value), mode=method.value, reference=mode==='cash'?'':ref.value.trim();
        if(!entered||entered>b.available||!Object.hasOwn(methods,mode)||(mode!=='cash'&&!reference)){
          outcome.replaceChildren(msg(t('Revisa el monto recibido, el método y la referencia.','Check the received amount, method, and reference.'),true));return;
        }
        attempted={p_order_id:idOf(row.id),p_amount:entered/100,p_method:mode,p_reference:reference,p_request_id:globalThis.crypto.randomUUID()};
      }
      submit.disabled=input.disabled=method.disabled=ref.disabled=true;writesInProgress=true;
      outcome.replaceChildren(msg(t('Guardando…','Saving…')));
      try{
        await db.rpc('lc_record_payment',attempted);
      }catch(error){
        writesInProgress=false;
        if(!error.status||error.status>=500){
          ambiguousSave=true;submit.disabled=false;submit.textContent=t('Reintentar el mismo pago','Retry the same payment');
          outcome.replaceChildren(msg(t('No se confirmó el registro. Reintenta este mismo pago o revisa el historial antes de anotarlo otra vez.','The record could not be confirmed. Retry this same payment or review the history before entering it again.'),true));
          return;
        }
        ambiguousSave=false;attempted=null;unlock();
        submit.textContent=t('Registrar pago','Record payment');
        outcome.replaceChildren(msg(t('No se registró el pago. Comprueba el saldo actualizado y los datos del pago.','The payment was not recorded. Check the current balance and payment details.'),true));return;
      }
      const mode=attempted.p_method;
      attempted=null;writesInProgress=false;ambiguousSave=false;
      void open(row.id,mode==='cash'?t('Pago registrado.','Payment recorded.'):
        t('Pago registrado, pendiente de verificación.','Payment recorded, awaiting verification.'));
    });
    return panel(t('Registrar un pago ya recibido','Record a payment already received'),
      text(t('Registra solo dinero recibido. La app no cobra ni se conecta al banco. Verifica un cheque o Zelle solo después de comprobar el depósito.','Record only money already received. The app does not charge or connect to the bank. Verify a check or Zelle only after confirming the deposit.')),
      text(t('Disponible para registrar: ','Available to record: ')+money(b.available)),form,outcome);
  }
  function historyLine(row,p){
    const paymentId=idOf(p.id);
    const photo=typeof p.receipt_path==='string'&&p.receipt_path?el('button',{type:'button',class:'small'},'📷 '+t('Ver comprobante','View receipt')):null;
    photo?.addEventListener('click',()=>import('./receipts.js').then(m=>m.openReceipt(ctx,p.receipt_path)).catch(()=>ctx.notify?.(t('No se pudo abrir la foto.','Could not open the photo.'),{error:true})));
    const entry=el('div',{class:'ops-actions'},photo,text(
      dateOf(p.recorded_at)+' · '+(methods[p.method]??'—')+' · '+money(parseMoney(p.amount))+' · '+
      (p.status==='verified'?t('Verificado','Verified'):p.status==='pending'?t('Por verificar','Awaiting verification'):t('No verificado','Not verified'))+
      (p.reference?' · '+p.reference:'')));
    if(!paymentId||p.status!=='pending'||!['check','zelle'].includes(p.method)||!(parseMoney(p.amount)>0))return entry;
    const outcome=el('div',{'aria-live':'polite'});
    const verify=button(t('Verificar depósito','Verify deposit'),async()=>{
      if(locked())return;
      if(globalThis.navigator?.onLine===false){outcome.replaceChildren(msg(t('Conéctate para verificar el pago.','Connect to verify the payment.'),true));return;}
      const requested=t('Confirma este pago solo si ya comprobaste el depósito en el banco. ¿Viste este depósito de ','Confirm only if you already checked your bank. Did you see this deposit of ')+
        money(parseMoney(p.amount))+' ('+methods[p.method]+')'+(p.reference?' · '+p.reference:'')+'?';
      if(!globalThis.confirm(requested))return;
      writesInProgress=true;verify.disabled=true;
      outcome.replaceChildren(msg(t('Guardando verificación…','Saving verification…')));
      try{await db.rpc('lc_secretary_verify_payment',{p_payment_id:paymentId});}
      catch{writesInProgress=false;verify.disabled=false;outcome.replaceChildren(msg(
        t('No se confirmó la verificación. Recarga la factura para comprobar el estado antes de continuar.','Verification could not be confirmed. Reload the invoice to check the status before continuing.'),true));return;}
      writesInProgress=false;
      void open(row.id,t('Depósito marcado como verificado.','Deposit marked as verified.'));
    });
    entry.append(verify,outcome);
    return entry;
  }
  async function open(value,saved,byNumber=false){
    const key=(byNumber?invoiceNumber:idOf)(value);if(!key||locked())return;
    const version=++detailVersion;
    detail.focus?.();
    detail.replaceChildren(...(saved?[msg(saved)]:[]),msg(t('Cargando factura…','Loading invoice…')));
    try{
      const row=await getOne(key,byNumber);
      const id=idOf(row.id);
      if(version!==detailVersion)return;
      const b=invoiceBalance(row);
      if(cardSummary.has(id))cardSummary.get(id).textContent=paymentSummary(row,b);
      const actions=el('div',{class:'ops-actions'});
      const number=invoiceNumber(row.invoice_number);
      const invoiceCredits=orderCreditLines(row);
      if(!number)actions.append(msg(t('No se pudo comprobar el número de factura.','The invoice number could not be verified.'),true));
      else if(invoiceCredits&&trustedInvoiceLines(row,row.items)&&parseMoney(row.total)!==null&&parseMoney(row.discount)!==null){
        const invoice={id,number,title:invoiceBrand+' · '+t('Factura','Invoice'),lang:ctx.lang,customer:row.customer_name,customerAddress:row.customer_address,customerPhone:row.customer_phone,date:dateOf(row.created_at),dueDate:/^\d{4}-\d{2}-\d{2}$/.test(row.due_date??'')?row.due_date:'',
          status:status(row.status),deliveryMode:deliveryModeLabel(row.delivery_mode,t),canceled:canceled(row),subtotal:money(parseMoney(row.subtotal)),discount:parseMoney(row.discount)?'-'+money(parseMoney(row.discount)):money(parseMoney(row.discount)),
          credits:creditInvoiceItems(invoiceCredits,ctx.lang,value=>usd.format(Number(value))),creditTotal:invoiceCredits.length?usd.format(-Number(row.product_credit)):null,
          total:money(parseMoney(row.total)),balance:invoiceNotes(row,b),
          items:row.items.map(x=>({name:x.product_name,measuredWeights:x.measured_weights,qty:String(x.quantity),price:money(parseMoney(x.unit_price)),amount:money(orderLineCents(x.quantity,x.unit_price))}))};
        actions.append(button(t('Imprimir factura','Print invoice'),()=>{
          try{printInvoice(invoice);}catch(e){ctx.notify(e.message,{error:true});}
        }));
      }else actions.append(msg(t('No se pudieron verificar los renglones de la factura.','The invoice line items could not be verified.'),true));
      const history=Array.isArray(row.payments)?row.payments:[];
      const payment=paymentForm(row,b);
      detail.replaceChildren(...(saved?[msg(saved)]:[]),panel((number?t('Factura n.º ','Invoice no. ')+number:'—')+' · '+row.customer_name,
        text(t('Pedido n.º ','Order no. ')+id),
        text(paymentSummary(row,b),'pill'),text(status(row.status)+' · '+dateOf(row.created_at)),...invoiceNotes(row,b).map(note=>text(note)),actions),
        ...(payment?[payment]:[]),
        panel(t('Historial de pagos','Payment history'),...(history.length?history.map(p=>historyLine(row,p)):
          [text(t('No hay pagos registrados.','No payments recorded.'))])));
    }catch{if(version===detailVersion)detail.replaceChildren(...(saved?[msg(saved)]:[]),msg(openError,true));}
  }
  async function load(more=false){
    if(listing||locked())return;listing=true;
    try{
      const rows=await db.rpc('lc_secretary_invoices',{p_order_id:null,p_before_id:more?last:null,p_limit:pageSize});
      if(!Array.isArray(rows)||rows.length>pageSize)throw new Error(userError);
      let cursor=more?last:null;
      const latestCards=[];
      const cards=rows.map(row=>{
        const id=idOf(row?.id);
        if(!id||(cursor&&BigInt(id)>=BigInt(cursor))||typeof row.customer_name!=='string'||!row.customer_name.trim())throw new Error(userError);
        cursor=id;
        const summary=text(paymentSummary(row,invoiceBalance(row)),'pill');
        latestCards.push([id,summary]);
        const number=invoiceNumber(row.invoice_number);
        return el('article',{class:'card'},el('h3',{},(number?t('Factura n.º ','Invoice no. ')+number:'—')+' · '+row.customer_name),
          text(t('Pedido n.º ','Order no. ')+id),
          summary,text(status(row.status)+' · '+dateOf(row.created_at)),button(t('Ver factura','View invoice'),()=>void open(id)));
      });
      last=cursor;
      if(!more){ledger.replaceChildren();cardSummary.clear();}
      for(const [id,summary] of latestCards)cardSummary.set(id,summary);
      ledger.querySelector('[data-more]')?.remove();
      ledger.append(...cards);
      if(rows.length===pageSize&&last)ledger.append(button(t('Ver más','Show more'),()=>void load(true),{'data-more':'1'}));
      if(!more&&!cards.length)ledger.append(text(t('No hay facturas disponibles.','No invoices available.')));
    }catch{ledger.append(msg(userError,true));}
    finally{listing=false;}
  }
  const search=el('input',{type:'text',inputmode:'numeric',maxlength:'20',required:true,placeholder:'#123'});
  const lookupStatus=el('div',{'aria-live':'polite'});
  const lookup=el('form',{class:'ops-form'},
    field(t('Número de factura','Invoice number'),search),
    el('div',{class:'ops-actions'},el('button',{type:'submit',class:'ops-primary'},t('Buscar factura','Find invoice'))));
  lookup.addEventListener('submit',event=>{
    event.preventDefault();
    if(locked()){lookupStatus.replaceChildren(msg(t('Primero confirma el pago en curso.','First confirm the payment in progress.'),true));return;}
    const number=invoiceNumber(search.value.trim().replace(/^#/,''));
    if(!number){lookupStatus.replaceChildren(msg(t('Escribe un número de factura válido.','Enter a valid invoice number.'),true));return;}
    lookupStatus.replaceChildren();void open(number,undefined,true);
  });
  host.append(panel(t('Facturas disponibles','Available invoices'),lookup,lookupStatus,
    button(t('Actualizar lista','Refresh list'),()=>void load()),ledger),detail);
  await load();
}

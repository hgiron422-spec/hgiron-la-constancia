// Admin-only finance views; authorization is independently enforced by the database.
const equal=(a,b)=>String(a)===String(b);
const isZero=x=>x===0||x==='0';
const amount=(v,cash)=>v==null||!Number.isFinite(Number(v))?'—':cash(Number(v)||0);
const usdInput=x=>/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(x)&&Number(x)>0&&Number(x)<10000000000;

export async function mountFinance(section,ctx,host,u,today){
  if(ctx.role!=='admin')return;
  const {db,el}=ctx;
  const {t,node,pick,field,panel,table,cash}=u;
  const category={
    payroll:t('Nómina','Payroll'), rent:t('Alquiler','Rent'), utilities:t('Servicios','Utilities'),
    transport:t('Transporte','Transport'), supplies:t('Suministros de operación','Operating supplies'),
    marketing:t('Publicidad','Marketing'), maintenance:t('Mantenimiento','Maintenance'), other:t('Otros gastos','Other expenses')
  };
  const errors={load:t('No se pudo cargar este informe. Comprueba la conexión y que esta función esté instalada en Supabase.','Could not load this report. Check your connection and that the feature is configured in Supabase.'),
    write:t('No se pudo guardar el registro. Revisa los datos y la conexión.','The entry could not be saved. Check the information and connection.')};
  const feedback=(text,isError=false)=>el('p',{class:'notice'+(isError?' error':''),role:'status'},text);
  const localDay=today();
  const options=ctx.sectionOptions??{};
  const from=node('date',{required:true,value:typeof options.from==='string'?options.from:localDay.slice(0,7)+'-01'});
  const to=node('date',{required:true,value:typeof options.to==='string'?options.to:localDay});
  const results=el('div',{'aria-live':'polite'});
  const selectDate=(out)=>{
    if(!from.value||!to.value||from.value>to.value){
      out.replaceChildren(feedback(t('La fecha inicial debe ser anterior o igual a la fecha final.','The start date must be on or before the end date.'),true));return null;
    }
    return {p_from:from.value,p_to:to.value};
  };
  let loading=false, writing=false, uncertainWrite=false;
  const period=el('form',{class:'ops-form'},field(t('Desde','From'),from),field(t('Hasta','To'),to),
    el('div',{class:'ops-actions'},el('button',{type:'submit',class:'ops-primary'},t('Consultar','View'))));
  const editorSlot=el('div',{});
  function makeEditor(fields,label,build,saved,after){
    let request=null;
    const status=el('div',{'aria-live':'polite'});
    const submit=el('button',{type:'submit',class:'ops-primary'},label);
    const form=el('form',{class:'ops-form'},fields,el('div',{class:'ops-actions'},submit));
    let frozen=[];
    const unlock=()=>{for(const n of frozen)n.disabled=false;frozen=[];};
    const lock=()=>{for(const n of Object.values(fields).flatMap(f=>[...f.querySelectorAll('input,select,textarea')]))if(!n.disabled){n.disabled=true;frozen.push(n);}};
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(writing||loading||!form.reportValidity()||(uncertainWrite&&!request))return;
      let data;
      try{data=uncertainWrite?request.data:build();}
      catch(error){status.replaceChildren(feedback(error.message,true));return;}
      const online=globalThis.navigator?.onLine!==false;
      if(!online){status.replaceChildren(feedback(t('Conéctate para guardar.','Connect to save this entry.'),true));return;}
      const [name,args]=data;
      if(!uncertainWrite)args.p_request_id=globalThis.crypto.randomUUID();
      request={data};
      writing=true;submit.disabled=true;status.replaceChildren(feedback(t('Guardando…','Saving…')));
      if(!frozen.length)lock();
      try{await db.rpc(name,args);}
      catch(error){
        if(!error.status||error.status>=500){
          uncertainWrite=true;writing=false;
          submit.disabled=false;submit.textContent=t('Reintentar el mismo guardado','Retry the same save');
          status.replaceChildren(feedback(t('No se confirmó el guardado. Reintenta esta misma operación para evitar duplicados. Si sales de la pantalla, revisa el historial antes de registrarla de nuevo.','Saving was not confirmed. Retry this same operation to avoid duplicates. If you leave this screen, check the history before entering it again.'),true));return;
        }
        writing=false;uncertainWrite=false;unlock();request=null;submit.disabled=false;submit.textContent=label;
        status.replaceChildren(feedback(error.code==='23505'&&name==='lc_record_purchase'?
          t('El lote ya existe para este producto. Revisa el historial y no registres otra entrada para ese mismo lote.','That lot already exists for this product. Check the history and do not add the same lot again.'):errors.write,true));return;
      }
      writing=false;uncertainWrite=false;unlock();request=null;submit.disabled=false;submit.textContent=label;
      form.reset();after?.(args);status.replaceChildren(feedback(saved));
      await load();
    });
    return el('div',{},form,status);
  }
  function moneyField(){
    return node('number',{required:true,min:'.01',max:'9999999999.99',step:'.01',inputmode:'decimal'});
  }
  function readMoney(n){
    if(!usdInput(n.value))throw new Error(t('Ingresa un monto mayor que cero, con hasta dos decimales.','Enter an amount greater than zero, with at most two decimal places.'));
    return Number(n.value);
  }
  function moveRange(day){
    if(day<from.value||day>to.value){from.value=day;to.value=day;}
  }
  const payroll=section==='empleados', purchases=section==='compras';
  let editId=null, useEdit=()=>{};
  function expenseEditor(){
    const date=node('date',{required:true,value:localDay,max:localDay});
    const type=pick(Object.entries(category),{required:true,placeholder:t('Selecciona categoría','Choose a category')});
    const employee=node('text',{required:true,maxlength:'120',autocomplete:'off'});
    const description=node('text',{required:true,maxlength:'300'});
    const price=moneyField();
    const editing=el('p',{class:'muted',role:'status'});
    const cancel=el('button',{type:'button',hidden:true},t('Cancelar edición','Cancel editing'));
    useEdit=row=>{
      if(writing||uncertainWrite||loading)return;
      editId=row?.id??null;date.value=row?.day??localDay;description.value=row?.description??'';price.value=row?.amount??'';
      if(payroll)employee.value=row?.employee??'';else type.value=row?.category??'';
      cancel.hidden=!row;
      editing.textContent=row?t('Editando registro existente','Editing existing entry'):'';
      date.focus();
    };
    cancel.addEventListener('click',()=>useEdit(null));
    const fields=[field(t('Fecha','Date'),date),payroll?field(t('Empleado','Employee'),employee):field(t('Categoría','Category'),type),
      field(t('Concepto','Description'),description),field(t('Monto USD','Amount USD'),price)];
    const form=makeEditor(fields,payroll?t('Guardar pago','Save payment'):t('Guardar gasto','Save expense'),()=>{
      if(!description.value.trim()||(payroll&&!employee.value.trim()))throw new Error(t('Completa el empleado o concepto solicitado.','Enter the requested employee or description.'));
      return [payroll?'lc_pay_employee':'lc_save_expense',{
        p_day:date.value,p_description:description.value.trim(),p_amount:readMoney(price),p_id:editId,
        ...(payroll?{p_employee:employee.value.trim()}:{p_category:type.value})
      }];
    },payroll?t('Pago guardado como gasto de nómina.','Payment recorded as a payroll expense.'):t('Gasto guardado.','Expense saved.'),args=>{
      editId=null;cancel.hidden=true;editing.textContent='';moveRange(args.p_day);
    });
    return panel(payroll?t('Registrar un pago ya realizado','Record a payment already made'):t('Registrar o editar gasto','Record or edit expense'),
      el('p',{},payroll?
        t('Solo registra el pago. No envía dinero ni calcula retenciones. Cuenta en Resultados como nómina: no lo registres otra vez.','This records the payment only. It does not send money or calculate withholding. It counts as payroll in Results; do not enter it again.'):
        t('No vuelvas a registrar los pagos ingresados en Empleados ni las compras de productos para vender.','Do not re-enter payments recorded in Employees or purchases of products for resale.')),
      form,editing,cancel);
  }
  let productRows=[];
  const productName=id=>productRows.find(p=>equal(p.id,id))?.name??'#'+id;
  function purchaseEditor(){
    const date=node('date',{required:true,value:localDay,max:localDay}), supplier=node('text',{required:true,maxlength:'120'}), note=node('text',{maxlength:'300'});
    const product=pick(productRows.map(p=>[p.id,p.name]),{required:true,placeholder:t('Selecciona producto','Select a product')});
    const quantity=node('number',{required:true,min:'1',max:'1000000',step:'1',inputmode:'numeric'});
    const code=node('text',{required:true,maxlength:'80'}), made=node('date',{required:true,max:localDay});
    const limit=node('date',{required:true,min:localDay}), price=moneyField();
    const destination=node('text',{readonly:true,placeholder:t('Según el producto','Based on the product')});
    const locationName=k=>k==='production'?t('Producción','Production'):t('Despacho','Dispatch');
    const selected=()=>productRows.find(p=>equal(p.id,product.value));
    const location=()=>selected()?.origin==='own'?'production':'dispatch';
    product.addEventListener('change',()=>destination.value=selected()?locationName(location()):'');
    const form=makeEditor([field(t('Fecha de compra','Purchase date'),date),field(t('Proveedor','Supplier'),supplier),
      field(t('Producto','Product'),product),field(t('Cantidad que entra','Incoming quantity'),quantity),
      field(t('Total pagado USD','Total paid USD'),price),field(t('Código de lote','Lot code'),code),
      field(t('Fecha de elaboración','Production date'),made),field(t('Vencimiento','Expiration'),limit),
      field(t('Destino','Destination'),destination),field(t('Nota (opcional)','Note (optional)'),note)],
      t('Guardar compra','Save purchase'),()=>{
        const q=Number(quantity.value);
        if(!selected()||!supplier.value.trim()||!code.value.trim()||!Number.isSafeInteger(q)||q<1||q>1000000||
          made.value>localDay||limit.value<localDay||made.value>=limit.value)
          throw new Error(t('Revisa el proveedor, producto, cantidad entera y fechas reales del lote.','Check the supplier, product, whole quantity, and actual batch dates.'));
        return ['lc_record_purchase',{p_day:date.value,p_product_id:selected().id,p_supplier:supplier.value.trim(),
          p_description:note.value.trim(),p_amount:readMoney(price),p_lot_code:code.value.trim(),
          p_produced_on:made.value,p_expires_on:limit.value,p_quantity:q,p_location:location()}];
      },t('Compra guardada. Las unidades se añadieron al inventario.','Purchase saved. Units were added to inventory.'),args=>moveRange(args.p_day));
    return panel(t('Compra y entrada de lote','Purchase and batch intake'),
      el('p',{},t('Registra el lote una sola vez. Esta compra añade las existencias y no cambia el costo unitario del catálogo ni se resta de nuevo como gasto operativo.','Record the batch once. This purchase adds stock; it does not change catalog unit cost or count again as an operating expense.')),
      productRows.length?form:el('p',{class:'muted'},t('Primero registra un producto en Inventario.','First add a product in Inventory.')));
  }
  function statement(body){
    if(!body||!Object.hasOwn(body,'sales_usd')||!body.by_category)throw new Error('invalid response');
    const grossKnown=isZero(body.unknown_cost_units)&&isZero(body.unknown_exchange_cost_units);
    const financial=(value,negative=false)=>amount(value==null?null:(negative&&Number(value)?-Number(value):value),cash);
    const lines=[
      [t('Ventas después de descuentos y créditos en factura','Sales after discounts and invoice credits'),financial(body.sales_usd)],
      ...(Number(body.spoilage_product_credit_usd)>0?[[t('Créditos por producto arruinado (ya restados en ventas)','Spoilage credits (already deducted from sales)'),financial(body.spoilage_product_credit_usd)]]:[]),
      [t('Créditos por devoluciones','Return credits'),financial(body.credits_usd,true)],
      [t('Costo conocido de lo vendido','Known cost of goods sold'),financial(body.known_cost_usd,true)],
      [t('Costo estimado de reemplazos','Estimated replacement cost'),financial(body.exchange_loss_usd,true)],
      [t('Ganancia bruta','Gross profit'),grossKnown?financial(body.gross_profit_usd):'—'],
      [t('Gastos operativos registrados','Recorded operating expenses'),financial(body.total_expenses_usd,true)],
      [t('Resultado operativo estimado','Estimated operating result'),grossKnown?financial(body.operating_profit_usd):'—'],
    ];
    const details=el('dl',{class:'finance-statement'},lines.map(([label,value],idx)=>el('div',{
      class:idx===lines.length-1?'finance-total':''},el('dt',{},label),el('dd',{},value))));
    const categories=Object.entries(category).filter(([k])=>Number(body.by_category[k])>0)
      .map(([k,name])=>[name,financial(body.by_category[k])]);
    return [
      panel(t('Estado de resultados','Income statement'),
        details,
        ...(!grossKnown?[feedback(t('Faltan costos históricos de venta o reemplazo. Los costos mostrados son parciales.','Historical sale or replacement costs are missing. Shown costs are partial.'))]:[]),
        el('p',{class:'muted'},t('Cuenta pedidos entregados y gastos registrados en el período. Los créditos y reemplazos se reconocen al registrar la devolución. El resultado no calcula impuestos.','Includes delivered orders and expenses recorded in the period. Credits and replacements are recognized when the return is recorded. The result does not calculate taxes.'))),
      panel(t('Gastos por categoría','Expenses by category'),table([t('Categoría','Category'),t('Monto','Amount')],categories))];
  }
  function ledger(body,dates){
    if(!Array.isArray(body?.expenses)||!Array.isArray(body?.purchases))throw new Error('invalid response');
    if(purchases){
      const rows=body.purchases;
      return panel(t('Historial de compras','Purchase history'),table(
        [t('Fecha','Date'),t('Proveedor','Supplier'),t('Producto','Product'),t('Lote','Batch'),t('Unidades','Units'),t('Total pagado','Total paid'),t('Nota','Note')],
        rows.map(e=>[e.day,e.supplier,e.product_name??productName(e.product_id),e.lot_code??('#'+e.lot_id),e.quantity,amount(e.amount,cash),e.description||'—'])));
    }
    const rows=body.expenses.filter(e=>!payroll||e.source==='employeePayment');
    const editAction=e=>{
      const isPayroll=e.source==='employeePayment';
      const action=el('button',{type:'button'},isPayroll&&!payroll?t('Ir a Empleados','Go to Employees'):t('Editar','Edit'));
      action.addEventListener('click',()=>{
        if(writing||loading||uncertainWrite)return;
        if(isPayroll&&!payroll)ctx.go?.('empleados',{from:dates.p_from,to:dates.p_to,expenseId:e.id});
        else useEdit(e);
      });
      return action;
    };
    return panel(payroll?t('Historial de pagos','Payment history'):t('Gastos del período','Expenses in period'),table(
      [t('Fecha','Date'),payroll?t('Empleado','Employee'):t('Categoría','Category'),t('Concepto','Description'),t('Monto','Amount'),t('Acción','Action')],
      rows.map(e=>[e.day,payroll?e.employee:category[e.category]??e.category,e.description,amount(e.amount,cash),editAction(e)])));
  }
  let openExpense=payroll?options.expenseId:null;
  async function load(){
    if(loading||writing||uncertainWrite)return;
    const dates=selectDate(results);
    if(!dates)return;
    loading=true;
    results.replaceChildren(feedback(t('Consultando…','Loading…')));
    try{
      const [report,records]=await Promise.all([
        payroll||purchases?null:db.rpc('lc_income_statement',dates),
        db.rpc('lc_finance_ledger',dates)
      ]);
      results.replaceChildren(el('p',{class:'muted'},dates.p_from+' — '+dates.p_to),
        ...(report?[...statement(report)]:[]),ledger(records,dates));
      if(openExpense!=null){
        const match=records.expenses.find(r=>equal(r.id,openExpense)&&r.source==='employeePayment');
        openExpense=null;
        loading=false;
        if(match)useEdit(match);
      }
    }catch{results.replaceChildren(feedback(errors.load,true));}
    finally{loading=false;}
  }
  period.addEventListener('submit',event=>{event.preventDefault();void load();});
  if(purchases)productRows=(await db.list('lc_products',{select:'id,name,origin',order:'name.asc',limit:'500'}))
    .filter(p=>['own','third_party'].includes(p.origin));
  editorSlot.append(purchases?purchaseEditor():expenseEditor());
  host.append(panel(t('Período','Date range'),period),editorSlot,results);
  return load();
}

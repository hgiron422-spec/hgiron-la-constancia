import {makeWeightEditor,showRecordedWeight} from './measured-weight.js';
import {quantityMilli} from './quantities.js';
const safeId=value=>(typeof value!=='number'||Number.isSafeInteger(value))&&/^[1-9]\d{0,18}$/.test(String(value))?String(value):null;
export async function canEditOrders(db){
  try{return await db.rpc('lc_can_edit_orders',{})===true;}
  catch{return false;}
}
export function makeOrderEditor(ctx,u,products){
  const {db,el}=ctx,{t,field,pick,node,panel,cash}=u;
  const host=el('div',{}),active=products.filter(p=>p.active!==false&&safeId(p.id));
  const activeIds=new Set(active.map(p=>safeId(p.id)));
  let generation=0,busy=false,unconfirmed=false;
  const message=(text,error=false)=>el('p',{role:'status',class:'notice'+(error?' error':'')},text);
  const available=()=>globalThis.navigator?.onLine!==false;
  async function open(orderId){
    if(busy||unconfirmed||!safeId(orderId))return;
    const version=++generation;
    host.replaceChildren(message(t('Cargando pedido…','Loading order…')));
    try{
      if(!available())throw new Error('offline');
      const data=await db.rpc('lc_get_order_edit',{p_order_id:safeId(orderId)});
      if(version!==generation)return;
      if(safeId(data?.id)!==safeId(orderId)||!Number.isSafeInteger(data.revision)||data.revision<0||
         !Array.isArray(data.items)||!data.items.length||data.items.length>100)throw new Error('invalid');
      render(data);
    }catch{
      if(version===generation)host.replaceChildren(message(t('No se puede editar este pedido ahora. Actualiza Pedidos y comprueba que siga pendiente y sin movimientos.','This order cannot be edited now. Refresh Orders and confirm it is still pending and has no related activity.'),true));
    }
  }
  function render(data){
    const orderId=safeId(data.id),notes=node('text',{maxlength:'400',value:data.notes??''}),activity=el('div',{'aria-live':'polite'});
    const list=el('div',{class:'ops-items'}),lines=[];
    const weightPreview=el('p',{class:'ops-estimate ops-weight-total','aria-live':'polite'});
    const updateWeight=()=>showRecordedWeight(weightPreview,lines,ctx.lang);
    const initial=new Map(data.items.map(item=>[safeId(item.product_id),item]));
    const add=el('button',{type:'button'},t('Añadir producto','Add product'));
    const close=el('button',{type:'button'},t('Cerrar edición','Close editor'));
    const save=el('button',{type:'submit',class:'ops-primary'},t('Guardar corrección','Save correction'));
    const controls=()=>[notes,add,close,...lines.flatMap(row=>[row.product,row.quantity,row.remove,...row.weight.controls])];
    let attempted=null;
    function addLine(item){
      const currentId=item?safeId(item.product_id):null;
      if(item&&(!currentId||quantityMilli(item.quantity)===null||typeof item.product_name!=='string'))throw new Error('invalid');
      const allowed=active.map(p=>[p.id,p.name]);
      if(currentId&&!activeIds.has(currentId))
        allowed.push([currentId,item.product_name+' · '+t('Renglón original; no se puede aumentar','Original line; cannot increase')]);
      const product=pick(allowed,{required:true,placeholder:t('Elegir producto','Choose product')});
      product.value=currentId??'';
      const quantity=node('text',{required:true,inputmode:'decimal',maxlength:'10',value:item?String(item.quantity):'1'});
      const remove=el('button',{type:'button'},t('Quitar','Remove'));
      const hint=el('p',{class:'muted'});
      const updateHint=()=>{
        const stored=initial.get(product.value);
        hint.textContent=stored?.unit_price!=null?t('Precio original: ','Original unit price: ')+cash(stored.unit_price):
          product.value?t('El servidor aplicará el precio vigente.','The server will apply the current price.'):'';
      };
      const weight=makeWeightEditor(ctx,u,id=>products.find(p=>safeId(p.id)===id)?.name??initial.get(id)?.product_name,
        id=>initial.get(id)?.measured_weights??null,updateWeight);
      product.addEventListener('change',()=>{updateHint();weight.setProduct(product.value);updateWeight();});updateHint();weight.setProduct(product.value);
      const row=el('div',{class:'ops-item'},field(t('Producto','Product'),product),field(t('Cantidad','Quantity'),quantity),remove,hint,weight.region);
      const line={product,quantity,remove,weight};lines.push(line);list.append(row);updateWeight();
      remove.addEventListener('click',()=>{if(busy||unconfirmed||lines.length===1)return;lines.splice(lines.indexOf(line),1);row.remove();updateWeight();});
    }
    for(const item of data.items)addLine(item);
    add.addEventListener('click',()=>{if(!busy&&!unconfirmed&&lines.length<100)addLine(null);});
    close.addEventListener('click',()=>{if(!busy&&!unconfirmed){++generation;host.replaceChildren();}});
    const form=el('form',{class:'ops-form'},list,weightPreview,field(t('Nota','Note'),notes),
      el('div',{class:'ops-actions'},add,save,close));
    function lock(value){controls().forEach(control=>control.disabled=value);}
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(busy||save.disabled||!form.reportValidity())return;
      if(!available()){activity.replaceChildren(message(t('Conéctate para guardar la corrección.','Connect to save the correction.'),true));return;}
      if(!attempted){
        const items=[],seen=new Set();
        for(const line of lines){
          const id=safeId(line.product.value),qty=quantityMilli(line.quantity.value);
          if(!id||qty===null||seen.has(id)){
            activity.replaceChildren(message(t('Elige productos distintos e ingresa cantidades positivas con hasta tres decimales.','Choose distinct products and enter positive quantities with up to three decimal places.'),true));return;
          }
          if(!activeIds.has(id)){
            const original=initial.get(id), originalQty=quantityMilli(original?.quantity);
            if(originalQty===null||qty>originalQty){
              activity.replaceChildren(message(t('No puedes añadir un producto archivado ni aumentar su cantidad original.','You cannot add an archived product or increase its original quantity.'),true));return;
            }
          }
          line.weight.setProduct(id);
          let measured;
          try{measured=line.weight.read();}
          catch(error){activity.replaceChildren(message(error.message,true));return;}
          const explicit=measured??(initial.get(id)?.measured_weights!=null?null:undefined);
          seen.add(id);items.push({product_id:id,quantity:qty/1000,...(explicit===undefined?{}:{measured_weights:explicit})});
        }
        attempted={p_order_id:orderId,p_expected_revision:data.revision,p_items:items,p_notes:notes.value.trim(),p_request_id:globalThis.crypto.randomUUID()};
      }
      busy=true;save.disabled=true;lock(true);
      activity.replaceChildren(message(t('Guardando…','Saving…')));
      try{
        const result=await db.rpc('lc_edit_order',attempted);
        if(safeId(result?.id)!==orderId||!Number.isSafeInteger(result.revision))throw new Error('unconfirmed');
      }catch(error){
        busy=false;
        if(!['40001','22023','42501'].includes(error.code)&&(!error.status||error.status>=500||Number(error.status)===408||Number(error.status)===429)){
          unconfirmed=true;save.disabled=false;save.textContent=t('Reintentar la misma corrección','Retry the same correction');
          activity.replaceChildren(message(t('No se confirmó la corrección. Reintenta con los mismos datos para evitar duplicados o actualiza y revisa el pedido.','The correction was not confirmed. Retry with the same data to avoid duplicates, or refresh and check the order.'),true));
        }else{
          unconfirmed=false;attempted=null;lock(false);
          save.disabled=true;add.disabled=true;
          activity.replaceChildren(message(t('No se guardó la corrección. Cierra la edición y vuelve a abrir el pedido para comprobar su estado.','The correction was not saved. Close the editor and reopen the order to check its status.'),true));
        }
        return;
      }
      busy=false;unconfirmed=false;attempted=null;++generation;
      host.replaceChildren(message(t('Pedido actualizado.','Order updated.')));
      ctx.notify(t('Pedido actualizado.','Order updated.'));
      await ctx.refresh();
    });
    host.replaceChildren(panel(t('Editar pedido #','Edit order #')+orderId,
      el('p',{class:'muted'},t('Solo cambia productos, cantidades, pesos informativos y nota. No cambia cliente, precios de renglones existentes ni cobros.','Only products, quantities, informational weights, and the note can change. Customer, existing line prices, and payments do not change.')),
      el('p',{class:'muted'},t('Si ya imprimiste o compartiste la factura, genera una nueva después de guardar. El PDF anterior no se actualiza.','If you already printed or shared the invoice, generate a new copy after saving. The old PDF does not update.')),
      form,activity));
    lines[0]?.quantity.focus?.();
  }
  return {host,open};
}

import {customerNumberSelection,customerNumber,customerNumberLabel,filterCustomers} from './customer-number.js';
const idOf=value=>(typeof value!=='number'||Number.isSafeInteger(value))&&/^[1-9]\d{0,18}$/.test(String(value))?String(value):null;
async function scan(db,table,cols,key='id'){
  let last=null, result=[];
  for(let n=0;n<20;n++){
    const page=await db.list(table,{select:cols,order:key+'.asc',limit:'500',...(last?{[key]:'gt.'+last}:{})});
    if(!Array.isArray(page))throw new Error('Route records unavailable');
    for(const row of page){
      const id=idOf(row[key+'_text']??row[key]);if(!id||(last&&BigInt(id)<=BigInt(last)))throw new Error('Unexpected route records');
      last=id;result.push(Number.isSafeInteger(row[key])||typeof row[key]==='string'?row:{...row,[key]:id});
    }
    if(page.length<500)return result;
  }
  throw new Error('Route list exceeds safety limit');
}
export async function readNamedRoutes(db){
  const [routes,memberships]=await Promise.all([
    scan(db,'lc_sales_routes','id,name,vendor_id'),
    scan(db,'lc_sales_route_members','route_id,customer_id,customer_id_text:customer_id::text,visit_position','customer_id')
  ]);
  const byRoute=new Map(routes.map(r=>[String(r.id),r]));
  const byCustomer=new Map(memberships.map(m=>[String(m.customer_id),byRoute.get(String(m.route_id))]).filter(([,r])=>r));
  const membersByRoute=new Map(), stopByCustomer=new Map();
  for(const member of memberships){
    const id=String(member.route_id);
    if(!byRoute.has(id))continue;
    if(!membersByRoute.has(id))membersByRoute.set(id,[]);
    membersByRoute.get(id).push(member);
  }
  const validStop=member=>Number.isInteger(member.visit_position)&&member.visit_position>0;
  for(const members of membersByRoute.values()){
    members.sort((a,b)=>(validStop(a)?a.visit_position:Infinity)-(validStop(b)?b.visit_position:Infinity)
      || (BigInt(a.customer_id)<BigInt(b.customer_id)?-1:1));
    let stop=0;
    for(const member of members)if(validStop(member))stopByCustomer.set(String(member.customer_id),++stop);
  }
  return {routes,byCustomer,membersByRoute,stopByCustomer};
}
export async function mountSalesRoutes(ctx,host){
  if(!['admin','vendedor'].includes(ctx.role))return;
  const {el,db,t2:t}=ctx,admin=ctx.role==='admin';
  const text=(value,cls='muted')=>el('p',{class:cls},value);
  const panel=(title,...children)=>el('section',{class:'panel'},el('h2',{},title),children);
  const option=(value,label)=>el('option',{value:String(value)},label);
  const button=(title,callback,attrs={})=>{
    const n=el('button',{type:'button',...attrs},title);n.addEventListener('click',callback);return n;
  };
  const field=(label,n)=>el('label',{},el('span',{},label),n);
  const message=el('p',{class:'notice',role:'status',hidden:true}),body=el('div',{});
  host.append(message,body);
  function status(value,error=false){message.className='notice'+(error?' error':'');message.hidden=!value;message.textContent=value;}
  let data, customers, staff, selectedId, sequenceDraft=null, saving=false;
  const displayName=c=>c.Nombre_cliente||'#'+c.id;
  const vendorName=id=>id==null?t('Sin vendedor asignado','No salesperson assigned'):
    staff.find(person=>String(person.id)===String(id))?.label??t('Vendedor #','Salesperson #')+id;
  async function read(){
    [data,customers,staff]=await Promise.all([
      readNamedRoutes(db),scan(db,'Clientes','id,Nombre_cliente,Direccion_cliente,Vendedor_id,'+customerNumberSelection),
      admin?db.rpc('lc_list_staff',{p_role:'vendedor'}):Promise.resolve([])
    ]);
    staff=(staff??[]).filter(r=>r.role==='vendedor');
    customers.sort((a,b)=>displayName(a).localeCompare(displayName(b),ctx.lang));
  }
  async function write(control,task,success,finish=()=>{}){
    if(saving)return;
    if(globalThis.navigator?.onLine===false){status(t('Conéctate para guardar cambios en las rutas.','Connect to save route changes.'),true);return;}
    saving=true;control.disabled=true;
    try{
      try{await task();finish();}
      catch(error){if(error?.code==='40001'){status(t('La ruta cambió mientras la ordenabas. Actualiza la pantalla y vuelve a intentarlo.','The route changed while you were ordering it. Refresh the screen and try again.'),true);return;}status(t('No se confirmó el cambio. Revisa la ruta antes de repetir la operación.','The change could not be confirmed. Check the route before repeating the operation.'),true);return;}
      status(success);
      try{await read();render();}
      catch{status(success+' '+t('Actualiza la pantalla para ver los cambios.','Refresh the screen to see the changes.'));}
    }finally{saving=false;control.disabled=false;}
  }
  function editor(route){
    const name=el('input',{required:true,maxlength:'120',value:route?.name??''}),
      seller=el('select',{},option('',t('Sin vendedor asignado','No salesperson assigned')),...staff.map(p=>option(p.id,p.label)));
    if(route?.vendor_id!=null&&!staff.some(p=>String(p.id)===String(route.vendor_id)))seller.append(option(route.vendor_id,vendorName(route.vendor_id)));
    seller.value=String(route?.vendor_id??'');
    const submit=el('button',{type:'submit',class:'primary'},route?t('Asignar ruta','Assign route'):t('Crear ruta','Create route'));
    const form=el('form',{class:'stack'},field(t('Nombre de la ruta','Route name'),name),field(t('Vendedor de la ruta (opcional)','Route salesperson (optional)'),seller),
      el('div',{class:'actions'},submit));
    let requestId=null, prior=null;
    form.addEventListener('submit',event=>{
      event.preventDefault();
      if(saving||sequenceDraft||!form.reportValidity()||!name.value.trim())return;
      const vendor=seller.value||null,newName=name.value.trim();
      if(route&&String(route.vendor_id??'')!==String(vendor??'')&&!globalThis.confirm(
        t('¿Cambiar el vendedor de toda la ruta? Los clientes se quedan en la ruta.','Change the salesperson for the whole route? The customers will stay on the route.')))return;
      const key=JSON.stringify([newName,vendor]);
      if(key!==prior){requestId=globalThis.crypto.randomUUID();prior=key;}
      void write(submit,async()=>{
        const result=await db.rpc('lc_save_sales_route',{p_route_id:route?.id??null,p_name:newName,p_vendor_id:vendor,p_request_id:requestId});
        const id=idOf(result);if(!id)throw new Error('Missing saved route');
        selectedId=id;
      },route?t('Ruta actualizada. Los clientes siguen en la misma ruta.','Route updated. Customers remain on the same route.'):t('Ruta creada. Ya puedes agregar clientes.','Route created. You can add customers now.'));
    });
    return form;
  }
  function render(){
    const routes=data.routes;
    const selected=routes.find(r=>String(r.id)===selectedId);
    const list=el('div',{class:'grid'},...routes.map(r=>{
      const total=customers.filter(c=>String(data.byCustomer.get(String(c.id))?.id)===String(r.id)).length;
      return el('article',{class:'card'},el('h3',{},r.name),text(total+' '+t('clientes','customers')+(admin?' · '+vendorName(r.vendor_id):'')),
        button(admin?t('Gestionar / Asignar','Manage / Assign'):t('Ver clientes','View customers'),()=>{
          if(saving)return;
          if(sequenceDraft&&!globalThis.confirm(t('¿Salir sin guardar el orden de visitas?','Leave without saving the route sequence?')))return;
          sequenceDraft=null;
          if(!admin){ctx.go?.('customers',{salesRouteId:String(r.id)});return;}
          selectedId=String(r.id);render();body.querySelector?.('[data-route-editor]')?.focus();
        },{class:admin?'primary':''}));
    }));
    if(!routes.length)list.append(text(t('Aún no hay rutas visibles.','There are no routes to show yet.')));
    const cards=[panel(admin?t('Rutas de venta','Sales routes'):t('Mis rutas asignadas','My assigned routes'),list)];
    if(admin&&!selected)cards.unshift(panel(t('Nueva ruta','New route'),
      text(t('Crea una ruta con nombre, agrega clientes y asigna toda la ruta a un vendedor. Veinte clientes es una meta, no un límite.','Create a named route, add customers, and assign the whole route to a salesperson. Twenty customers is a target, not a limit.')),editor(null)));
    if(admin&&selected){
      const sid=String(selected.id);
      const members=data.membersByRoute.get(sid)??[];
      const memberIds=members.map(m=>String(m.customer_id));
      const customerById=new Map(customers.map(c=>[String(c.id),c]));
      const inside=memberIds.map(id=>customerById.get(id)).filter(Boolean);
      const countSequenced=memberIds.filter(id=>data.stopByCustomer.has(id)).length;
      const candidates=customers.filter(c=>String(data.byCustomer.get(String(c.id))?.id)!==sid);
      const search=el('input',{type:'search',placeholder:t('Busca por número, nombre o dirección','Search by number, name or address')});
      const picker=el('div',{class:'stack'}), count=el('p',{class:'muted',role:'status'});
      const picked=new Set();
      const add=button(t('Agregar clientes seleccionados','Add selected customers'),()=>{
        if(saving||sequenceDraft||!picked.size||picked.size>100)return;
        const ids=[...picked];
        const existing=ids.filter(id=>data.byCustomer.has(id)||customers.find(c=>String(c.id)===id)?.Vendedor_id!=null).length;
        if(existing&&!globalThis.confirm(t('Algunos clientes pasarán de otra ruta o de un vendedor directo a esta ruta. ¿Continuar?','Some customers will move from another route or a direct salesperson assignment to this route. Continue?')))return;
        void write(add,()=>db.rpc('lc_set_customers_sales_route',{p_customer_ids:ids,p_route_id:selected.id}),
          t('Clientes agregados a la ruta.','Customers added to the route.'));
      },{class:'primary',disabled:true});
      function selectedCount(){
        add.disabled=!!sequenceDraft||picked.size===0||picked.size>100;
        count.textContent=picked.size+' '+t('seleccionados. Hasta 100 por guardado.','selected. Up to 100 each time.');
      }
      function showCandidates(){
        const matched=filterCustomers(candidates,search.value,c=>displayName(c)+' '+(c.Direccion_cliente??''));
        picker.replaceChildren(...matched.slice(0,50).map(c=>{
          const id=String(c.id),input=el('input',{type:'checkbox',value:id,checked:picked.has(id)});
          input.addEventListener('change',()=>{if(input.checked)picked.add(id);else picked.delete(id);selectedCount();});
          const previous=data.byCustomer.get(id);
          return el('label',{class:'route-selection'},input,
            el('span',{},displayName(c)+' · '+customerNumberLabel(c,t)+(previous?' · '+previous.name:c.Vendedor_id!=null?' · '+t('Asignación directa','Direct assignment'):''),
              c.Direccion_cliente&&el('small',{class:'muted'},c.Direccion_cliente)));
        }));
        if(!matched.length)picker.append(text(t('No hay clientes disponibles que coincidan.','No matching customers available.')));
        if(matched.length>50)picker.append(text(t('Se muestran 50 coincidencias. Busca por nombre para ver otras.','Showing 50 matches. Search by name to find others.')));
        selectedCount();
      }
      search.addEventListener('input',showCandidates);showCandidates();
      const roster=el('div',{class:'stack'});
      const editorControls=el('div',{class:'actions'});
      const helper=el('p',{class:'muted','aria-live':'polite'});
      let focusControl=null;
      const refreshRoster=()=>{
        editorControls.replaceChildren();
        helper.textContent=sequenceDraft
          ? t('Vista previa. Guarda para que el vendedor vea el nuevo orden.','Preview. Save to show the new order to the salesperson.')
          : countSequenced===0?t('Orden de visitas sin configurar.','Visit order not set.')
          : countSequenced===inside.length?t('Secuencia guardada.','Visit order saved.')
          : t('Las paradas guardadas aparecen primero. Los clientes nuevos aún no tienen posición.','Saved stops appear first. New customers do not have a position yet.');
        if(sequenceDraft){
          const save=button(t('Guardar orden de visitas','Save visit order'),()=>{
            const ids=sequenceDraft.slice();
            void write(save,()=>db.rpc('lc_save_sales_route_sequence',{
              p_route_id:sid,p_expected_order:memberIds,p_expected_positions:members.map(m=>m.visit_position??null),p_ordered_customer_ids:ids
            }),t('Orden de visitas guardado.','Visit order saved.'),()=>{sequenceDraft=null;});
          },{class:'primary'});
          editorControls.append(save,button(t('Cancelar cambios','Cancel changes'),()=>{
            if(saving)return;
            sequenceDraft=null;refreshRoster();selectedCount();
            const next=editorControls.querySelector?.('button');next?.focus?.();
          }));
        }else if(inside.length&&inside.length===memberIds.length){
          editorControls.append(button(t('Ordenar paradas','Order stops'),()=>{
            if(saving)return;
            sequenceDraft=memberIds.slice();refreshRoster();selectedCount();
            const next=editorControls.querySelector?.('button');next?.focus?.();
          },{class:'primary'}));
        }
        const move=(from,to,id,direction)=>{
          if(saving||!sequenceDraft||to<0||to>=sequenceDraft.length)return;
          const [customer]=sequenceDraft.splice(from,1);sequenceDraft.splice(to,0,customer);
          focusControl=[id,direction];refreshRoster();
        };
        const rows=(sequenceDraft??inside.map(c=>customerNumber(c))).map((id,index)=>{
          const c=customerById.get(id);
          const stop=sequenceDraft?index+1:data.stopByCustomer.get(id);
          const description=el('div',{},el('strong',{},displayName(c)),
            el('small',{class:'muted'},customerNumberLabel(c,t)+(stop!=null?' · '+t('Parada ','Stop ')+stop:' · '+t('Sin posición','Unsequenced'))),
            c.Direccion_cliente&&el('small',{class:'muted'},c.Direccion_cliente));
          if(sequenceDraft){
            const up=button(t('Subir','Move up'),()=>move(index,index-1,id,'up'),{disabled:index===0,'aria-label':t('Subir ','Move up ')+displayName(c)});
            const down=button(t('Bajar','Move down'),()=>move(index,index+1,id,'down'),{disabled:index===sequenceDraft.length-1,'aria-label':t('Bajar ','Move down ')+displayName(c)});
            if(focusControl?.[0]===id){
              const target=focusControl[1]==='up'?(index===0?down:up):(index===sequenceDraft.length-1?up:down);
              queueMicrotask(()=>target.focus?.());
            }
            return el('div',{class:'route-stop'},description,el('div',{class:'actions'},up,down));
          }
          const remove=button(t('Quitar de la ruta','Remove from route'),()=>{
            if(saving||sequenceDraft||!globalThis.confirm(t('¿Quitar a este cliente de la ruta? No quedará asignado a ningún vendedor.','Remove this customer from the route? The customer will not be assigned to a salesperson.')))return;
            void write(remove,()=>db.rpc('lc_set_customer_sales_route',{p_customer_id:c.id,p_route_id:null}),t('Cliente retirado de la ruta.','Customer removed from the route.'));
          });
          return el('div',{class:'route-stop'},description,remove);
        });
        focusControl=null;
        roster.replaceChildren(...rows);
        if(!inside.length)roster.append(text(t('Esta ruta todavía no tiene clientes.','This route has no customers yet.')));
      };
      refreshRoster();
      cards.unshift(el('div',{'data-route-editor':'1',tabindex:'-1'},
        panel(selected.name,button(t('Nueva ruta','New route'),()=>{if(!saving&&(!sequenceDraft||globalThis.confirm(t('¿Salir sin guardar el orden de visitas?','Leave without saving the route sequence?')))){sequenceDraft=null;selectedId=null;render();}}),editor(selected)),
        panel(t('Orden de visitas','Visit order'),text(inside.length+' '+t('clientes · Meta: 20','customers · Target: 20')),helper,editorControls,roster),
        panel(t('Agregar varios clientes','Add several customers'),field(t('Buscar clientes','Search customers'),search),count,add,picker)));
    }
    body.replaceChildren(...cards);
  }
  try{await read();render();}
  catch{status(t('No se pudieron cargar las rutas. Actualiza la pantalla e inténtalo de nuevo.','Routes could not be loaded. Refresh and try again.'),true);}
}

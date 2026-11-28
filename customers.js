import {customerNumberSelection,customerNumber,customerNumberLabel,filterCustomers} from './customer-number.js';
import {readNamedRoutes} from './sales-routes.js';
const DAY_ES = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
const DAY_EN = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];

export const searchable = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export function normalizeWeekday(route, customer) {
  if (Number.isInteger(+route?.weekday) && +route.weekday >= 1 && +route.weekday <= 7) return +route.weekday;
  if (route && Object.hasOwn(route,'weekday') && route.weekday===null) return null;
  const legacy = searchable(customer?.Dia_visita);
  const number = Number(legacy);
  if (Number.isInteger(number) && number >= 1 && number <= 7) return number;
  const match = DAY_ES.findIndex((day, i) => [searchable(day), searchable(DAY_EN[i])].includes(legacy));
  return match === -1 ? null : match + 1;
}

export function validPosition(latitude, longitude) {
  return latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined
    && latitude !== '' && longitude !== '' && Number.isFinite(+latitude) && Number.isFinite(+longitude)
    && Math.abs(+latitude) <= 90 && Math.abs(+longitude) <= 180;
}

export const validId = value => /^\d+$/.test(String(value)) && String(value) !== '0';
const nameOf = customer => customer.Nombre_cliente || '#' + customer.id;

function formatDay(weekday, lang) {
  return weekday ? (lang === 'es' ? DAY_ES : DAY_EN)[weekday - 1] : (lang === 'es' ? 'Sin día fijo' : 'No fixed day');
}

function option(el, value, label) { return el('option', { value: String(value) }, label); }

function locate() {
  return new Promise((resolve,reject) => {
    if (!globalThis.navigator?.geolocation) return reject(new Error('Unsupported'));
    navigator.geolocation.getCurrentPosition(({coords:{latitude,longitude}}) => {
      if (!validPosition(latitude,longitude)) return reject(new Error('Invalid location'));
      resolve([Number(latitude.toFixed(6)), Number(longitude.toFixed(6))]);
    }, reject, { timeout: 10000, maximumAge: 0 });
  });
}

function openMaps(customer, route, t) {
  const coords = validPosition(route?.latitude, route?.longitude) ? route.latitude + ',' + route.longitude : null;
  const dest = coords || customer.Direccion_cliente?.trim();
  if (!dest) return;
  if (!confirm(t('¿Abrir Google Maps? Se compartirá el destino con Google Maps.', 'Open Google Maps? The destination will be shared with Google Maps.'))) return;
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('destination', dest);
  window.open(url, '_blank', 'noopener,noreferrer');
}

function field(ctx, title, input) { return ctx.el('label', {}, title, input); }

function gpsField(ctx, initial, title) {
  const { el, t2: t } = ctx;
  const present = validPosition(initial?.latitude, initial?.longitude);
  let location = present ? [+initial.latitude, +initial.longitude] : [null,null];
  let gpsAttempt = 0;
  const status = el('p', { role:'status', class:'muted' });
  const clear = el('button', { type:'button', hidden:!present }, t('Quitar ubicación','Remove location'));
  const capture = el('button', { type:'button' }, title);
  const reset = () => {
    clear.hidden = location[0] === null;
    status.textContent = clear.hidden ? '' : t('Ubicación guardada en el formulario.','Location stored in the form.');
  };
  clear.addEventListener('click', () => { gpsAttempt++; location = [null,null]; capture.disabled = false; reset(); });
  capture.addEventListener('click', async () => {
    const request = ++gpsAttempt;
    capture.disabled = true;
    status.textContent = t('Buscando ubicación…','Finding location…');
    try {
      const value = await locate();
      if (request !== gpsAttempt) return;
      location = value;
      reset();
    } catch { if (request === gpsAttempt) status.textContent = t('No se pudo obtener la ubicación. Puedes continuar sin GPS.','Could not get your location. You can continue without GPS.'); }
    finally { if (request === gpsAttempt) capture.disabled = false; }
  });
  reset();
  return { capture, node:el('div', {}, el('div',{class:'actions'},capture,clear),status), position:()=>location.slice() };
}

function dialog(ctx, heading, fields) {
  const { el, t2: t } = ctx;
  const close = el('button', { type:'button' }, t('Cancelar','Cancel'));
  const body = el('form', { class:'stack' }, el('h2',{},heading), ...fields);
  const modal = el('dialog', { 'aria-label':heading },body);
  close.addEventListener('click',()=>modal.close());
  modal.addEventListener('close',()=>modal.remove(),{once:true});
  document.body.append(modal);
  return { modal, body, close };
}

function customerEditor(ctx, customer, route, staff, closeThen, assignNow=false, namedRoute=null) {
  const { el,t2:t,db }=ctx;
  const name=el('input',{required:true,maxlength:120,value:customer?.Nombre_cliente||'',autofocus:true});
  const phone=el('input',{required:true,type:'tel',maxlength:45,value:customer?.Telefono_cliente||''});
  const address=el('input',{required:true,maxlength:250,value:customer?.Direccion_cliente||''});
  const assigned = customer?.Vendedor_id;
  const vendor=el('select',{},option(el,'',t('Sin asignar','Unassigned')),...staff.map(person=>option(el,person.id,person.label || '#'+person.id)));
  if (assigned != null && !staff.some(person=>String(person.id)===String(assigned))) vendor.append(option(el,assigned,t('Vendedor #','Salesperson #')+assigned));
  vendor.value=assigned==null?'':String(assigned);
  const weekday=el('select',{},option(el,'',t('Sin día fijo','No fixed day')),...(ctx.lang==='es'?DAY_ES:DAY_EN).map((day,i)=>option(el,i+1,day)));
  weekday.value=vendor.value?(normalizeWeekday(route,customer)?.toString()||''):'';
  const location=gpsField(ctx,route,t('Guardar ubicación del negocio','Capture business location'));
  const alert=el('p',{role:'alert',class:'notice error',hidden:true});
  const submit=el('button',{type:'submit',class:'primary'});
  const updateAssignment=()=>{
    weekday.disabled=!vendor.value;
    if(weekday.disabled)weekday.value='';
    submit.textContent=!customer&&!vendor.value?t('Guardar sin asignar','Save unassigned'):t('Guardar','Save');
  };
  updateAssignment();
  vendor.addEventListener('change',updateAssignment);
  const routing=el('details',{class:'panel',open:assignNow||assigned!=null||!!weekday.value},
    el('summary',{},t('Vendedor, día y ubicación (opcional)','Salesperson, day and location (optional)')),
    el('p',{class:'muted'},staff.length
      ? t('Puedes asignar un vendedor sin día fijo. Elige un día solo si la visita se repite ese mismo día cada semana.','You can assign a salesperson without a fixed day. Choose a day only for a fixed weekly visit.')
      : t('Aún no hay vendedores disponibles. Puedes guardar el cliente y asignarlo cuando agregues a un vendedor en Equipo.','No salespeople are available yet. Save the customer now and assign them after adding a salesperson in Staff.')),
    el('div',{class:'fields'},field(ctx,t('Vendedor','Salesperson'),vendor),field(ctx,t('Día fijo (opcional)','Fixed day (optional)'),weekday)),
    location.node);
  const {modal,body,close}=dialog(ctx,assignNow?t('Asignar vendedor','Assign salesperson'):customer?t('Editar cliente','Edit customer'):t('Nuevo cliente','New customer'),[
    el('div',{class:'fields'},field(ctx,t('Nombre','Name'),name),field(ctx,t('Teléfono','Phone'),phone),field(ctx,t('Dirección','Address'),address)),
    customer&&el('p',{class:'muted'},customerNumberLabel(customer,t)),
    !customer&&el('p',{class:'muted'},t('Puedes guardar este cliente sin vendedor ni día de visita y asignarlo después desde Clientes.','You can save this customer without a salesperson or visit day and assign them later in Customers.')),
    namedRoute?el('p',{class:'muted'},t('Este cliente pertenece a la ruta «','This customer is part of route “')+namedRoute.name+t('». Para administrar su asignación, usa Rutas de venta.','”. Manage assignment in Sales routes.')):routing,alert
  ]);
  body.append(el('div',{class:'actions'},submit,close));
  body.addEventListener('submit',async evt=>{
    evt.preventDefault();
    if (submit.disabled) return;
    if (!name.value.trim()) { name.focus(); return; }
    const assignedVendor=namedRoute?null:vendor.value||null, assignedDay=namedRoute?null:weekday.value?Number(weekday.value):null;
    if (!assignedVendor && assignedDay!==null) {
      routing.open=true;alert.hidden=false;alert.textContent=t('Para guardar un día fijo, elige primero un vendedor.','Choose a salesperson before setting a fixed day.');return;
    }
    alert.hidden=true;submit.disabled=true;close.disabled=true;
    const [latitude,longitude]=namedRoute?[null,null]:location.position();
    if (latitude!==null&&!assignedVendor) {
      routing.open=true;alert.hidden=false;alert.textContent=t('Para guardar la ubicación, asigna un vendedor o quita la ubicación.','To save the location, assign a salesperson or remove the location.');submit.disabled=false;close.disabled=false;return;
    }
    if(!assignNow&&(!phone.value.trim()||!address.value.trim())){
      alert.hidden=false;alert.textContent=t('Completa el teléfono y la dirección.','Enter both a phone number and an address.');submit.disabled=false;close.disabled=false;return;
    }
    const payload={Nombre_cliente:name.value.trim(),Telefono_cliente:phone.value.trim()||null,Direccion_cliente:address.value.trim()||null};
    try {
      // Atomic with route assignment and safe to retry with the same request ID.
      const signature=JSON.stringify([payload,assignedVendor,assignedDay,latitude,longitude]);
      if (signature !== body.dataset.signature) { body.dataset.signature=signature; body.dataset.requestId=crypto.randomUUID(); }
      const savedId=await db.rpc('lc_save_customer',{p_customer_id:customer?.id??null,p_name:payload.Nombre_cliente,p_phone:payload.Telefono_cliente,p_address:payload.Direccion_cliente,p_vendor_id:assignedVendor,p_weekday:assignedDay,p_latitude:latitude,p_longitude:longitude,p_request_id:body.dataset.requestId});
      const label=customerNumberLabel(customer??savedId,t);
      const notice=assignedVendor||namedRoute?t('Cliente guardado.','Customer saved.'):t('Cliente guardado sin asignar.','Customer saved without assignment.');
      modal.close();closeThen();ctx.notify(label?notice+' '+label:notice);
    } catch (error) {
      alert.hidden=false;
      alert.textContent=t('No se pudo guardar el cliente. Revisa tus permisos y la conexión.','The customer could not be saved. Check permissions and your connection.');
    } finally { submit.disabled=false;close.disabled=false; }
  });
  modal.showModal();
}

function visitEditor(ctx, customer) {
  const {el,t2:t, db}=ctx;
  const result=el('select',{required:true},option(el,'',t('Selecciona el resultado','Choose the result')),option(el,'order',t('Con pedido','Order taken')),option(el,'no-order',t('Sin pedido','No order')));
  const notes=el('textarea',{maxlength:600});
  const label=field(ctx,t('Notas','Notes'),notes);
  const location=gpsField(ctx,null,t('Añadir ubicación de esta visita','Add location for this visit'));
  const submit=el('button',{class:'primary',type:'submit'},t('Registrar visita','Log visit'));
  const alert=el('p',{role:'alert',class:'notice error',hidden:true});
  const {modal,body,close}=dialog(ctx,t('Registrar visita a ','Log visit to ')+nameOf(customer),[field(ctx,t('Resultado','Result'),result),label,location.node,alert]);
  body.append(el('div',{class:'actions'},submit,close));
  result.addEventListener('change',()=>{label.firstChild.textContent=result.value==='no-order'?t('Motivo por el que no hubo pedido','Reason there was no order'):t('Notas','Notes');notes.required=result.value==='no-order';});
  body.addEventListener('submit',async evt=>{
    evt.preventDefault();if(submit.disabled)return;alert.hidden=true;submit.disabled=true;close.disabled=true;
    const memo=notes.value.trim();
    if(result.value==='no-order'&&!memo){alert.hidden=false;alert.textContent=t('Escribe el motivo de la visita sin pedido.','Enter the reason there was no order.');notes.focus();submit.disabled=false;close.disabled=false;return;}
    const [latitude,longitude]=location.position();
    const args={p_customer_id:customer.id,p_notes:result.value==='order'?memo||null:null,p_order_placed:result.value==='order',p_no_order_reason:result.value==='no-order'?memo:null,p_latitude:latitude,p_longitude:longitude};
    const signature=JSON.stringify(args);
    if(signature!==body.dataset.signature){body.dataset.signature=signature;body.dataset.requestId=crypto.randomUUID();}
    args.p_request_id=body.dataset.requestId;
    try {
      const response=ctx.submitQueued ? await ctx.submitQueued('lc_record_visit',args) : (await db.rpc('lc_record_visit',args),null);
      modal.close();
      ctx.notify(response?.queued ? t('Visita pendiente de sincronizar.','Visit pending sync.') : t('Visita registrada.','Visit recorded.'));
      if (!response?.queued) ctx.refresh();
    } catch(error) { alert.hidden=false;alert.textContent=t('No se pudo registrar la visita.','Could not log the visit.'); }
    finally {submit.disabled=false;close.disabled=false;}
  });
  modal.showModal();
}

export async function mountCustomers(section,ctx,host) {
  const {db,el,t2:t}=ctx;
  const clientsPromise=db.list('Clientes',{select:'id,Nombre_cliente,Telefono_cliente,Direccion_cliente,Dia_visita,Vendedor_id,tipo_pago,'+customerNumberSelection,order:'Nombre_cliente.asc,id.asc',limit:1000});
  const routesPromise=db.list('lc_routes',{select:'customer_id,vendor_id,weekday,latitude,longitude',limit:1000});
  const isAdmin = ctx.role==='admin';
  const staffPromise=isAdmin?db.rpc('lc_list_staff',{p_role:'vendedor'}):Promise.resolve([]);
  const visitsPromise=section==='visits'?db.list('lc_visits',{select:'customer_id,visited_at,notes,order_placed,no_order_reason',order:'visited_at.desc',limit:50}):Promise.resolve([]);
  const namedPromise=readNamedRoutes(db).catch(error=>{
    if(['42P01','PGRST205'].includes(error?.code))return {routes:[],byCustomer:new Map(),unavailable:false};
    return {routes:[],byCustomer:new Map(),unavailable:true};
  });
  const balancesPromise=['admin','vendedor'].includes(ctx.role)?db.rpc('lc_receivables',{}).catch(()=>[]):Promise.resolve([]);
  const [customers,routes,staffResult,visits,named,balances]=await Promise.all([clientsPromise,routesPromise,staffPromise,visitsPromise,namedPromise,balancesPromise]);
  const balanceBy=new Map((Array.isArray(balances)?balances:[]).map(b=>[String(b.customer_id),b]));
  const usd=new Intl.NumberFormat(ctx.lang==='en'?'en-US':'es-US',{style:'currency',currency:'USD'});
  const canSell=['admin','vendedor'].includes(ctx.role);
  const staff=(staffResult||[]).filter(person=>person.role==='vendedor');
  const routesByCustomer=new Map((routes||[]).map(route=>[String(route.customer_id),route]));
  const lookup=new Map((customers||[]).map(customer=>[String(customer.id),customer]));
  const list=el('div',{class:'grid'});
  const count=el('span',{class:'muted',role:'status'});
  const routeOrderNote=el('p',{class:'muted',hidden:true});
  const search=el('input',{type:'search',placeholder:t('N.º de cliente, nombre, dirección o teléfono','Customer number, name, address, or phone')});
  const day=el('select',{},option(el,'',t('Todos los días','All days')),option(el,'no-fixed-day',t('Sin día fijo','No fixed day')),...(ctx.lang==='es'?DAY_ES:DAY_EN).map((description,idx)=>option(el,idx+1,description)));
  const vendor=el('select',{},option(el,'',t('Todos los vendedores','All salespeople')),option(el,'unassigned',t('Sin asignar','Unassigned')),...staff.map(person=>option(el,person.id,person.label)));
  const salesRouteFilter=el('select',{},option(el,'',t('Todas las rutas','All routes')),...named.routes.map(r=>option(el,r.id,r.name)));
  const requested=ctx.sectionOptions?.salesRouteId;
  if(named.routes.some(r=>String(r.id)===String(requested)))salesRouteFilter.value=String(requested);
  const add=el('button',{type:'button',class:'primary'},t('+ Nuevo cliente','+ New customer'));
  const toolbar=el('div',{class:'toolbar'},el('div',{class:'filters'},field(ctx,t('Buscar','Search'),search),field(ctx,t('Día','Day'),day),named.routes.length>0&&field(ctx,t('Ruta de venta','Sales route'),salesRouteFilter),isAdmin&&field(ctx,t('Vendedor','Salesperson'),vendor)),isAdmin&&section==='customers'&&add);
  function render() {
    const match=searchable(search.value);
    const eligible=(customers||[]).filter(customer=>{
      const route=routesByCustomer.get(String(customer.id));
      const namedRoute=named.byCustomer.get(customerNumber(customer));
      const vendorId=namedRoute?namedRoute.vendor_id:customer.Vendedor_id;
      return (!salesRouteFilter.value||String(namedRoute?.id)===salesRouteFilter.value)
        && (!day.value||(day.value==='no-fixed-day'?normalizeWeekday(route,customer)==null:String(normalizeWeekday(route,customer))===day.value))
        && (!vendor.value||(vendor.value==='unassigned'?vendorId==null:String(vendorId)===vendor.value));
    });
    const clients=filterCustomers(eligible,match,customer=>[customer.Nombre_cliente,customer.Direccion_cliente,customer.Telefono_cliente].join(' '));
    const selectedRouteId=salesRouteFilter.value;
    const savedStop=customer=>named.stopByCustomer?.get(customerNumber(customer));
    if(selectedRouteId){
      clients.sort((a,b)=>(savedStop(a)??Infinity)-(savedStop(b)??Infinity)
        || nameOf(a).localeCompare(nameOf(b),ctx.lang));
      const members=named.membersByRoute?.get(selectedRouteId)??[];
      const sequenced=members.filter(member=>named.stopByCustomer?.has(String(member.customer_id))).length;
      routeOrderNote.textContent=!sequenced
        ? t('Esta ruta todavía no tiene un orden de visitas guardado.','This route has no saved visit order yet.')
        : sequenced<members.length?t('Las paradas guardadas aparecen primero. Los demás clientes aún no tienen posición.','Saved stops appear first. The other customers do not have a position yet.')
        : t('Clientes en el orden de visitas guardado.','Customers in the saved visit order.');
    }
    routeOrderNote.hidden=!selectedRouteId;
    count.textContent=clients.length+' '+t('clientes','customers');
    list.replaceChildren(...clients.map(customer=>{
      const route=routesByCustomer.get(String(customer.id));
      const namedRoute=named.byCustomer.get(customerNumber(customer));
      const edit=el('button',{type:'button'},t('Editar','Edit'));
      const assign=el('button',{type:'button',class:'primary'},t('Asignar vendedor','Assign salesperson'));
      assign.addEventListener('click',()=>customerEditor(ctx,customer,route,staff,ctx.refresh,true));
      const directions=el('button',{type:'button'},t('Mapa','Map'));
      const visit=el('button',{type:'button',class:'primary'},t('Registrar visita','Log visit'));
      edit.addEventListener('click',()=>customerEditor(ctx,customer,route,staff,ctx.refresh,false,namedRoute));
      directions.addEventListener('click',()=>openMaps(customer,route,t));
      visit.addEventListener('click',()=>visitEditor(ctx,customer));
      const vendorId=namedRoute?namedRoute.vendor_id:customer.Vendedor_id;
      const stop=named.stopByCustomer?.get(customerNumber(customer));
      const bal=balanceBy.get(String(customer.id));
      const credit=(customer.tipo_pago??'credito')==='credito';
      const phone=String(customer.Telefono_cliente??'').replace(/[^\d+]/g,'');
      const call=phone.length>=7&&el('a',{href:'tel:'+phone},t('Llamar','Call'));
      const order=canSell&&section==='customers'&&el('button',{type:'button',class:'soft-primary'},t('Nuevo pedido','New order'));
      if(order)order.addEventListener('click',()=>ctx.go('orders',{customerId:customerNumber(customer)}));
      if(section==='visits'){visit.className='soft-primary';}
      const routeBits=[namedRoute&&t('Ruta ','Route ')+namedRoute.name,stop!=null&&t('Parada ','Stop ')+stop].filter(Boolean).join(' · ');
      const sellerName=isAdmin&&(vendorId==null?t('Sin vendedor asignado','No salesperson assigned'):(staff.find(person=>String(person.id)===String(vendorId))?.label??t('Vendedor #','Salesperson #')+vendorId));
      const balanceView=!bal?el('span',{class:'muted'},t('Saldo: sin deuda','Balance: none')):
        Number(bal.vencido)>0?el('span',{class:'overdue'},t('Vencido ','Overdue ')+usd.format(Number(bal.vencido))+' · '+t('Saldo ','Balance ')+usd.format(Number(bal.saldo))):
        el('span',{class:'owes'},t('Saldo pendiente ','Balance due ')+usd.format(Number(bal.saldo)));
      return el('article',{class:'card customer-card'},
        el('div',{class:'card-top'},el('span',{class:'chip-gold'},formatDay(normalizeWeekday(route,customer),ctx.lang)),customerNumber(customer)&&el('span',{class:'number'},customerNumberLabel(customer,t))),
        el('h3',{},nameOf(customer)),
        routeBits&&el('p',{class:'meta'},routeBits),
        selectedRouteId&&stop==null&&el('p',{class:'meta'},t('Sin posición en la ruta','Unsequenced in this route')),
        customer.Direccion_cliente&&el('p',{class:'meta'},customer.Direccion_cliente),
        customer.Telefono_cliente&&el('p',{class:'meta'},customer.Telefono_cliente),
        sellerName&&el('p',{class:'meta'},sellerName),
        el('div',{class:'card-pay'},el('span',{},credit?t('Crédito a 30 días','30-day credit'):t('Contado','Cash')),balanceView),
        el('div',{class:'card-actions'},call,(customer.Direccion_cliente||validPosition(route?.latitude,route?.longitude))&&directions,order,isAdmin&&!named.unavailable&&section==='customers'&&edit,isAdmin&&!named.unavailable&&section==='customers'&&!namedRoute&&vendorId==null&&assign,section==='visits'&&visit));
    }));
    if (!clients.length) list.append(el('p',{class:'muted'},t('No hay clientes que coincidan.','No matching customers.')));
  }
  for (const [input,event] of [[search,'input'],[day,'change'],[vendor,'change'],[salesRouteFilter,'change']]) input.addEventListener(event,render);
  add.addEventListener('click',()=>customerEditor(ctx,null,null,staff,ctx.refresh));
  host.append(toolbar,...(isAdmin&&named.unavailable?[el('p',{class:'notice error'},t('No se pudieron comprobar las rutas. Actualiza antes de editar clientes existentes.','Routes could not be verified. Refresh before editing existing customers.'))]:[]),el('p',{},count),routeOrderNote,list);
  if(section==='visits') host.append(el('section',{class:'panel',style:'margin-top:1rem'},el('h2',{},t('Visitas recientes','Recent visits')),
    ...(visits?.length ? visits.map(visit=>el('article',{},el('strong',{},lookup.has(String(visit.customer_id))?nameOf(lookup.get(String(visit.customer_id))):'#'+visit.customer_id),el('p',{class:'muted'},new Date(visit.visited_at).toLocaleString(ctx.lang)+' · '+(visit.order_placed?t('Con pedido','Order taken'):t('Sin pedido','No order'))),(visit.no_order_reason||visit.notes)&&el('p',{},visit.no_order_reason||visit.notes))) : [el('p',{class:'muted'},t('Todavía no hay visitas.','No visits recorded.'))])));
  render();
}

const roles = {
  admin:['Administrador','Administrator'],
  vendedor:['Vendedor','Salesperson'],
  chofer:['Chofer','Driver'],
  bodega:['Bodega','Warehouse'],
  produccion:['Producción','Production'],
  secretaria:['Secretaría','Secretary']
};
const assignableRoles = ['vendedor','chofer','bodega','produccion','secretaria'];

// The dashboard path is verified for this project; accept only the canonical
// Supabase project HTTPS origin and never carry query strings or secrets.
export function authUsersUrl(configuredProjectUrl) {
  try {
    const url=new URL(configuredProjectUrl);
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash)return null;
    const ref=url.hostname.match(/^([a-z0-9]{20})\.supabase\.co$/)?.[1];
    return ref?'https://supabase.com/dashboard/project/'+ref+'/auth/users':null;
  } catch{return null;}
}

export function classifyAssignmentError(error) {
  if(error?.code==='42501')return 'permission';
  if(error?.code!=='22023')return 'other';
  if(error.message==='No uniquely verified user matches that email')return 'not-confirmed';
  if(error.message==='User already has a different role')return 'role-conflict';
  return 'unavailable';
}

function privateAppLink() {
  try {
    const url=new URL('./',location.href);
    return url.protocol==='https:'?url.href:null;
  }catch{return null;}
}

function handoffText({tr,roleLabel,appLink}) {
  const role=roleLabel ? tr(' Tu rol será: ',' Your role will be: ')+roleLabel+'.' : '';
  const link=appLink ? '\n'+appLink : '';
  return tr(
    'Para entrar a La Constancia, espera los dos accesos: el del sitio privado y la invitación para tu cuenta de La Constancia. Abre la invitación para confirmar tu correo y avisarme. Cuando te confirme que tu rol está listo, entra con ese mismo correo.'+role,
    'To access La Constancia, wait for two separate items: access to the private site and an invitation for your La Constancia account. Open the invitation to confirm your email and let me know. Once I confirm your role is ready, sign in with that same email.'+role
  )+link;
}

export async function mountStaff(ctx,host) {
  const i=ctx.lang==='en'?1:0;
  const tr=(es,en)=>i?en:es;
  const {el}=ctx;
  const status=el('p',{role:'status',class:'notice',hidden:true});
  const listStatus=el('p',{role:'status',class:'muted'},tr('Cargando equipo…','Loading staff…'));
  const list=el('ul',{class:'staff-list'});
  const retryList=el('button',{class:'small',type:'button',hidden:true},tr('Volver a cargar','Reload staff'));

  if(ctx.role!=='admin'){
    host.replaceChildren(el('p',{class:'notice error',role:'alert'},tr('Solo administración puede gestionar el equipo.','Only administrators can manage staff.')));
    return;
  }
  const email=el('input',{type:'email',required:true,autocomplete:'off',autocapitalize:'none',maxlength:254,spellcheck:'false'});
  const role=el('select',{required:true},
    el('option',{value:''},tr('Selecciona un rol','Select a role')),
    ...assignableRoles.map(key=>el('option',{value:key},roles[key][i])));
  const submit=el('button',{type:'submit',class:'primary'},tr('Asignar acceso','Assign access'));
  const help=el('details',{class:'staff-help'});
  const summary=el('summary',{},tr('¿La persona todavía no puede entrar?','Can’t the person sign in yet?'));
  const copyStatus=el('p',{role:'status',class:'muted',hidden:true});
  const copyFallback=el('textarea',{readonly:true,hidden:true,rows:5,'aria-label':tr('Instrucciones para copiar','Instructions to copy')});
  const copy=el('button',{type:'button',class:'small'},tr('Copiar instrucciones para el compañero','Copy instructions for your teammate'));
  const dashboard=authUsersUrl(ctx.supabaseUrl);
  const usersLink=dashboard
    ? el('a',{href:dashboard,target:'_blank',rel:'noopener noreferrer',class:'button small'},tr('Abrir Usuarios en Supabase','Open Supabase Users'))
    : null;

  help.append(summary,el('ol',{class:'staff-steps'},
    el('li',{},el('strong',{},tr('Da acceso al sitio privado.','Grant access to the private site.')),el('p',{},tr('En los controles de acceso del sitio, agrega el correo de la persona como visitante, no como editor.','In the site’s access controls, add the person’s email as a visitor, not as an editor.'))),
    el('li',{},el('strong',{},tr('Invita la cuenta en Supabase.','Invite the account in Supabase.')),el('p',{},tr('En Usuarios, invita a ese mismo correo. Pídele a la persona que abra el correo de invitación y confirme su cuenta. Esta app no envía esa invitación.','In Users, invite that same email address. Ask the person to open the invitation email and confirm their account. This app does not send that invitation.')),usersLink),
    el('li',{},el('strong',{},tr('Regresa a este formulario.','Return to this form.')),el('p',{},tr('Cuando te avise que confirmó su correo, pulsa «Asignar acceso». El formulario conserva tu selección mientras esta pantalla siga abierta.','When they tell you they confirmed their email, select “Assign access.” This form keeps your selection while this screen stays open.')))
  ),copy,copyStatus,copyFallback);

  copy.addEventListener('click',async()=>{
    const text=handoffText({tr,roleLabel:roles[role.value]?.[i],appLink:privateAppLink()});
    copyStatus.hidden=false;
    try{await navigator.clipboard.writeText(text);copyFallback.hidden=true;copyStatus.textContent=tr('Copiado. Tú decides si enviarlo.','Copied. You decide whether to send it.');}
    catch{copyFallback.value=text;copyFallback.hidden=false;copyFallback.focus();copyFallback.select();copyStatus.textContent=tr('Selecciona y copia el texto.','Select and copy the text.');}
  });
  role.addEventListener('change',()=>{copyFallback.hidden=true;copyStatus.hidden=true;});
  const form=el('form',{class:'stack'},
    el('div',{class:'fields'},el('label',{},tr('Correo de la cuenta','Account email'),email),el('label',{},tr('Rol en La Constancia','Role in La Constancia'),role)),
    el('div',{class:'actions'},submit));
  host.replaceChildren(
    el('section',{class:'panel staff-panel'},el('h2',{},tr('Dar acceso a un compañero','Give a teammate access')),
      el('p',{},tr('Si ya confirmó su cuenta, elige su rol y asígnalo aquí. El sitio también debe estar compartido con esa persona.','If they already confirmed their account, choose and assign their role here. The private site also needs to be shared with them.')),form,status,help),
    el('section',{class:'panel staff-panel'},el('h2',{},tr('Equipo con rol asignado','Staff with an assigned role')),listStatus,retryList,list)
  );

  async function load() {
    retryList.hidden=true;listStatus.hidden=false;listStatus.textContent=tr('Cargando equipo…','Loading staff…');
    try{
      const staff=await ctx.db.rpc('lc_list_staff',{});
      if(!Array.isArray(staff))throw new Error('Unexpected staff data');
      list.replaceChildren(...staff.map(person=>
        el('li',{},el('span',{},String(person.label??'#'+person.id)), el('span',{class:'pill'},roles[person.role]?.[i]??person.role))));
      listStatus.hidden=staff.length>0;
      if(!staff.length)listStatus.textContent=tr('Todavía no hay roles asignados.','No roles have been assigned yet.');
    }catch{
      listStatus.textContent=tr('No pude actualizar la lista del equipo.','Could not refresh the staff list.');
      retryList.hidden=false;
    }
  }
  retryList.addEventListener('click',()=>void load());
  function show(text,error=false) {
    status.className='notice'+(error?' error':'');status.hidden=false;status.textContent=text;
  }
  let busy=false;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||!form.reportValidity()||!assignableRoles.includes(role.value))return;
    const attemptedEmail=email.value.trim(), attemptedRole=role.value;
    if(!attemptedEmail)return;
    busy=true; submit.disabled=true; email.disabled=true; role.disabled=true;
    show(tr('Comprobando la cuenta y asignando el rol…','Checking the account and assigning the role…'));
    try{
      await ctx.db.rpc('lc_set_staff_role',{p_email:attemptedEmail,p_role:attemptedRole});
      email.value='';role.value='';copyStatus.hidden=true;copyFallback.hidden=true;
      show(tr('Rol asignado. Si la persona ya tiene acceso al sitio privado, puede entrar con su cuenta.','Role assigned. If the person already has access to the private site, they can sign in with their account.'));
      await load();
    }catch(error){
      const type=classifyAssignmentError(error);
      if(type==='not-confirmed'||type==='unavailable')help.open=true;
      if(type==='not-confirmed')show(tr('No encontré una cuenta confirmada para ese correo. Revisa si está escrito correctamente o si falta que la persona acepte su invitación.','No confirmed account matched that email. Check the address or whether the person still needs to accept their invitation.'),true);
      else if(type==='role-conflict')show(tr('Esta persona ya tiene otro rol. No hice ningún cambio.','This person already has a different role. Nothing changed.'),true);
      else if(type==='permission')show(tr('Solo administración puede asignar roles.','Only administrators can assign roles.'),true);
      else if(type==='unavailable')show(tr('No pude confirmar esa cuenta o ya tiene otro rol. No hice ningún cambio.','The account could not be confirmed or already has another role. Nothing changed.'),true);
      else show(tr('No pude verificar si se guardó el rol. Revisa la conexión o vuelve a intentarlo con el mismo correo y rol.','I could not verify whether the role was saved. Check your connection or retry with the same email and role.'),true);
    }finally{busy=false;submit.disabled=false;email.disabled=false;role.disabled=false;}
  });
  await load();
}

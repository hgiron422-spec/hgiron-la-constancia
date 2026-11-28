const isoDay=/^\d{4}-\d{2}-\d{2}$/;
const count=value=>Number.isSafeInteger(value)&&value>=0;
const cents=value=>{
 const s=String(value??'');
 return /^\d{1,12}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;
};
export function checkOwnSales(report,day){
 if(!report||report.day!==day||!Array.isArray(report.products)||!report.totals)return null;
 const r=report.totals;
 const amounts=[r.invoiced_usd,r.delivered_usd,r.open_usd].map(cents);
 if(![r.issued_count,r.delivered_count,r.open_count].every(count)
    ||r.issued_count!==r.delivered_count+r.open_count
    ||amounts.some(x=>x===null)||amounts[0]!==amounts[1]+amounts[2]
    ||report.products.some(p=>typeof p?.name!=='string'||!p.name.trim()||!/^\d+(\.\d{1,3})?$/.test(String(p.quantity))||Number(p.quantity)<=0))return null;
 return report;
}
export async function mountSellerSales(ctx,host,u,today){
 const {db,el}=ctx,{t,field,node,table,panel,form,cash}=u;
 const day=node('date',{required:true,value:today(),max:today(),min:'1900-01-01'});
 const results=el('div',{'aria-live':'polite'});
 let latest=0;
 const load=async()=>{
  const turn=++latest,request=day.value;
  if(!isoDay.test(request)||request>today()||request<'1900-01-01'){
   results.replaceChildren(el('p',{class:'notice error'},t('Selecciona hoy o una fecha anterior.','Select today or an earlier date.')));return;
  }
  results.replaceChildren(el('p',{},t('Consultando…','Loading…')));
  try{
   const data=checkOwnSales(await db.rpc('lc_my_daily_sales',{p_day:request}),request);
   if(turn!==latest||request!==day.value)return;
   if(!data)throw new Error('Invalid daily sales report');
   const totals=data.totals;
   const stat=(label,total,num)=>el('div',{class:'ops-stat'},el('span',{},label),el('strong',{},cash(total)),
    el('span',{},num+' '+(num===1?t('factura','invoice'):t('facturas','invoices'))));
   results.replaceChildren(el('h3',{},t('Fecha: ','Date: ')+request),
    el('div',{class:'ops-report'},
     stat(t('Total facturado','Total invoiced'),totals.invoiced_usd,totals.issued_count),
     stat(t('Ya entregado','Already delivered'),totals.delivered_usd,totals.delivered_count),
     stat(t('Pendiente de entrega','Not yet delivered'),totals.open_usd,totals.open_count)),
    ...(data.products.length?[table([t('Producto','Product'),t('Cantidad en facturas','Invoiced quantity')],data.products.map(p=>[p.name,p.quantity]))]:
     [el('p',{class:'ops-empty'},t('No tienes ventas facturadas para esta fecha.','You have no invoiced sales for this date.'))]));
  }catch{
   if(turn===latest&&request===day.value)results.replaceChildren(el('p',{class:'notice error'},t('No se pudo cargar tu reporte. Intenta de nuevo.','Could not load your report. Try again.')));
  }
 };
 const reportForm=form([field(t('Día (hora del Este)','Day (Eastern time)'),day)],t('Ver reporte diario','View daily report'),load,{refresh:false});
 day.addEventListener('change',load);
 host.append(panel(t('Mis ventas diarias','My daily sales'),
  el('p',{},t('Cuenta las facturas que emitiste ese día, en hora del Este. No incluye borradores ni cancelaciones. Los montos son facturados, no cobros.','Includes invoices you issued on that day in Eastern time. Drafts and cancellations are excluded. Amounts are invoiced, not collected.')),
  reportForm,results));
 await load();
}

const pageSize=100;
const toCents=value=>Math.round(Number(value)*100);
const idOf=value=>!(typeof value==='number'&&!Number.isSafeInteger(value))&&/^[1-9]\d{0,18}$/.test(String(value))?String(value):null;

async function readPages(db,table,base,ids){
  const entries=[];let cursor=null;
  for(let page=0;page<100;page++){
    const rows=await db.list(table,{...base,order_id:'in.('+ids.join(',')+')',order:'id.asc',limit:String(pageSize),...(cursor?{id:'gt.'+cursor}:{})});
    if(!Array.isArray(rows)||rows.length>pageSize)throw new Error('Unexpected payment response');
    let last=cursor;
    for(const row of rows){
      const id=idOf(row.id);
      const ownerId=idOf(row.order_id);
      if(!id||!ids.includes(ownerId)||(last&&BigInt(id)<=BigInt(last)))throw new Error('Payment history could not be verified');
      last=id;
      entries.push(row);
    }
    if(!rows.length)return entries;
    cursor=last;
  }
  throw new Error('Payment history too large');
}
export async function loadPaymentEvidence(db,orderIds){
  const ids=[...new Set(orderIds.map(idOf).filter(Boolean))];
  const evidence=new Map(ids.map(id=>[id,{verified:0,pending:0,credits:0}]));
  const groups=[];
  for(let n=0;n<ids.length;n+=50)groups.push(ids.slice(n,n+50));
  await Promise.all(groups.map(async ids=>{
    try{
      const [payments,credits]=await Promise.all([
        readPages(db,'lc_payments',{select:'id,order_id,amount,status',status:'in.(verified,pending)'},ids),
        readPages(db,'lc_returns',{select:'id,order_id,credit_amount',resolution:'eq.credit'},ids)
      ]);
      for(const payment of payments){
        if(!['verified','pending'].includes(payment.status)||!Number.isSafeInteger(toCents(payment.amount))||toCents(payment.amount)<=0)throw new Error('Invalid payment evidence');
        evidence.get(String(payment.order_id))[payment.status]+=toCents(payment.amount);
      }
      for(const credit of credits){
        if(!Number.isSafeInteger(toCents(credit.credit_amount))||toCents(credit.credit_amount)<0)throw new Error('Invalid credit evidence');
        evidence.get(String(credit.order_id)).credits+=toCents(credit.credit_amount);
      }
    }catch{for(const id of ids)evidence.set(id,null);}
  }));
  return evidence;
}
export function orderPaymentState(order,evidence){
  if(['cancelled','canceled'].includes(order.status))return {kind:'canceled'};
  const total=toCents(order.total??order.net_total??(Number(order.subtotal??order.gross_total)-Number(order.discount??order.discount_amount??0)));
  if(!evidence||!Number.isSafeInteger(total)||total<0)return {kind:'unknown'};
  const {verified,pending,credits}=evidence;
  if(![verified,pending,credits].every(Number.isSafeInteger))return {kind:'unknown'};
  const remaining=total-credits-verified;
  if(pending>0)return {kind:'review',remaining,pending,verified,credits};
  if(remaining<0)return {kind:'creditBalance',remaining,verified,credits};
  if(remaining===0){
    return {kind:verified>0?'paid':credits>0?'creditSettled':'noBalance',remaining,verified,credits};
  }
  return {kind:'pending',remaining,verified,credits};
}
export function paymentFilter(state,value){
  return !value||(value==='outstanding'?['pending','review'].includes(state.kind):
    value==='settled'?['paid','creditSettled','noBalance'].includes(state.kind):state.kind===value);
}
export async function recordRemainingPayment(db,{orderId,expectedCents,method,reference='',requestId,bank=''}){
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Object.assign(new Error('offline'),{reason:'offline'});
  const id=idOf(orderId);
  if(!id||!Number.isSafeInteger(expectedCents)||expectedCents<=0||!['cash','check','zelle'].includes(method)||!requestId||
     (method!=='cash'&&(!reference.trim()||reference.trim().length>120)))throw Object.assign(new Error('invalid'),{reason:'invalid'});
  const [orders,evidence]=await Promise.all([
    db.list('lc_orders',{select:'id,total,status',id:'eq.'+id,limit:'1'}),
    loadPaymentEvidence(db,[id])
  ]);
  if(!orders?.length||idOf(orders[0].id)!==id)throw Object.assign(new Error('unknown'),{reason:'unknown'});
  const fresh=orderPaymentState(orders[0],evidence.get(id));
  if(fresh.kind==='review')throw Object.assign(new Error('review'),{reason:'review'});
  if(fresh.kind==='unknown')throw Object.assign(new Error('unknown'),{reason:'unknown'});
  if(fresh.kind!=='pending'||fresh.remaining!==expectedCents)throw Object.assign(new Error('changed'),{reason:'changed'});
  return db.rpc('lc_record_payment',{p_order_id:id,p_amount:expectedCents/100,p_method:method,p_reference:method==='cash'?'':reference.trim(),p_request_id:requestId,p_bank:method==='check'?String(bank??'').trim():''});
}

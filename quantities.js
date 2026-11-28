// Parse exact thousandths; a comma or period is the decimal separator.
export function quantityMilli(value,{allowZero=false,max=999999999}={}){
  const match=String(value??'').trim().match(/^(?:(\d+)(?:[.,](\d{1,3}))?|[.,](\d{1,3}))$/);
  if(!match)return null;
  if(globalThis.document?.documentElement?.lang==='en'&&/^\d{1,3},\d{3}$/.test(String(value).trim()))return null;
  const integer=Number(match[1]??'0');
  if(!Number.isSafeInteger(integer)||integer>Math.floor(Number.MAX_SAFE_INTEGER/1000))return null;
  const milli=integer*1000+Number((match[2]??match[3]??'').padEnd(3,'0'));
  return Number.isSafeInteger(milli)&&milli<=max&&(allowZero||milli>0)?milli:null;
}
export function orderLineCents(quantity,unitPrice){
  const milli=quantityMilli(quantity),raw=String(unitPrice??'');
  if(milli===null||!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const unit=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  const line=(BigInt(milli)*unit+500n)/1000n;
  return line>BigInt(Number.MAX_SAFE_INTEGER)?null:Number(line);
}
export function stockMilli(value){return quantityMilli(value,{allowZero:true,max:Number.MAX_SAFE_INTEGER});}
export function availableQuantity(stock,reserved){
  const qty=stockMilli(stock),hold=stockMilli(reserved);
  return qty===null||hold===null||hold>qty?null:(qty-hold)/1000;
}

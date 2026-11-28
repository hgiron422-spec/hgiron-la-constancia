// Customer numbers are the pre-existing persistent database identity, never a list index or a stop.
export const customerNumberSelection='id_text:id::text';
export const customerSearchText=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function customerNumber(value){
  const raw=value&&typeof value==='object'?(value.id_text??value.id):value;
  const number=typeof raw==='string'?raw:(Number.isSafeInteger(raw)?String(raw):'');
  return /^[1-9]\d{0,18}$/.test(number)&&BigInt(number)<=9223372036854775807n?number:'';
}
export function customerNumberLabel(value,t){
  const id=customerNumber(value);
  return id?t('Cliente #','Customer #')+id:'';
}
export function customerIdArg(value){
  const number=customerNumber(value);
  return Number.isSafeInteger(Number(number))&&number?Number(number):number||null;
}
export function filterCustomers(rows,value,getText){
  const query=customerSearchText(value);
  if(!query)return rows;
  const explicit=query.match(/^(?:#\s*|(?:cliente|customer)\s*#?\s*)(\d+)$/);
  if(explicit){const number=customerNumber(explicit[1]);return number?rows.filter(row=>customerNumber(row)===number):[];}
  if(/^\d+$/.test(query)&&customerNumber(query)){
    const exact=rows.filter(row=>customerNumber(row)===query);
    if(exact.length)return exact;
  }
  return rows.filter(row=>customerSearchText(getText(row)).includes(query));
}

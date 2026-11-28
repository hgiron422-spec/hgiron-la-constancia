import {quantityMilli} from './quantities.js';
const MAX_MILLI=999999;
const MAX_VALUES=100;
const cheeseNames=new Set(['queso duro','queso blando','queso blando con chile','quesillo para pupusas']);
const tidy=value=>String(value??'').trim().toLowerCase().replace(/\s+/g,' ');
export const isMeasuredCheese=name=>cheeseNames.has(tidy(name));
const kinds=['piece','box'];
const digits=new Map(['cero uno dos tres cuatro cinco seis siete ocho nueve','zero one two three four five six seven eight nine']
 .flatMap(words=>words.split(' ').map((word,i)=>[word,String(i)])));
function toMilli(text){
 const raw=tidy(text).replace(/\s*(?:libras?|lb|pounds?)\.?$/u,'');
 const normal=quantityMilli(raw,{max:MAX_MILLI});
 if(normal!==null)return normal;
 const parts=raw.replace(/(?<=\d)(?=punto|coma|point|comma)|(?<=punto|coma|point|comma)(?=\d)/g,' ').split(/\s+\b(?:punto|coma|point|comma)\b\s+/u);
 if(parts.length>2)return null;
 const integer=digits.get(parts[0])??parts[0];
 if(!/^\d{1,3}$/.test(integer))return null;
 if(parts.length===1)return quantityMilli(integer,{max:MAX_MILLI});
 const fractional=parts[1].split(' ');
 if(fractional.length>3)return null;
 const fraction=fractional.map(token=>digits.get(token)??token).join('');
 if(!/^\d{1,3}$/.test(fraction))return null;
 return quantityMilli(integer+'.'+fraction,{max:MAX_MILLI});
}
export function parseMeasuredWeights(raw,kind){
 const lines=String(raw??'').split(/\r\n|\r|\n/).map(tidy).filter(Boolean);
 if(!lines.length)return null;
 if(lines.length>MAX_VALUES||!kinds.includes(kind))throw new Error('invalid measured weights');
 const values=lines.map(toMilli);
 if(values.some(value=>value===null))throw new Error('invalid measured weights');
 return {kind,milli:values};
}
export function validMeasuredWeights(value){
 return value==null||(typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===2&&kinds.includes(value.kind)
  &&Array.isArray(value.milli)&&value.milli.length>0&&value.milli.length<=MAX_VALUES
  &&value.milli.every(n=>Number.isSafeInteger(n)&&n>0&&n<=MAX_MILLI));
}
const pounds=(milli,lang)=>(milli/1000).toFixed(3).replace('.',lang==='en'?'.':',');
export function totalRecordedWeight(values,lang){
 let sum=0;
 for(const value of values){
  if(value==null)continue;
  if(!validMeasuredWeights(value))throw new Error('invalid measured weights');
  for(const n of value.milli)sum+=n;
 }
 if(!Number.isSafeInteger(sum))throw new Error('invalid combined weight');
 return sum?{label:lang==='en'?'Total recorded weight':'Peso total registrado',value:pounds(sum,lang)+' lb'}:null;
}
export function showRecordedWeight(node,lines,lang){
 try{
  const total=totalRecordedWeight(lines.map(line=>line.weight.read()),lang);
  node.textContent=total?total.label+': '+total.value:'';
 }catch{
  node.textContent=lang==='en'?'Review the weights to see the total.':'Revisa los pesos para ver el total.';
 }
}
const kindLabel=(kind,lang)=>kind==='box'?(lang==='en'?'Box':'Caja'):(lang==='en'?'Piece':'Pieza');
export function weightInvoiceDetails(value,lang){
 if(value==null)return [];
 if(!validMeasuredWeights(value))throw new Error('invalid measured weights');
 const sum=value.milli.reduce((a,b)=>a+b,0);
 const totals=(lang==='en'?'Recorded weight: ':'Peso registrado: ')+pounds(sum,lang)+' lb · '+value.milli.length+(lang==='en'?(value.kind==='box'?' boxes':' pieces'):(value.kind==='box'?' cajas':' piezas'));
 return [totals,...value.milli.map((n,i)=>kindLabel(value.kind,lang)+' '+(i+1)+': '+pounds(n,lang)+' lb')];
}

export function makeWeightEditor(ctx,u,productName,initialFor=()=>null,onInput=()=>{}){
 const {el,lang}=ctx,{t,field}=u;
 // No app-level recording. A real text keyboard exposes the device's normal dictation feature if enabled.
 const input=el('textarea',{rows:'2',maxlength:'2300',placeholder:t('Ejemplo: 2.375 y, en otra línea, 3.125','Example: 2.375 and, on another line, 3.125'),autocomplete:'off',spellcheck:'false'});
 const kind=el('select',{},el('option',{value:'piece'},t('Piezas','Pieces')),el('option',{value:'box'},t('Cajas','Boxes')));
 const feedback=el('p',{class:'muted','aria-live':'polite'});
 const errorText=t('Escribe un peso válido por línea: de 0,001 a 999,999 lb, hasta 3 decimales. Máximo 100.','Enter a valid weight per line: 0.001 to 999.999 lb, up to 3 decimal places. Maximum 100.');
 let allowed=false,selected=null;
 const holder=el('div',{class:'ops-measured-slot'});
 const region=el('div',{class:'ops-measured-weight'},field(t('Registrar peso por','Record weight per'),kind),
   field(t('Pesos en libras (opcional)','Weights in pounds (optional)'),input),
   el('p',{class:'muted'},t('Un peso por línea (o díctalos con 🎤). La cantidad del pedido se calcula sola sumando los pesos.','One weight per line (or dictate them with 🎤). The order quantity is calculated by adding up the weights.')),feedback);
 function read(){
   if(!allowed)return null;
   try{return parseMeasuredWeights(input.value,kind.value);}
   catch{throw new Error(errorText);}
 }
 function preview(){
   if(!allowed)return;
   try{const value=read();feedback.textContent=value?weightInvoiceDetails(value,lang)[0]:'';}
   catch{feedback.textContent=errorText;}
 }
 function setProduct(id){
   if(id===selected)return;
   selected=id;
   const stored=initialFor(id);
   allowed=isMeasuredCheese(productName(id))||stored!=null;
   if(stored!=null&&!validMeasuredWeights(stored))throw new Error('invalid stored weights');
   holder.replaceChildren(...(allowed?[region]:[]));
   kind.value=stored?.kind??'piece';
   input.value=stored?stored.milli.map(n=>pounds(n,lang)).join('\n'):'';
   preview();
 }
 const update=()=>{preview();onInput();};
 input.addEventListener('input',update);kind.addEventListener('change',update);
 // Add weights (in pounds) from voice dictation, one per line.
 function addWeights(list){
   if(!allowed||!list?.length)return false;
   const lines=list.map(n=>pounds(Math.round(n*1000),lang));
   input.value=(input.value.trim()?input.value.trim()+'\n':'')+lines.join('\n');
   update();return true;
 }
 return {region:holder,read,setProduct,addWeights,controls:[input,kind]};
}

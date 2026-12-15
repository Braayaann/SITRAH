import communes from './chile-communes.json' with {type:'json'};

export const HISTORY_FIELDS = new Set(['requester','position','contact','requester_phone','provider','identifier','email','address','locality','provider_phone','nationality','supervisor','supervisor_identifier','service_location','cost_center','public_entity','public_duties','public_schedule','public_period']);
export const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
const searchKey=(field,value)=>{
 let key=normalize(value);
 if(['identifier','supervisor_identifier','requester_phone','provider_phone'].includes(field)){
  key=key.replace(/[^a-z0-9]/g,'');
  if(field.endsWith('phone')&&/^569\d{8}$/.test(key))key=key.slice(2);
 }
 return key;
};
export function optionsFor(field, query, history = []) {
 const needle=searchKey(field,query);
 if(needle.length<2)return [];
 const local=field==='locality'?communes.filter(c=>normalize(c.name).includes(needle)||normalize(c.region).includes(needle)).map(c=>({value:c.name,detail:c.region})):[];
 const seen=new Set();
 return [...local,...history.map(value=>({value,detail:'Usado en tus solicitudes'}))]
  .filter(option=>{const key=searchKey(field,option.value);if(seen.has(key)||(!local.includes(option)&&!key.includes(needle)))return false;seen.add(key);return true;})
  .sort((a,b)=>Number(searchKey(field,b.value).startsWith(needle))-Number(searchKey(field,a.value).startsWith(needle)))
  .slice(0,20);
}

import communes from './chile-communes.json' with {type:'json'};

export const HISTORY_FIELDS = new Set(['requester','position','contact','requester_phone','provider','identifier','email','address','locality','provider_phone','nationality','supervisor','supervisor_identifier','service_location','cost_center','public_entity','public_duties','public_schedule','public_period']);
export const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
export function optionsFor(field, query, history = []) {
 const needle=normalize(query);
 if(needle.length<2)return [];
 const local=field==='locality'?communes.filter(c=>normalize(c.name).includes(needle)||normalize(c.region).includes(needle)).map(c=>({value:c.name,detail:c.region})):[];
 const seen=new Set();
 return [...local,...history.map(value=>({value,detail:'Usado en tus solicitudes'}))]
  .filter(option=>{const key=normalize(option.value);if(seen.has(key)||(!local.includes(option)&&!key.includes(needle)))return false;seen.add(key);return true;})
  .sort((a,b)=>Number(normalize(b.value).startsWith(needle))-Number(normalize(a.value).startsWith(needle)))
  .slice(0,20);
}

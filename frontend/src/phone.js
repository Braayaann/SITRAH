import {AsYouType,getCountries,getCountryCallingCode,parsePhoneNumberFromString} from 'libphonenumber-js/min';
import {formatMobile} from './input-format.js';

const displayNames=new Intl.DisplayNames(['es'],{type:'region'});
export const PHONE_COUNTRIES=getCountries().map(code=>({code,name:displayNames.of(code)||code,dial:getCountryCallingCode(code)}))
 .sort((a,b)=>a.code==='CL'?-1:b.code==='CL'?1:a.name.localeCompare(b.name,'es'));
export const countryFlag=code=>[...code].map(letter=>String.fromCodePoint(127397+letter.charCodeAt(0))).join('');

export function splitPhone(value,fallback='CL',allowExtension=false){
 const raw=String(value??'').trim();
 if(allowExtension&&raw&&!raw.startsWith('+')&&(/anexo|ext\.?/i.test(raw)||/^\d{1,6}$/.test(raw)))return {country:'EXT',national:raw};
 if(raw.startsWith('+')){
  const digits=raw.replace(/\D/g,''),parsed=parsePhoneNumberFromString(raw);
  const candidates=PHONE_COUNTRIES.filter(c=>digits.startsWith(c.dial)).sort((a,b)=>b.dial.length-a.dial.length);
  const country=parsed?.country||candidates.find(c=>c.code===fallback)?.code||candidates[0]?.code;
  if(country){const dial=getCountryCallingCode(country);return {country,national:parsed?.country===country?parsed.nationalNumber:digits.slice(dial.length)};}
 }
 // Compatibilidad con celulares chilenos anteriores guardados como 569XXXXXXXX.
 const digits=raw.replace(/\D/g,'');
 if(fallback==='CL'&&/^569\d{8}$/.test(digits))return {country:'CL',national:digits.slice(2)};
 return {country:fallback,national:raw};
}

export function nationalPhone(country,value){
 if(country==='EXT'||String(value).trim().startsWith('+'))return String(value);
 const digits=String(value).replace(/\D/g,'');
 if(country==='CL'&&/^9\d{0,8}$/.test(digits))return formatMobile(digits);
 return new AsYouType(country).input(digits);
}

export function fullPhone(country,national){
 const raw=String(national??'').trim();
 if(!raw)return '';
 if(country==='EXT')return raw;
 const parsed=parsePhoneNumberFromString(raw,country);
 if(parsed?.isPossible())return parsed.formatInternational();
 return '+'+getCountryCallingCode(country)+' '+nationalPhone(country,raw);
}

export function savedPhone(value,allowExtension=false){
 const {country,national}=splitPhone(value,'CL',allowExtension);
 return fullPhone(country,national);
}

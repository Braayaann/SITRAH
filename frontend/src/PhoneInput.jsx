import React,{useState} from 'react';
import SuggestedInput from './SuggestedInput.jsx';
import PhoneCountrySelect from './PhoneCountrySelect.jsx';
import {PHONE_COUNTRIES,splitPhone,nationalPhone,fullPhone} from './phone.js';

const flags=import.meta.glob('../node_modules/country-flag-icons/3x2/*.svg',{eager:true,query:'?url&no-inline',import:'default'});
export default function PhoneInput({name,value,onChange,required,label,...props}){
 const allowExtension=name==='requester_phone';
 const [selected,setSelected]=useState(()=>splitPhone(value,'CL',allowExtension).country);
 const current=splitPhone(value,selected,selected==='EXT'),country=current.country;
 const national=country==='EXT'?current.national:nationalPhone(country,current.national);
 const countries=[...PHONE_COUNTRIES].sort((a,b)=>a.code==='CL'?-1:b.code==='CL'?1:a.code.localeCompare(b.code));
 if(allowExtension)countries.push({code:'EXT',name:'Anexo interno (sin prefijo)',dial:''});
 function changeCountry(next){
  setSelected(next);onChange({target:{value:fullPhone(next,current.national)}});
 }
 function edit(event){
  const raw=event.target.value;
  const next=raw.trim().startsWith('+')?splitPhone(raw,selected):{country:selected,national:raw};
  setSelected(next.country);onChange({target:{value:fullPhone(next.country,next.national)}});
 }
 return <div className="phone-input">
  <PhoneCountrySelect country={country} countries={countries} imageFor={code=>flags[`../node_modules/country-flag-icons/3x2/${code}.svg`]} label={'País de '+label.toLocaleLowerCase('es')} onChange={changeCountry}/>
  <SuggestedInput {...props} name={name} type="tel" required={required} aria-label={label} value={national} onChange={edit} format={value=>nationalPhone(country,value)} placeholder={country==='CL'?'9 1111 2222':country==='EXT'?'Ej.: 1234':'Número sin prefijo de país'}/>
 </div>;
}

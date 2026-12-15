import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {optionsFor} from './form-suggestions.js';
import {formattedEdit} from './input-format.js';

export default function SuggestedInput({name,value,onChange,format,...props}){
 const id=useId(),[history,setHistory]=useState([]),[open,setOpen]=useState(false),[active,setActive]=useState(-1);
 const input=useRef(null),cursor=useRef(null);
 const [placement,setPlacement]=useState({above:false,maxHeight:260});
 useLayoutEffect(()=>{if(cursor.current!==null&&input.current){input.current.setSelectionRange(cursor.current,cursor.current);cursor.current=null;}});
 const options=optionsFor(name,value,history),expanded=open&&options.length>0;
 useLayoutEffect(()=>{
  if(!expanded)return;
  function positionList(){
   const rect=input.current.getBoundingClientRect(),viewport=window.visualViewport;
   const top=viewport?.offsetTop||0,bottom=top+(viewport?.height||window.innerHeight);
   const below=Math.max(0,bottom-rect.bottom-32),above=Math.max(0,rect.top-top-32);
   const desired=Math.min(260,options.length*64+10),up=below<desired&&above>below;
   const next={above:up,maxHeight:Math.min(260,Math.floor(up?above:below))};
   setPlacement(old=>old.above===next.above&&old.maxHeight===next.maxHeight?old:next);
  }
  positionList();
  window.addEventListener('resize',positionList);
  window.addEventListener('scroll',positionList,true);
  window.visualViewport?.addEventListener('resize',positionList);
  window.visualViewport?.addEventListener('scroll',positionList);
  return()=>{
   window.removeEventListener('resize',positionList);
   window.removeEventListener('scroll',positionList,true);
   window.visualViewport?.removeEventListener('resize',positionList);
   window.visualViewport?.removeEventListener('scroll',positionList);
  };
 },[expanded,options.length]);
 useEffect(()=>{
  setHistory([]);setActive(-1);
  if(String(value).trim().length<2)return;
  let current=true;const controller=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const response=await fetch('/api/form-suggestions/?'+new URLSearchParams({field:name,q:value}),{signal:controller.signal,credentials:'same-origin'});
    if(!response.ok)return;
    const result=await response.json();
    if(current)setHistory(Array.isArray(result.values)?result.values.filter(v=>typeof v==='string'):[]);
   }catch{/* Las sugerencias no deben bloquear el formulario. */}
  },200);
  return()=>{current=false;clearTimeout(timer);controller.abort();};
 },[name,value]);
 function choose(option){onChange({target:{value:format?format(option.value):option.value}});setOpen(false);setActive(-1);}
 function edit(event){
  if(format){const next=formattedEdit(String(value),event.target.value,event.target.selectionStart??event.target.value.length,event.nativeEvent.inputType,format);cursor.current=next.cursor;onChange({target:{value:next.value}});}
  else onChange(event);
  setOpen(true);setActive(-1);
 }
 function keys(event){
  if(event.key==='Escape'){setOpen(false);setActive(-1);return;}
  if((event.key==='ArrowDown'||event.key==='ArrowUp')&&options.length){event.preventDefault();setOpen(true);setActive(i=>event.key==='ArrowDown'?(i+1)%options.length:(i<=0?options.length-1:i-1));}
  if(event.key==='Enter'&&expanded&&active>=0&&options[active]){event.preventDefault();choose(options[active]);}
 }
 return <div className="suggested-input"><input {...props} ref={input} name={name} value={value} onChange={edit} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded?id:undefined} aria-activedescendant={expanded&&active>=0?`${id}-${active}`:undefined} onFocus={()=>setOpen(true)} onBlur={()=>{setOpen(false);setActive(-1);}} onKeyDown={keys}/>
 {expanded&&<ul id={id} role="listbox" aria-label={name==='locality'?'Comunas de Chile y valores anteriores':'Valores de tus solicitudes'} className={'suggestion-options'+(placement.above?' opens-above':'')} style={{maxHeight:placement.maxHeight}}>{options.map((option,i)=><li key={option.value} id={`${id}-${i}`} role="option" aria-selected={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(option)}><span>{option.value}</span><small>{option.detail}</small></li>)}</ul>}
 </div>;
}

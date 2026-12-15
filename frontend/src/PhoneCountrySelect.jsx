import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react';

export default function PhoneCountrySelect({country,countries,imageFor,label,onChange}){
 const id=useId(),box=useRef(null),trigger=useRef(null),search=useRef({value:'',time:0});
 const [open,setOpen]=useState(false),[active,setActive]=useState(0),[layout,setLayout]=useState({above:false,height:260});
 const selected=countries.find(c=>c.code===country)||countries[0];
 function choose(item){onChange(item.code);setOpen(false);trigger.current.focus();}
 function show(){setActive(Math.max(0,countries.findIndex(c=>c.code===country)));setOpen(true);}
 useEffect(()=>{
  if(!open)return;
  const close=event=>{if(!box.current.contains(event.target))setOpen(false);};
  document.addEventListener('pointerdown',close);
  return()=>document.removeEventListener('pointerdown',close);
 },[open]);
 useLayoutEffect(()=>{
  if(!open)return;
  function position(){
   const rect=trigger.current.getBoundingClientRect(),viewport=window.visualViewport;
   const top=viewport?.offsetTop||0,bottom=top+(viewport?.height||window.innerHeight);
   const below=Math.max(0,bottom-rect.bottom-32),above=Math.max(0,rect.top-top-32),up=below<260&&above>below;
   setLayout(old=>{const height=Math.min(260,Math.floor(up?above:below));return old.above===up&&old.height===height?old:{above:up,height};});
  }
  position();window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
  window.visualViewport?.addEventListener('resize',position);window.visualViewport?.addEventListener('scroll',position);
  return()=>{window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);window.visualViewport?.removeEventListener('resize',position);window.visualViewport?.removeEventListener('scroll',position);};
 },[open]);
 useEffect(()=>{if(open)document.getElementById(`${id}-${active}`)?.scrollIntoView?.({block:'nearest'});},[open,active,id]);
 function keys(event){
  const key=event.key;
  if(key==='Escape'){setOpen(false);return;}
  if(['ArrowDown','ArrowUp','Home','End'].includes(key)){
   event.preventDefault();
   if(!open){show();return;}
   setActive(i=>key==='Home'?0:key==='End'?countries.length-1:key==='ArrowDown'?(i+1)%countries.length:(i-1+countries.length)%countries.length);return;
  }
  if((key==='Enter'||key===' ')&&open){event.preventDefault();choose(countries[active]);return;}
  if(/^[a-z]$/i.test(key)){
   event.preventDefault();const time=Date.now(),query=(time-search.current.time<700?search.current.value:'')+key.toUpperCase();
   search.current={value:query,time};const index=countries.findIndex(c=>c.code.startsWith(query));
   if(index>=0){setActive(index);setOpen(true);}
  }
 }
 function content(item){const image=imageFor(item.code);return <>{image&&<img src={image} alt="" width="22" height="15"/>}<span>{item.code==='EXT'?'Anexo':`${item.code} (+${item.dial})`}</span></>;}
 return <div className="phone-country" ref={box} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false);}}>
  <button type="button" ref={trigger} className="phone-country-trigger" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open?`${id}-${active}`:undefined} title={selected.name} onClick={()=>open?setOpen(false):show()} onKeyDown={keys}>{content(selected)}<span className="phone-country-chevron" aria-hidden="true">⌄</span></button>
  {open&&<ul id={id} role="listbox" aria-label={label} className={'phone-country-options'+(layout.above?' opens-above':'')} style={{maxHeight:layout.height}}>{countries.map((item,i)=><li key={item.code} id={`${id}-${i}`} role="option" aria-label={`${item.name}${item.dial?' (+'+item.dial+')':''}`} aria-selected={country===item.code} className={i===active?'active':''} title={item.name} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(item)}>{content(item)}</li>)}</ul>}
 </div>;
}

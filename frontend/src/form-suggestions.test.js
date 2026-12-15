import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {optionsFor} from './form-suggestions.js';
import React,{act,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {formattedEdit,formatRut,formatMobile} from './input-format.js';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';

test('complete commune catalogue and searches without accents',()=>{
 const communes=JSON.parse(readFileSync(new URL('./chile-communes.json',import.meta.url)));
 assert.equal(communes.length,346);
 assert.equal(new Set(communes.map(c=>c.region)).size,16);
 for(const name of ['Santiago','Peñaflor','El Monte','Isla de Maipo','Padre Hurtado','Antártica'])assert.ok(communes.some(c=>c.name===name),name);
 assert.ok(optionsFor('locality','nunoa').some(c=>c.value==='Ñuñoa'));
 assert.ok(optionsFor('locality','valpa').some(c=>c.value==='Valparaíso'));
 assert.deepEqual(optionsFor('locality','a'),[]);
});
test('saved values merge without duplicates and retain foreign cities',()=>{
 const values=optionsFor('locality','nunoa',['Ñuñoa','NUNOA']);
 assert.equal(values.filter(c=>c.value==='Ñuñoa').length,1);
 assert.equal(values.length,1);
 assert.deepEqual(optionsFor('locality','madrid',['Madrid']).map(c=>c.value),['Madrid']);
 assert.deepEqual(optionsFor('provider','maria',['María Pérez','MARIA PEREZ','José']).map(c=>c.value),['María Pérez']);
});

test('combobox selects with keyboard, closes on Escape and works when history is unavailable',async t=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/'}),previous={};
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true,fetch:async()=>{throw new Error('offline');}})){
  previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const {createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
 t.after(async()=>{await act(async()=>root.unmount());dom.window.close();for(const [key,descriptor] of Object.entries(previous))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 const source=readFileSync(new URL('./SuggestedInput.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
 const {code}=await transformWithEsbuild(source,'SuggestedInput.jsx',{jsx:'transform'});
 const Component=new Function('React','useEffect','useId','useState','optionsFor','useLayoutEffect','useRef','formattedEdit',code+';return SuggestedInput;')(React,useEffect,useId,useState,optionsFor,useLayoutEffect,useRef,formattedEdit);
 let chosen='';await act(async()=>root.render(React.createElement(Component,{name:'locality',value:'nunoa',onChange:event=>{chosen=event.target.value;}})));
 const input=document.querySelector('input');
 input.getBoundingClientRect=()=>({top:window.innerHeight-80,bottom:window.innerHeight-28});
 await act(async()=>{input.focus();});
 assert.equal(input.getAttribute('aria-expanded'),'true');
 assert.ok(document.querySelector('[role=listbox]').classList.contains('opens-above'));
 assert.equal(document.querySelector('[role=listbox]').style.maxHeight,'260px');
 input.getBoundingClientRect=()=>({top:20,bottom:70});
 await act(async()=>window.dispatchEvent(new dom.window.Event('resize')));
 assert.equal(document.querySelector('[role=listbox]').classList.contains('opens-above'),false);
 await act(async()=>{input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));});
 assert.ok(input.getAttribute('aria-activedescendant'));
 await act(async()=>{input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));});
 assert.equal(chosen,'Ñuñoa');assert.equal(input.getAttribute('aria-expanded'),'false');
 await act(async()=>{input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));});
 await act(async()=>{input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
 assert.equal(input.getAttribute('aria-expanded'),'false');
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,240));});
 assert.equal(input.value,'nunoa');
});

test('RUT and Chilean mobile formats support pasted values, K and deleting separators',()=>{
 assert.equal(formatRut('212788813'),'21.278.881-3');
 assert.equal(formatRut('12.345.678-k'),'12.345.678-K');
 assert.equal(formatRut(''),'');assert.equal(formatRut('2'),'2');
 assert.equal(formatMobile('911112222'),'9 1111 2222');
 assert.equal(formatMobile('+56 9 1111 2222'),'9 1111 2222');
 assert.equal(formatMobile('56911112222'),'9 1111 2222');
 for(const value of ['1234','22 1234 5678','+54 11 1234 5678'])assert.equal(formatMobile(value),value);
 assert.equal(formattedEdit('21.278.881-3','21.278.8813',10,'deleteContentBackward',formatRut).value,'2.127.888-3');
 assert.equal(formattedEdit('9 1111 2222','9 11112222',6,'deleteContentBackward',formatMobile).value,'9 1112 222');
 assert.equal(formattedEdit('','212788813',9,'insertFromPaste',formatRut).cursor,12);
});

test('formatted RUT and phone queries find earlier canonical values',()=>{
 assert.equal(optionsFor('identifier','21.278.881',['21278881-3'])[0].value,'21278881-3');
 assert.equal(optionsFor('provider_phone','9 1111',['+56 9 1111 2222'])[0].value,'+56 9 1111 2222');
});

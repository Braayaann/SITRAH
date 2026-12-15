import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {optionsFor} from './form-suggestions.js';
import React,{act,useEffect,useId,useState} from 'react';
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
 const Component=new Function('React','useEffect','useId','useState','optionsFor',code+';return SuggestedInput;')(React,useEffect,useId,useState,optionsFor);
 let chosen='';await act(async()=>root.render(React.createElement(Component,{name:'locality',value:'nunoa',onChange:event=>{chosen=event.target.value;}})));
 const input=document.querySelector('input');
 await act(async()=>{input.focus();});
 assert.equal(input.getAttribute('aria-expanded'),'true');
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

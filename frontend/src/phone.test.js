import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React,{act,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';
import {PHONE_COUNTRIES,countryFlag,splitPhone,nationalPhone,fullPhone,savedPhone} from './phone.js';
import {submissionData,HIERARCHY} from './request-form.js';

test('country prefixes, flags and complete telephone numbers survive submission',()=>{
 assert.equal(PHONE_COUNTRIES[0].code,'CL');
 assert.equal(PHONE_COUNTRIES.find(c=>c.code==='CL').dial,'56');
 for(const code of ['AR','PE','BO','BR','US','CA','ES','FR'])assert.ok(PHONE_COUNTRIES.some(c=>c.code===code));
 assert.equal(countryFlag('CL'),'🇨🇱');
 assert.equal(nationalPhone('CL','911112222'),'9 1111 2222');
 assert.deepEqual(splitPhone('+54 9 11 1234 5678'),{country:'AR',national:'91112345678'});
 assert.deepEqual(splitPhone('+1 416 555 0123'),{country:'CA',national:'4165550123'});
 assert.deepEqual(splitPhone('1234','CL',true),{country:'EXT',national:'1234'});
 assert.equal(savedPhone('1234',true),'1234');
 assert.equal(savedPhone('anexo 1234',true),'anexo 1234');
 assert.equal(savedPhone(''),'');
 assert.equal(fullPhone('CL',''),'');
 assert.equal(savedPhone('+54 9 11 1234 5678').replace(/\D/g,''),'5491112345678');
 const out=submissionData({category:HIERARCHY,public_employee:'no',provider_phone:'9 1111 2222',requester_phone:'1234',installments:[]});
 assert.equal(out.provider_phone.replace(/\D/g,''),'56911112222');
 assert.equal(out.requester_phone,'1234');
 assert.equal(savedPhone(out.provider_phone),out.provider_phone);
});

test('country selector displays local flag, persists prefix and permits internal extension',async t=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/'}),previous={};
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true})){
  previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const {createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
 t.after(async()=>{await act(async()=>root.unmount());dom.window.close();for(const [key,descriptor] of Object.entries(previous))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 const source=['PhoneCountrySelect.jsx','PhoneInput.jsx'].map(file=>readFileSync(new URL('./'+file,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^const flags=.*;\r?$/m,"const flags={'../node_modules/country-flag-icons/3x2/CL.svg':'/CL.svg','../node_modules/country-flag-icons/3x2/AR.svg':'/AR.svg'};").replace('export default function','function')).join('\n');
 const {code}=await transformWithEsbuild(source,'PhoneInput.jsx',{jsx:'transform'});
 const Input=({format,...props})=>React.createElement('input',props);
 const Component=new Function('React','useState','SuggestedInput','PHONE_COUNTRIES','countryFlag','splitPhone','nationalPhone','fullPhone','useEffect','useId','useLayoutEffect','useRef',code+';return PhoneInput;')(React,useState,Input,PHONE_COUNTRIES,countryFlag,splitPhone,nationalPhone,fullPhone,useEffect,useId,useLayoutEffect,useRef);
 let saved='';
 function Harness(){const [value,setValue]=useState('+56 9 1111 2222');return React.createElement(Component,{name:'requester_phone',label:'Teléfono de contacto',value,onChange:event=>{saved=event.target.value;setValue(saved);}});}
 await act(async()=>root.render(React.createElement(Harness)));
 const trigger=document.querySelector('[role=combobox]');
 assert.ok(trigger.textContent.includes('CL (+56)'));assert.equal(document.querySelector('img').getAttribute('src'),'/CL.svg');
 assert.equal(document.querySelector('input').value,'9 1111 2222');
 await act(async()=>trigger.click());
 const argentina=document.querySelector('[role=option][aria-label="Argentina (+54)"]');
 assert.equal(argentina.textContent,'AR (+54)');
 assert.equal(argentina.querySelector('img').getAttribute('src'),'/AR.svg');
 await act(async()=>argentina.click());
 assert.ok(trigger.textContent.includes('AR (+54)'));assert.ok(saved.startsWith('+54 '));
 assert.equal(document.querySelector('img').getAttribute('src'),'/AR.svg');
 await act(async()=>trigger.click());
 await act(async()=>document.querySelector('[role=option][aria-label="Anexo interno (sin prefijo)"]').click());
 assert.ok(trigger.textContent.includes('Anexo'));assert.equal(saved.startsWith('+'),false);
 await act(async()=>{trigger.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'c',bubbles:true}));trigger.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'l',bubbles:true}));});
 await act(async()=>trigger.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})));
 assert.ok(trigger.textContent.includes('CL (+56)'));assert.ok(saved.startsWith('+56 '));
});

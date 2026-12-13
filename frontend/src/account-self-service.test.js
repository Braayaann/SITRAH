import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React,{act,useState,useEffect,useLayoutEffect,useRef} from 'react';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';

async function harness(t){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://sitrah.example.test/'});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const previous={};
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,FormData:dom.window.FormData,IS_REACT_ACT_ENVIRONMENT:true})){
    previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.getElementById('root'));
  t.after(async()=>{await act(async()=>root.unmount());dom.window.close();for(const key of Object.keys(previous)){if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key]}});
  const source=['AccountSelfService.jsx','UserManagement.jsx']
    .map(file=>readFileSync(new URL('./'+file,import.meta.url),'utf8')
      .replace(/^import .*;\r?\n/gm,'').replace('export default function','function').replaceAll('export function','function'))
    .join('\n');
  const {code}=await transformWithEsbuild(source,'AccountSelfService.jsx',{jsx:'transform'});
  const components=new Function('React','useState','useEffect','useLayoutEffect','useRef',
    code+'\nreturn {Recovery,MyProfile,readRecoveryLink,UserManagement};')(React,useState,useEffect,useLayoutEffect,useRef);
  return {...components,render:async(component,props)=>act(async()=>root.render(React.createElement(component,props)))};
}

test('recovery requests a link and displays the generic result',async t=>{
  const h=await harness(t),calls=[];
  const api=async(...args)=>{calls.push(args);return {message:'Si el correo corresponde a una cuenta, recibirás un enlace.'}};
  await h.render(h.Recovery,{api,onBack:()=>{}});
  document.querySelector('[name=email]').value='persona@example.test';
  await act(async()=>document.querySelector('form').requestSubmit());
  assert.deepEqual(calls,[['account/recovery/','POST',{email:'persona@example.test'}]]);
  assert.match(document.querySelector('[role=status]').textContent,/Si el correo corresponde/);
  assert.equal(document.querySelector('form'),null);
});

test('reset rejects mismatching passwords and submits the link once matching',async t=>{
  const h=await harness(t),calls=[],link={uid:'MQ',token:'example-token'};
  const api=async(...args)=>{calls.push(args);return {valid:true}};
  await h.render(h.Recovery,{api,link,onBack:()=>{}});
  document.querySelector('[name=password]').value='Clave-nueva-de-prueba-124';
  document.querySelector('[name=confirmation]').value='Contraseña-distinta-123';
  await act(async()=>document.querySelector('form').requestSubmit());
  assert.equal(calls.length,1);
  assert.match(document.querySelector('[role=alert]').textContent,/no coinciden/);
  document.querySelector('[name=confirmation]').value='Clave-nueva-de-prueba-124';
  await act(async()=>document.querySelector('form').requestSubmit());
  assert.equal(calls[1][0],'account/recovery/confirm/');
  assert.deepEqual(calls[1][2],{...link,password:'Clave-nueva-de-prueba-124',confirmation:'Clave-nueva-de-prueba-124'});
  assert.equal(document.querySelector('form'),null);
  assert.match(document.querySelector('[role=status]').textContent,/Contraseña actualizada/);
});

test('expired links show an actionable error without password inputs',async t=>{
  const h=await harness(t);
  await h.render(h.Recovery,{api:async()=>{throw new Error('El enlace no es válido o venció.')},link:{uid:'x',token:'x'},onBack:()=>{}});
  assert.match(document.querySelector('[role=alert]').textContent,/venció/);
  assert.equal(document.querySelector('[type=password]'),null);
});

test('own profile edits names and changes the password with current credentials',async t=>{
  const h=await harness(t),calls=[];
  const data={username:'persona',first_name:'Persona',last_name:'Ficticia',email:'persona@example.test',role:'requirente',unit:'Unidad'};
  const api=async(...args)=>{calls.push(args);return data};
  let refreshed=0;
  await h.render(h.MyProfile,{api,roles:{requirente:'Unidad requirente'},onSaved:async()=>refreshed++});
  assert.equal(document.querySelector('[name=email]'),null);
  document.querySelector('[name=first_name]').value='Nombre nuevo';
  await act(async()=>document.querySelector('[name=first_name]').form.requestSubmit());
  assert.deepEqual(calls[1],['account/profile/','POST',{first_name:'Nombre nuevo',last_name:'Ficticia'}]);
  document.querySelector('[name=current_password]').value='Actual-clave-1234';
  document.querySelector('[name=password]').value='Nueva-clave-12345';
  document.querySelector('[name=confirmation]').value='Nueva-clave-12345';
  await act(async()=>document.querySelector('[name=password]').form.requestSubmit());
  assert.equal(calls[2][0],'account/password/');
  assert.equal(calls[2][2].current_password,'Actual-clave-1234');
  assert.equal(document.querySelector('[name=password]').value,'');
  assert.equal(refreshed,2);
});

test('manage opens the account editor as a modal and reports failed edits inside it',async t=>{
  const h=await harness(t),calls=[];
  let account={id:1,name:'Dirección Académica',username:'academica_prueba',role:'academica',
    unit:null,email:'academica@example.test',active:true};
  const api=async(path,method,data)=>{
    if(method!=='POST')return {accounts:[account],units:[],events:[]};
    calls.push({path,data});
    if(calls.length===1)throw new Error('No fue posible guardar.');
    account={...account,email:data.email};
    return account;
  };
  await h.render(h.UserManagement,{api,roles:{academica:'Dirección Académica'},stamp:()=>''});
  const manage=document.querySelector('tbody button');
  const dialog=()=>document.querySelector('dialog[open]');
  assert.equal(document.querySelector('[name=role]'),null);
  await act(async()=>manage.click());
  assert.equal(dialog().getAttribute('aria-labelledby'),'account-dialog-title');
  assert.match(dialog().textContent,/Gestionar cuenta.*Dirección Académica/);
  assert.equal(dialog().querySelector('[name=email]').value,account.email);
  assert.ok(dialog().querySelector('details [name=password]'));
  await act(async()=>dialog().dispatchEvent(new window.Event('cancel',{cancelable:true})));
  assert.equal(dialog(),null);
  assert.equal(document.activeElement,manage);
  assert.equal(calls.length,0);

  await act(async()=>manage.click());
  const email=dialog().querySelector('[name=email]');
  email.value='nuevo@example.test';
  await act(async()=>email.form.requestSubmit());
  assert.match(dialog().querySelector('[role=alert]').textContent,/No fue posible guardar/);
  assert.equal(email.value,'nuevo@example.test');
  await act(async()=>email.form.requestSubmit());
  assert.equal(dialog(),null);
  assert.equal(document.activeElement,manage);
  assert.equal(calls[1].path,'manage/accounts/1/');
  assert.equal(calls[1].data.email,'nuevo@example.test');
  assert.match(document.querySelector('tbody').textContent,/nuevo@example\.test/);
});

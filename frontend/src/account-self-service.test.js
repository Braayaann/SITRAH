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
  const source=['AccountAvatar.jsx','Dialog.jsx','AccountSelfService.jsx','UserManagement.jsx','TemplateCatalog.jsx']
    .map(file=>readFileSync(new URL('./'+file,import.meta.url),'utf8')
      .replace(/^import .*;\r?\n/gm,'').replace('export default function','function').replaceAll('export function','function'))
    .join('\n');
  const {code}=await transformWithEsbuild(source,'AccountSelfService.jsx',{jsx:'transform'});
  const components=new Function('React','useState','useEffect','useLayoutEffect','useRef',
    code+'\nreturn {Recovery,MyProfile,readRecoveryLink,UserManagement,TemplateCatalog};')(React,useState,useEffect,useLayoutEffect,useRef);
  return {...components,render:async(component,props)=>act(async()=>root.render(React.createElement(component,props)))};
}

test('recovery requests a link and displays the generic result',async t=>{
  const h=await harness(t),calls=[],notices=[];
  const api=async(...args)=>{calls.push(args);return {message:'Si el correo corresponde a una cuenta, recibirás un enlace.'}};
  await h.render(h.Recovery,{api,onBack:()=>{},onSuccess:message=>notices.push(message)});
  document.querySelector('[name=email]').value='persona@example.test';
  await act(async()=>document.querySelector('form').requestSubmit());
  assert.deepEqual(calls,[['account/recovery/','POST',{email:'persona@example.test'}]]);
  assert.match(notices[0],/Si el correo corresponde/);
  assert.equal(document.querySelector('form'),null);
});

test('reset rejects mismatching passwords and submits the link once matching',async t=>{
  const h=await harness(t),calls=[],notices=[],link={uid:'MQ',token:'example-token'};
  const api=async(...args)=>{calls.push(args);return {valid:true}};
  await h.render(h.Recovery,{api,link,onBack:()=>{},onSuccess:message=>notices.push(message)});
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
  assert.deepEqual(notices,['Contraseña actualizada.']);
});

test('expired links show an actionable error without password inputs',async t=>{
  const h=await harness(t);
  await h.render(h.Recovery,{api:async()=>{throw new Error('El enlace no es válido o venció.')},link:{uid:'x',token:'x'},onBack:()=>{}});
  assert.match(document.querySelector('[role=alert]').textContent,/venció/);
  assert.equal(document.querySelector('[type=password]'),null);
});

test('own profile edits names and changes the password with current credentials',async t=>{
  const h=await harness(t),calls=[];
  const data={username:'persona',first_name:'Persona',last_name:'Ficticia',email:'persona@example.test',role:'requirente',unit:'Unidad',revision:'revision-a'};
  const api=async(...args)=>{calls.push(args);return data};
  let refreshed=0;
  const notices=[];
  await h.render(h.MyProfile,{api,roles:{requirente:'Unidad requirente'},onSaved:async()=>refreshed++,
    onSuccess:message=>notices.push(message)});
  assert.equal(document.querySelector('[name=email]'),null);
  document.querySelector('[name=first_name]').value='Nombre nuevo';
  await act(async()=>document.querySelector('[name=first_name]').form.requestSubmit());
  assert.deepEqual(calls[1],['account/profile/','POST',{first_name:'Nombre nuevo',last_name:'Ficticia',revision:'revision-a'}]);
  document.querySelector('[name=current_password]').value='Actual-clave-1234';
  document.querySelector('[name=password]').value='Nueva-clave-12345';
  document.querySelector('[name=confirmation]').value='Nueva-clave-12345';
  await act(async()=>document.querySelector('[name=password]').form.requestSubmit());
  assert.equal(calls[2][0],'account/password/');
  assert.equal(calls[2][2].current_password,'Actual-clave-1234');
  assert.equal(document.querySelector('[name=password]').value,'');
  assert.equal(refreshed,2);
  assert.equal(notices.length,2);
});

test('profile photo previews the selection, confirms a saved photo, and restores initials on removal',async t=>{
  const h=await harness(t),notices=[],calls=[];
  window.URL.createObjectURL=()=> 'blob:profile-photo-preview';
  window.URL.revokeObjectURL=()=> {};
  const photoUrl='/api/account/photo/?v=example';
  const profile={username:'persona',first_name:'Persona',last_name:'Ficticia',role:'requirente',photo_url:null};
  const api=async(path,method='GET',body)=>{
    if(method==='GET')return profile;
    calls.push({path,method,body});
    return {photo_url:method==='POST'?photoUrl:null};
  };
  await h.render(h.MyProfile,{api,roles:{},onSaved:async()=>{},onSuccess:message=>notices.push(message)});
  const avatar=()=>document.querySelector('.profile-photo-preview');
  assert.equal(avatar().textContent,'PF');
  const input=document.querySelector('input[type=file]');
  await act(async()=>{
    Object.defineProperty(input,'files',{value:[new window.File(['foto'],'foto.png',{type:'image/png'})]});
    input.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  assert.equal(avatar().querySelector('img').getAttribute('src'),'blob:profile-photo-preview');
  await act(async()=>input.form.requestSubmit());
  assert.equal(calls[0].body.get('photo').name,'foto.png');
  assert.equal(avatar().querySelector('img').getAttribute('src'),photoUrl);
  await act(async()=>[...input.form.querySelectorAll('button')].find(button=>button.textContent==='Quitar foto').click());
  assert.equal(calls[1].method,'DELETE');
  assert.equal(avatar().textContent,'PF');
  assert.deepEqual(notices,['Foto de perfil guardada.','Foto de perfil retirada.']);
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
  const notices=[];
  await h.render(h.UserManagement,{api,roles:{academica:'Dirección Académica'},stamp:()=>'',onSuccess:message=>notices.push(message)});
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
  assert.deepEqual(notices,[]);
  assert.equal(email.value,'nuevo@example.test');
  await act(async()=>email.form.requestSubmit());
  assert.equal(dialog(),null);
  assert.equal(document.activeElement,manage);
  assert.equal(calls[1].path,'manage/accounts/1/');
  assert.equal(calls[1].data.email,'nuevo@example.test');
  assert.match(document.querySelector('tbody').textContent,/nuevo@example\.test/);
  assert.deepEqual(notices,['Cuenta actualizada.']);
});

test('creation asks separate names and email without a manual username',async t=>{
  const h=await harness(t),calls=[];
  let accounts=[];
  const api=async(path,method='GET',data)=>{
    if(method==='GET')return {accounts,units:[],events:[]};
    calls.push({path,data});
    const result={id:9,username:'cuenta_automatica',name:data.first_name+' '+data.last_name,
      first_name:data.first_name,last_name:data.last_name,email:data.email,role:data.role,unit:null,
      active:true,revision:'created-revision'};
    accounts=[result];return result;
  };
  await h.render(h.UserManagement,{api,roles:{personas:'Gestión de Personas'},stamp:()=>'',onSuccess:()=>{}});
  await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Crear cuenta').click());
  assert.equal(document.querySelector('[name=username]'),null);
  document.querySelector('[name=first_name]').value='María José';
  document.querySelector('[name=last_name]').value='González Pérez';
  document.querySelector('[name=email]').value='persona@example.test';
  document.querySelector('[name=password]').value='Temporal-segura-982347';
  const role=document.querySelector('[name=role]');
  await act(async()=>{role.value='personas';role.dispatchEvent(new window.Event('change',{bubbles:true}));});
  await act(async()=>document.querySelector('[name=first_name]').form.requestSubmit());
  assert.equal(calls.length,1);
  assert.equal(calls[0].data.first_name,'María José');
  assert.equal(calls[0].data.last_name,'González Pérez');
  assert.equal(Object.hasOwn(calls[0].data,'username'),false);
  assert.match(document.querySelector('tbody').textContent,/María José González Pérez/);
});

test('authorized manager updates own email with current password and revision',async t=>{
  const h=await harness(t),calls=[],notices=[];
  let data={username:'interno',first_name:'Persona',last_name:'Administradora',email:'original@example.test',
    role:'direccion_dea',unit:null,revision:'revision-original',can_change_email:true};
  const api=async(path,method='GET',body)=>{
    if(method==='GET')return data;
    calls.push({path,body});data={...data,email:body.email,revision:'revision-nueva'};return data;
  };
  await h.render(h.MyProfile,{api,roles:{direccion_dea:'Dirección DEA'},onSaved:async()=>{},onSuccess:message=>notices.push(message)});
  const email=document.querySelector('[name=email]');
  email.value='nuevo@example.test';email.form.querySelector('[name=current_password]').value='Actual-segura-23847';
  await act(async()=>email.form.requestSubmit());
  assert.deepEqual(calls,[{path:'account/email/',body:{email:'nuevo@example.test',current_password:'Actual-segura-23847',revision:'revision-original'}}]);
  assert.equal(document.querySelector('[name=email]').value,'nuevo@example.test');
  assert.equal(document.querySelector('[name=email]').form.querySelector('[name=current_password]').value,'');
  assert.match(notices[0],/Correo de acceso actualizado/);
  assert.equal(document.querySelector('[name=role]'),null);
});

test('Personas can publish and remove a template from a modal while readers can only download',async t=>{
  const h=await harness(t),notices=[],calls=[];
  let rows=[];
  const api=async(path,method='GET',body)=>{
    if(method==='GET')return {templates:rows};
    calls.push({path,method,body});
    if(method==='DELETE'){
      rows=[];
      return {id:7};
    }
    const entry={id:7,title:body.get('title'),filename:body.get('file').name,version:1};
    rows=[entry];
    return entry;
  };
  const props={api,onSuccess:message=>notices.push(message),stamp:()=>''};
  await h.render(h.TemplateCatalog,{...props,canManage:true});
  assert.match(document.body.textContent,/Aún no hay plantillas publicadas/);
  const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text);
  await act(async()=>button('Agregar plantilla').click());
  const modal=()=>document.querySelector('dialog[open]');
  const input=modal().querySelector('input[type=file]');
  modal().querySelector('[name=title]').value='Memorando oficial';
  await act(async()=>{
    Object.defineProperty(input,'files',{value:[new window.File(['%PDF-1.4'],'memo.pdf')]});
    input.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  await act(async()=>button('Publicar plantilla').click());
  assert.equal(modal(),null);
  assert.match(document.querySelector('tbody').textContent,/Memorando oficial/);
  await h.render(h.TemplateCatalog,{...props,canManage:false});
  assert.equal(button('Gestionar'),undefined);
  assert.equal(document.querySelector('a[download]').getAttribute('href'),'/api/templates/7/');
  await h.render(h.TemplateCatalog,{...props,canManage:true});
  await act(async()=>button('Gestionar').click());
  await act(async()=>button('Eliminar plantilla').click());
  assert.equal(calls.length,1);
  await act(async()=>button('Confirmar eliminación').click());
  assert.deepEqual(calls[1],{path:'templates/7/',method:'DELETE',body:{version:1}});
  assert.deepEqual(notices,['Plantilla publicada.','Plantilla eliminada.']);
  assert.match(document.body.textContent,/Aún no hay plantillas publicadas/);
});

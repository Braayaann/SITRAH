import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React,{act,useState,useRef} from 'react';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';

test('login uses the current demo email and submits email instead of username',async t=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://sitrah.example.test/'}),previous={};
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,FormData:dom.window.FormData,IS_REACT_ACT_ENVIRONMENT:true})){
    previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.getElementById('root'));
  t.after(async()=>{await act(async()=>root.unmount());dom.window.close();for(const key of Object.keys(previous)){if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key]}});
  const source=readFileSync(new URL('./main.jsx',import.meta.url),'utf8');
  const login=source.slice(source.indexOf('function Login('),source.indexOf('function App('));
  const {code}=await transformWithEsbuild(login,'Login.jsx',{jsx:'transform'});
  const calls=[];
  const api=async(...args)=>{calls.push(args);return {user:{name:'Persona ficticia'}}};
  const Field=({label,children})=>React.createElement('label',null,label,children);
  const Login=new Function('React','useState','useRef','Field','ErrorBox','Recovery','api','facultyPhoto','facultyPhotoLarge','facultyLogo',code+'\nreturn Login;')(
    React,useState,useRef,Field,()=>null,()=>null,api,'foto.jpg','foto-grande.jpg','logo.png');
  const ctx={demo:true,roles:{personas:'Gestión de Personas',contabilidad:'Contabilidad'},demo_accounts:{personas:'personalizado@example.test'}};
  await act(async()=>root.render(React.createElement(Login,{ctx,onLogin:()=>{}})));
  const input=document.querySelector('[name=email]');
  assert.equal(input.type,'email');
  assert.equal(input.required,true);
  assert.equal(document.querySelector('[name=username]'),null);
  const demo=[...document.querySelectorAll('button')].find(el=>el.textContent==='Gestión de Personas');
  assert.equal([...document.querySelectorAll('button')].find(el=>el.textContent==='Contabilidad').disabled,true);
  await act(async()=>demo.click());
  assert.equal(input.value,'personalizado@example.test');
  await act(async()=>document.querySelector('form').requestSubmit());
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'login/');
  assert.deepEqual(calls[0][2],{email:'personalizado@example.test',password:'Sitrah-Demo-2026'});
});

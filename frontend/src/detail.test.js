import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React, {act, useState, useEffect, useRef} from 'react';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';

async function detailHarness(t, component = 'Detail') {
  const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
  const previous = {};
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {configurable: true, writable: true, value});
  }
  const {createRoot} = await import('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(previous)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  });
  // Compile the real JSX component, excluding only the application bootstrap.
  const source = readFileSync(new URL('./main.jsx', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace(/^createRoot\(document.getElementById\('root'\)\).*;\r?$/m, '');
  const attachmentSource = ['PdfAttachment.jsx','AccountAvatar.jsx'].map(file=>
    readFileSync(new URL('./'+file, import.meta.url), 'utf8')
      .replace(/^import .*;\r?\n/gm, '')
      .replace('export default function', 'function')
  ).join('\n');
  const {code} = await transformWithEsbuild(attachmentSource+'\n'+source, 'main.jsx', {jsx: 'transform'});
  const Component = new Function('React', 'useState', 'useEffect', 'useRef',
    code + '\nreturn ' + component + ';')(React, useState, useEffect, useRef);
  if (component !== 'Detail') return props => act(async()=>root.render(React.createElement(Component,props)));
  const noop = () => {};
  return (ctx, c, busy = false, action = noop, upload = noop) => act(async () => {
    root.render(React.createElement(Component, {
      ctx, c, busy, back: noop, reload: noop, correct: noop, action, upload,
    }));
  });
}

async function selectPdf(input,file){
  await act(async()=>{
    Object.defineProperty(input,'files',{value:[file],configurable:true});
    input.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  const row=input.closest('.pdf-attachment');
  for(let attempt=0;attempt<10&&row.textContent.includes('Comprobando PDF');attempt++){
    await act(async()=>new Promise(resolve=>setImmediate(resolve)));
  }
  assert.doesNotMatch(row.textContent,/Comprobando PDF/);
}

test('budget requires a yes/no classification and submits real booleans', async t => {
  const renderDetail = await detailHarness(t);
  const ctx = {user:{role:'direccion_dea'},specialties:{},roles:{direccion_dea:'Dirección DEA'},
    stages:[['presupuesto','Presupuesto','direccion_dea']]};
  const c = {id:1,number:'PRUEBA-UTM',unit:'Unidad ficticia',provider:'Prestador ficticio',
    category:'Otras actividades',stage:'presupuesto',version:1,pending:true,amount:2001,
    data:{},installments:[],documents:[],events:[],consultations:[]};
  const calls=[];
  await renderDetail(ctx,c,false,data=>calls.push(data));
  const select=[...document.querySelectorAll('select')].find(el=>el.closest('label').textContent.includes('¿Es mayor a 20 UTM?'));
  assert.ok(select);
  assert.equal(select.required,true);
  assert.equal(select.value,'');
  assert.equal(select.checkValidity(),false);
  for (const [value,expected] of [['no',false],['yes',true]]) {
    await act(async()=>{select.value=value;select.dispatchEvent(new window.Event('change',{bubbles:true}));});
    await act(async()=>{select.form.requestSubmit();});
    assert.equal(calls.at(-1).exceeds_20_utm,expected);
  }
  const operation=[...select.form.querySelectorAll('select')].find(el=>el!==select);
  await act(async()=>{operation.value='return';operation.dispatchEvent(new window.Event('change',{bubbles:true}));});
  assert.equal([...document.querySelectorAll('select')].some(el=>el.closest('label').textContent.includes('¿Es mayor a 20 UTM?')),false);
});

test('DEA can classify an existing case without advancing its current stage', async t => {
  const renderDetail=await detailHarness(t);
  const ctx={user:{role:'direccion_dea'},specialties:{},roles:{personas:'Gestión de Personas'},stages:[['firma_autoridad','En proceso de firma de autoridad','personas']]};
  const c={id:1,number:'PRUEBA-ANTERIOR',unit:'Unidad',provider:'Ficticio',stage:'firma_autoridad',version:1,
    pending:false,can_classify_approval:true,data:{},installments:[],documents:[],events:[],consultations:[]};
  const calls=[];
  await renderDetail(ctx,c,false,data=>calls.push(data));
  const select=document.querySelector('select');
  const button=[...document.querySelectorAll('button')].find(el=>el.textContent==='Guardar clasificación');
  assert.equal(button.disabled,true);
  await act(async()=>{select.value='no';select.dispatchEvent(new window.Event('change',{bubbles:true}));});
  await act(async()=>{select.form.requestSubmit();});
  assert.deepEqual(calls,[{action:'classify_approval',exceeds_20_utm:false}]);
});

test('budget updates keep one calculation form and remove it when the stage ends', async t => {
  const renderDetail = await detailHarness(t);
  const ctx = {
    user: {role: 'direccion_dea'}, specialties: {},
    roles: {direccion_dea: 'Dirección DEA', academica: 'Dirección Académica'},
    stages: [['presupuesto', 'Presupuesto', 'direccion_dea'], ['academica', 'Dirección Académica', 'academica']],
  };
  let c = {
    id: 6, number: 'SIT-PRUEBA', unit: 'Unidad ficticia', provider: 'Persona ficticia',
    category: 'Docencia por jerarquía', stage: 'presupuesto', stage_since: '2026-12-02T12:00:00Z',
    version: 1, pending: true, amount: null, can_upload_bank: true,
    data: {category: 'Docencia por jerarquía', start: '2026-12-03', end: '2026-12-31', amount: null},
    consultations: [], installments: [], documents: [], events: [],
  };
  const render = busy => renderDetail(ctx, c, busy);
  const forms = () => [...document.querySelectorAll('form')]
    .filter(form => form.textContent.includes('Guardar cálculo docente'));
  const buttons = text => [...document.querySelectorAll('button')]
    .filter(button => button.textContent === text);

  await render(false);
  assert.equal(forms().length, 1);
  const initial = forms()[0];
  // A validation error or refetch with the same version must preserve the form.
  await render(true);
  await render(false);
  c = {...c};
  await render(false);
  assert.equal(forms()[0], initial);

  // A successful save returns a new version and the server's saved amounts.
  c = {...c, version: 2, amount: 1000,
    data: {...c.data, amount: 1000, cost_center: 'CC-PRUEBA'},
    installments: [{id: 1, month: '2026-12', amount: 1000, paid_on: null}]};
  await render(false);
  assert.equal(forms().length, 1, 'Saving must not leave an orphan calculation form');
  assert.equal(forms()[0].querySelector('input').value, 'CC-PRUEBA');
  assert.equal(forms()[0].querySelector('input[type="number"]').value, '1000');
  assert.equal(forms()[0].querySelector('input[type="month"]').value, '2026-12');
  for (let version = 3; version <= 5; version++) {
    c = {...c, version};
    await render(false);
    assert.equal(forms().length, 1, 'Repeated updates must not accumulate forms');
    assert.equal(buttons('Confirmar acción').length, 1);
  }
  // Moving to Académica must remove both the budget form and its submit button.
  c = {...c, version: 6, stage: 'academica', pending: false};
  await render(false);
  assert.equal(forms().length, 0);
  assert.equal(buttons('Guardar cálculo docente').length, 0);
  assert.equal(buttons('Confirmar acción').length, 0);
  assert.equal(buttons('Guardar datos bancarios').length, 0);
  assert.equal(buttons('Guardar formulario bancario').length, 1);
});

test('elaboration removes a prepared PDF immediately and sends the final selection once', async t => {
  const render = await detailHarness(t);
  const ctx = {
    user: {role: 'personas'}, specialties: {}, roles: {personas: 'Gestión de Personas'},
    stages: [['elaboracion', 'Elaboración del convenio', 'personas']],
  };
  const c = {
    id: 7, number: 'CH/0001/2026', provider: 'Persona ficticia', unit: 'Unidad ficticia',
    stage: 'elaboracion', version: 1, pending: true, can_elaborate:true, analyst:'Analista actual',
    data: {}, consultations: [], installments: [], documents: [], events: [],
    valid_stage_document_kinds: ['convenio', 'declaracion_simple'],
  };
  const complete = () => [...document.querySelectorAll('button')]
    .find(button => button.textContent === 'Completar elaboración');
  const sent=[];
  await render(ctx,c,false,data=>sent.push(data));
  assert.equal(document.querySelectorAll('input[type="file"]').length,3);
  assert.match(document.body.textContent,/2 de 3/);
  assert.equal(complete().disabled,true);
  assert.equal([...document.querySelectorAll('button')].some(button=>button.textContent==='Subir PDF'),false);

  const input=document.querySelector('input[name="declaracion_consanguinidad"]');
  const file=new window.File(['%PDF-1.4'],'declaracion.pdf',{type:'application/pdf'});
  const selectFile=selected=>selectPdf(input,selected);
  await selectFile(new window.File(['texto'],'declaracion.txt',{type:'text/plain'}));
  assert.equal(complete().disabled,true);
  assert.ok(input.closest('.pdf-attachment').querySelector('[role="alert"]'));
  await selectFile(file);
  assert.match(document.body.textContent,/3 de 3/);
  const row=input.closest('.pdf-attachment.ready');
  assert.match(row.textContent,/Listo para guardar/);
  await act(async()=>row.querySelector('.quitar-pdf').click());
  assert.match(document.body.textContent,/2 de 3/);
  assert.match(row.textContent,/Adjuntar PDF/);
  assert.doesNotMatch(row.textContent,/declaracion.pdf/);
  assert.equal(document.querySelectorAll('[role="alert"], dialog[open]').length,0);
  assert.deepEqual(sent,[]);
  await selectFile(file);

  const agreement=complete().form.querySelector('input[maxlength="80"]');
  await act(async()=>{
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(agreement,'C-001');
    agreement.dispatchEvent(new window.Event('input',{bubbles:true}));
    const note=complete().form.querySelector('textarea');
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(note,'Legajo listo');
    note.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  assert.equal(complete().disabled,false);
  await act(async()=>complete().click());
  assert.equal(sent.length,1);
  assert.equal(sent[0].get('declaracion_consanguinidad').name,'declaracion.pdf');
  assert.deepEqual(JSON.parse(sent[0].get('data')),{version:1,agreement:'C-001',note:'Legajo listo'});
});

test('cancellation shows a warning and requires a reason before confirmation', async t => {
  const render=await detailHarness(t);
  // jsdom does not implement native modal methods.
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const ctx={user:{role:'personas'},specialties:{},roles:{personas:'Gestión de Personas'},
    stages:[['documental','Revisión documental','secretaria_dea']]};
  const c={id:9,number:'CH/0009/2026',provider:'Ejemplo',unit:'Unidad',stage:'documental',
    version:1,pending:false,can_cancel:true,data:{},consultations:[],installments:[],documents:[],events:[]};
  const sent=[];
  await render(ctx,c,false,data=>{sent.push(data);return true;});
  await act(async()=>document.querySelector('.cancel-expediente').click());
  const dialog=document.querySelector('dialog[open]');
  const confirm=dialog.querySelector('button[type="submit"], .confirmar-cancelacion');
  const field=dialog.querySelector('textarea');
  assert.match(dialog.textContent,/La solicitud quedará cancelada y saldrá de la bandeja activa/);
  assert.equal(confirm.disabled,true);
  async function fill(value){
    await act(async()=>{
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(field,value);
      field.dispatchEvent(new window.Event('input',{bubbles:true}));
    });
  }
  await fill('   ');
  assert.equal(confirm.disabled,true);
  assert.deepEqual(sent,[]);
  await fill(' Solicitud duplicada ');
  assert.equal(confirm.disabled,false);
  await act(async()=>confirm.click());
  assert.deepEqual(sent,[{action:'cancel',note:'Solicitud duplicada',confirmed:true}]);
  assert.equal(dialog.open,false);
});

test('the visible case progress distinguishes current, returned, cancelled and closed stages', async t => {
  const render=await detailHarness(t);
  const ctx={user:{role:'academica'},roles:{},specialties:{},stages:[
    ['intake','Solicitud y antecedentes','requirente'],
    ['academica','Dirección Académica','academica'],
    ['pago','Pago y cierre','contabilidad'],
  ]};
  const c={id:10,number:'SIT-DEMO',provider:'Ejemplo',unit:'Unidad',stage:'academica',
    stage_since:'2026-12-04T15:11:00Z',version:1,pending:false,data:{},
    consultations:[{decision:'pending'}],installments:[],documents:[],events:[]};
  const progress=()=>document.querySelector('.case-progress');
  const steps=()=>progress().querySelector('ol');
  const current=()=>steps().querySelector('[aria-current="step"]');
  const completed=()=>steps().querySelectorAll('.done').length;

  await render(ctx,c);
  assert.equal(steps().children.length,3);
  assert.equal(completed(),1);
  assert.match(current().textContent,/Dirección Académica/);
  assert.match(progress().textContent,/1 consulta\(s\) pendiente\(s\)/);
  const toggle=progress().querySelector('button');
  await act(async()=>toggle.click());
  assert.equal(toggle.getAttribute('aria-expanded'),'true');

  await render(ctx,{...c,stage:'intake',returned_from:'academica'});
  assert.equal(completed(),0);
  assert.match(current().textContent,/Solicitud y antecedentes/);
  assert.match(progress().textContent,/Devuelto a la unidad/);

  await render(ctx,{...c,cancelled_at:c.stage_since});
  assert.equal(completed(),1);
  assert.equal(current(),null);
  assert.match(steps().querySelector('.cancelled').textContent,/Etapa al cancelar/);

  await render(ctx,{...c,stage:'pago',closed_at:c.stage_since});
  assert.equal(completed(),3);
  assert.equal(current(),null);
  assert.match(progress().textContent,/Finalizado/);
});

test('history numbers events from the first action while keeping the newest first', async t => {
  const render=await detailHarness(t);
  const ctx={user:{role:'academica'},roles:{},specialties:{},stages:[
    ['intake','Solicitud y antecedentes','requirente'],
    ['documental','Revisión documental DEA','secretaria_dea'],
  ]};
  const event={actor:'Unidad de ejemplo',created_at:'2026-12-04T15:11:00Z',origin:'intake',destination:'documental'};
  const first={...event,action:'Solicitud ingresada'};
  const second={...event,action:'Documento adjuntado',note:'Memorando de ejemplo'};
  const c={id:11,number:'SIT-DEMO',provider:'Ejemplo',unit:'Unidad',stage:'documental',
    stage_since:event.created_at,version:1,pending:false,data:{},
    consultations:[],installments:[],documents:[],events:[second,first]};

  await render(ctx,c);
  await act(async()=>[...document.querySelectorAll('.tabs button')].find(button=>button.textContent==='Historial').click());
  const entries=()=>[...document.querySelectorAll('.case-history-entry')].map(entry=>[
    entry.querySelector('.case-history-number').textContent,
    entry.querySelector('strong').textContent,
  ]);
  assert.deepEqual(entries(),[['2','Documento adjuntado'],['1','Solicitud ingresada']]);
  assert.match(document.querySelector('.case-history-entry').textContent,/Memorando de ejemplo/);

  await render(ctx,{...c,version:2,events:[{...event,action:'Etapa completada'},second,first]});
  assert.deepEqual(entries(),[['3','Etapa completada'],['2','Documento adjuntado'],['1','Solicitud ingresada']]);
});

test('stage PDF fields show every document and submit the selected files with the advance', async t => {
  const render = await detailHarness(t);
  const ctx={user:{role:'requirente'},roles:{},specialties:{},stages:[['boletas','Boleta e informe','requirente']]};
  const c={id:12,number:'SIT-DEMO',provider:'Ejemplo',unit:'Unidad',stage:'boletas',
    version:1,pending:true,can_upload_bank:true,bank_form_present:false,data:{},
    consultations:[],installments:[{id:3,month:'2026-12',amount:5000}],active_installment:3,
    required_payment_documents:['certificado_cuota','boleta'],documents:[],events:[]};
  const sent=[];
  await render(ctx,c,false,data=>sent.push(data));
  const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
  const field=name=>document.querySelector('input[type="file"][name="'+name+'"]');
  const confirm=button('Confirmar acción');
  assert.equal(confirm.disabled,true);
  assert.equal(button('Subir documento'),undefined);
  assert.equal(document.querySelector('select[name="kind"]'),null);
  assert.deepEqual([...document.querySelectorAll('input[type=file]')].map(input=>input.name).sort(),
    ['boleta','certificado_cuota','formulario_bancario']);
  const pdf=name=>new window.File(['%PDF-1.4'],name);
  await selectPdf(field('formulario_bancario'),pdf('banco.pdf'));
  await selectPdf(field('boleta'),pdf('boleta.pdf'));
  await selectPdf(field('certificado_cuota'),pdf('certificado.pdf'));
  assert.equal(confirm.disabled,false);
  await act(async()=>field('boleta').closest('.ready').querySelector('.quitar-pdf').click());
  assert.equal(confirm.disabled,true);
  assert.deepEqual(sent,[]);
  await selectPdf(field('boleta'),pdf('boleta.pdf'));
  await act(async()=>confirm.click());
  assert.equal(sent.length,1);
  assert.equal(sent[0].get('formulario_bancario').name,'banco.pdf');
  assert.equal(sent[0].get('boleta').name,'boleta.pdf');
  assert.equal(sent[0].get('certificado_cuota').name,'certificado.pdf');
  assert.equal(JSON.parse(sent[0].get('data')).version,1);
  assert.equal(JSON.parse(sent[0].get('data')).action,'advance');

  await render(ctx,{...c,version:2,pending:false,bank_form_present:true,
    documents:[{kind:'formulario_bancario',name:'banco.pdf'}]},false,undefined,data=>sent.push(data));
  const bank=button('Guardar formulario bancario');
  assert.match(bank.form.querySelector('.ready').textContent,/banco\.pdf.*PDF guardado/);
  await selectPdf(bank.form.querySelector('[type=file]'),pdf('banco-nuevo.pdf'));
  await act(async()=>bank.click());
  assert.equal(sent[1].get('kind'),'formulario_bancario');
  assert.equal(sent[1].get('file').name,'banco-nuevo.pdf');
});

test('payment only submits date and installment within the server window', async t => {
  const render=await detailHarness(t);
  const ctx={user:{role:'contabilidad'},roles:{contabilidad:'Contabilidad'},specialties:{},
    stages:[['pago','Pago y cierre','contabilidad']]};
  const installments=[{id:3,month:'2027-10',amount:90000},{id:4,month:'2027-11',amount:105000},
    {id:5,month:'2027-12',amount:125000}];
  const c={id:12,number:'SIT-DEMO',provider:'Ejemplo',unit:'Unidad',stage:'pago',
    version:1,pending:true,data:{start:'2024-10-01'},payment_window:{min:'2026-10-17',max:'2026-12-17'},consultations:[],
    installments,active_installment:3,documents:[],events:[]};
  const current=()=>document.querySelector('.case-action-installment dd').textContent;
  const dateInput=()=>document.querySelector('input[type=date]');
  await render(ctx,c);
  assert.match(document.body.textContent,/Falta el formulario bancario firmado/);
  assert.equal(document.querySelector('.action-form button.primary').disabled,true);
  assert.equal(document.querySelector('.action-form input[type=checkbox]'),null);
  c.documents=[{kind:'formulario_bancario',id:8},{kind:'formulario_bancario',id:7}];
  const calls=[];
  await render(ctx,{...c,version:2},false,data=>calls.push(data));
  assert.equal(document.querySelector('.action-form a').getAttribute('href'),'/api/documents/8/');
  assert.equal(document.querySelector('.action-form input[type=checkbox],.action-form input[type=file],.action-form textarea'),null);
  assert.equal(current(),'Cuota 1 de 3 · Octubre 2027');
  assert.equal(dateInput().min,'2026-10-17');
  assert.equal(dateInput().max,'2026-12-17');
  assert.equal(dateInput().value,'2026-12-17');
  await act(async()=>dateInput().form.requestSubmit());
  assert.deepEqual(calls,[{action:'pay',installment:3,paid_on:'2026-12-17'}]);
  dateInput().value='2026-10-16';
  assert.equal(dateInput().validity.rangeUnderflow,true);
  dateInput().value='2026-12-18';
  assert.equal(dateInput().validity.rangeOverflow,true);
  const setDate=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
  await act(async()=>{
    setDate.call(dateInput(),'2026-10-17');
    dateInput().dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  assert.equal(dateInput().checkValidity(),true);
  await act(async()=>dateInput().form.requestSubmit());
  assert.deepEqual(calls.at(-1),{action:'pay',installment:3,paid_on:'2026-10-17'});

  await render(ctx,{...c,version:2,active_installment:4,
    installments:[{...installments[0],paid_on:'2024-10-01'},...installments.slice(1)]});
  assert.equal(current(),'Cuota 2 de 3 · Noviembre 2027');

  await render(ctx,{...c,version:3,data:{start:'2099-10-01'},payment_window:{min:'2099-10-01',max:'2026-12-17'}});
  assert.equal(dateInput().value,'');
  assert.equal(dateInput().disabled,true);
  assert.match(dateInput().closest('label').textContent,/desde el 01\/10\/2099/);
  assert.equal(document.querySelector('.action-form button.primary').disabled,true);

  await render(ctx,{...c,version:4,legacy_payment:true});
  assert.equal(current(),'Selecciona la cuota a registrar');
  await act(async()=>document.querySelector('input[name=payment-installment][value="5"]').click());
  assert.equal(current(),'Cuota 3 de 3 · Diciembre 2027');
});

test('the avatar opens the session options and closes them on Escape or selection', async t => {
  const render=await detailHarness(t,'AccountMenu');
  const selections=[];
  await render({name:'Nombre Ficticio',role:'Dirección DEA',
    onProfile:()=>selections.push('profile'),onExit:()=>selections.push('exit')});
  const trigger=document.querySelector('.session-avatar');
  const options=document.querySelector('.session-options');
  assert.equal(options.hidden,true);
  assert.equal(trigger.textContent,'NF');
  await act(async()=>trigger.click());
  assert.equal(trigger.getAttribute('aria-expanded'),'true');
  assert.equal(options.hidden,false);
  const [profile,exit]=options.querySelectorAll('button');
  assert.equal(profile.textContent,'Ver perfil');
  assert.equal(exit.textContent,'Cerrar sesión');
  await act(async()=>{
    profile.focus();
    profile.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  });
  assert.equal(options.hidden,true);
  assert.equal(document.activeElement,trigger);
  await act(async()=>{trigger.click();profile.click()});
  await act(async()=>{trigger.click();exit.click()});
  assert.equal(options.hidden,true);
  assert.deepEqual(selections,['profile','exit']);
});

test('shows current consultation results beside the Academic decision', async t=>{
  const render=await detailHarness(t);
  const ctx={user:{role:'academica'},roles:{},specialties:{extension:'Extensión',pregrado:'Pregrado'},
    stages:[['academica','Dirección Académica','academica']]};
  const c={id:19,number:'PRUEBA',provider:'Ejemplo',unit:'Unidad',stage:'academica',version:1,pending:true,
    stage_since:'2026-12-04T15:00:00Z',data:{},installments:[],documents:[],events:[],
    consultations:[
      {id:1,specialty:'extension',decision:'observed',created_at:'2026-12-04T14:00:00Z',answer:'Respuesta anterior'},
      {id:2,specialty:'extension',decision:'approved',created_at:'2026-12-04T16:00:00Z',answer:'Visto conforme'},
      {id:3,specialty:'pregrado',decision:'pending',created_at:'2026-12-04T17:00:00Z'},
    ]};
  await render(ctx,c);
  const panel=document.querySelector('.action-panel .consultation-results');
  assert.match(panel.textContent,/Extensión.*Visto bueno.*Visto conforme/);
  assert.match(panel.textContent,/Pregrado.*Pendiente de respuesta/);
  assert.doesNotMatch(panel.textContent,/Respuesta anterior/);
});

test('request list displays partial payments and the final state', async t=>{
  const render=await detailHarness(t,'List');
  const ctx={user:{role:'requirente'},specialties:{},stages:[['boletas','Boleta','requirente'],['pago','Pago y cierre','contabilidad']]};
  const row={id:3,number:'PRUEBA',provider:'Ejemplo',unit:'Unidad',stage:'boletas',approved_at:'2026-12-04T15:00:00Z',amount:10000,installment_count:6,paid_installment_count:1};
  await render({ctx,rows:[row,{...row,id:4,number:'PRUEBA-FINAL',stage:'closed',closed_at:row.approved_at,paid_installment_count:6}],
    inbox:false,open:()=>{}});
  const [partial,complete]=document.querySelectorAll('tbody tr');
  assert.match(partial.textContent,/1 de 6 cuotas pagadas/);
  assert.match(complete.textContent,/Finalizado.*6 de 6 cuotas pagadas/);
});

test('Extension points to Decanato and the dean sees a pending approval before elaboration',async t=>{
  const render=await detailHarness(t);
  const ctx={user:{role:'extension'},specialties:{extension:'Extensión'},
    roles:{academica:'Dirección Académica',decanato:'Decanato',personas:'Gestión de Personas'},
    stages:[['academica','Dirección Académica','academica'],['decanato','Decanato','decanato'],
      ['elaboracion','Elaboración del convenio','personas']]};
  const c={id:10,number:'CH-10',version:1,stage:'academica',pending:true,
    data:{},events:[],installments:[],documents:[],consultations:[{id:1,specialty:'extension',decision:'pending'}]};
  await render(ctx,c);
  assert.match(document.querySelector('.action-panel').textContent,/Extensión envía el expediente a Decanato/);
  await render({...ctx,user:{role:'decanato'}},{...c,stage:'decanato',version:2,
    consultations:[{...c.consultations[0],decision:'approved'}]});
  assert.match(document.querySelector('.case-progress-steps .current').textContent,/Decanato/);
  assert.equal(document.querySelector('.skipped'),null);
  assert.match(document.querySelector('.action-panel').textContent,/Devolver con observaciones/);
  assert.doesNotMatch(document.body.textContent,/Asignar expediente/);
});

test('Personas can assign or reassign an analyst',async t=>{
  const render=await detailHarness(t);
  const ctx={user:{role:'personas'},specialties:{},roles:{personas:'Gestión de Personas'},
    stages:[['presupuesto','Presupuesto','direccion_dea'],['academica','Dirección Académica','academica'],
      ['decanato','Decanato','decanato'],['elaboracion','Elaboración del convenio','personas']]};
  const c={id:1,number:'CH-1',stage:'elaboracion',pending:true,version:1,skipped_dean:true,can_assign:true,
    data:{},events:[],installments:[],consultations:[],documents:[],analysts:[{id:1,name:'Ana'},{id:2,name:'Juan'}]};
  const calls=[];
  await render(ctx,c,false,x=>calls.push(x));
  assert.match(document.querySelector('.skipped').textContent,/Decanato.*No aplica/);
  assert.match(document.body.textContent,/siguió el flujo anterior/);
  assert.match(document.querySelector('.case-progress-summary').textContent,/2 de 3/);
  assert.doesNotMatch(document.body.textContent,/Tomar expediente/);
  assert.equal(document.querySelectorAll('input[type=file]').length,0);
  const select=document.querySelector('.action-panel select');
  assert.equal(select.value,'');
  await act(async()=>{select.value='2';select.dispatchEvent(new window.Event('change',{bubbles:true}))});
  await act(async()=>{select.form.requestSubmit()});
  assert.deepEqual(calls,[{action:'assign',analyst_id:2}]);
  await render(ctx,{...c,analyst:'Juan',analyst_id:2,version:2,pending:false,can_elaborate:false});
  assert.match(document.body.textContent,/Reasignar expediente/);
  assert.equal(document.querySelector('option[value="2"]'),null);
  await render(ctx,{...c,analyst:'Ana',analyst_id:1,version:3,can_elaborate:true});
  assert.equal(document.querySelectorAll('input[type=file]').length,3);
});

test('authority signature is confirmed without a PDF',async t=>{
  const render=await detailHarness(t);
  const ctx={user:{role:'personas'},specialties:{},roles:{personas:'Gestión de Personas'},
    stages:[['firma_autoridad','En proceso de firma de autoridad','personas']]};
  const calls=[];
  await render(ctx,{id:1,number:'CH-1',stage:'firma_autoridad',pending:true,approval_route:'internal',
    data:{},events:[],installments:[],consultations:[],documents:[],version:1},false,x=>calls.push(x));
  assert.match(document.querySelector('.case-progress-title').textContent,/En proceso de firma de autoridad/);
  assert.equal(document.querySelector('input[type=file]'),null);
  await act(async()=>document.querySelector('.action-form').requestSubmit());
  assert.equal(calls[0].action,'advance');
});

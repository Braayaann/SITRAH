import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React, {act, useState, useEffect, useRef} from 'react';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';

async function detailHarness(t) {
  const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
  const previous = {};
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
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
  const {code} = await transformWithEsbuild(source, 'main.jsx', {jsx: 'transform'});
  const Detail = new Function('React', 'useState', 'useEffect', 'useRef',
    code + '\nreturn Detail;')(React, useState, useEffect, useRef);
  const noop = () => {};
  return (ctx, c, busy = false) => act(async () => {
    root.render(React.createElement(Detail, {
      ctx, c, busy, back: noop, reload: noop, correct: noop, action: noop, upload: noop,
    }));
  });
}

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
    version: 1, pending: true, amount: null, bank: {}, can_edit_bank: true,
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
  assert.equal(buttons('Guardar datos bancarios').length, 1);
});

test('elaboration shows all three PDF inputs and enables completion only when all are valid', async t => {
  const render = await detailHarness(t);
  const ctx = {
    user: {role: 'personas'}, specialties: {}, roles: {personas: 'Gestión de Personas'},
    stages: [['elaboracion', 'Elaboración del convenio', 'personas']],
  };
  const c = {
    id: 7, number: 'CH/0001/2026', provider: 'Persona ficticia', unit: 'Unidad ficticia',
    stage: 'elaboracion', version: 1, pending: true, bank: null,
    data: {}, consultations: [], installments: [], documents: [], events: [],
    valid_stage_document_kinds: ['convenio', 'declaracion_simple'],
  };
  const complete = () => [...document.querySelectorAll('button')]
    .find(button => button.textContent === 'Completar elaboración');
  await render(ctx, c);
  assert.equal(document.querySelectorAll('input[type="file"]').length, 3);
  assert.match(document.body.textContent, /2 de 3/);
  assert.equal(complete().disabled, true);
  await render(ctx, {...c, version: 2,
    valid_stage_document_kinds: [...c.valid_stage_document_kinds, 'declaracion_consanguinidad']});
  assert.match(document.body.textContent, /3 de 3/);
  assert.equal(complete().disabled, false);
});

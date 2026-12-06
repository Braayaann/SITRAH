import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React,{act,useEffect,useState} from 'react';
import {JSDOM} from 'jsdom';
import {transformWithEsbuild} from 'vite';

test('statistics shows all three measures and reloads for the selected year', async t => {
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/'});
  const values={window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true};
  const previous=Object.fromEntries(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  Object.assign(globalThis,values);
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.getElementById('root'));
  t.after(async ()=>{
    await act(async()=>root.unmount());
    dom.window.close();
    for(const [key,descriptor] of Object.entries(previous)){
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  });

  const source=readFileSync(new URL('./StatisticsDashboard.jsx',import.meta.url),'utf8')
    .replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
  const {code}=await transformWithEsbuild(source,'StatisticsDashboard.jsx',{jsx:'transform'});
  const Dashboard=new Function('React','useState','useEffect',code+'\nreturn StatisticsDashboard;')(React,useState,useEffect);
  const answers=[];
  const stats={count:1,median_days:4,p90_days:10};
  const api=async path=>{
    answers.push(path);
    return {
      year:path.endsWith('2025')?2025:2026,current_year:2026,years:[2026,2025],
      from_date:path.endsWith('2025')?'2025-01-01':'2026-01-01',
      to_date:path.endsWith('2025')?'2025-12-31':'2026-12-06',as_of:'2026-12-06T15:00:00Z',
      backlog:[{stage:'documental',count:2,oldest_days:3,oldest_since:'2026-12-03T15:00:00Z'}],
      durations:{stages:[{stage:'documental',...stats}],closed:stats,
        routes:[{route:'internal',approval:stats,closed:stats}]},
      returns:{count:1,cases:1,reason_groups:1,stages:[{stage:'documental',count:1}],
        reasons:[{stage:'documental',reason:'Revisar glosa',count:1}]},
    };
  };
  await act(async()=>root.render(React.createElement(Dashboard,{
    api,stages:[['documental','Revisión documental']],stamp:value=>value.slice(0,10),
  })));
  for(const text of ['Pendientes por etapa','Tiempos de tramitación','Devoluciones por etapa y motivo','Plazo del 90 %','Revisar glosa']){
    assert.ok(document.body.textContent.includes(text));
  }
  const figure=document.querySelector('.statistics-time-chart');
  const measure=figure.querySelector('select');
  const bars=figure.querySelectorAll('.statistics-time-list li .statistic-bar > div');
  assert.equal(bars.length,1);
  assert.equal(measure.value,'median_days');
  assert.match(figure.querySelector('li').textContent,/4 días/);
  assert.equal(bars[0].style.width,'40%');
  await act(async()=>{
    measure.value='p90_days';
    measure.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  assert.match(figure.querySelector('li').textContent,/10 días/);
  assert.equal(bars[0].style.width,'100%');

  const select=document.querySelector('.statistics-controls select');
  await act(async()=>{
    assert.equal(select.value,'2026');
    select.value='2025';
    select.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  assert.match(document.body.textContent,/Pendientes al cierre del año/);
  assert.equal(document.querySelector('.statistics-time-chart select').value,'p90_days');
  assert.deepEqual(answers,['manage/statistics/','manage/statistics/?year=2025']);
});

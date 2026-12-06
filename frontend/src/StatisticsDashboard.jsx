import React,{useEffect,useState} from 'react';

const numeric = new Intl.NumberFormat('es-CL',{maximumFractionDigits:2});
const dates = new Intl.DateTimeFormat('es-CL',{dateStyle:'medium',timeZone:'UTC'});
const dateOnly = value => dates.format(new Date(value+'T00:00:00Z'));
const number = value => value==null?'—':numeric.format(value);
const routes = {internal:'Aprobación interna',comptroller:'Contraloría',legacy:'Vía sin registrar'};

function Backlog({rows,label,stamp,historical}) {
  const largest = Math.max(1,...rows.map(row=>row.count));
  return <section className="panel pad">
    <h2>Pendientes por etapa</h2>
    <p className="muted">{historical?'Pendientes al 31 de diciembre, según el historial de cada expediente.':'Estado actual, con la antigüedad del expediente que lleva más tiempo en cada etapa.'}</p>
    <div className="table-wrap"><table>
      <thead><tr><th scope="col">Etapa</th><th scope="col">Pendientes</th><th scope="col">Mayor antigüedad</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.stage}>
        <th scope="row">{label(row.stage)}</th>
        <td><div className="statistic-volume">
          <span>{number(row.count)}</span>
          <div className="statistic-bar" aria-hidden="true"><div style={{width:(100*row.count/largest)+'%'}}/></div>
        </div></td>
        <td>{row.oldest_since?<>{number(row.oldest_days)} días<small>Desde {stamp(row.oldest_since)}</small></>:'—'}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function TimeByStage({stages,label,measure,onMeasure}) {
  const measured=stages.filter(row=>row.count>0);
  if(measured.length===0)return <p className="muted">Sin tiempos por etapa registrados en el año seleccionado.</p>;

  const largest=Math.max(1,...measured.map(row=>row.p90_days));
  const scale=Math.ceil(largest/2)*2;
  return <figure className="statistics-time-chart" aria-labelledby="statistics-time-title">
    <h3 id="statistics-time-title">Días por etapa</h3>
    <label className="field">Medida de tiempo
      <select value={measure} aria-controls="statistics-time-values"
        onChange={event=>onMeasure(event.target.value)}>
        <option value="median_days">Mediana</option>
        <option value="p90_days">Plazo del 90 %</option>
      </select>
    </label>
    <ul className="statistics-time-list" id="statistics-time-values" aria-label="Días transcurridos por etapa">
      {measured.map(row=><li className="statistics-time-row" key={row.stage}>
        <span>{label(row.stage)}</span>
        <div className="statistic-bar" aria-hidden="true">
          <div style={{width:(row[measure]/scale*100)+'%'}}/>
        </div>
        <strong>{number(row[measure])} días</strong>
      </li>)}
    </ul>
    <div className="statistics-time-row" aria-hidden="true">
      <span/>
      <div className="statistics-time-axis"><span>0</span><span>{number(scale/2)}</span><span>{number(scale)}</span></div>
    </div>
  </figure>;
}

function Durations({data,label,measure,onMeasure}) {
  return <section className="panel pad">
    <h2>Tiempos de tramitación</h2>
    <p className="muted">Días transcurridos. La mediana indica en cuántos días terminó la mitad de los pasos de una etapa. El plazo del 90 % indica en cuántos días terminó al menos el 90 % de esos pasos.</p>
    <TimeByStage stages={data.stages} label={label} measure={measure} onMeasure={onMeasure}/>
    <div className="table-wrap"><table>
      <thead><tr><th scope="col">Etapa</th><th scope="col">Salidas de la etapa</th><th scope="col">Mediana</th><th scope="col">Plazo del 90 %</th></tr></thead>
      <tbody>{data.stages.map(row=><tr key={row.stage}>
        <th scope="row">{label(row.stage)}</th><td>{number(row.count)}</td>
        <td>{number(row.median_days)}</td><td>{number(row.p90_days)}</td>
      </tr>)}</tbody>
    </table></div>
    <h3>Tiempo por vía de aprobación</h3>
    <div className="table-wrap"><table>
      <thead><tr><th scope="col">Vía</th><th scope="col">Mediana en etapa 9</th><th scope="col">Mediana de ingreso a cierre</th></tr></thead>
      <tbody>{data.routes.filter(row=>row.route!=='legacy'||row.approval.count||row.closed.count).map(row=><tr key={row.route}>
        <th scope="row">{routes[row.route]}</th>
        <td>{number(row.approval.median_days)}<small>{number(row.approval.count)} aprobaciones con tiempo registrado</small></td>
        <td>{number(row.closed.median_days)}<small>{number(row.closed.count)} convenios cerrados</small></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function Returns({data,label}) {
  const largest = Math.max(1,...data.stages.map(row=>row.count));
  return <section className="panel pad">
    <h2>Devoluciones por etapa y motivo</h2>
    {data.count===0?<p className="muted">Sin devoluciones registradas en el período.</p>:<>
      <ul className="statistic-stage-list">
        {data.stages.map(row=><li key={row.stage}>
          <span>{label(row.stage)}</span>
          <div className="statistic-bar" aria-hidden="true"><div style={{width:(100*row.count/largest)+'%'}}/></div>
          <strong>{number(row.count)}</strong>
        </li>)}
      </ul>
      <h3>Motivos más frecuentes</h3>
      <p className="muted">{data.reason_groups>20?'Primeros 20 motivos. ':''}Se agrupan textos iguales por etapa, equiparando espacios y mayúsculas.</p>
      <div className="table-wrap"><table>
        <thead><tr><th scope="col">Etapa que devuelve</th><th scope="col">Motivo registrado</th><th scope="col">Devoluciones</th></tr></thead>
        <tbody>{data.reasons.map(row=><tr key={JSON.stringify([row.stage,row.reason])}>
          <th scope="row">{label(row.stage)}</th><td className="statistic-reason">{row.reason}</td><td>{number(row.count)}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}

export default function StatisticsDashboard({api,stages,stamp}) {
  const [year,setYear]=useState(''),[refresh,setRefresh]=useState(0);
  const [measure,setMeasure]=useState('median_days');
  const [result,setResult]=useState({data:null,error:'',loading:true});
  useEffect(()=>{
    let current=true;
    api('manage/statistics/'+(year?'?year='+year:'')).then(data=>{
      if(current)setResult({data,error:'',loading:false});
    }).catch(error=>{
      if(current)setResult(previous=>({...previous,error:error.message,loading:false}));
    });
    return ()=>{current=false};
  },[api,year,refresh]);

  const {error,loading}=result;
  const data=loading||error?null:result.data;
  const historical=data&&data.year<data.current_year;

  function beginLoad(){
    setResult(previous=>({...previous,error:'',loading:true}));
  }
  const label=key=>stages.find(stage=>stage[0]===key)?.[1]||key;

  return <div className="statistics-dashboard">
    <div className="heading"><div><h1>Estadísticas de tramitación</h1>
      {data&&<p>{dateOnly(data.from_date)} al {dateOnly(data.to_date)} · Actualizado {stamp(data.as_of)}</p>}
    </div></div>
    <div className="statistics-controls">
      <label className="field">Año
        <select value={year||result.data?.current_year||''} disabled={!result.data}
          onChange={event=>{beginLoad();setYear(event.target.value)}}>
          {!result.data&&<option value="">Año actual</option>}
          {result.data?.years.map(option=><option key={option} value={option}>
            {option}{option===result.data.current_year?' (actual)':''}
          </option>)}
        </select>
      </label>
      <button onClick={()=>{beginLoad();setRefresh(value=>value+1)}}>Actualizar</button>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!data&&!error&&<p role="status">Cargando estadísticas…</p>}
    {data&&<>
      <div className="stats statistics-summary">
        <div className="stat"><span>{historical?'Pendientes al cierre del año':'Pendientes ahora'}</span><b>{number(data.backlog.reduce((total,row)=>total+row.count,0))}</b></div>
        <div className="stat"><span>Mediana de ingreso a cierre</span><b>{number(data.durations.closed.median_days)}</b>
          <small>Días · {number(data.durations.closed.count)} convenios cerrados</small></div>
        <div className="stat"><span>Devoluciones del período</span><b>{number(data.returns.count)}</b>
          <small>{number(data.returns.cases)} expedientes</small></div>
      </div>
      <Backlog rows={data.backlog} label={label} stamp={stamp} historical={historical}/>
      <Durations data={data.durations} label={label} measure={measure} onMeasure={setMeasure}/>
      <Returns data={data.returns} label={label}/>
    </>}
  </div>;
}

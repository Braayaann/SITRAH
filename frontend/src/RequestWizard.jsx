import React,{useRef,useState} from 'react';
import PdfAttachment from './PdfAttachment.jsx';
import SuggestedInput from './SuggestedInput.jsx';
import PhoneInput from './PhoneInput.jsx';
import {HISTORY_FIELDS} from './form-suggestions.js';
import {formatRut,PLACEHOLDERS} from './input-format.js';
import {ACTIVITIES,CERTIFICATES,HIERARCHY,MONTHS,NO_ACADEMIC_CERTIFICATE,clp,initialData,isTeaching,sectionError,stepsFor,submissionData,today} from './request-form.js';

const labels={requester:'Nombre del solicitante responsable',position:'Cargo del solicitante',contact:'Correo de contacto',requester_phone:'Teléfono o anexo de contacto',provider:'Nombre completo del prestador',identifier:'RUT del prestador',email:'Correo del prestador',address:'Dirección: calle y número',locality:'Comuna y ciudad',provider_phone:'Teléfono del prestador',nationality:'Indica la nacionalidad',start:'Fecha de inicio del convenio',end:'Fecha de término del convenio',weekly_hours:'Horas semanales',total_hours:'Horas totales del convenio',lective_hours:'Horas lectivas / directas totales',non_lective_hours:'Horas no lectivas / indirectas totales',supervisor:'Nombre del supervisor responsable',supervisor_identifier:'RUT del supervisor',service_location:'Localidad de prestación del servicio',work:'Labor específica a realizar',justification:'Objetivo / justificación',cost_center:'Centro de costo',amount:'Monto total bruto del convenio',travel_reason:'Detalle de viáticos',public_entity:'Institución del vínculo vigente',public_duties:'Cargo o labor del vínculo vigente',public_hours:'Horas semanales del vínculo vigente',public_schedule:'Jornada y horario del vínculo vigente',public_period:'Período del vínculo vigente',remarks:'Observaciones adicionales',summer_reason:'Justificación de labores en enero o febrero'};
const docs=[['memo','Memorando o carta de autorización firmada'],['cv','Currículum vitae'],['identidad','Cédula por ambos lados o pasaporte vigente'],['titulo','Certificado de título, grado, alumno regular o afín (opcional)'],['experticia','Certificado de experticia'],['formulario_bancario','Formulario bancario firmado (opcional al ingresar)'],['otros','Otros documentos (opcional)']];
const requiredPdf=kind=>!['otros','formulario_bancario','titulo'].includes(kind);

function Field({label,required,wide,children,note,as:Tag='label'}){return <Tag className={'field'+(wide?' wide':'')}>{label}{required&&<span className="required-mark" aria-hidden="true"> *</span>}{children}{note&&<small>{note}</small>}</Tag>}

export default function RequestWizard({ctx,item,busy,submit,cancel}){
 const [data,setData]=useState(()=>initialData(ctx,item)),[step,setStep]=useState(0),[files,setFiles]=useState({}),[message,setMessage]=useState('');
 const form=useRef(null),names=stepsFor(data.category,Boolean(item)),section=names[step],last=step===names.length-1;
 const storedPdf=kind=>item?.documents?.find(doc=>doc.kind===kind);
 const activeDocs=docs.filter(([kind])=>kind!=='titulo'||data.certificate_type!==NO_ACADEMIC_CERTIFICATE);
 const checkingPdf=activeDocs.some(([kind])=>files[kind]?.checking);
 function change(key,value){setData(d=>{
  const next={...d,[key]:value};
  if(key==='nationality_choice'){next.nationality=value==='Chilena'?'Chilena':'';next.chilean_id=value==='Chilena'?'sí':'';next.identity_type='rut';}
  if(key==='chilean_id')next.identity_type=value==='no'?'passport':'rut';
  return next;
 });setMessage('');}
 function input(key,{type='text',required=true,wide=false,note,...attrs}={}){
  if(['provider_phone','requester_phone'].includes(key))return <Field key={key} as="div" label={labels[key]} required={required} wide={wide} note={note||'Selecciona el país. El prefijo se guarda junto con el número.'}><PhoneInput name={key} label={labels[key]} required={required} value={data[key]??''} onChange={e=>change(key,e.target.value)} maxLength={100} {...attrs}/></Field>;
  const Input=HISTORY_FIELDS.has(key)?SuggestedInput:'input';
  const passport=key==='identifier'&&data.identity_type==='passport';
  const format=key==='supervisor_identifier'||key==='identifier'&&!passport?formatRut:undefined;
  return <Field key={key} label={passport?'Número de pasaporte vigente':labels[key]} required={required} wide={wide} note={note||(key==='locality'?'Escribe al menos dos letras y selecciona una comuna. También puedes indicar otra ciudad si corresponde.':undefined)}><Input name={key} required={required} type={type} value={format?format(data[key]??''):data[key]??''} {...(format?{format}:{})} placeholder={passport?'Ej.: AB1234567':PLACEHOLDERS[key]} onChange={e=>change(key,e.target.value)} maxLength={type==='text'?1000:undefined} {...attrs}/></Field>;
 }
 function select(key,label,options,{required=true,note}={}){return <Field label={label} required={required} note={note}><select name={key} required={required} value={data[key]??''} onChange={e=>change(key,e.target.value)}><option value="">Seleccionar</option>{options.map(option=>{const [v,l]=Array.isArray(option)?option:[option,option];return <option key={v} value={v}>{l}</option>})}</select></Field>}
 function textarea(key){return <Field label={labels[key]} required wide><textarea name={key} rows="3" required maxLength="2500" placeholder={PLACEHOLDERS[key]} value={data[key]||''} onChange={e=>change(key,e.target.value)}/></Field>}
 function visit(target){
  if(target>step){if(!form.current.reportValidity())return;const error=sectionError(section,data);if(error){setMessage(error);return;}}
  setStep(target);setMessage('');
 }
 async function next(e){
  e.preventDefault();const error=sectionError(section,data);if(error){setMessage(error);return;}
  if(!last){visit(step+1);return;}
  // Recheck all sections before sending; changing an earlier answer can invalidate later data.
  for(const name of names){const err=sectionError(name,data);if(err){setStep(names.indexOf(name));setMessage(err);return;}}
  if(checkingPdf)return;
  if(activeDocs.some(([kind])=>files[kind]?.error)){
    setMessage('Revisa los PDF marcados antes de enviar la solicitud.');
    return;
  }
  const missing=activeDocs.filter(([kind])=>requiredPdf(kind)&&!files[kind]?.file&&!storedPdf(kind));
  if(missing.length){
    setMessage('Falta adjuntar: '+missing.map(([,label])=>label).join(', ')+'.');
    return;
  }
  const fd=new FormData();fd.set('data',JSON.stringify(submissionData(data,item)));
  for(const [kind] of activeDocs)if(files[kind]?.file)fd.append(kind,files[kind].file);
  await submit(fd);
 }
 const hours=key=>input(key,{type:'number',min:key==='lective_hours'||key==='non_lective_hours'?0:0.01,max:10000,step:'0.01'});
 return <><div className="heading"><div><span className="eyebrow">CONVENIOS A HONORARIOS</span><h1>{item?'Corregir solicitud':'Nueva solicitud'}</h1><p>Formulario de ingreso de convenios a honorarios.</p></div><span className="badge">{item?'Corrección de antecedentes':'Solicitud y antecedentes'}</span></div>
 <div className="wizard request-wizard"><nav className="panel step-list" aria-label="Secciones del formulario">{names.map((name,i)=><button key={name} type="button" className={(i===step?'current ':'')+(i<step?'complete':'')} aria-current={i===step?'step':undefined} disabled={busy||i>step+1} onClick={()=>visit(i)}><span>{i<step?'✓':i+1}</span>{name}</button>)}</nav>
 <form className="panel wizard-form" ref={form} onSubmit={next}>
 <div className="request-step-heading"><span className="eyebrow">SECCIÓN {step+1} DE {names.length}</span><small>Los campos con * son obligatorios</small></div><h2>{section}</h2><div className="fields">
 {section==='Identificación'&&<><Field label="Unidad requirente" note="Se completa según la cuenta requirente."><input readOnly value={ctx.units.find(u=>u.id===ctx.user.unit)?.name||'Sin unidad asignada'}/></Field><Field label="Fecha de solicitud" note="Asignada automáticamente por el sistema."><input type="date" readOnly value={data.request_date}/></Field>{input('requester')}{input('position')}{input('contact',{type:'email'})}{input('requester_phone',{type:'tel',required:false})}</>}
 {section==='Prestador'&&<>{input('provider')}{select('honorarium_type','Tipo de honorario',['Persona Natural','Persona Jurídica'])}{select('nationality_choice','Nacionalidad',['Chilena','Otra'])}{data.nationality_choice==='Otra'&&<>{input('nationality')}{select('chilean_id','¿Posee cédula chilena vigente?',[["sí","Sí"],["no","No"]])}</>}{input('identifier')}{input('email',{type:'email'})}{input('address',{note:'Se informa siempre, aunque figure en el currículum.'})}{input('locality')}{input('provider_phone',{type:'tel'})}</>}
 {section==='Actividad'&&<>{select('category','Tipo de actividad',[...ACTIVITIES,...(!ACTIVITIES.includes(data.category)?[data.category]:[])])}{select('workload','Jornada',['Completa','Media jornada','Parcial'])}{input('start',{type:'date',min:data.request_date})}{input('end',{type:'date',min:data.start||data.request_date,max:data.start?data.start.slice(0,4)+'-12-31':undefined,note:'Dentro del mismo año calendario. La duración se revisa en DEA.'})}{hours('weekly_hours')}{hours('total_hours')}{isTeaching(data.category)&&<>{hours('lective_hours')}{hours('non_lective_hours')}</>}{input('supervisor')}{input('supervisor_identifier')}{input('service_location')}{textarea('work')}{textarea('justification')}{data.start&&Number(data.start.slice(5,7))<=2&&input('summer_reason',{wide:true})}<p className="tip wide">{data.category===HIERARCHY?'En docencia por jerarquía se informan las horas y los antecedentes. El cálculo del monto y las cuotas se registra internamente; continuarás a Declaraciones.':'En docencia, las horas lectivas y no lectivas deben sumar las horas totales. Las fechas deben concordar con el memorando.'}</p></>}
 {section==='Financiamiento'&&<>{input('cost_center')}<Field label="Moneda"><input readOnly value="CLP · Pesos chilenos"/></Field>{input('amount',{type:'number',min:1,max:999999999999,step:1})}{select('travel','¿Considera viáticos?',[["no","No"],["sí","Sí"]])}{data.travel==='sí'&&input('travel_reason',{wide:true})}<MonthlyPayments data={data} change={change}/></>}
 {section==='Declaraciones'&&<>{select('public_employee','¿Mantiene un contrato o presta servicios en la Universidad de Chile u otra institución pública, además del convenio solicitado?',[["sí","Sí"],["no","No"]])}{data.public_employee==='sí'&&<>{input('public_entity')}{input('public_duties')}{select('public_contract','Tipo de vínculo vigente',['Planta','Contrata','Honorarios','Otra'])}{input('public_hours',{type:'number',min:.01,max:168,step:.01})}{input('public_schedule')}{input('public_period',{placeholder:'Ej.: anual, o fechas de inicio y término'})}</>}<p className="tip wide">Informa las horas y el horario del vínculo vigente, aparte de las horas del convenio solicitado. Si el vínculo es con la Universidad de Chile, indícala como institución. Gestión de Personas usa estos datos al elaborar las declaraciones juradas. Se incorporan junto con el convenio para gestionar su firma.</p></>}
 {section==='Datos bancarios'&&<><Field label="Disponibilidad de los datos bancarios"><select value={data.bank?.pending===false?'known':'pending'} onChange={e=>change('bank',{...data.bank,pending:e.target.value==='pending'})}><option value="pending">Pendiente de informar</option><option value="known">Completar ahora</option></select></Field>{data.bank?.pending===false?<>{[['bank_name','Banco'],['account_type','Tipo de cuenta'],['account_number','Número de cuenta'],['holder','Titular de la cuenta']].map(([key,label])=><Field key={key} label={label} required>{key==='account_type'?<select required value={data.bank[key]||''} onChange={e=>change('bank',{...data.bank,[key]:e.target.value})}><option value="">Seleccionar</option>{['Cuenta corriente','Cuenta vista','Cuenta de ahorro','Cuenta RUT','Otra'].map(v=><option key={v}>{v}</option>)}</select>:<input required placeholder={PLACEHOLDERS[key]} value={data.bank[key]||''} inputMode={key==='account_number'?'numeric':undefined} pattern={key==='account_number'?'[0-9]{4,30}':undefined} maxLength={120} onChange={e=>change('bank',{...data.bank,[key]:e.target.value})}/>}</Field>)}</>:<p className="tip wide">La solicitud puede continuar con estos datos pendientes. Puedes adjuntar el formulario firmado en Documentos ahora o más adelante. Contabilidad lo verifica antes del pago.</p>}</>}
 {section==='Documentos'&&<>{select('certificate_type','Tipo de certificado de respaldo',CERTIFICATES,{note:'Elige Sin respaldo académico solo si la persona carece de título, grado, certificado de alumno regular u otro equivalente. El certificado de experticia siempre es obligatorio.'})}{input('remarks',{required:false,wide:true})}<p className="tip wide">Adjunta un PDF por antecedente, de hasta 8 MB. Las declaraciones juradas se incorporan al elaborar el convenio. {item&&'Los documentos anteriores se conservan si no los reemplazas.'}</p><ul className="pdf-attachments wide" role="list">{activeDocs.map(([kind,label])=><li key={kind}>
   <PdfAttachment name={kind} label={label} required={requiredPdf(kind)} stored={storedPdf(kind)}
     selection={files[kind]} disabled={busy} onChange={selection=>{setFiles(old=>({...old,[kind]:selection}));setMessage('');}}/>
 </li>)}</ul><p className="tip wide">Si corresponde adjuntar autorización laboral u otro respaldo, usa Otros documentos. La DEA revisa qué antecedentes adicionales corresponden al caso.</p></>}
 </div>{message&&<p className="error" role="alert">{message}</p>}<div className="form-actions"><button type="button" disabled={busy} onClick={()=>step?visit(step-1):cancel()}>{step?'Anterior':'Cancelar'}</button><button className="primary" disabled={busy||last&&checkingPdf}>{busy?'Guardando…':last?(item?'Reenviar corrección':'Enviar a revisión DEA'):'Continuar'}</button></div></form></div></>;
}

function MonthlyPayments({data,change}){
 const year=(data.start||today()).slice(0,4),parts=data.installments||[],sum=parts.reduce((n,p)=>n+Number(p.amount||0),0),difference=Number(data.amount||0)-sum;
 const minMonth=[data.start?.slice(0,7)||'',data.request_date?.slice(0,7)||''].sort().at(-1),maxMonth=data.end?.slice(0,7)||year+'-12';
 function edit(month,value){const rows=parts.filter(p=>p.month!==month);if(value!=='')rows.push({month,amount:value});change('installments',rows.sort((a,b)=>a.month.localeCompare(b.month)));}
 const invalid=parts.some(p=>p.month<minMonth||p.month>maxMonth);
 return <section className="wide monthly-payments"><h3>Cuotas y meses de pago</h3><p className="muted">Ingresa manualmente el monto de cada mes. Deja vacíos los meses sin pago. Cada cuota debe diferir de las demás en al menos $1.</p><div className="payment-months">{MONTHS.map((name,index)=>{const month=year+'-'+String(index+1).padStart(2,'0'),value=parts.find(p=>p.month===month)?.amount??'',disabled=month<minMonth||month>maxMonth;return <Field key={month} label={name} note={disabled?'Fuera del período disponible':undefined}><input aria-label={'Monto de '+name} type="number" min="1" max="999999999999" step="1" disabled={disabled} value={value} placeholder="Sin pago" onChange={e=>edit(month,e.target.value)}/></Field>})}</div><div className={'payment-totals '+(difference===0&&parts.length?'balanced':'')} role="status" aria-live="polite"><span>Cantidad de cuotas <b>{parts.length}</b></span><span>Total distribuido <b>{clp(sum)}</b></span><span>Diferencia <b>{clp(difference)}</b></span></div>{invalid&&<p className="error">Al cambiar las fechas quedaron cuotas fuera del período. <button type="button" onClick={()=>change('installments',parts.filter(p=>p.month>=minMonth&&p.month<=maxMonth))}>Quitar cuotas fuera del período</button></p>}</section>;
}

import React,{useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import './login.css';
import './case-progress.css';
import './executive.css';
import facultyPhoto from './assets/facultad-filosofia.jpeg';
import facultyPhotoLarge from './assets/facultad-filosofia-pantalla.webp';
import facultyLogo from './assets/logo-facultad-filosofia.png';
import AccountAvatar from './AccountAvatar.jsx';
import Wizard from './RequestWizard.jsx';
import PdfAttachment from './PdfAttachment.jsx';
import UserManagement,{TemporaryPassword} from './UserManagement.jsx';
import StatisticsDashboard from './StatisticsDashboard.jsx';
import TemplateCatalog from './TemplateCatalog.jsx';
import MyProfile,{Recovery,readRecoveryLink} from './AccountSelfService.jsx';

let csrf='';
const CLP=n=>n==null?'Por calcular':new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP'}).format(n||0);
const stamp=s=>s?new Date(s).toLocaleString('es-CL',{timeZone:'America/Santiago',dateStyle:'short',timeStyle:'short'}):'—';
const titles={memo:'Memo o respaldo de la unidad',identidad:'Identificación',cv:'Currículum',titulo:'Título, grado, alumno regular o afín',experticia:'Certificado de experticia',formulario_bancario:'Formulario bancario firmado',permiso:'Autorización para labores remuneradas',declaracion:'Declaración de función pública',otros:'Otros antecedentes',convenio:'Convenio elaborado',firma_prestador:'Convenio firmado por el prestador',firma_autoridad:'Convenio firmado por la autoridad',decreto:'Decreto tramitado',boleta:'Boleta de honorarios',certificado_cuota:'Certificado de boleta',informe:'Informe final de labores',comprobante:'Comprobante de pago'};
const teaching='Docencia por jerarquía';

const blankPart=()=>({month:'',amount:''});
Object.assign(titles,{declaracion_simple:'Declaración jurada simple',declaracion_consanguinidad:'Declaración jurada de consanguinidad',declaracion_simple_firmada:'Declaración simple firmada',declaracion_consang_firmada:'Declaración de consanguinidad firmada'});
const stepDocs={elaboracion:['convenio','declaracion_simple','declaracion_consanguinidad'],firma_prestador:['firma_prestador','declaracion_simple_firmada','declaracion_consang_firmada'],contraloria:['decreto'],boletas:['boleta','certificado_cuota','informe']};
const labels={honorarium_type:'Tipo de honorario',workload:'Jornada',weekly_hours:'Horas semanales',total_hours:'Horas totales del convenio',supervisor_identifier:'RUT del supervisor',certificate_type:'Tipo de certificado',travel:'¿Considera viáticos?',travel_reason:'Detalle de viáticos',requester_phone:'Teléfono o anexo',provider_phone:'Teléfono del prestador',locality:'Comuna o ciudad',supervisor:'Supervisor responsable',service_location:'Lugar de la prestación',justification:'Objetivo o justificación',remarks:'Observaciones adicionales',public_schedule:'Jornada y horario del vínculo vigente',public_period:'Período del vínculo vigente',lective_hours:'Horas lectivas',non_lective_hours:'Horas no lectivas',requester:'Nombre del responsable',position:'Cargo del responsable',contact:'Correo de contacto',request_date:'Fecha de solicitud',provider:'Nombre completo del prestador',identifier:'RUT o número de pasaporte',email:'Correo del prestador',address:'Domicilio del prestador',nationality:'Nacionalidad',category:'Tipo de actividad',work:'Labores a realizar / glosa',cost_center:'Centro de costo',start:'Inicio de la prestación',end:'Término de la prestación',summer_reason:'Justificación de labores en enero o febrero',amount:'Monto total bruto (CLP)',public_entity:'Institución del vínculo vigente',public_contract:'Tipo de vínculo vigente',public_hours:'Horas semanales del vínculo vigente',public_duties:'Funciones en la institución'};
const caseFieldGroups=[
  ['Datos de la prestación',['category','honorarium_type','workload','weekly_hours','total_hours','start','end','service_location','work','justification']],
  ['Responsables y contacto',['requester','position','contact','requester_phone','supervisor','supervisor_identifier','request_date']],
  ['Datos del prestador',['identifier','nationality','email','address','locality','provider_phone']],
  ['Financiamiento y antecedentes',['cost_center','certificate_type','travel','travel_reason','lective_hours','non_lective_hours']],
  ['Declaraciones y observaciones',['public_entity','public_contract','public_hours','public_duties','public_schedule','public_period','summer_reason','remarks']],
];
const caseLongFields=new Set(['work','justification','travel_reason','remarks','public_duties','summer_reason']);
async function api(path,method='GET',data){
  const response=await fetch('/api/'+path,{method,headers:method==='GET'?{}:{'X-CSRFToken':csrf,...(data instanceof FormData?{}:{'Content-Type':'application/json'})},body:data instanceof FormData?data:data?JSON.stringify(data):undefined});
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error||('No se pudo completar la operación ('+response.status+').'));
  if(result.csrf)csrf=result.csrf;
  return result;
}
const nav=[['bandeja','▤','Bandeja de trabajo'],['solicitudes','☷','Solicitudes'],['flujo','⇄','Flujo del proceso'],['formularios','↓','Formularios']];
const approvalLabel={internal:'Aprobación interna',comptroller:'Contraloría'};
const consultationStatus={pending:'Pendiente de respuesta',approved:'Visto bueno',observed:'Con observaciones',cancelled:'Cancelada'};
const status=(c)=>c.cancelled_at?'Cancelado':c.closed_at?'Finalizado':c.returned_from?'Devuelto a la unidad':'En tramitación';
const nameOf=(ctx,code)=>ctx.stages.find(s=>s[0]===code)?.[1]||'Finalizado';
function ErrorBox({message}){return message?<p className="error" role="alert">{message}</p>:null}
function Field({label,children,wide=false}){return <label className={wide?'field wide':'field'}>{label}{children}</label>}
function Login({ctx,onLogin,onSuccess}){
  const [forgot,setForgot]=useState(false);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [email,setEmail] = useState('');
  const [passwordVisible,setPasswordVisible] = useState(false);
  const passwordInput = useRef(null);
  const passwordAction = passwordVisible ? 'Ocultar contraseña' : 'Mostrar contraseña';

  function selectDemoAccount(role){
    setEmail(ctx.demo_accounts?.[role]||'');
    passwordInput.current.value='Sitrah-Demo-2026';
    setPasswordVisible(false);
    setMessage('');
  }

  async function enter(event){
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try{
      const fields = new FormData(event.currentTarget);
      onLogin(await api('login/','POST',Object.fromEntries(fields)));
    }catch(error){
      setMessage(error.message);
    }finally{
      setBusy(false);
    }
  }

  if(forgot)return <Recovery api={api} onBack={()=>setForgot(false)} onSuccess={onSuccess}/>;
  return <main className="login-page">
    <section className="login-brand" aria-labelledby="login-faculty">
      <img className="login-photo" src={facultyPhoto}
          srcSet={`${facultyPhoto} 768w, ${facultyPhotoLarge} 1536w`}
          sizes="(max-width: 745px) max(100vw, 368px), max(56vw, 126vh)"
          width="768" height="512" alt=""/>
      <div className="login-brand-text">
        <p>Acceso institucional</p>
        <h1 id="login-faculty">Facultad de Filosofía y Humanidades</h1>
      </div>
    </section>
    <section className="login-access" aria-labelledby="login-title">
      <div className="login-form">
        <img className="login-faculty-logo" src={facultyLogo} width="612" height="235" alt="Facultad de Filosofía y Humanidades, Universidad de Chile"/>
        <p className="login-system">Sistema de Tramitación de Honorarios</p>
        <h2 id="login-title">Iniciar sesión</h2>
        <p className="login-intro">Ingresa con tu correo registrado y contraseña.</p>
        <form onSubmit={enter}>
          <Field label="Correo electrónico"><input name="email" type="email" autoComplete="username" maxLength={254} required value={email} onChange={event=>setEmail(event.target.value)}/></Field>
          <div className="field">
            <label htmlFor="login-password">Contraseña</label>
            <div className="login-password-control">
              <input id="login-password" ref={passwordInput} name="password" type={passwordVisible?'text':'password'} autoComplete="current-password" required/>
              <button className="login-password-toggle" type="button" aria-label={passwordAction} aria-controls="login-password"
                title={passwordAction} onClick={()=>setPasswordVisible(visible=>!visible)}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/>
                  <circle cx="12" cy="12" r="2.6"/>
                  {passwordVisible&&<path d="m3 3 18 18"/>}
                </svg>
              </button>
            </div>
          </div>
          <ErrorBox message={message}/>
          <button className="primary login-submit" type="submit" disabled={busy}>{busy?'Ingresando…':'Ingresar'}<span aria-hidden="true">→</span></button>
        </form>
        <button className="link recovery-link" type="button" onClick={()=>setForgot(true)}>Olvidé mi contraseña</button>
        {ctx.demo&&<details open className="login-demo">
          <summary>Cuentas de demostración</summary>
          <p>Selecciona un perfil de prueba y presiona Ingresar.</p>
          <div className="demo-users">{Object.entries(ctx.roles).map(([role,label])=><button type="button" key={role} title={ctx.demo_accounts?.[role]||'Cuenta demo sin correo registrado'} disabled={!ctx.demo_accounts?.[role]} onClick={()=>selectDemoAccount(role)}>{label}</button>)}</div>
        </details>}
      </div>
    </section>
  </main>;
}
const actionNotice={
  advance:'Etapa confirmada.',
  pay:'Pago registrado.',
  return:'Solicitud devuelta con observaciones.',
  cancel:'Expediente cancelado.',
  recover:'Expediente recuperado.',
  assign:'Asignación guardada.',
  finance:'Cálculo docente guardado.',
  consult:'Consulta enviada.',
  reply:'Respuesta registrada.',
  observe_approval:'Observación de Contraloría registrada.',
  classify_approval:'Clasificación de 20 UTM guardada.',
};
function SuccessNotice({notice,dismiss}){
 return <div className={'success-notice'+(notice?' visible':'')}>
   {notice&&<span className="success-notice-icon" aria-hidden="true">✓</span>}
   <span role="status" aria-atomic="true">{notice?.message}</span>
   {notice&&<button type="button" className="success-notice-close" aria-label="Cerrar confirmación" onClick={dismiss}>×</button>}
 </div>;
}
function App(){
 const [recovery,setRecovery]=useState(readRecoveryLink);
 useEffect(()=>{if(recovery)window.history.replaceState(null,'',window.location.pathname+window.location.search)},[]);
 const [ctx,setCtx]=useState(null),[page,setPage]=useState('bandeja'),[rows,setRows]=useState([]),[item,setItem]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(null),[busy,setBusy]=useState(false);
 const mutationPending=useRef(false);
 async function refresh(){setRows((await api('cases/')).cases)}
 function fail(err){setError(err.message)}
 function go(p){setPage(p);setItem(null);setError('')}
 function notify(message){setNotice({message})}
 function withNotice(content){return <>{content}<SuccessNotice notice={notice} dismiss={()=>setNotice(null)}/></>}
 useEffect(()=>{api('session/').then(setCtx).catch(fail)},[]);
 useEffect(()=>{if(ctx?.user&&!ctx.user.must_change_password)refresh().catch(fail)},[ctx?.user?.role,ctx?.user?.must_change_password]);
 useEffect(()=>{
   if(!notice)return;
   const timer=window.setTimeout(()=>setNotice(null),8000);
   return ()=>window.clearTimeout(timer);
 },[notice]);
 async function open(id){setError('');try{setItem(await api('cases/'+id+'/'));setPage('detalle');window.scrollTo(0,0)}catch(err){fail(err)}}
 async function mutate(path,data,msg){
   if(mutationPending.current)return false;
   mutationPending.current=true;setBusy(true);setError('');setNotice(null);
   try{
     const out=await api(path,'POST',data);
     notify(msg);
     await open(out.id);
     await refresh().catch(fail);
     return true;
   }
   catch(err){fail(err);return false}finally{mutationPending.current=false;setBusy(false)}
 }
 async function exit(confirm=true){
   setError('');
   try{
     setCtx(await api('logout/','POST',{}));
     setRows([]);go('bandeja');
     if(confirm!==false)notify('Sesión cerrada.');
   }catch(err){fail(err)}
 }
 if(!ctx)return <div className="loading"><h1>Gestión de honorarios</h1>{error?<ErrorBox message={error}/>:<p>Cargando el sistema…</p>}</div>;
 if(recovery)return withNotice(<Recovery api={api} link={recovery} onSuccess={notify} onBack={async()=>{setRecovery(null);await exit(false)}}/>);
 if(!ctx.user)return withNotice(<Login ctx={ctx} onLogin={session=>{setCtx(session);notify('Sesión iniciada.')}} onSuccess={notify}/>);
 if(ctx.user.must_change_password)return withNotice(<TemporaryPassword api={api} onSuccess={notify}
   onChanged={async()=>setCtx(await api('session/'))} onExit={exit}/>);
 const title={perfil:'Mi perfil',usuarios:'Gestión de usuarios',estadisticas:'Estadísticas',bandeja:'Bandeja de trabajo',solicitudes:'Solicitudes',flujo:'Flujo del proceso',formularios:'Formularios',nueva:'Nueva solicitud',detalle:'Expediente',corregir:'Corregir solicitud'}[page];
 return withNotice(<div className="app"><aside className="side"><div className="side-brand">
   <img src={facultyLogo} width="612" height="235" alt="Facultad de Filosofía y Humanidades, Universidad de Chile"/>
 </div><div className="side-label">TRAMITACIÓN</div><nav>{nav.map(([id,icon,name])=><button key={id} className={page===id?'selected':''} onClick={()=>go(id)}><span>{icon}</span>{name}</button>)}{ctx.user.can_manage_users&&<><button className={page==='usuarios'?'selected':''} onClick={()=>go('usuarios')}><span>♙</span>Gestión de usuarios</button><button className={page==='estadisticas'?'selected':''} onClick={()=>go('estadisticas')}><span>▥</span>Estadísticas</button></>}{ctx.user.role==='requirente'&&ctx.intake_open&&<button className={page==='nueva'?'selected':''} onClick={()=>go('nueva')}><span>＋</span>Nueva solicitud</button>}</nav><div className="side-footer">UNIVERSIDAD DE CHILE<br/><span>Facultad de Filosofía y Humanidades</span></div></aside>
 <div className="workspace"><header><div>Gestión de honorarios <span className="slash">/</span> <b>{title}</b></div><AccountMenu name={ctx.user.name} photoUrl={ctx.user.photo_url} role={ctx.roles[ctx.user.role]} onProfile={()=>go('perfil')} onExit={exit}/></header>
 <main className="workspace-main">{ctx.demo&&<div className="demo"><span>●</span> Entorno de demostración <span>·</span> Utiliza solamente información ficticia</div>}<ErrorBox message={error}/>
 {['bandeja','solicitudes'].includes(page)&&<List key={page} ctx={ctx} rows={rows} inbox={page==='bandeja'} open={open} create={()=>go('nueva')} refresh={()=>refresh().catch(fail)}/>}
 {page==='flujo'&&<Flow ctx={ctx}/>}
 {page==='usuarios'&&ctx.user.can_manage_users&&<UserManagement api={api} roles={ctx.roles} stamp={stamp} onSuccess={notify}/>}
 {page==='estadisticas'&&ctx.user.can_manage_users&&<StatisticsDashboard api={api} stages={ctx.stages} stamp={stamp}/>}
 {page==='formularios'&&<TemplateCatalog api={api} onSuccess={notify} canManage={ctx.user.role==='personas'} stamp={stamp}/>}
 {page==='perfil'&&<MyProfile api={api} roles={ctx.roles} onSuccess={notify} onSaved={async()=>setCtx(await api('session/'))}/>}
 {['nueva','corregir'].includes(page)&&<Wizard key={page} ctx={ctx} item={page==='corregir'?item:null} busy={busy} submit={(data)=>mutate(page==='corregir'?'cases/'+item.id+'/correct/':'cases/',data,page==='corregir'?'Corrección enviada a la revisión correspondiente.':'Solicitud registrada y enviada a Secretaría DEA.')} cancel={()=>item?open(item.id):go('solicitudes')}/>}
 {page==='detalle'&&item&&<Detail key={item.id} ctx={ctx} c={item} busy={busy} error={error} back={()=>go('solicitudes')} reload={()=>open(item.id)} correct={()=>{setPage('corregir');setError('')}} action={(data)=>{
   if(data instanceof FormData){
     const elaborating=item.stage==='elaboracion';
     const message=elaborating?'Elaboración guardada.':(actionNotice[JSON.parse(data.get('data')).action]||'Acción registrada.');
     return mutate('cases/'+item.id+(elaborating?'/elaboration/':'/action/'),data,message+' Los PDF están en Documentos.');
   }
   return mutate('cases/'+item.id+'/action/',{version:item.version,...data},actionNotice[data.action]||'Acción registrada.');
 }} upload={(fd)=>{fd.set('version',item.version);return mutate('cases/'+item.id+'/documents/',fd,'Formulario bancario guardado.')}}/>}
 <footer><span>Facultad de Filosofía y Humanidades · Universidad de Chile</span></footer></main></div></div>);
}
function AccountMenu({name,photoUrl,role,onProfile,onExit}){
 const [open,setOpen]=useState(false);
 const menu=useRef(null);
 const trigger=useRef(null);

 useEffect(()=>{
   if(!open)return;
   function closeOutside(event){
     if(!menu.current.contains(event.target))setOpen(false);
   }
   document.addEventListener('pointerdown',closeOutside);
   return ()=>document.removeEventListener('pointerdown',closeOutside);
 },[open]);

 function select(callback){
   setOpen(false);
   trigger.current.focus();
   callback();
 }

 return <div className="account session-account" ref={menu}
   onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false)}}
   onKeyDown={event=>{
     if(event.key==='Escape'&&open){event.stopPropagation();setOpen(false);trigger.current.focus()}
   }}>
   <span className="session-account-name"><b>{name}</b><small>{role}</small></span>
   <button type="button" className="session-avatar" ref={trigger} aria-label={'Opciones de sesión de '+name}
     aria-expanded={open} aria-controls="session-options" onClick={()=>setOpen(value=>!value)}>
     <AccountAvatar name={name} photoUrl={photoUrl}/>
   </button>
   <div id="session-options" className="session-options" hidden={!open}>
     <button type="button" onClick={()=>select(onProfile)}>Ver perfil</button>
     <button type="button" onClick={()=>select(onExit)}>Cerrar sesión</button>
   </div>
 </div>;
}
function Heading({title,sub,children}){return <div className="heading"><div><span className="eyebrow">CONVENIOS A HONORARIOS</span><h1>{title}</h1><p>{sub}</p></div><div>{children}</div></div>}
const summaryIcons={
  records:<><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M8 12h8m-8 4h5"/></>,
  pending:<><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></>,
  returned:<path d="m8 5-5 5 5 5m-5-5h10a6 6 0 0 1 0 12"/>,
  paid:<><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="m9 12 2 2 4-4M6 9h1m10 6h1"/></>,
};

function SummaryIcon({name}){
  return <svg className={'summary-icon summary-icon--'+name} viewBox="0 0 24 24" width="20" height="20"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false">{summaryIcons[name]}</svg>;
}

function List({ctx,rows,inbox,open,create,refresh}){
 const [q,setQ]=useState(''),[stage,setStage]=useState('');
 const data=rows.filter(r=>(!inbox||r.pending)&&(stage==='cancelled'?r.cancelled_at:!r.cancelled_at&&(!stage||(stage==='approved'?r.approved_at:r.stage===stage)))&&[r.number,r.provider,r.unit,r.agreement,r.decree,r.analyst].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
 return <><Heading title={inbox?'Bandeja de trabajo':'Solicitudes'} sub={inbox?'Revisa los expedientes que necesitan una acción de tu perfil.':'Consulta el estado, la unidad y los identificadores de cada expediente.'}>{ctx.user.role==='requirente'&&(ctx.intake_open?<button className="primary" onClick={create}>＋ Nueva solicitud</button>:<span className="badge amber">Ingreso cerrado en febrero</span>)}</Heading>
 <div className="stats">{[
   ['Expedientes vigentes o finalizados',rows.filter(r=>!r.cancelled_at).length,'records'],
   ['Requieren mi acción',rows.filter(r=>r.pending).length,'pending'],
   ['Devueltas',rows.filter(r=>r.status==='returned').length,'returned'],
   ['Finalizados',rows.filter(r=>r.closed_at).length,'paid'],
 ].map(([label,count,icon])=><div className="stat summary-stat" key={icon}>
   <span>{label}</span><SummaryIcon name={icon}/><b>{String(count).padStart(2,'0')}</b>
 </div>)}</div>
 <section className="panel"><div className="panel-head"><div><h2>{inbox?'Mis pendientes':'Expedientes registrados'}</h2><small>{data.length} {data.length===1?'solicitud':'solicitudes'}</small></div><button onClick={refresh}>↻ Actualizar</button></div><div className="filters"><input aria-label="Buscar solicitudes" placeholder="Buscar por solicitud, prestador, unidad, convenio o decreto" value={q} onChange={e=>setQ(e.target.value)}/><select aria-label="Filtrar por etapa" value={stage} onChange={e=>setStage(e.target.value)}><option value="">En trámite o finalizados</option>{ctx.stages.map(([key,label])=><option key={key} value={key}>{label}</option>)}<option value="closed">Finalizado</option>{!inbox&&<option value="cancelled">Cancelados</option>}<option value="approved">Convenio aprobado</option></select></div>
 <div className="table-wrap"><table><thead><tr><th>Solicitud</th><th>Prestador y unidad</th><th>Etapa actual</th><th>Monto bruto</th><th>Acción</th></tr></thead><tbody>{data.map(r=><tr key={r.id}><td><button className="link" onClick={()=>open(r.id)}>{r.number}</button><small>{r.agreement||'Sin n.º de convenio'}</small></td><td><strong>{r.provider}</strong><small>{r.unit}</small></td><td><span className={'badge '+(r.closed_at?'green':r.returned_from?'amber':'')}>{r.cancelled_at?'Cancelado':r.closed_at?'Finalizado':approvalLabel[r.approval_route]&&r.stage==='contraloria'?approvalLabel[r.approval_route]:nameOf(ctx,r.stage)}</span>{ctx.user.role==='personas'&&r.stage==='elaboracion'&&<small>{r.analyst?'Analista · '+r.analyst:'Sin asignar'}</small>}{r.approved_at&&!r.cancelled_at&&ctx.user.role==='requirente'&&!r.closed_at&&<small>Convenio aprobado · Ver documentos</small>}{r.installment_count>0&&!r.cancelled_at&&(r.approved_at||r.paid_installment_count>0||r.closed_at)&&<small className="installment-progress">{r.paid_installment_count} de {r.installment_count} {r.installment_count===1?'cuota pagada':'cuotas pagadas'}</small>}{Object.entries(r.current_consultations||{}).map(([specialty,decision])=><small className="row-consultation" key={specialty}>{ctx.specialties[specialty]||specialty} · {consultationStatus[decision]}</small>)}<small>{stamp(r.cancelled_at||r.stage_since)}</small></td><td>{CLP(r.amount)}</td><td><button onClick={()=>open(r.id)}>Ver expediente ↗</button></td></tr>)}</tbody></table>{!data.length&&<p className="empty">No hay solicitudes que coincidan con esta vista.</p>}</div></section></>
}
function Flow({ctx}){return <><Heading title="Flujo del proceso" sub="Tras el visto bueno de Extensión, el expediente pasa a Decanato. Si Decanato lo aprueba, continúa a Gestión de Personas."/><div className="flow">{ctx.stages.map(([key,name,role],i)=><article className="panel" key={key}><span className="eyebrow">ETAPA {String(i+1).padStart(2,'0')}</span><h2>{name}</h2><p>{ctx.roles[role]}</p>{key==='academica'&&<span className="badge">Consultas opcionales: {Object.values(ctx.specialties).join(" · ")}</span>}</article>)}</div></>}
function FinanceFields({data,change}){
 const parts=data.installments, sum=parts.reduce((n,i)=>n+Number(i.amount||0),0);
 function edit(i,key,v){change('installments',parts.map((x,j)=>j===i?{...x,[key]:v}:x))}
 return <><Field label="Monto total bruto (CLP)"><input required type="number" min="1" value={data.amount??''} onChange={e=>change('amount',e.target.value)}/></Field><div className="wide"><h3>Cuotas por mes</h3>{parts.map((part,i)=><div className="part" key={i}><Field label={'Mes '+(i+1)}><input type="month" min={data.start?.slice(0,7)} max={data.end?.slice(0,7)} value={part.month} required onChange={e=>edit(i,'month',e.target.value)}/></Field><Field label="Monto bruto"><input required type="number" min="1" value={part.amount} onChange={e=>edit(i,'amount',e.target.value)}/></Field><button type="button" disabled={parts.length===1} onClick={()=>change('installments',parts.filter((_,j)=>i!==j))}>Quitar</button></div>)}<button type="button" disabled={parts.length===12} onClick={()=>change('installments',[...parts,blankPart()])}>＋ Agregar cuota</button><p className="tip">{parts.length} cuota(s) · Total: <b>{CLP(sum)}</b> · Diferencia: <b>{CLP(Number(data.amount||0)-sum)}</b></p></div></>
}
function FinancePanel({c,busy,action}){
 const [data,setData]=useState({...c.data,installments:c.installments.length?c.installments:[blankPart()]});
 return <form className="action-form" onSubmit={e=>{e.preventDefault();action({action:'finance',cost_center:data.cost_center,amount:Number(data.amount),installments:data.installments.map(i=>({month:i.month,amount:Number(i.amount)}))})}}><h3>Cálculo docente</h3><Field label="Centro de costo"><input required value={data.cost_center||''} onChange={e=>setData(d=>({...d,cost_center:e.target.value}))}/></Field><p className="tip">Registra el cálculo interno y las cuotas. Después podrás visar el presupuesto.</p><FinanceFields data={data} change={(k,v)=>setData(d=>({...d,[k]:v}))}/><button disabled={busy}>Guardar cálculo docente</button></form>
}
function CaseProgress({ctx,c,at,pendingCount}){
  const [expanded,setExpanded]=useState(false);
  const stageName=c.stage==='contraloria'
    ? approvalLabel[c.approval_route]||nameOf(ctx,c.stage)
    : nameOf(ctx,c.stage);
  const completed=c.closed_at?ctx.stages.length:Math.max(0,at);
  const applies=([key])=>!c.skipped_dean||key!=='decanato';
  const finished=ctx.stages.slice(0,completed).filter(applies).length;
  const current=at>=0&&!c.cancelled_at&&!c.closed_at;
  const title=c.cancelled_at?'Cancelado':c.closed_at?'Finalizado':stageName;

  return <section className="panel case-progress" aria-label="Seguimiento del expediente">
    <header className="case-progress-header">
      <div>
        <div className="case-progress-title">
          <h2>{title}</h2>
          {current&&<span className="badge">{c.returned_from?'Devuelto a la unidad':'En curso'}</span>}
        </div>
        <small>{c.cancelled_at?'Última etapa: '+stageName:c.closed_at?'Finalizado el '+stamp(c.closed_at):'Desde '+stamp(c.stage_since)}</small>
      </div>
      <div className="case-progress-summary">
        <p><strong>{finished} de {ctx.stages.filter(applies).length}</strong> etapas completadas</p>
        {c.stage==='academica'&&pendingCount>0&&<span className="badge amber">{pendingCount} consulta(s) pendiente(s)</span>}
      </div>
    </header>
    <button className="case-progress-toggle" type="button" aria-expanded={expanded} aria-controls="case-progress-steps"
      onClick={()=>setExpanded(open=>!open)}>{expanded?'Ocultar etapas':'Ver las '+ctx.stages.length+' etapas'}</button>
    <ol id="case-progress-steps" className="case-progress-steps" aria-label="Etapas del expediente" role="list">
      {ctx.stages.map(([key,label],index)=>{
        const state=!applies([key])?'skipped':index<completed?'done':index!==at?'pending':current?'current':'cancelled';
        const stateText={skipped:'No aplica',done:'Completada',current:'En curso',cancelled:'Etapa al cancelar',pending:'Pendiente'}[state];
        return <li key={key} className={state} aria-current={state==='current'?'step':undefined}>
          <span className="case-progress-marker" aria-hidden="true">{state==='skipped'?'–':state==='done'?'✓':index+1}</span>
          <span className="case-progress-label">{index===at?stageName:label}<span className="case-progress-state">{stateText}</span></span>
        </li>;
      })}
    </ol>
  </section>;
}
function installmentLabel(installments,id){
 const index=installments.findIndex(part=>part.id===id);
 if(index===-1)return 'Por registrar';
 const {month}=installments[index];
 const name=new Intl.DateTimeFormat('es-CL',{month:'long',timeZone:'UTC'}).format(new Date(`${month}-01T00:00:00Z`));
 return `Cuota ${index+1} de ${installments.length} · ${name[0].toUpperCase()+name.slice(1)} ${month.slice(0,4)}`;
}
function Detail({ctx,c,busy,error,back,reload,correct,action,upload}){
 const [tab,setTab]=useState('info');
 const [paymentChoice,setPaymentChoice]=useState(null);
 const d=c.data, at=ctx.stages.findIndex(s=>s[0]===c.stage);
 const choosingPayment=c.stage==='pago'&&c.legacy_payment&&c.pending&&remainingInstallments(c).length>1;
 const selectedPayment=choosingPayment&&paymentChoice?.version===c.version?paymentChoice.id:null;
 const pending=c.consultations.filter(q=>q.decision==='pending');
 const consultationResults=c.stage==='academica'&&ctx.user.role==='academica'
   ? [...new Map(c.consultations.filter(q=>q.decision!=='cancelled'&&Date.parse(q.created_at)>=Date.parse(c.stage_since))
     .map(q=>[q.specialty,q])).values()]
   : [];
 const bankInAction=c.can_upload_bank&&c.pending&&c.stage!=='intake';
 return <><header className="heading case-heading">
   <div className="case-heading-main">
     <div>
       <button className="link case-back" type="button" onClick={back}>← Volver a solicitudes</button>
       <div className="case-heading-title"><h1>{c.number}</h1>
         <span className={'badge '+(c.cancelled_at?'case-cancelled':c.closed_at?'green':c.returned_from?'amber':'')}>{status(c)}</span>
       </div>
       <p>{c.provider} · {c.unit}</p>
     </div>
     <div className="detail-toolbar">
       <button type="button" disabled={busy} onClick={reload}>↻ Actualizar expediente</button>
       {(c.can_cancel||c.can_recover)&&<Cancellation key={c.version} c={c} busy={busy} error={error} action={action}/>}
     </div>
   </div>
   <dl className="case-heading-summary">
     <div><dt>Convenio</dt><dd>{c.agreement||'Por registrar'}</dd></div>
     <div><dt>Decreto</dt><dd>{c.decree||'Por registrar'}</dd></div>
     <div><dt>Monto bruto</dt><dd>{CLP(c.amount)}</dd></div>
   </dl>
 </header>
 {c.approved_at&&!c.cancelled_at&&ctx.user.role==='requirente'&&<p className="notice">Convenio aprobado el {stamp(c.approved_at)}. <button className="link" onClick={()=>setTab('docs')}>Ver decreto y documentos</button></p>}
 {c.stage==='contraloria'&&c.approval_observed&&<p className="tip">Contraloría observó el convenio. {c.events.find(e=>e.action==='Observación de Contraloría')?.note}</p>}
 {c.cancelled_at&&<p className="tip">Cancelado el {stamp(c.cancelled_at)}. {c.events.find(e=>e.action==='Expediente cancelado')?.note}</p>}
 <CaseProgress ctx={ctx} c={c} at={at} pendingCount={pending.length}/>
 <div className="detail-layout"><section className="panel case-detail"><div className="tabs" role="group" aria-label="Secciones del expediente">{[['info','Información'],['docs','Documentos'],['consultas','Consultas'],...(c.events.length?[['history','Historial']]:[])].map(([k,v])=><button type="button" aria-pressed={tab===k} className={tab===k?'current':''} key={k} onClick={()=>setTab(k)}>{v}</button>)}</div><div className="pad case-pane" key={tab}>
 {tab==='info'&&<CaseInformation data={d} installments={c.installments}/>}
 {tab==='docs'&&<><h2>Documentos del expediente</h2>{c.can_download_bundle&&<p><a href={'/api/cases/'+c.id+'/bundle/'}>Descargar todos los antecedentes (ZIP) ↓</a></p>}{!c.documents.length&&<p className="muted">Todavía no hay documentos disponibles para este perfil.</p>}{c.documents.map(f=><div className="line" key={f.id}><div><strong>{titles[f.kind]}</strong><small>{f.name} · {stamp(f.created_at)}{f.installment_id?' · '+c.installments.find(i=>i.id===f.installment_id)?.month:''}</small></div><a href={'/api/documents/'+f.id+'/'}>Descargar PDF ↓</a></div>)}</>}
 {tab==='consultas'&&<><h2>Consultas académicas</h2>{!c.consultations.length&&<p className="muted">Todavía no hay consultas registradas.</p>}{c.consultations.map(q=><article className="history" key={q.id}><div><strong>{ctx.specialties[q.specialty]||q.specialty}</strong> <span className="badge">{consultationStatus[q.decision]}</span></div><small>{stamp(q.created_at)}</small><p>{q.question}</p>{q.answer&&<p className="tip">{q.answer}</p>}</article>)}</>}
 {tab==='history'&&<CaseHistory ctx={ctx} events={c.events}/>}
 </div></section><div className="detail-actions"><section className="panel pad action-panel"><h2>Acciones de la etapa</h2>
 <dl className="case-action-summary">
   <div><dt>Unidad a cargo</dt><dd>{c.closed_at?'Expediente finalizado':ctx.roles[ctx.stages[at]?.[2]]||'Sin asignar'}</dd></div>
   {c.analyst&&<div><dt>Analista asignado</dt><dd>{c.analyst}</dd></div>}
   {c.active_installment&&<div className="case-action-installment"><dt>{c.stage==='pago'?'Cuota a pagar':'Cuota en trámite'}</dt>
     <dd>{choosingPayment&&!selectedPayment?'Selecciona la cuota a registrar':installmentLabel(c.installments,selectedPayment??c.active_installment)}</dd>
   </div>}
 </dl>
 {c.skipped_dean&&<p className="tip">Este expediente siguió el flujo anterior y pasó de Extensión a Gestión de Personas sin revisión de Decanato.</p>}
 {c.approval_route&&<p className="tip">{typeof c.exceeds_20_utm==='boolean'?`¿Es mayor a 20 UTM? ${c.exceeds_20_utm?'Sí':'No'}. `:''}Vía de aprobación: {approvalLabel[c.approval_route]}.</p>}
 {['firma_autoridad','contraloria'].includes(c.stage)&&!c.approval_route&&<p className="tip">Dirección DEA debe completar la clasificación de 20 UTM para continuar.</p>}
 {c.can_classify_approval&&<PendingApproval key={'approval:'+c.version} busy={busy} action={action}/>}
 {c.can_assign&&<Assignment key={'assign:'+c.version} c={c} action={action} busy={busy}/>}
 {c.stage==='boletas'&&c.decree&&<p className="tip">Usa el decreto <strong>{c.decree}</strong> como referencia de la boleta.</p>}
 {c.payment_return_note&&<p className="tip">{c.payment_return_note}</p>}
 {consultationResults.length>0&&<ConsultationResults consultations={consultationResults} specialties={ctx.specialties}/>}
 {c.pending&&c.stage==='presupuesto'&&c.category===teaching&&<FinancePanel key={'finance:'+c.version} c={c} busy={busy} action={action}/>}
 {c.pending?<Actions key={c.stage==='elaboracion'?c.stage:'actions:'+c.version} ctx={ctx} c={c} busy={busy}
   correct={correct} action={action} bankInAction={bankInAction} selectedPayment={selectedPayment}
   selectPayment={id=>setPaymentChoice({id,version:c.version})}/>:!c.can_assign&&<p className="tip">Este expediente no requiere una acción de tu perfil.</p>}</section>
 {c.can_upload_bank&&!bankInAction&&<BankDocument key={'signed-bank:'+c.version} c={c} busy={busy} upload={upload}/>}
 </div></div></>
}
function Assignment({c,action,busy}){
 const [selected,setSelected]=useState('');
 const options=(c.analysts||[]).filter(u=>u.id!==c.analyst_id);
 const label=c.analyst?'Reasignar expediente':'Asignar expediente';
 return <>
   {options.length>0&&<form className="action-form" onSubmit={e=>{
     e.preventDefault();
     if(!busy&&selected)action({action:'assign',analyst_id:Number(selected)});
   }}>
     <Field label="Analista de Gestión de Personas">
       <select value={selected} onChange={e=>setSelected(e.target.value)} required disabled={busy}>
         <option value="">Selecciona una persona</option>
         {options.map(u=><option key={u.id} value={u.id}>{u.name}{u.email?' · '+u.email:''}</option>)}
       </select>
     </Field>
     <button type="submit" disabled={busy||!selected}>{label}</button>
   </form>}
   {!c.can_elaborate&&<p className="tip">{c.analyst?'La persona asignada debe completar la elaboración. Puedes reasignarla desde Solicitudes.':'Asigna un responsable para habilitar la elaboración del convenio.'}</p>}
 </>
}
function ConsultationResults({consultations,specialties}){
 return <section className="consultation-results" aria-label="Respuesta de las direcciones consultadas">
   <h3>Direcciones consultadas</h3>
   <ul>{consultations.map(q=><li key={q.specialty}>
     <div><strong>{specialties[q.specialty]||q.specialty}</strong>
       <span className={'badge '+(q.decision==='approved'?'green':'amber')}>{consultationStatus[q.decision]}</span>
     </div>
     {q.answer&&<p>{q.answer}</p>}
   </li>)}</ul>
 </section>;
}
function CaseHistory({ctx,events}){
  return <>
    <h2>Historial de acciones</h2>
    <p className="muted case-history-order">Más recientes primero. La acción 1 fue la primera registrada.</p>
    <ol className="case-history" reversed role="list" aria-label="Acciones del expediente">
      {events.map((event,index)=>{
        // The API returns the newest events first, including ones with the same timestamp.
        const number=events.length-index;
        return <li className="history case-history-entry" key={number}>
          <span className="case-history-number">{number}</span>
          <div>
            <strong>{event.action}</strong>
            <small>{event.actor} · {stamp(event.created_at)}</small>
            {event.origin!==event.destination&&<p>{nameOf(ctx,event.origin)} → {nameOf(ctx,event.destination)}</p>}
            {event.note&&<p>{event.note}</p>}
          </div>
        </li>;
      })}
    </ol>
  </>;
}

function CaseInformation({data,installments}){
  return <div className="case-information">
    {caseFieldGroups.map(([heading,keys])=>{
      const fields=keys.filter(key=>data[key]!=null&&data[key]!=='');
      return fields.length>0&&<section key={heading} className="case-information-group">
        <h2>{heading}</h2>
        <dl>{fields.map(key=><div key={key} className={caseLongFields.has(key)?'wide':undefined}>
          <dt>{labels[key]}</dt><dd>{data[key]}</dd>
        </div>)}</dl>
      </section>;
    })}
    {installments.length>0&&<section className="case-information-group case-installments">
      <h2>Cuotas</h2>
      {installments.map(i=><div className="line" key={i.id}><span>{i.month}</span><strong>{CLP(i.amount)}</strong>
        <span className={'badge '+(i.paid_on?'green':'')}>{i.paid_on?'Pagada · '+i.paid_on:'Pendiente'}</span>
      </div>)}
    </section>}
  </div>;
}

function Cancellation({c,busy,error,action}){
 const [note,setNote]=useState(''),[attempted,setAttempted]=useState(false);
 const dialog=useRef(null);
 const recovering=c.can_recover;
 const verb=recovering?'Recuperar':'Cancelar';

 function open(){
   setNote('');
   setAttempted(false);
   dialog.current.showModal();
   dialog.current.querySelector('textarea').focus();
 }

 async function submit(event){
   event.preventDefault();
   if(busy||!note.trim())return;
   setAttempted(true);
   if(await action({action:recovering?'recover':'cancel',note:note.trim(),confirmed:true})){
     dialog.current?.close();
   }
 }

 return <>
 <button className={recovering?undefined:'cancel-expediente'} aria-haspopup="dialog" disabled={busy} onClick={open}>
   {verb} expediente
 </button>
 <dialog className="account-dialog case-dialog" ref={dialog} aria-labelledby="case-dialog-title"
   aria-describedby="case-dialog-description" onCancel={event=>{if(busy)event.preventDefault()}}>
 <h2 id="case-dialog-title">{recovering?'¿Recuperar esta solicitud?':'¿Cancelar esta solicitud?'}</h2>
 <p id="case-dialog-description" className={recovering?'tip':'case-warning'}>{recovering?
   'La solicitud volverá a la bandeja de la etapa en que estaba.':
   'La solicitud quedará cancelada y saldrá de la bandeja activa.'}</p>
 <form className="action-form" onSubmit={submit}>
 <Field label={recovering?'Motivo de recuperación (obligatorio)':'Motivo de cancelación (obligatorio)'}>
   <textarea required maxLength="2000" rows="3" value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/>
 </Field>
 {attempted&&<ErrorBox message={error}/>}
 <div className="form-actions">
   <button type="button" disabled={busy} onClick={()=>dialog.current.close()}>Volver</button>
   <button className={recovering?'primary':'confirmar-cancelacion'} disabled={busy||!note.trim()}>
     {busy?'Guardando…':recovering?'Confirmar recuperación':'Confirmar cancelación'}
   </button>
 </div></form></dialog></>;
}

function BankDocument({c,busy,upload}){
  const [selection,setSelection] = useState(undefined);
  const stored=c.bank_form_present&&(c.documents.find(doc=>doc.kind==='formulario_bancario')||true);

  function submit(event){
    event.preventDefault();
    if(busy||!selection?.file)return;
    const data = new FormData();
    data.set('kind','formulario_bancario');
    data.set('file',selection.file);
    upload(data);
  }

  return <section className="panel pad">
    <h2>Formulario bancario firmado</h2>
    <p className="muted">{stored?'Disponible en Documentos. Puedes adjuntar una versión actualizada.':'Pendiente. Puede adjuntarse durante la tramitación.'}</p>
    <form className="action-form" onSubmit={submit}>
      <PdfAttachment name="file" label="Archivo PDF" stored={stored} selection={selection} onChange={setSelection} required disabled={busy}/>
      <button disabled={busy||!selection?.file}>{busy?'Guardando…':'Guardar formulario bancario'}</button>
    </form>
  </section>;
}

function Elaboration({c,busy,action}){
 const kinds=stepDocs.elaboracion;
 const saved=new Set(c.valid_stage_document_kinds||[]);
 const [agreement,setAgreement]=useState(c.agreement||'');
 const [note,setNote]=useState('');
 const [files,setFiles]=useState({});
 const missing=kinds.filter(kind=>files[kind]?.error||files[kind]?.checking||!(saved.has(kind)||files[kind]?.file));
 const ready=!missing.length&&Boolean(agreement.trim());

 function submit(event){
   event.preventDefault();
   if(busy||!ready)return;
   const data=new FormData();
   data.set('data',JSON.stringify({version:c.version,agreement,note}));
   for(const kind of kinds){
     if(files[kind]?.file)data.set(kind,files[kind].file);
   }
   action(data);
 }

 return <form className="action-form" onSubmit={submit}>
 <h3>Documentos obligatorios · {kinds.length-missing.length} de {kinds.length}</h3>
 <p className="muted">Los PDF seleccionados se guardarán al completar la elaboración.</p>
 <ul className="pdf-attachments" role="list">
   {kinds.map(kind=><li key={kind}>
     <PdfAttachment name={kind} label={titles[kind]} required disabled={busy}
       selection={files[kind]} onChange={selection=>setFiles(current=>({...current,[kind]:selection}))}
       stored={saved.has(kind)&&(c.documents.find(doc=>doc.kind===kind)||true)}/>
   </li>)}
 </ul>
 <Field label="Número de convenio (obligatorio)"><input required maxLength="80" value={agreement} disabled={busy} onChange={e=>setAgreement(e.target.value)}/></Field>
 <Field label="Observación (opcional)"><textarea maxLength="2000" rows="2" value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></Field>
 {!ready&&<p className="muted">{[
   missing.length?'Falta adjuntar: '+missing.map(kind=>titles[kind]).join(', ')+'.':'',
   !agreement.trim()?'Ingresa el número de convenio.':'',
 ].filter(Boolean).join(' ')}</p>}
 <button className="primary" disabled={busy||!ready}>{busy?'Guardando…':'Completar elaboración'}</button>
 </form>;
}

function remainingInstallments(c){
  return c.installments.filter(i=>!i.paid_on&&(c.stage==='pago'&&c.legacy_payment||!c.active_installment||i.id===c.active_installment));
}

function ApprovalQuestion({value,change}){
 return <Field label="¿Es mayor a 20 UTM?"><select required value={value} onChange={e=>change(e.target.value)}><option value="">Selecciona Sí o No</option><option value="yes">Sí</option><option value="no">No</option></select><small>Considera el monto bruto total del convenio. Sí: Contraloría. No (menor o igual a 20 UTM): aprobación interna.</small></Field>;
}
function PendingApproval({busy,action}){
 const [value,setValue]=useState('');
 return <form className="action-form" onSubmit={e=>{e.preventDefault();action({action:'classify_approval',exceeds_20_utm:value==='yes'})}}><h3>Clasificación pendiente de 20 UTM</h3><p className="tip">Completa la clasificación para que el expediente pueda continuar desde su etapa actual.</p><ApprovalQuestion value={value} change={setValue}/><button disabled={busy||!value}>Guardar clasificación</button></form>;
}
function Actions({ctx,c,busy,correct,action,bankInAction,selectedPayment,selectPayment}){
 const paying=c.stage==='pago';
 const paymentWindow=c.payment_window;
 const startsInFuture=paying&&paymentWindow&&paymentWindow.min>paymentWindow.max;
 const displayDate=iso=>iso.split('-').reverse().join('/');
 const [exceeds,setExceeds]=useState(c.exceeds_20_utm===true?'yes':c.exceeds_20_utm===false?'no':'');
 const [operation,setOperation]=useState('advance'), [note,setNote]=useState(''), [specialty,setSpecialty]=useState(''), [number,setNumber]=useState(''), [decision,setDecision]=useState('approved'), [day,setDay]=useState(startsInFuture?'':paymentWindow?.max||'');
 const [files,setFiles]=useState({});
 const isSpecial=ctx.user.role in ctx.specialties;
 const q=c.consultations.find(x=>x.decision==='pending'&&x.specialty===ctx.user.role);
 const returning=['documental','presupuesto','academica','decanato','contabilidad'].includes(c.stage)||c.stage==='contraloria'&&c.approval_observed;
 const remaining=remainingInstallments(c);
 const observe=c.stage==='contraloria'&&c.approval_route==='comptroller';
 const advancing=!isSpecial&&!paying&&operation==='advance'&&c.stage!=='intake';
 const installment=remaining.length===1?remaining[0].id:selectedPayment;
 const byInstallment=c.stage==='boletas'||paying;
 const stageKinds=c.stage==='boletas'?(c.required_payment_documents||stepDocs.boletas):stepDocs[c.stage]||[];
 const kinds=advancing?(bankInAction?[...stageKinds,'formulario_bancario']:stageKinds):[];
 const required=c.required_stage_document_kinds||stageKinds;
 const stored={};
 for(const kind of kinds){
   if(kind==='formulario_bancario'){
     stored[kind]=c.bank_form_present&&(c.documents.find(doc=>doc.kind===kind)||true);
   }else if(byInstallment&&installment){
     stored[kind]=c.documents.find(doc=>doc.kind===kind&&doc.installment_id===installment);
   }else if(!byInstallment&&(c.valid_stage_document_kinds||[]).includes(kind)){
     stored[kind]=c.documents.find(doc=>doc.kind===kind&&doc.installment_id==null)||true;
   }
 }
 const missing=kinds.some(kind=>files[kind]?.checking||files[kind]?.error||
   required.includes(kind)&&!(files[kind]?.file||stored[kind]));
 const needsCorrection=c.stage==='boletas'&&c.payment_return_note&&!stageKinds.some(kind=>files[kind]?.file||
   stored[kind]?.created_at&&Date.parse(stored[kind].created_at)>=Date.parse(c.stage_since));
 const bankForm=paying&&c.documents.find(doc=>doc.kind==='formulario_bancario');
 const blocked=busy||missing||(paying&&(!bankForm||!paymentWindow||!day))||(byInstallment&&!installment)||needsCorrection||startsInFuture;
 if(c.stage==='elaboracion')return c.can_elaborate&&<Elaboration c={c} busy={busy} action={action}/>;
 if(c.stage==='intake')return <><p className="tip">{c.events.find(e=>e.destination==='intake')?.note||'Revisa las observaciones del historial.'}</p><button className="primary" onClick={correct}>Editar y reenviar</button></>;

 function submit(event){
   event.preventDefault();
   if(blocked)return;
   if(paying){
     action({action:'pay',installment,paid_on:day});
     return;
   }
   const data={action:isSpecial?'reply':operation,note,specialty,agreement:number,decree:number,decision,
     consultation:q?.id,installment:installment||0,
     ...(c.stage==='presupuesto'&&advancing?{exceeds_20_utm:exceeds==='yes'}:{})};
   const selected=kinds.filter(kind=>files[kind]?.file);
   if(!selected.length){action(data);return}
   const form=new FormData();
   form.set('data',JSON.stringify({version:c.version,...data}));
   for(const kind of selected)form.set(kind,files[kind].file);
   action(form);
 }

 return <>
 <form className="action-form" onSubmit={submit}>
 {isSpecial?<><p className="tip">{q?.question}</p><Field label="Respuesta"><select value={decision} onChange={e=>setDecision(e.target.value)}><option value="approved">Dar visto bueno</option><option value="observed">Responder con observaciones</option></select></Field></>:paying?<>
   {remaining.length>1&&<fieldset className="payment-choice"><legend>Cuota pagada</legend>
     {remaining.map(i=><label key={i.id}><input type="radio" name="payment-installment" value={i.id} required
       checked={i.id===installment} disabled={busy} onChange={()=>{selectPayment(i.id);setFiles({})}}/>{installmentLabel(c.installments,i.id)} · {CLP(i.amount)}</label>)}
   </fieldset>}
   {paymentWindow?<Field label="Fecha de pago">
     <input required type="date" min={paymentWindow.min} max={paymentWindow.max} disabled={startsInFuture||busy} value={day} onChange={e=>setDay(e.target.value)}/>
     <small>{startsInFuture?'Podrás registrar el pago desde el '+displayDate(paymentWindow.min)+', cuando inicie el convenio.':
       'Fechas permitidas del '+displayDate(paymentWindow.min)+' al '+displayDate(paymentWindow.max)+', ambas inclusive.'}</small>
   </Field>:<p className="tip">No se pudo determinar el período de pago. Actualiza el expediente.</p>}
   {bankForm?<a href={'/api/documents/'+bankForm.id+'/'}>Descargar formulario bancario firmado (PDF)</a>
     :<p className="tip">Falta el formulario bancario firmado. Solicita el PDF a la unidad requirente o a la DEA antes de registrar el pago.</p>}
 </>:<Field label="Acción"><select value={operation} onChange={e=>setOperation(e.target.value)}><option value="advance">{c.stage==='contraloria'?'Registrar aprobación':c.stage==='firma_autoridad'?'Confirmar firma de autoridad':returning?'Dar visto bueno y avanzar':'Completar etapa'}</option>{observe&&<option value="observe_approval">Registrar observación de Contraloría</option>}{returning&&<option value="return">Devolver con observaciones</option>}{c.stage==='academica'&&<option value="consult">Solicitar aprobación a otra dirección</option>}</select></Field>}
 {operation==='consult'&&<Field label="Dirección consultada"><select required value={specialty} onChange={e=>setSpecialty(e.target.value)}><option value="">Selecciona</option>{Object.entries(ctx.specialties).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>}
 {c.stage==='presupuesto'&&operation==='advance'&&<ApprovalQuestion value={exceeds} change={setExceeds}/>}
 {c.stage==='firma_autoridad'&&<p className="tip">Gestiona la firma por el canal institucional. Cuando la autoridad haya firmado, confirma para continuar. No se requiere adjuntar el convenio.</p>}
 {c.stage==='academica'&&((operation==='consult'&&specialty==='extension')||ctx.user.role==='extension')&&
   <p className="tip">El visto bueno de Extensión envía el expediente a Decanato si no hay otras consultas pendientes ni observadas. Solo después de la aprobación de Decanato pasa a Gestión de Personas. Las observaciones quedan a cargo de Dirección Académica.</p>}
 {operation==='advance'&&['elaboracion','contraloria'].includes(c.stage)&&<Field label={c.stage==='elaboracion'?'Número de convenio':'Número de decreto'}><input required maxLength="80" value={number} onChange={e=>setNumber(e.target.value)}/></Field>}
 {kinds.length>0&&(!byInstallment||installment)&&<>
   <h3>Documentos de la etapa</h3>
   {c.stage==='boletas'&&<p className="tip">{stageKinds.includes('informe')?'Usa el certificado de cuota única o final y adjunta el informe final de labores.':'Usa el certificado de cuota intermedia.'}</p>}
   <p className="muted">Los PDF seleccionados se guardarán al confirmar.</p>
   <ul className="pdf-attachments" role="list">
     {kinds.map(kind=><li key={kind}><PdfAttachment name={kind} label={titles[kind]} stored={stored[kind]}
       required={required.includes(kind)} selection={files[kind]} disabled={busy}
       onChange={selection=>setFiles(current=>({...current,[kind]:selection}))}/></li>)}
   </ul>
   {needsCorrection&&<p className="muted">Adjunta el respaldo corregido antes de reenviar a Contabilidad.</p>}
 </>}
 {!paying&&<Field label={operation==='consult'?'¿Qué debe revisar?':'Observación'}><textarea rows="3" maxLength="2000" required={['return','consult','observe_approval'].includes(operation)||c.approval_observed&&operation==='advance'||isSpecial&&decision==='observed'} value={note} onChange={e=>setNote(e.target.value)}/></Field>}
 <button className="primary" disabled={blocked}>{busy?'Guardando…':isSpecial?'Registrar respuesta':paying?'Registrar pago':'Confirmar acción'}</button>
 </form></>
}
createRoot(document.getElementById('root')).render(<App/>);

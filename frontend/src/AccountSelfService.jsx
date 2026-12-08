import React,{useEffect,useRef,useState} from 'react';
import './account-self-service.css';

export function readRecoveryLink(){
  if(!window.location.hash.startsWith('#recuperar?'))return null;
  const values=new URLSearchParams(window.location.hash.slice('#recuperar?'.length));
  return {uid:values.get('uid')||'',token:values.get('token')||''};
}

export function Recovery({api,link=null,onBack}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [valid,setValid]=useState(link?null:true),[done,setDone]=useState(false);
  const pending=useRef(false);
  useEffect(()=>{
    if(!link)return;
    let active=true;
    api('account/recovery/check/','POST',link).then(()=>{if(active)setValid(true)})
      .catch(err=>{if(active){setValid(false);setError(err.message)}});
    return ()=>{active=false};
  },[api,link]);
  async function submit(event){
    event.preventDefault();
    if(pending.current)return;
    const values=Object.fromEntries(new FormData(event.currentTarget));
    if(link&&values.password!==values.confirmation){setError('Las contraseñas nuevas no coinciden.');return;}
    pending.current=true;setBusy(true);setError('');
    try{
      if(link){await api('account/recovery/confirm/','POST',{...link,...values});setDone(true);setMessage('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');}
      else{const result=await api('account/recovery/','POST',values);setMessage(result.message);}
    }catch(err){setError(err.message)}finally{pending.current=false;setBusy(false)}
  }
  return <main className="account-access recovery-page"><section className="panel pad" aria-labelledby="recovery-title">
    <p className="eyebrow">SITRAH · Acceso a tu cuenta</p>
    <h1 id="recovery-title">{link?'Crear nueva contraseña':'Recuperar contraseña'}</h1>
    {!link&&<p>Ingresa el correo registrado en tu cuenta. Te enviaremos un enlace para crear una nueva contraseña.</p>}
    {link&&valid===null&&<p role="status">Comprobando enlace…</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {message&&<p className="notice" role="status">{message}</p>}
    {valid&&!done&&!(message&&!link)&&<form className="action-form" onSubmit={submit}>
      {link?<><label className="field">Nueva contraseña<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
        <label className="field">Repite la nueva contraseña<input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
        <p className="muted">Usa al menos 12 caracteres. Evita contraseñas comunes o basadas en tus datos personales.</p></>
        :<label className="field">Correo registrado<input name="email" type="email" autoComplete="email" maxLength={254} required/></label>}
      <button className="primary" disabled={busy}>{busy?'Procesando…':link?'Guardar nueva contraseña':'Enviar enlace de recuperación'}</button>
    </form>}
    {link&&valid===false&&<p>Vuelve al inicio y solicita un nuevo enlace desde «Olvidé mi contraseña».</p>}
    <button type="button" disabled={busy} onClick={onBack}>Volver a iniciar sesión</button>
  </section></main>;
}

export default function MyProfile({api,roles,onSaved}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef(false);
  useEffect(()=>{let active=true;api('account/profile/').then(result=>{if(active)setData(result)}).catch(err=>{if(active)setError(err.message)});return()=>{active=false}},[api]);
  async function save(event,password=false){
    event.preventDefault();if(pending.current)return;
    const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    if(password&&values.password!==values.confirmation){setError('Las contraseñas nuevas no coinciden.');return;}
    pending.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=await api(password?'account/password/':'account/profile/','POST',values);
      if(password)form.reset();else setData(result);
      await onSaved();setNotice(password?'Contraseña actualizada. Las otras sesiones se cerraron.':'Perfil actualizado.');
    }catch(err){setError(err.message)}finally{pending.current=false;setBusy(false)}
  }
  return <><div className="heading"><div><span className="eyebrow">MI CUENTA</span><h1>Mi perfil</h1><p>Revisa tus datos y administra tu contraseña.</p></div></div>
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}
    {!data?<p>Cargando perfil…</p>:<div className="profile-grid">
      <section className="panel pad"><h2>Datos personales</h2><form className="action-form" onSubmit={event=>save(event)}>
        <label className="field">Nombre<input name="first_name" autoComplete="given-name" defaultValue={data.first_name} maxLength={150} required/></label>
        <label className="field">Apellidos<input name="last_name" autoComplete="family-name" defaultValue={data.last_name} maxLength={150}/></label>
        <button className="primary" disabled={busy}>Guardar perfil</button>
      </form><dl><dt>Usuario</dt><dd>{data.username}</dd><dt>Correo de recuperación</dt><dd>{data.email||'Sin correo registrado'}</dd><dt>Rol</dt><dd>{roles[data.role]||data.role}</dd><dt>Unidad</dt><dd>{data.unit||'Sin unidad asignada'}</dd></dl>
      <p className="muted">Para actualizar el correo de recuperación, el rol o la unidad, contacta al administrador de cuentas.</p></section>
      <section className="panel pad"><h2>Cambiar contraseña</h2><form className="action-form" onSubmit={event=>save(event,true)}>
        <label className="field">Contraseña actual<input name="current_password" type="password" autoComplete="current-password" maxLength={200} required/></label>
        <label className="field">Nueva contraseña<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
        <label className="field">Repite la nueva contraseña<input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
        <p className="muted">Usa al menos 12 caracteres. Evita contraseñas comunes o basadas en tus datos personales.</p>
        <button className="primary" disabled={busy}>Cambiar contraseña</button>
      </form></section></div>}
  </>;
}

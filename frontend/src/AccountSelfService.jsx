import React,{useEffect,useRef,useState} from 'react';
import AccountAvatar from './AccountAvatar.jsx';
import './account-self-service.css';

export function readRecoveryLink(){
  if(!window.location.hash.startsWith('#recuperar?'))return null;
  const values=new URLSearchParams(window.location.hash.slice('#recuperar?'.length));
  return {uid:values.get('uid')||'',token:values.get('token')||''};
}

export function Recovery({api,link=null,onBack,onSuccess}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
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
      if(link){
        await api('account/recovery/confirm/','POST',{...link,...values});
        onSuccess('Contraseña actualizada.');
      }else{
        const result=await api('account/recovery/','POST',values);
        onSuccess(result.message);
      }
      setDone(true);
    }catch(err){setError(err.message)}finally{pending.current=false;setBusy(false)}
  }
  return <main className="account-access recovery-page"><section className="panel pad" aria-labelledby="recovery-title">
    <p className="eyebrow">SITRAH · Acceso a tu cuenta</p>
    <h1 id="recovery-title">{link?'Crear nueva contraseña':'Recuperar contraseña'}</h1>
    {!link&&<p>Ingresa el correo registrado en tu cuenta. Te enviaremos un enlace para crear una nueva contraseña.</p>}
    {link&&valid===null&&<p role="status">Comprobando enlace…</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {done&&<p className="tip">{link?'Ya puedes iniciar sesión con tu nueva contraseña.':'Si la cuenta está habilitada, revisa la bandeja de entrada y la carpeta de Spam.'}</p>}
    {valid&&!done&&<form className="action-form" onSubmit={submit}>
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

function PhotoSettings({data,busy,onSave}) {
  const [selection,setSelection]=useState(null),[preview,setPreview]=useState(null),[error,setError]=useState('');
  const input=useRef(null);
  const name=[data.first_name,data.last_name].filter(Boolean).join(' ')||data.username;
  useEffect(()=>{
    if(!selection){setPreview(null);return}
    const url=window.URL.createObjectURL(selection);
    setPreview(url);
    return ()=>window.URL.revokeObjectURL(url);
  },[selection]);
  function choose(event){
    const file=event.currentTarget.files[0];
    event.currentTarget.value='';
    if(!file)return;
    if(!/\.(jpe?g|png|webp)$/i.test(file.name)||file.size>5*1024*1024){
      setSelection(null);
      setError('Selecciona una foto JPG, PNG o WebP de hasta 5 MB.');
      return;
    }
    setError('');
    setSelection(file);
  }
  async function submit(event){
    event.preventDefault();
    if(selection&&await onSave(selection))setSelection(null);
  }
  return <form className="profile-photo-form" onSubmit={submit}>
    <AccountAvatar name={name} photoUrl={preview||data.photo_url} className="profile-photo-preview"/>
    <div>
      <h3>Foto de perfil</h3>
      <p className="muted">JPG, PNG o WebP de hasta 5 MB.</p>
      {selection&&<p className="profile-photo-filename">{selection.name}</p>}
      <input type="file" ref={input} hidden accept="image/jpeg,image/png,image/webp" onChange={choose}/>
      <div className="profile-photo-actions">
        <button type="button" disabled={busy} onClick={()=>input.current.click()}>{data.photo_url?'Cambiar foto':'Elegir foto'}</button>
        {selection?<><button type="submit" className="primary" disabled={busy}>Guardar foto</button>
          <button type="button" className="link" disabled={busy} onClick={()=>{setSelection(null);setError('')}}>Quitar selección</button></>
          :data.photo_url&&<button type="button" className="link" disabled={busy} onClick={()=>{setError('');onSave(null)}}>Quitar foto</button>}
      </div>
      {error&&<p className="error" role="alert">{error}</p>}
    </div>
  </form>;
}

export default function MyProfile({api,roles,onSaved,onSuccess}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef(false);
  useEffect(()=>{let active=true;api('account/profile/').then(result=>{if(active)setData(result)}).catch(err=>{if(active)setError(err.message)});return()=>{active=false}},[api]);
  async function refreshProfile(){
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{setData(await api('account/profile/'));await onSaved();}catch(err){setError(err.message)}finally{pending.current=false;setBusy(false)}
  }
  async function save(event,password=false,email=false){
    event.preventDefault();if(pending.current)return;
    const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    if(password&&values.password!==values.confirmation){setError('Las contraseñas nuevas no coinciden.');return;}
    pending.current=true;setBusy(true);setError('');
    try{
      const path=password?'account/password/':email?'account/email/':'account/profile/';
      const result=await api(path,'POST',password?values:{...values,revision:data.revision});
      if(password){form.reset();setData(await api('account/profile/'));}else setData(result);
      if(email)form.querySelector('[name=current_password]').value='';
      onSuccess(password?'Contraseña actualizada. Las otras sesiones se cerraron.':email?'Correo de acceso actualizado. Las otras sesiones se cerraron.':'Perfil actualizado.');
      await onSaved();
    }catch(err){setError(err.message)}finally{pending.current=false;setBusy(false)}
  }
  async function savePhoto(file){
    if(pending.current)return false;
    pending.current=true;setBusy(true);setError('');
    try{
      const form=file?new FormData():undefined;
      if(form)form.set('photo',file);
      const result=await api('account/photo/',file?'POST':'DELETE',form);
      setData(current=>({...current,photo_url:result.photo_url}));
      onSuccess(file?'Foto de perfil guardada.':'Foto de perfil retirada.');
      await onSaved().catch(err=>setError(err.message));
      return true;
    }catch(err){setError(err.message);return false}finally{pending.current=false;setBusy(false)}
  }
  return <><div className="heading"><div><span className="eyebrow">MI CUENTA</span><h1>Mi perfil</h1><p>Revisa tus datos y administra tu contraseña.</p></div><button disabled={busy} onClick={refreshProfile}>Actualizar datos</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!data?<p>Cargando perfil…</p>:<div className="profile-grid">
      <section className="panel pad"><h2>Datos personales</h2>
      <PhotoSettings data={data} busy={busy} onSave={savePhoto}/>
      {data.name_review_needed&&<p className="tip">Tu nombre completo estaba registrado en un solo campo. Revisa y separa tus nombres y apellidos antes de guardar.</p>}
      <form key={'names-'+data.revision} className="action-form" onSubmit={event=>save(event)}>
        <label className="field">Nombres<input name="first_name" autoComplete="given-name" defaultValue={data.first_name} maxLength={150} required/></label>
        <label className="field">Apellidos<input name="last_name" autoComplete="family-name" defaultValue={data.last_name} maxLength={150}/></label>
        <button className="primary" disabled={busy}>Guardar perfil</button>
      </form><dl><dt>Correo de acceso y recuperación</dt><dd>{data.email||'Sin correo registrado'}</dd><dt>Perfil de acceso</dt><dd>{roles[data.role]||data.role}</dd><dt>Unidad requirente</dt><dd>{data.unit||(data.role==='requirente'?'Sin unidad asignada':'No corresponde a este perfil')}</dd></dl>
      {data.can_change_email?<form key={'email-'+data.revision} className="action-form" onSubmit={event=>save(event,false,true)}>
        <h3>Actualizar mi correo de acceso y recuperación</h3>
        <label className="field">Correo de acceso y recuperación<input name="email" type="email" autoComplete="email" defaultValue={data.email} maxLength={254} required/></label>
        <label className="field">Contraseña actual<input name="current_password" type="password" autoComplete="current-password" maxLength={200} required/></label>
        <p className="muted">Comprueba que puedes recibir mensajes en el nuevo correo. Se utilizará para ingresar y recuperar tu contraseña. Las otras sesiones se cerrarán al cambiarlo.</p>
        <button className="primary" disabled={busy}>Guardar correo</button>
      </form>:<p className="muted">Para actualizar el correo de acceso y recuperación, el perfil o la unidad, contacta al administrador de cuentas.</p>}</section>
      <section className="panel pad"><h2>Cambiar contraseña</h2><form className="action-form" onSubmit={event=>save(event,true)}>
        <label className="field">Contraseña actual<input name="current_password" type="password" autoComplete="current-password" maxLength={200} required/></label>
        <label className="field">Nueva contraseña<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
        <label className="field">Repite la nueva contraseña<input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
        <p className="muted">Usa al menos 12 caracteres. Evita contraseñas comunes o basadas en tus datos personales.</p>
        <button className="primary" disabled={busy}>Cambiar contraseña</button>
      </form></section></div>}
  </>;
}

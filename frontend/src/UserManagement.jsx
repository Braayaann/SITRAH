import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';

const stateOf = ({role,unit,active}) => ({role,unit,active});

function RoleFields({roles,units,account}) {
  const [role,setRole] = useState(account?.role||'');
  return <>
    <label className="field">Perfil
      <select name="role" value={role} required onChange={e=>setRole(e.target.value)}>
        <option value="">Seleccionar perfil</option>
        {Object.entries(roles).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {role==='requirente'&&<label className="field">Unidad
      <select name="unit" required defaultValue={account?.unit||''}>
        <option value="">Seleccionar unidad</option>
        {units.filter(unit=>unit.active||unit.id===account?.unit).map(unit=>
          <option key={unit.id} value={unit.id}>{unit.name}{unit.active?'':' (inactiva)'}</option>)}
      </select>
    </label>}
  </>;
}

function AccountCreationDialog({roles,units,busy,error,onSubmit,onDismiss}) {
  const dialog=useRef(null);

  useLayoutEffect(()=>{
    const element=dialog.current;
    element.showModal();
    return ()=>element.close();
  },[]);

  return <dialog className="account-dialog" ref={dialog} aria-labelledby="account-dialog-title"
    onCancel={event=>{event.preventDefault();onDismiss()}}>
    <h2 id="account-dialog-title">Crear cuenta</h2>
    <form className="action-form" onSubmit={onSubmit}>
      <label className="field">Nombre completo<input name="name" maxLength={150} required autoFocus/></label>
      <label className="field">Usuario<input name="username" autoComplete="off" maxLength={150} required/></label>
      <label className="field">Correo institucional<input name="email" type="email" maxLength={254} required/></label>
      <RoleFields roles={roles} units={units}/>
      <label className="field">Contraseña temporal
        <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/>
      </label>
      {error&&<p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" disabled={busy} onClick={onDismiss}>Cancelar</button>
        <button className="primary" disabled={busy}>{busy?'Creando…':'Crear cuenta'}</button>
      </div>
    </form>
  </dialog>;
}

export function TemporaryPassword({api,onChanged,onExit}) {
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);

  async function submit(event) {
    event.preventDefault();
    if(busy)return;
    const data=Object.fromEntries(new FormData(event.currentTarget));
    if(data.password!==data.confirmation){
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }
    setError('');
    setBusy(true);
    try{
      await api('account/password/','POST',{current_password:data.current_password,password:data.password});
      await onChanged();
    }catch(err){setError(err.message)}finally{setBusy(false)}
  }

  return <main className="account-access">
    <header className="heading"><div><h1>Cambiar contraseña temporal</h1>
      <p>Elige una contraseña personal para acceder al sistema.</p></div></header>
    <section className="panel pad" aria-label="Cambiar contraseña">
    <form className="action-form" onSubmit={submit}>
      <label className="field">Contraseña temporal<input name="current_password" type="password" autoComplete="current-password" required/></label>
      <label className="field">Nueva contraseña<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
      <label className="field">Repite la nueva contraseña<input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></label>
      {error&&<p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>Guardar y entrar</button>
      <button type="button" disabled={busy} onClick={onExit}>Salir</button>
    </form>
  </section></main>;
}

export default function UserManagement({api,roles,stamp}) {
  const [data,setData]=useState(null),[selection,setSelection]=useState(null);
  const [filter,setFilter]=useState(''),[unitFilter,setUnitFilter]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false), saving=useRef(false);

  useEffect(()=>{
    let mounted=true;
    api('manage/accounts/').then(result=>{if(mounted)setData(result)})
      .catch(err=>{if(mounted)setError(err.message)});
    return ()=>{mounted=false};
  },[api]);

  async function refresh(){
    setError('');
    try{setData(await api('manage/accounts/'))}catch(err){setError(err.message)}
  }

  async function save(event,action){
    event.preventDefault();
    if(saving.current)return;
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const selected=data.accounts.find(account=>account.id===selection);
    if(action==='reset_password'&&!window.confirm('¿Restablecer la contraseña temporal de '+selected.username+'?')){
      return;
    }
    saving.current=true;
    setBusy(true);
    setError('');
    setNotice('');
    try{
      const details={...values,unit:values.unit?Number(values.unit):null};
      const path=selected?'manage/accounts/'+selected.id+'/':'manage/accounts/';
      const payload=selected ? action==='reset_password'
        ? {action,before:stateOf(selected),password:values.password}
        : {action,before:stateOf(selected),role:details.role,unit:details.unit,active:values.active==='true',email:values.email}
        : details;
      const updated=await api(path,'POST',payload);
      setData(current=>({...current,accounts:[...current.accounts.filter(account=>account.id!==updated.id),updated]
        .sort((a,b)=>a.username.localeCompare(b.username))}));
      setSelection(null);
      setNotice(action==='reset_password'?'Contraseña temporal restablecida.':
        selected?'Acceso actualizado.':'Cuenta creada.');
      await refresh();
    }catch(err){setError(err.message)}finally{
      saving.current=false;
      setBusy(false);
    }
  }

  const selected=data?.accounts.find(account=>account.id===selection);
  const creating=selection==='new';
  const query=filter.trim().toLowerCase();
  const accounts=data?.accounts.filter(account=>
    (!unitFilter||String(account.unit??'none')===unitFilter)&&
    [account.name,account.username,account.email,roles[account.role]].join(' ').toLowerCase().includes(query))||[];

  function dismissCreation(){
    if(saving.current)return;
    setSelection(null);
    setError('');
  }

  const describe=state=>state.email!==undefined?state.email||'Sin correo registrado':[
    roles[state.role],data.units.find(unit=>unit.id===state.unit)?.name,
    state.active?'Activa':'Desactivada',
  ].filter(Boolean).join(' · ');

  return <>
    <div className="heading"><div><h1>Gestión de usuarios</h1><p>Administra las cuentas, los perfiles y las unidades.</p></div>
      {data&&<button className="primary" aria-haspopup="dialog" disabled={busy} onClick={()=>{setError('');setSelection('new')}}>Crear cuenta</button>}
    </div>
    {!creating&&error&&<p className="error" role="alert">{error}</p>}
    {notice&&<p className="notice" role="status">{notice}</p>}
    {!data&&<button onClick={refresh}>Actualizar cuentas</button>}
    {data&&<>
      {creating&&<AccountCreationDialog roles={roles} units={data.units} busy={busy} error={error}
        onSubmit={event=>save(event,'create')} onDismiss={dismissCreation}/>}
      {selected&&<section className="panel pad" key={JSON.stringify([selected.id,stateOf(selected)])}>
        <h2>Editar acceso de {selected.name}</h2>
        <form className="action-form" onSubmit={event=>save(event,'update')}>
          <label className="field">Correo de recuperación<input name="email" type="email" maxLength={254} defaultValue={selected.email} required/></label>
          <RoleFields account={selected} roles={roles} units={data.units}/>
          <label className="field">Acceso
            <select name="active" defaultValue={String(selected.active)}>
              <option value="true">Activo</option><option value="false">Desactivado</option>
            </select>
          </label>
          <div className="form-actions">
            <button type="button" disabled={busy} onClick={()=>setSelection(null)}>Volver</button>
            <button className="primary" disabled={busy}>Guardar acceso</button>
          </div>
        </form>
        <details className="account-password-disclosure"><summary>Restablecer contraseña</summary>
          <form className="action-form" onSubmit={event=>save(event,'reset_password')}>
            <label className="field">Nueva contraseña temporal
              <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/>
            </label>
            <button disabled={busy}>Restablecer contraseña</button>
          </form>
        </details>
      </section>}
      <section className="panel">
        <div className="panel-head"><h2>Cuentas operativas</h2><button disabled={busy} onClick={refresh}>Actualizar</button></div>
        <div className="filters"><input aria-label="Buscar cuentas" placeholder="Buscar por nombre, usuario, correo o perfil"
          value={filter} onChange={e=>setFilter(e.target.value)}/>
          <select aria-label="Filtrar por unidad" value={unitFilter} onChange={e=>setUnitFilter(e.target.value)}>
            <option value="">Todas las unidades</option>
            <option value="none">Sin unidad asignada</option>
            {data.units.map(unit=><option key={unit.id} value={unit.id}>{unit.name}{unit.active?'':' (inactiva)'}</option>)}
          </select>
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th>Cuenta</th><th>Perfil y unidad</th><th>Acceso</th><th>Acción</th></tr></thead>
          <tbody>{accounts.map(account=><tr key={account.id}>
            <td><strong>{account.name}</strong><small>{account.username} · {account.email}</small></td>
            <td>{roles[account.role]}<small>{data.units.find(unit=>unit.id===account.unit)?.name}</small></td>
            <td>{account.active?'Activa':'Desactivada'}{account.password_pending&&<small>Cambio de contraseña pendiente</small>}</td>
            <td><button disabled={busy} onClick={()=>setSelection(account.id)}>Gestionar</button></td>
          </tr>)}</tbody>
        </table>{accounts.length===0&&<p className="empty">No hay cuentas que coincidan con la búsqueda.</p>}</div>
      </section>
      <section className="panel pad">
        <h2>Últimas acciones de gestión</h2>
        {data.events.length===0&&<p className="muted">Aún no hay acciones registradas.</p>}
        {data.events.map(entry=><article className="history" key={entry.id}>
          <strong>{entry.action} · {entry.account}</strong>
          <small>{entry.actor} · {stamp(entry.date)}</small>
          {entry.changes?.after&&<p>{entry.changes.before&&describe(entry.changes.before)+' → '}{describe(entry.changes.after)}</p>}
        </article>)}
      </section>
    </>}
  </>;
}

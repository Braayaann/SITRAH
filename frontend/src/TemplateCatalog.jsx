import React,{useEffect,useRef,useState} from 'react';
import Dialog from './Dialog.jsx';

const MAX_BYTES=8*1024*1024;

function TemplateDialog({template,busy,error,onSave,onRemove,onDismiss}){
  const [file,setFile]=useState(null),[fileError,setFileError]=useState(''),[removing,setRemoving]=useState(false);
  const input=useRef(null),back=useRef(null),removeButton=useRef(null);

  function choose(event){
    const selected=event.currentTarget.files[0];
    event.currentTarget.value='';
    if(!selected)return;
    if(!/\.(pdf|docx)$/i.test(selected.name)||!selected.size||selected.size>MAX_BYTES){
      setFile(null);
      setFileError('Selecciona un PDF o un Word .docx de hasta 8 MB.');
      return;
    }
    setFile(selected);
    setFileError('');
  }

  function submit(event){
    event.preventDefault();
    if(fileError||(!template&&!file))return;
    const form=new FormData(event.currentTarget);
    if(file)form.set('file',file);
    onSave(form);
  }

  useEffect(()=>{
    if(removing)back.current?.focus();
  },[removing]);

  const filename=file?.name||template?.filename;
  return <Dialog title={removing?'Eliminar plantilla':template?'Editar plantilla':'Agregar plantilla'}
    titleId="template-dialog-title" busy={busy} onDismiss={onDismiss}>
    {error&&<p className="error" role="alert">{error}</p>}
    <form className="action-form template-editor" hidden={removing} onSubmit={submit}>
      <label className="field">Nombre de la plantilla
        <input name="title" required maxLength={160} disabled={busy} defaultValue={template?.title}/>
      </label>
      <div className={'pdf-attachment'+(filename?' ready':'')}>
        <span className="pdf-attachment-mark" aria-hidden="true">{filename?'✓':'DOC'}</span>
        <div className="pdf-attachment-info">
          <strong>Archivo de la plantilla</strong>
          {filename&&<small>{filename}</small>}
          <small>PDF o Word (.docx) · Hasta 8 MB</small>
          {fileError&&<p className="error" role="alert">{fileError}</p>}
        </div>
        <div className="pdf-attachment-actions">
          <input type="file" ref={input} hidden accept=".pdf,.docx" onChange={choose}/>
          <button type="button" className="link" disabled={busy} onClick={()=>input.current.click()}>
            {filename?'Cambiar archivo':'Elegir archivo'}
          </button>
          {file&&<button type="button" className="link" disabled={busy} onClick={()=>setFile(null)}>Quitar selección</button>}
          {fileError&&template&&<button type="button" className="link" onClick={()=>setFileError('')}>Conservar archivo</button>}
        </div>
      </div>
      <div className="form-actions">
        <button type="button" disabled={busy} onClick={onDismiss}>Cancelar</button>
        <button className="primary" disabled={busy||!!fileError||(!template&&!file)}>
          {busy?'Guardando…':template?'Guardar cambios':'Publicar plantilla'}
        </button>
      </div>
      {template&&<button ref={removeButton} type="button" className="link template-remove" disabled={busy}
        onClick={()=>setRemoving(true)}>Eliminar plantilla</button>}
    </form>
    {removing&&<>
      <p className="template-delete-warning">«{template.title}» dejará de estar disponible para descarga.</p>
      <div className="form-actions">
        <button type="button" ref={back} disabled={busy} onClick={()=>{setRemoving(false);window.requestAnimationFrame(()=>removeButton.current?.focus())}}>Volver</button>
        <button type="button" className="template-delete" disabled={busy} onClick={onRemove}>
          {busy?'Eliminando…':'Confirmar eliminación'}
        </button>
      </div>
    </>}
  </Dialog>;
}

export default function TemplateCatalog({api,onSuccess,canManage,stamp}){
  const [rows,setRows]=useState(null),[selection,setSelection]=useState(null),[busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(false),opener=useRef(null),createButton=useRef(null);

  useEffect(()=>{
    let active=true;
    api('templates/').then(result=>{if(active)setRows(result.templates)})
      .catch(err=>{if(active)setError(err.message)});
    return ()=>{active=false};
  },[api]);

  useEffect(()=>{
    if(selection!==null||busy||!opener.current)return;
    const button=opener.current.isConnected?opener.current:createButton.current;
    button?.focus();
    opener.current=null;
  },[selection,busy]);

  async function refresh(){
    if(pending.current)return;
    pending.current=true;
    setBusy(true);
    setError('');
    try{setRows((await api('templates/')).templates)}catch(err){setError(err.message)}
    finally{pending.current=false;setBusy(false)}
  }

  function open(event,template){
    opener.current=event.currentTarget;
    setError('');
    setSelection(template);
  }

  function dismiss(){
    if(pending.current)return;
    setError('');
    setSelection(null);
  }

  async function change(method,body){
    if(pending.current)return;
    const target=selection==='new'?null:selection;
    pending.current=true;
    setBusy(true);
    setError('');
    try{
      const result=await api(target?'templates/'+target.id+'/':'templates/',method,body);
      setRows(current=>{
        const remaining=current.filter(item=>item.id!==result.id);
        return method==='DELETE'?remaining:[...remaining,result].sort((a,b)=>a.title.localeCompare(b.title,'es-CL'));
      });
      setSelection(null);
      onSuccess(method==='DELETE'?'Plantilla eliminada.':target?'Plantilla actualizada.':'Plantilla publicada.');
    }catch(err){setError(err.message)}finally{pending.current=false;setBusy(false)}
  }

  return <>
    <div className="heading"><div><h1>Formularios</h1><p>Descarga las plantillas publicadas por Gestión de Personas.</p></div>
      {canManage&&rows&&<button className="primary" ref={createButton} type="button" aria-haspopup="dialog" disabled={busy}
        onClick={event=>open(event,'new')}>Agregar plantilla</button>}
    </div>
    {!selection&&error&&<p className="error" role="alert">{error}</p>}
    {selection&&<TemplateDialog template={selection==='new'?null:selection} busy={busy} error={error}
      onDismiss={dismiss} onSave={form=>{
        if(selection!=='new')form.set('version',selection.version);
        change('POST',form);
      }} onRemove={()=>change('DELETE',{version:selection.version})}/>}
    <section className="panel">
      <div className="panel-head"><h2>Plantillas publicadas</h2><button type="button" disabled={busy} onClick={refresh}>Actualizar</button></div>
      {!rows&&!error&&<p className="empty" role="status">Cargando plantillas…</p>}
      {rows?.length===0&&<p className="empty">Aún no hay plantillas publicadas.</p>}
      {!!rows?.length&&<div className="table-wrap"><table>
        <thead><tr><th>Plantilla</th><th>Actualización</th><th>Acciones</th></tr></thead>
        <tbody>{rows.map(template=><tr key={template.id}>
          <td><strong>{template.title}</strong><small>{template.filename}</small></td><td>{stamp(template.updated_at)}</td>
          <td><div className="template-row-actions">
            <a href={'/api/templates/'+template.id+'/'} download>Descargar</a>
            {canManage&&<button type="button" aria-haspopup="dialog" disabled={busy} aria-label={'Gestionar '+template.title}
              onClick={event=>open(event,template)}>Gestionar</button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </>;
}

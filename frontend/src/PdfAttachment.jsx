import React, {useRef} from 'react';

const MAX_PDF_BYTES = 8 * 1024 * 1024;
const invalidPdf = 'Selecciona un PDF válido de hasta 8 MB.';

function readHeader(file){
  return new Promise((resolve,reject)=>{
    const reader = new window.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(file.slice(0,5));
  });
}

export default function PdfAttachment({name,label,selection,stored=false,required=false,disabled=false,onChange}){
  const input = useRef(null);
  const {file,error,checking} = selection||{};
  const ready = !checking && !error && Boolean(file||stored);
  const filename = file?.name || stored?.name;
  const chooseLabel = stored ? 'Cambiar PDF' : 'Adjuntar PDF';

  async function choose(event){
    const control = event.currentTarget;
    const selected = control.files[0];
    if(!selected||disabled||checking)return;
    control.value = '';
    if(!/\.pdf$/i.test(selected.name)||selected.size<5||selected.size>MAX_PDF_BYTES){
      onChange({error:invalidPdf});
      return;
    }
    onChange({checking:true});
    try{
      onChange(await readHeader(selected)==='%PDF-'?{file:selected}:{error:invalidPdf});
    }catch{
      onChange({error:invalidPdf});
    }
  }

  return <div className={'pdf-attachment'+(ready?' ready':'')}>
    <span className="pdf-attachment-mark" aria-hidden="true">{ready?'✓':'PDF'}</span>
    <div className="pdf-attachment-info">
      <strong>{label}{required&&<span className="required-mark" aria-hidden="true"> *</span>}</strong>
      {filename&&<small>{filename}</small>}
      <small className="pdf-attachment-status" role="status">
        {checking?'Comprobando PDF…':error?'PDF no seleccionado':file?'Listo para guardar':stored?'PDF guardado':required?'Pendiente':'Opcional'}
      </small>
      {error&&<p className="error" role="alert">{error}</p>}
    </div>
    <div className="pdf-attachment-actions">
      <input type="file" name={name} ref={input} accept="application/pdf,.pdf" hidden onChange={choose}/>
      {file
        ? <button type="button" className="link quitar-pdf" disabled={disabled} aria-label={'Quitar PDF de '+label}
            onClick={()=>onChange(undefined)}>Quitar PDF</button>
        : <button type="button" className="link" disabled={disabled||checking} aria-label={chooseLabel+' de '+label}
            onClick={()=>input.current.click()}>{chooseLabel}</button>}
      {error&&<button type="button" className="link" disabled={disabled}
        onClick={()=>onChange(undefined)}>{stored?'Conservar PDF':'Descartar selección'}</button>}
    </div>
  </div>;
}

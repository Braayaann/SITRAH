import React,{useLayoutEffect,useRef} from 'react';

export default function Dialog({title,titleId,busy,onDismiss,children}){
  const dialog=useRef(null),heading=useRef(null);
  useLayoutEffect(()=>{
    const element=dialog.current;
    element.showModal();
    heading.current.focus({preventScroll:true});
    return ()=>element.close();
  },[]);
  return <dialog className="account-dialog" ref={dialog} aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();onDismiss()}}>
    <header className="account-dialog-header">
      <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
      <button type="button" className="account-dialog-close" aria-label="Cerrar ventana"
        disabled={busy} onClick={onDismiss}>×</button>
    </header>
    {children}
  </dialog>;
}

import React,{useState} from 'react';

export default function AccountAvatar({name,photoUrl,className=''}) {
  const [failedSource,setFailedSource]=useState(null);
  const initials=name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  return <span className={'account-avatar '+className} aria-hidden="true">
    {photoUrl&&photoUrl!==failedSource
      ? <img src={photoUrl} alt="" onError={()=>setFailedSource(photoUrl)}/>
      : initials}
  </span>;
}

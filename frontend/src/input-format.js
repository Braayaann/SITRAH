export function formatRut(value){
 const raw=String(value??'').replace(/[^0-9k]/gi,'').toUpperCase();
 if(raw.length<2)return raw;
 const body=raw.slice(0,-1),dv=raw.at(-1);
 return body.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+'-'+dv;
}

export function formatMobile(value){
 const raw=String(value??'');
 let digits=raw.replace(/\D/g,'');
 if(/^\s*\+?56[\s()-]*9/.test(raw)&&digits.length===11)digits=digits.slice(2);
 // Los anexos, teléfonos fijos y números extranjeros conservan su formato.
 if(!/^9\d{0,8}$/.test(digits)||/[^\d\s()+-]/.test(raw))return raw;
 return [digits.slice(0,1),digits.slice(1,5),digits.slice(5,9)].filter(Boolean).join(' ');
}

export function formattedEdit(previous,raw,position,inputType,format){
 if(inputType?.startsWith('delete')&&raw.length<previous.length&&format(raw)===previous){
  const index=inputType==='deleteContentForward'?position:position-1;
  if(index>=0&&index<raw.length){raw=raw.slice(0,index)+raw.slice(index+1);if(index<position)position--;}
 }
 const value=format(raw),count=format(raw.slice(0,position)).replace(/[^a-z0-9]/gi,'').length;
 let cursor=0,remaining=count;
 while(cursor<value.length&&remaining){if(/[a-z0-9]/i.test(value[cursor]))remaining--;cursor++;}
 return {value,cursor};
}

export const PLACEHOLDERS={
 requester:'Ej.: María González Pérez',position:'Ej.: Secretaría de departamento',
 contact:'Ej.: nombre@uchile.cl',requester_phone:'Ej.: 9 1111 2222 o anexo 1234',
 provider:'Ej.: Juan Pérez González',identifier:'Ej.: 21.278.881-3',email:'Ej.: prestador@correo.cl',
 address:'Ej.: Av. Grecia 3401, departamento 201',locality:'Escribe una comuna, ej.: Ñuñoa',
 provider_phone:'Ej.: 9 1111 2222',nationality:'Ej.: Argentina',
 weekly_hours:'Ej.: 4',total_hours:'Ej.: 32',lective_hours:'Ej.: 24',non_lective_hours:'Ej.: 8',
 supervisor:'Ej.: María González Pérez',supervisor_identifier:'Ej.: 21.278.881-3',
 service_location:'Ej.: Campus Juan Gómez Millas, Santiago',
 work:'Describe las tareas concretas que realizará el prestador.',
 justification:'Explica para qué se requiere el servicio y qué resultado se espera.',
 cost_center:'Ingresa el código del centro de costo',amount:'Ej.: 1200000',
 travel_reason:'Indica el destino, motivo y condiciones de los viáticos.',
 public_entity:'Ej.: Universidad de Chile',public_duties:'Ej.: Profesional de apoyo',
 public_hours:'Ej.: 44',public_schedule:'Ej.: lunes a viernes, de 09:00 a 18:00',
 public_period:'Ej.: del 01/03/2027 al 31/12/2027',
 remarks:'Agrega otros antecedentes relevantes, si corresponde.',
 summer_reason:'Explica por qué las labores deben realizarse en enero o febrero.',
 bank_name:'Ej.: BancoEstado',account_number:'Ingresa el número de cuenta sin puntos ni guion',
 holder:'Nombre completo del titular de la cuenta',
};

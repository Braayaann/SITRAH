from io import BytesIO
from pathlib import Path
from zipfile import BadZipFile, ZipFile
from zlib import error as InvalidCompression

from django.db import transaction
from django.http import FileResponse, JsonResponse
from django.utils import timezone

from .models import Template
from .validation import Invalid, check_file, string
from .views import api, body, profile

DOCX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
TEMPLATE_FIELDS = ('id', 'title', 'filename', 'updated_at', 'version')


def check_word(file):
    try:
        with ZipFile(file) as package:
            types = package.getinfo('[Content_Types].xml')
            package.getinfo('_rels/.rels')
            package.getinfo('word/document.xml')
            parts = package.infolist()
            if (len(parts) > 5000 or sum(part.file_size for part in parts) > 100 * 1024 * 1024
                    or any(part.filename.lower().endswith('/vbaproject.bin') for part in parts)
                    or types.file_size > 128 * 1024
                    or b'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml' not in package.read(types)):
                raise Invalid('Selecciona un documento Word .docx válido y sin macros.')
    except (BadZipFile, InvalidCompression, KeyError, NotImplementedError, RuntimeError, OSError):
        raise Invalid('Selecciona un documento Word .docx válido y sin macros.')
    file.seek(0)


def template_file(request, required):
    files = request.FILES
    if set(files) - {'file'} or len(files.getlist('file')) > 1:
        raise Invalid('Selecciona un solo archivo para la plantilla.')
    file = files.get('file')
    if file is None and not required:
        return {}
    if not file or not 0 < file.size <= 8 * 1024 * 1024:
        raise Invalid('Selecciona un archivo PDF o Word de hasta 8 MB.')
    suffix = Path(file.name).suffix.lower()
    if suffix == '.pdf':
        check_file(file)
        content_type = 'application/pdf'
    elif suffix == '.docx':
        check_word(file)
        content_type = DOCX_CONTENT_TYPE
    else:
        raise Invalid('Selecciona un PDF o un documento Word .docx.')
    return {'filename':file.name, 'content_type':content_type, 'content':file.read()}


def require_template_manager(request):
    if profile(request).role != 'personas':
        raise Invalid('Solo Gestión de Personas puede administrar las plantillas.',403)


def template_summary(template):
    return {key:getattr(template,key) for key in TEMPLATE_FIELDS}


@api('GET','POST')
def templates(request):
    if request.method == 'GET':
        rows = Template.objects.filter(removed_at__isnull=True).order_by('title','id').values(*TEMPLATE_FIELDS)
        return JsonResponse({'templates':list(rows)})
    require_template_manager(request)
    title = string(request.POST,'title','nombre de la plantilla',160)
    template = Template.objects.create(title=title,**template_file(request,required=True))
    return JsonResponse(template_summary(template),status=201)


@api('GET','POST','DELETE')
def template_detail(request,pk):
    active = Template.objects.filter(pk=pk,removed_at__isnull=True)
    if request.method == 'GET':
        template = active.first()
        if template is None:
            raise Invalid('Plantilla no disponible.',404)
        return FileResponse(BytesIO(template.content), as_attachment=True, filename=template.filename,
                            content_type=template.content_type)
    require_template_manager(request)
    deleting = request.method == 'DELETE'
    if deleting:
        data = body(request)
        version = data.get('version') if type(data.get('version')) is int else None
    else:
        version = request.POST.get('version', '')
        version = int(version) if version.isascii() and version.isdecimal() and len(version)<=10 else None
    with transaction.atomic():
        template = active.defer('content').select_for_update().first()
        if template is None:
            raise Invalid('Plantilla no disponible.',404)
        if version != template.version:
            raise Invalid('La plantilla cambió. Actualiza la lista antes de continuar.',409)
        if deleting:
            template.removed_at = timezone.now()
            template.save(update_fields=['removed_at'])
            return JsonResponse({'id':template.pk})
        template.title = string(request.POST,'title','nombre de la plantilla',160)
        attachment = template_file(request,required=False)
        for field,value in attachment.items():
            setattr(template,field,value)
        template.version += 1
        template.save(update_fields=['title','version','updated_at',*attachment])
        return JsonResponse(template_summary(template))

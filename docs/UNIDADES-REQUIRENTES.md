# Catálogo de unidades requirentes

La migración `0012_requesting_unit_catalog` incorpora las 15 unidades informadas por la Facultad y «Otra unidad». Se conservan tildes y se escribe Departamento en lugar de Depto. La lista está definida en `backend/tramites/unit_catalog.py`.

La selección se realiza al crear o gestionar una cuenta con perfil Unidad requirente. La solicitud toma la unidad de esa cuenta. Un nombre como Decanato o Dirección Académica en este catálogo identifica la unidad solicitante; no otorga el perfil de aprobación correspondiente.

La migración reconoce diferencias de tildes y la abreviatura Depto., y unifica Departamento de Historia con Departamento de Ciencias Históricas. Si existe un único registro, conserva su identificador. Si ya hay duplicados, conserva el registro canónico, reasigna sus cuentas y expedientes y deja el duplicado inactivo, sin eliminar registros. Se respetan unidades previamente desactivadas y otras unidades antiguas no equivalentes; revisarlas con la Facultad antes de cambiar sus cuentas.

«Otra unidad» es una opción del catálogo; no crea automáticamente una unidad nueva. No agrega direcciones, usuarios ni permisos de aprobación.

El arranque Docker aplica la migración. También puede aplicarse mediante `python manage.py migrate`. El alta inicial de Dirección DEA admite el catálogo preconfigurado en una base sin usuarios ni expedientes. El comando de demostración utiliza los mismos nombres y no vuelve a crear Departamento de Historia.

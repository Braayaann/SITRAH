#!/usr/bin/env bash
set -euo pipefail

fail() { printf '%s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Uso:
  ./scripts/facultad.sh iniciar DOMINIO PUERTO_INTERNO [--sin-compilar]
  ./scripts/facultad.sh cuenta USUARIO "NOMBRE COMPLETO" CORREO
  ./scripts/facultad.sh estado

Ejecutar en el servidor autorizado por la Facultad. El dominio corresponde al
proxy HTTPS de TI y el puerto interno se publica solamente en 127.0.0.1.
USAGE
}

operation=${1:-}
case "$operation" in
  iniciar|cuenta|estado) shift ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 1 ;;
esac

cd "$(dirname "${BASH_SOURCE[0]}")/.."
project=sitrah-facultad
env_file=.env.facultad
# Do not inherit settings from another deployment or shell.
unset FACULTAD_HOST FACULTAD_VERSION FACULTAD_SECRET_KEY FACULTAD_DB_PASSWORD SITRAH_PORT
unset SITRAH_FOLIO_PREFIX SITRAH_APPROVAL_THRESHOLD_CLP SITRAH_APPROVAL_EQUAL_ROUTE SITRAH_TEMPLATES_DIR
compose=(docker compose --project-name "$project" --env-file "$env_file" -f compose.yaml -f compose.facultad.yaml)

validate_domain() {
  local domain=$1 label
  local -a labels
  [[ ${#domain} -le 253 && $domain == *.* && $domain != .* && $domain != *. && $domain != *..* ]] || return 1
  IFS=. read -ra labels <<< "$domain"
  for label in "${labels[@]}"; do
    [[ $label =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$ ]] || return 1
  done
}

if [[ $operation == iniciar ]]; then
  [[ $# == 2 || ( $# == 3 && $3 == --sin-compilar ) ]] || fail "Indica el dominio y el puerto interno. Usa --help para ver un ejemplo de uso."
  domain=$1
  port=$2
  validate_domain "$domain" || fail "Indica solo el dominio que te dio TI, sin https:// ni rutas."
  [[ $port =~ ^[0-9]{1,5}$ ]] && ((10#$port >= 1 && 10#$port <= 65535)) || fail "El puerto debe estar entre 1 y 65535."
  port=$((10#$port))
  if [[ -f .revision-facultad ]]; then
    revision=$(cat .revision-facultad)
  else
    revision=$(git rev-parse HEAD) || fail "Necesitas un checkout o el paquete preparado de la Facultad."
    [[ -z $(git status --porcelain --untracked-files=no) ]] || fail "El checkout tiene cambios locales. Usa la revisión aprobada o el paquete preparado."
  fi
  [[ $revision =~ ^[0-9a-f]{40}$ ]] || fail "La revisión del paquete es inválida."
  revision=${revision:0:12}
elif [[ $operation == cuenta ]]; then
  [[ $# == 3 && $1 != -* ]] || fail 'Indica usuario, "nombre completo" y correo institucional.'
  [[ -t 0 && -t 1 ]] || fail "Abre una terminal interactiva para ingresar la contraseña en forma oculta."
else
  [[ $# == 0 ]] || fail "estado no recibe argumentos."
fi

command -v docker >/dev/null || fail "TI debe proporcionar un servidor con Docker y Docker Compose."
docker compose version >/dev/null || fail "Docker Compose no está disponible."
context_endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$(docker context show)")
[[ $context_endpoint == unix://* && ${DOCKER_HOST:-unix://} == unix://* ]] || fail "Usa el Docker local del servidor de la Facultad."
server_arch=$(docker info --format '{{.Architecture}}')
case "$server_arch" in
  x86_64|amd64) image_platform=linux/amd64 ;;
  aarch64|arm64) image_platform=linux/arm64 ;;
  *) fail "Arquitectura de Docker no contemplada: $server_arch." ;;
esac

if [[ $operation == iniciar ]]; then
  if [[ ! -e $env_file && ! -L $env_file ]]; then
    containers=$(docker ps -aq --filter "label=com.docker.compose.project=$project")
    volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$project")
    [[ -z $containers && -z $volumes ]] || fail "El proyecto ya tiene recursos. TI debe recuperar su archivo de configuración antes de continuar."
    for volume in "${project}_pgdata" "${project}_documentos"; do
      if docker volume inspect "$volume" >/dev/null 2>&1; then
        fail "Ya existe el volumen $volume. Verifica su origen con TI."
      fi
    done
    command -v openssl >/dev/null || fail "Se necesita OpenSSL para generar claves nuevas."
    secret=$(openssl rand -hex 48)
    db_password=$(openssl rand -hex 32)
    umask 077
    temp_env=$(mktemp .env.facultad.XXXXXXXX)
    trap 'rm -f "$temp_env"' EXIT
    printf '%s\n' "FACULTAD_HOST=$domain" "SITRAH_PORT=$port" "FACULTAD_VERSION=$revision" \
      "FACULTAD_SECRET_KEY=$secret" "FACULTAD_DB_PASSWORD=$db_password" > "$temp_env"
    ln "$temp_env" "$env_file" || fail "Ya existe un archivo de configuración. Se conservó el archivo existente."
  fi
  [[ -f $env_file && ! -L $env_file ]] || fail "El archivo $env_file debe ser un archivo regular."
  grep -Fxq "FACULTAD_HOST=$domain" "$env_file" &&
    grep -Fxq "SITRAH_PORT=$port" "$env_file" &&
    grep -Fxq "FACULTAD_VERSION=$revision" "$env_file" || fail "El dominio, puerto o revisión difiere de la instalación preparada. TI debe revisar $env_file."
  "${compose[@]}" config --quiet
  if [[ ${3:-} == --sin-compilar ]]; then
    for image in "sitrah-facultad-backend:$revision" "sitrah-facultad-frontend:$revision" postgres:16-alpine; do
      platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image" 2>/dev/null) ||
        fail "Falta la imagen $image. Carga el paquete de imágenes preparado."
      [[ $platform == "$image_platform" ]] ||
        fail "La imagen $image es para $platform. Carga el paquete $image_platform."
    done
    "${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 180
  else
    "${compose[@]}" up -d --build --wait --wait-timeout 180
  fi
  "${compose[@]}" ps
  printf 'Comprueba https://%s/api/health/ desde la red de la Facultad.\n' "$domain"
  exit
fi

[[ -f $env_file && ! -L $env_file ]] || fail "Primero prepara la instalación con el comando iniciar."
"${compose[@]}" config --quiet
if [[ $operation == cuenta ]]; then
  "${compose[@]}" exec backend python manage.py create_account --administrador-inicial --name "$2" --email "$3" "$1" direccion_dea
else
  "${compose[@]}" ps
fi

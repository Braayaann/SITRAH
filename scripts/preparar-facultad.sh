#!/usr/bin/env bash
set -euo pipefail

case ${1:-} in
  amd64|arm64) architecture=$1 ;;
  *) echo 'Uso: ./scripts/preparar-facultad.sh amd64|arm64 [RUTA_ABSOLUTA_CODIGO_TAR_GZ]' >&2; exit 1 ;;
esac
[[ $# -le 2 ]] || exit 1
archive=${2:-}
if [[ -n $archive && ($archive != /* || ! -f $archive) ]]; then
  echo "Indica la ruta absoluta al paquete de código entregado." >&2
  exit 1
fi

cd "$(dirname "${BASH_SOURCE[0]}")/.."
command -v docker >/dev/null || { echo 'Hace falta Docker con Buildx.' >&2; exit 1; }
docker buildx version >/dev/null
source_dir=$(mktemp -d)
trap 'rm -rf "$source_dir"' EXIT
if [[ -n $archive ]]; then
  tar -xzf "$archive" -C "$source_dir"
  revision=$(cat "$source_dir/.revision-facultad")
else
  revision=$(git rev-parse HEAD)
  git archive "$revision" | tar -x -C "$source_dir"
  printf '%s\n' "$revision" > "$source_dir/.revision-facultad"
fi
[[ $revision =~ ^[0-9a-f]{40}$ ]] || { echo 'La revisión del paquete es inválida.' >&2; exit 1; }
short_revision=${revision:0:12}
package_dir="${TMPDIR:-/tmp}/facultad-$short_revision-linux-$architecture"
mkdir "$package_dir" || { echo "La carpeta $package_dir ya existe o no está disponible." >&2; exit 1; }
tar -C "$source_dir" -czf "$package_dir/codigo.tar.gz" .
platform="linux/$architecture"
backend="sitrah-facultad-backend:$short_revision"
frontend="sitrah-facultad-frontend:$short_revision"
docker buildx build --platform "$platform" --load --tag "$backend" "$source_dir/backend"
docker buildx build --platform "$platform" --load --tag "$frontend" "$source_dir/frontend"
docker pull --platform "$platform" postgres:16-alpine
docker image save "$backend" "$frontend" postgres:16-alpine | gzip -1 > "$package_dir/imagenes.tar.gz"
(
  cd "$package_dir"
  if command -v sha256sum >/dev/null; then
    sha256sum codigo.tar.gz imagenes.tar.gz > SHA256SUMS
  else
    shasum -a 256 codigo.tar.gz imagenes.tar.gz > SHA256SUMS
  fi
)
printf 'Paquete preparado en %s\n' "$package_dir"

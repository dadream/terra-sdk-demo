#!/usr/bin/env bash
# Optional workstation launcher for a hardware Chromium distribution with
# an Xvfb image, Mesa Vulkan drivers and access to an Intel render node.
set -euo pipefail
: "${TERRA_CHROME_DIR:?Set the absolute Chromium distribution directory}"
: "${TERRA_CHROME_IMAGE:?Set a local Docker image with Xvfb and Mesa}"
test_container="terra-sdk-chromium-hardware155-$$"
test_profile=
for argument in "$@"; do
  case "$argument" in
    --user-data-dir=*) test_profile=${argument#*=} ;;
  esac
done
[[ -x "$TERRA_CHROME_DIR/chrome" && "$TERRA_CHROME_DIR" == /* ]]
[[ -d "$test_profile" && "$test_profile" == /* ]]
device=/dev/dri/renderD128
cleanup() { docker rm -f "$test_container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 130' INT TERM
docker run --rm --init --name "$test_container" --network host --pull never --shm-size 256m \
  -e VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/intel_icd.x86_64.json --device "$device" \
  --group-add "$(stat -c %g "$device")" --user "$(id -u):$(id -g)" \
  -v "$TERRA_CHROME_DIR:/opt/chromium:ro" -v "$test_profile:$test_profile" \
  --entrypoint /usr/bin/xvfb-run "$TERRA_CHROME_IMAGE" --auto-servernum \
  --server-args="-screen 0 1920x1080x24 -nolisten tcp -extension GLX" \
  /opt/chromium/chrome "$@" --enable-gpu --use-gl=angle --use-angle=vulkan \
  --enable-features=Vulkan --disable-vulkan-surface

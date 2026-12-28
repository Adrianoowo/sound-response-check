#!/usr/bin/env bash
# install.sh — One-command installer & launcher for "The Sound Response Check"
# Works on macOS (Intel & Apple Silicon) and Linux — even on a fresh machine
# with no Node.js or Git preinstalled.
#
# Usage:
#   Full Studio (Editor + Player + Tracker + Relay):
#     curl -fsSL https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.sh | bash -s -- full
#
#   Experience Only (Player + Tracker + Relay):
#     curl -fsSL https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.sh | bash -s -- player
#
#   Local run from inside the repo:
#     ./scripts/install.sh full
#     ./scripts/install.sh player
#
# Optional env vars:
#   SRC_MODE=full|player          (overrides CLI argument if omitted)
#   SRC_INSTALL_DIR=/custom/path  (default: ~/sound-response-check)
#   SRC_REPO_URL=...              (default: GitHub HTTPS URL)
#   SRC_NO_OPEN=1                 (do not auto-open browser)

set -euo pipefail

REPO_OWNER="Adrianoowo"
REPO_NAME="sound-response-check"
REPO_BRANCH="${SRC_BRANCH:-main}"
REPO_URL="${SRC_REPO_URL:-https://github.com/${REPO_OWNER}/${REPO_NAME}.git}"
TARBALL_URL="https://github.com/${REPO_OWNER}/${REPO_NAME}/archive/refs/heads/${REPO_BRANCH}.tar.gz"
INSTALL_DIR="${SRC_INSTALL_DIR:-$HOME/${REPO_NAME}}"
PORTABLE_NODE_DIR="$HOME/.sound-response-check-node"
RELAY_PORT="${RELAY_PORT:-8765}"

MODE="${1:-${SRC_MODE:-player}}"
case "$MODE" in
  full|editor|studio)
    MODE="full"
    ;;
  player|experience|run)
    MODE="player"
    ;;
  *)
    echo "[!] Unknown mode '$MODE'. Use 'full' or 'player'."
    exit 1
    ;;
esac

RELAY_PID=""
cleanup() {
  if [ -n "$RELAY_PID" ] && kill -0 "$RELAY_PID" 2>/dev/null; then
    echo ""
    echo "[i] Stopping head-tracking relay (PID $RELAY_PID)..."
    kill "$RELAY_PID" 2>/dev/null || true
    wait "$RELAY_PID" 2>/dev/null || true
  fi
}
trap cleanup INT TERM EXIT

print_banner() {
  echo ""
  echo "================================================================"
  echo "  THE SOUND RESPONSE CHECK — Site-19 Acoustic Evaluation"
  if [ "$MODE" = "full" ]; then
    echo "  MODE: FULL STUDIO (Editor + Player + Tracker + Relay)"
  else
    echo "  MODE: EXPERIENCE ONLY (Player + Tracker + Relay)"
  fi
  echo "================================================================"
  echo ""
}

has_working_git() {
  if ! command -v git >/dev/null 2>&1; then
    return 1
  fi
  # On fresh macOS without Xcode Command Line Tools, /usr/bin/git is a shim
  # that pops up an interactive GUI install dialog. Check xcode-select first.
  if [ "$(uname -s)" = "Darwin" ]; then
    if ! xcode-select -p >/dev/null 2>&1; then
      return 1
    fi
  fi
  git --version >/dev/null 2>&1
}

node_major_version() {
  if ! command -v node >/dev/null 2>&1; then
    echo "0"
    return
  fi
  node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo "0"
}

is_our_repo_dir() {
  local dir="$1"
  [ -f "$dir/package.json" ] && [ -f "$dir/vite.config.js" ] && grep -q '"name"[[:space:]]*:[[:space:]]*"sound-response-check"' "$dir/package.json" 2>/dev/null
}

ensure_node() {
  local major
  major="$(node_major_version)"
  if [ "$major" -ge 18 ] 2>/dev/null && command -v npm >/dev/null 2>&1; then
    echo "[ok] Using Node.js $(node -v) and npm $(npm -v)"
    return 0
  fi

  # Check previously downloaded portable runtime
  if [ -x "$PORTABLE_NODE_DIR/bin/node" ]; then
    export PATH="$PORTABLE_NODE_DIR/bin:$PATH"
    major="$(node_major_version)"
    if [ "$major" -ge 18 ] 2>/dev/null; then
      echo "[ok] Using cached portable Node.js $(node -v)"
      return 0
    fi
  fi

  echo "[i] Node.js 18+ not found. Installing a portable Node.js v22 LTS runtime..."
  echo "    (No admin password or Homebrew required.)"

  local os_name arch_name os_tag arch_tag
  os_name="$(uname -s)"
  arch_name="$(uname -m)"

  case "$os_name" in
    Darwin) os_tag="darwin" ;;
    Linux)  os_tag="linux" ;;
    *)
      echo "[!] Unsupported OS '$os_name'. Please install Node.js 22 LTS from https://nodejs.org/"
      exit 1
      ;;
  esac

  case "$arch_name" in
    arm64|aarch64) arch_tag="arm64" ;;
    x86_64|amd64)  arch_tag="x64" ;;
    *)
      echo "[!] Unsupported CPU architecture '$arch_name'. Please install Node.js 22 LTS from https://nodejs.org/"
      exit 1
      ;;
  esac

  local sums_url="https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt"
  local tarball
  tarball="$(curl -fsSL "$sums_url" | grep -oE "node-v22\.[0-9]+\.[0-9]+-${os_tag}-${arch_tag}\.tar\.gz" | head -n 1 || true)"
  if [ -z "$tarball" ]; then
    echo "[!] Could not find a Node.js v22 download for ${os_tag}-${arch_tag}."
    echo "    Please install Node.js LTS manually from https://nodejs.org/ and re-run this command."
    exit 1
  fi

  local tmp_dir
  tmp_dir="$(mktemp -d)"
  echo "[i] Downloading $tarball..."
  if ! curl -fL --progress-bar "https://nodejs.org/dist/latest-v22.x/${tarball}" -o "$tmp_dir/$tarball"; then
    rm -rf "$tmp_dir"
    echo "[!] Failed to download Node.js. Check your internet connection or install from https://nodejs.org/"
    exit 1
  fi

  rm -rf "$PORTABLE_NODE_DIR"
  mkdir -p "$PORTABLE_NODE_DIR"
  tar -xzf "$tmp_dir/$tarball" -C "$PORTABLE_NODE_DIR" --strip-components=1
  rm -rf "$tmp_dir"

  export PATH="$PORTABLE_NODE_DIR/bin:$PATH"
  echo "[ok] Installed portable Node.js $(node -v) to $PORTABLE_NODE_DIR"
}

fetch_or_update_repo() {
  # If user ran the script from inside the repo itself, use it in place.
  if is_our_repo_dir "$(pwd)"; then
    APP_DIR="$(pwd)"
    echo "[ok] Using existing project folder: $APP_DIR"
    return 0
  fi

  APP_DIR="$INSTALL_DIR"

  if is_our_repo_dir "$APP_DIR"; then
    echo "[i] Project already exists at $APP_DIR"
    if [ -d "$APP_DIR/.git" ] && has_working_git; then
      echo "[i] Checking for latest updates..."
      if ! git -C "$APP_DIR" pull --ff-only 2>/dev/null; then
        echo "[!] Could not auto-update via git (offline or local changes). Using existing copy."
      fi
    elif has_working_git; then
      echo "[ok] Using existing copy at $APP_DIR"
    else
      echo "[i] Updating copy from GitHub archive..."
      download_tarball "$APP_DIR" || echo "[!] Could not reach GitHub; using existing copy."
    fi
    return 0
  fi

  if has_working_git; then
    echo "[i] Cloning repository into $APP_DIR..."
    if git clone --depth 1 --branch "$REPO_BRANCH" "$REPO_URL" "$APP_DIR"; then
      echo "[ok] Cloned into $APP_DIR"
      return 0
    fi
    echo "[!] git clone failed. Trying direct archive download instead..."
  fi

  echo "[i] Downloading project archive into $APP_DIR..."
  if ! download_tarball "$APP_DIR"; then
    echo ""
    echo "[!] Could not download the repository from GitHub."
    echo "    If the repository is PRIVATE:"
    echo "      - Ask the author to make it Public (or invite you as a collaborator), OR"
    echo "      - Download the ZIP from GitHub, unzip it, open Terminal in that folder, and run:"
    echo "          ./scripts/install.sh $MODE"
    echo ""
    exit 1
  fi
  echo "[ok] Downloaded into $APP_DIR"
}

download_tarball() {
  local dest="$1"
  local tmp_dir
  tmp_dir="$(mktemp -d)"
  if ! curl -fsSL "$TARBALL_URL" -o "$tmp_dir/repo.tar.gz"; then
    rm -rf "$tmp_dir"
    return 1
  fi
  mkdir -p "$dest"
  tar -xzf "$tmp_dir/repo.tar.gz" -C "$dest" --strip-components=1
  rm -rf "$tmp_dir"
  return 0
}

install_dependencies() {
  cd "$APP_DIR"
  echo "[i] Installing dependencies..."
  if [ -f "package-lock.json" ]; then
    if npm ci --no-audit --no-fund; then
      echo "[ok] Dependencies installed (npm ci)."
      return 0
    fi
    echo "[!] Lockfile out of sync — retrying with npm install..."
  fi
  npm install --no-audit --no-fund
  echo "[ok] Dependencies installed (npm install)."
}

is_port_listening() {
  local port="$1"
  node -e "
    import('net').then(({ default: net }) => {
      const s = net.createConnection({ host: '127.0.0.1', port: Number(process.argv[1]) });
      s.once('connect', () => { s.destroy(); process.exit(0); });
      s.once('error', () => { process.exit(1); });
      setTimeout(() => { s.destroy(); process.exit(1); }, 400);
    });
  " "$port" >/dev/null 2>&1
}

start_relay() {
  if [ ! -f "$APP_DIR/server/relay-server.js" ]; then
    echo "[!] Head-tracking relay (server/relay-server.js) not found — skipping."
    return 0
  fi
  if is_port_listening "$RELAY_PORT"; then
    echo "[ok] Head-tracking relay already running on port $RELAY_PORT."
    return 0
  fi
  echo "[i] Starting head-tracking WebSocket relay on port $RELAY_PORT..."
  PORT="$RELAY_PORT" node "$APP_DIR/server/relay-server.js" &
  RELAY_PID=$!
  sleep 0.5
}

print_cert_tip() {
  echo ""
  echo "  TIP: Your browser may show a 'Your connection is not private' warning."
  echo "       That is normal — it uses a local self-signed HTTPS certificate"
  echo "       so mobile phone head-tracking works over Wi-Fi."
  echo "       Click 'Advanced' -> 'Proceed to localhost' to continue."
  echo ""
  echo "  PRESS Ctrl+C in this window to stop everything cleanly."
  echo "----------------------------------------------------------------"
  echo ""
}

run_full() {
  start_relay
  local open_args=""
  if [ "${SRC_NO_OPEN:-0}" != "1" ]; then
    open_args="--open /src/editor/index.html"
  fi
  echo ""
  echo "----------------------------------------------------------------"
  echo "  FULL STUDIO IS STARTING"
  echo "    Editor (DAW):    https://localhost:3000/src/editor/index.html"
  echo "    Player (CCTV):   https://localhost:3000/src/player/index.html"
  echo "    Phone Tracker:   https://localhost:3000/src/tracker/index.html"
  echo "    Tracker Relay:   ws://localhost:${RELAY_PORT}"
  print_cert_tip
  # shellcheck disable=SC2086
  npx vite --host --port 3000 $open_args
}

run_player() {
  echo "[i] Building production experience bundle..."
  npm run build
  start_relay
  local open_args=""
  if [ "${SRC_NO_OPEN:-0}" != "1" ]; then
    open_args="--open /src/player/index.html"
  fi
  echo ""
  echo "----------------------------------------------------------------"
  echo "  EXPERIENCE (PLAYER ONLY) IS STARTING"
  echo "    Player (CCTV):   https://localhost:4173/src/player/index.html"
  echo "    Phone Tracker:   https://localhost:4173/src/tracker/index.html"
  echo "    Tracker Relay:   ws://localhost:${RELAY_PORT}"
  echo ""
  echo "    Controls: Spacebar (or single arcade button) = THE ONLY INPUT"
  print_cert_tip
  # shellcheck disable=SC2086
  npx vite preview --host --port 4173 $open_args
}

print_banner
ensure_node
fetch_or_update_repo
install_dependencies

if [ "$MODE" = "full" ]; then
  run_full
else
  run_player
fi

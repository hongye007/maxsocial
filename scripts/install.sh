#!/usr/bin/env bash
set -euo pipefail

# Override MAXSOCIAL_INSTALL_BASE_URL to point to your self-hosted MaxSocial instance.
BASE_URL="${MAXSOCIAL_INSTALL_BASE_URL:-https://your-maxsocial-host.example.com}"
TARBALL_URL="${BASE_URL}/downloads/maxsocial-cli.tar.gz"
INSTALL_ROOT="${HOME}/.maxsocial/cli"
BIN_DIR="${HOME}/.local/bin"
BIN_PATH="${BIN_DIR}/maxsocial"

echo "==> MaxSocial CLI 安装程序"

if ! command -v node >/dev/null 2>&1; then
  echo "错误：未检测到 Node.js（需要 Node.js 20+）。"
  if [[ "$(uname -s)" == "Darwin" ]]; then
    echo "请先安装 Node.js：brew install node  或访问 https://nodejs.org/"
  else
    echo "请先安装 Node.js 20+：https://nodejs.org/"
  fi
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "${NODE_MAJOR}" -lt 20 ]; then
  echo "错误：当前 Node.js 版本过低（v$(node -v)），需要 Node.js 20+。"
  exit 1
fi

mkdir -p "${INSTALL_ROOT}" "${BIN_DIR}"
TMP_TAR="$(mktemp)"
trap 'rm -f "${TMP_TAR}"' EXIT

echo "==> 正在下载 MaxSocial CLI (${TARBALL_URL})..."
if ! curl -fsSL "${TARBALL_URL}" -o "${TMP_TAR}"; then
  echo "HTTPS 下载失败，尝试 HTTP 回退..."
  HTTP_URL="${TARBALL_URL/https:\/\//http:\/\/}"
  curl -fsSL "${HTTP_URL}" -o "${TMP_TAR}"
fi

rm -rf "${INSTALL_ROOT:?}/app"
mkdir -p "${INSTALL_ROOT}/app"
tar -xzf "${TMP_TAR}" -C "${INSTALL_ROOT}/app"

cat > "${BIN_PATH}" <<'WRAPPER'
#!/usr/bin/env bash
set -euo pipefail
exec node "${HOME}/.maxsocial/cli/app/dist/main.js" "$@"
WRAPPER
chmod +x "${BIN_PATH}"

if [ -w "/usr/local/bin" ]; then
  ln -sf "${BIN_PATH}" /usr/local/bin/maxsocial 2>/dev/null || true
fi

add_path_hint() {
  local rc_file="$1"
  if [ -f "${rc_file}" ] && ! grep -q '\.local/bin' "${rc_file}"; then
    printf '\n# MaxSocial CLI\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "${rc_file}"
  fi
}

add_path_hint "${HOME}/.zshrc"
add_path_hint "${HOME}/.bashrc"

export PATH="${BIN_DIR}:${PATH}"

echo ""
echo "✓ MaxSocial CLI 已安装到 ${BIN_PATH}"
echo "如果当前终端仍提示 command not found，请先执行：export PATH=\"\$HOME/.local/bin:\$PATH\""
echo "接下来直接粘贴网页里的「连接并启动执行服务」配对命令即可。"

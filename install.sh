#!/usr/bin/env bash
# ============================================================================
# dsh-prompt-enhance v1.0.0 一键安装与体检（面向 DSH 桌面版 profile）
# ----------------------------------------------------------------------------
# 用法:
#   ./install.sh [--dry-run | --check] [DSH_HOME] [PROFILE]
# 默认: DSH_HOME=$HOME/.dsh, PROFILE=desktop
# ============================================================================
set -euo pipefail

MODE="install"
case "${1:-}" in
  --dry-run) MODE="dry-run"; shift ;;
  --check)   MODE="check";   shift ;;
esac

DSH_HOME="${1:-${DSH_HOME:-$HOME/.dsh}}"
PROFILE="${2:-desktop}"
PKG="dsh-prompt-enhance"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PROFILE_DIR="$DSH_HOME/profiles/$PROFILE"
PATCH_FILE="$PROFILE_DIR/cordis.patch.yml"
PKG_JSON="$PROFILE_DIR/package.json"
NODE_MODULES="$PROFILE_DIR/node_modules"
TARGET_LINK="$NODE_MODULES/$PKG"
PATCH_MARK="id: prompt-enhance"

fail() { printf '  \033[31m✗ %s\033[0m\n' "$1"; exit 1; }
ok()   { printf '  \033[32m✅ %s\033[0m\n' "$1"; }

[ -d "$PROFILE_DIR" ] || fail "未找到 profile 目录 $PROFILE_DIR(可用 \$1 指定 DSH_HOME, \$2 指定 PROFILE)"
[ -f "$REPO_DIR/lib/index.js" ] && [ -f "$REPO_DIR/lib/client.js" ] \
  || fail "请在 dsh-prompt-enhance 仓库目录中运行本脚本"

resolve_node() {
  local dsh_node="$DSH_HOME/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
  if [ -x "$dsh_node" ]; then
    echo "$dsh_node"
  elif command -v node >/dev/null 2>&1; then
    command -v node
  fi
}

# ---------------------------------------------------------------------------
# 只读体检 (--check)
# ---------------------------------------------------------------------------
if [ "$MODE" = "check" ]; then
  problems=0

  if [ -L "$TARGET_LINK" ]; then
    resolved="$(readlink "$TARGET_LINK")"
    if [ "$resolved" = "$REPO_DIR" ]; then
      ok "插件软链存在且指向本仓库 ($TARGET_LINK)"
    else
      printf '  \033[31m❌ 链接指向他处: %s (期望 %s)\033[0m\n' "$resolved" "$REPO_DIR"
      problems=$((problems+1))
    fi
  elif [ -d "$TARGET_LINK" ]; then
    printf '  \033[31m❌ 是实体目录副本（旧式安装），源码改动不会生效 —— 请重跑 install.sh\033[0m\n'
    problems=$((problems+1))
  else
    printf '  \033[31m❌ 未安装: %s 不存在\033[0m\n' "$TARGET_LINK"
    problems=$((problems+1))
  fi

  registered=0
  if [ -f "$PKG_JSON" ] && grep -q '"dsh-prompt-enhance"' "$PKG_JSON"; then
    ok "已注册于 $PKG_JSON (dependencies / dsh.profile.bundles)"
    registered=1
  fi
  if [ -f "$PATCH_FILE" ] && grep -q "$PATCH_MARK" "$PATCH_FILE"; then
    ok "已配置于 $PATCH_FILE ($PATCH_MARK)"
    registered=1
  fi
  if [ "$registered" = 0 ]; then
    printf '  \033[31m❌ 未在 %s 或 %s 中找到注册项\033[0m\n' "$PKG_JSON" "$PATCH_FILE"
    problems=$((problems+1))
  fi

  NODE_BIN="$(resolve_node)"
  if [ -n "${NODE_BIN:-}" ]; then
    if (cd "$REPO_DIR" && "$NODE_BIN" tests/contract-sentinel.mjs >/dev/null 2>&1); then
      ok "框架契约哨兵通过 (9/9, Node: $("$NODE_BIN" -v))"
    else
      printf '  \033[33m⚠️  框架契约哨兵未通过，请排查: cd %s && %s tests/contract-sentinel.mjs\033[0m\n' "$REPO_DIR" "$NODE_BIN"
    fi
  fi

  [ "$problems" = 0 ] || exit 1
  exit 0
fi

# ---------------------------------------------------------------------------
# dry-run
# ---------------------------------------------------------------------------
if [ "$MODE" = "dry-run" ]; then
  echo "dry-run (PROFILE=$PROFILE):"
  echo "  1. 符号链接 $REPO_DIR → $TARGET_LINK"
  echo "  2. 确认 $PKG_JSON 或 $PATCH_FILE 已注册 prompt-enhance"
  echo "  3. 手动重启 DeepSeek Harness.app 使新 Host/Client 字节生效"
  exit 0
fi

# ---------------------------------------------------------------------------
# 安装
# ---------------------------------------------------------------------------
[ -w "$PROFILE_DIR" ] || fail "$PROFILE_DIR 不可写"

echo "[1/3] 链接插件到桌面版 profile: $TARGET_LINK"
mkdir -p "$NODE_MODULES"
if [ -d "$TARGET_LINK" ] && [ ! -L "$TARGET_LINK" ]; then
  rm -rf "$TARGET_LINK.bak"
  mv "$TARGET_LINK" "$TARGET_LINK.bak"
  echo "  已备份旧式实体副本 → $TARGET_LINK.bak"
fi
if [ -L "$TARGET_LINK" ] && [ "$(readlink "$TARGET_LINK")" = "$REPO_DIR" ]; then
  echo "  已是正确符号链接，跳过"
else
  ln -sfn "$REPO_DIR" "$TARGET_LINK"
  echo "  已建立符号链接"
fi

echo "[2/3] 检查注册状态: $PKG_JSON / $PATCH_FILE"
if [ -f "$PKG_JSON" ] && grep -q '"dsh-prompt-enhance"' "$PKG_JSON"; then
  echo "  已由 profile package.json 托管，跳过 patch 写入"
elif [ -f "$PATCH_FILE" ] && grep -q "$PATCH_MARK" "$PATCH_FILE"; then
  echo "  已注册于 cordis.patch.yml，跳过"
else
  if [ ! -f "$PATCH_FILE" ]; then
    printf '# dsh profile patch layer\n' > "$PATCH_FILE"
  fi
  cat >> "$PATCH_FILE" <<'EOF'

- insert:
    - id: prompt-enhance
      name: 'dsh-prompt-enhance'
EOF
  echo "  已追加注册行"
fi

echo "[3/3] 安装完成。请手动重启 DeepSeek Harness.app 以加载新版 Host 模块与客户端 Bundle。"
echo "  自检: ./install.sh --check"

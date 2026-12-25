#!/usr/bin/env bash
# ============================================================
# Cookie 桥接层 mTLS 证书生成脚本（Bash 版本）
#
# 设计意图：
#   - 生成 Cookie 桥接层所需的 mTLS 双向证书
#   - CA → 服务端证书 → 客户端证书 三层结构
#   - 用于 NestJS ↔ Python FastAPI 之间的双向 TLS 认证
#   - 防止内网流量被中间人窃听/篡改
#
# 生成的文件：
#   - ca.crt              CA 根证书（自签名，用于验证其他证书）
#   - ca.key              CA 私钥（妥善保管，泄露后所有证书失效）
#   - server.crt          Python 服务端证书（Python 启动时加载）
#   - server.key          Python 服务端私钥
#   - client.crt          NestJS 客户端证书（NestJS HttpClient 加载）
#   - client.key          NestJS 客户端私钥
#
# 使用方法：
#   chmod +x scripts/gen-mtls-certs.sh
#   ./scripts/gen-mtls-certs.sh [输出目录]
#
# 默认输出目录：backend/certs/
#
# 环境变量（可选）：
#   CERT_DAYS              叶子证书有效期（默认 825 天，行业上限最佳实践）
#   CA_DAYS                CA 证书有效期（默认 1825 天 = 5 年）
#   SERVER_CN              服务端 CN（默认 cookie-auto.local）
#   CLIENT_CN              客户端 CN（默认 nest-backend）
#
# 信息时效：截至 2026-08-22
# ============================================================

set -euo pipefail

# 输出目录（第一个参数或默认值）
OUTPUT_DIR="${1:-./backend/certs}"
CERT_DAYS="${CERT_DAYS:-825}"
CA_DAYS="${CA_DAYS:-1825}"
SERVER_CN="${SERVER_CN:-cookie-auto.local}"
CLIENT_CN="${CLIENT_CN:-nest-backend}"

echo "============================================================"
echo "Cookie 桥接层 mTLS 证书生成"
echo "============================================================"
echo "输出目录: $OUTPUT_DIR"
echo "叶子证书有效期: $CERT_DAYS 天"
echo "CA 有效期: $CA_DAYS 天"
echo "服务端 CN: $SERVER_CN"
echo "客户端 CN: $CLIENT_CN"
echo "============================================================"

# 检查 openssl 是否可用
if ! command -v openssl >/dev/null 2>&1; then
  echo "[ERROR] openssl 未安装，请先安装 openssl"
  exit 1
fi

mkdir -p "$OUTPUT_DIR"
cd "$OUTPUT_DIR"

# 1. 生成 CA 私钥和自签名根证书
echo "[1/6] 生成 CA 根证书..."
openssl genrsa -out ca.key 4096 2>/dev/null
openssl req -new -x509 -key ca.key -out ca.crt -days "$CA_DAYS" -subj "/C=CN/ST=Beijing/L=Beijing/O=ShunshiErwei/OU=CookieBridge/CN=CookieBridgeCA" 2>/dev/null
echo "  ✓ ca.key + ca.crt 已生成"

# 2. 生成服务端私钥和 CSR
echo "[2/6] 生成服务端私钥和 CSR..."
openssl genrsa -out server.key 2048 2>/dev/null
openssl req -new -key server.key -out server.csr -subj "/C=CN/ST=Beijing/L=Beijing/O=ShunshiErwei/OU=CookieBridge/CN=$SERVER_CN" 2>/dev/null
echo "  ✓ server.key + server.csr 已生成"

# 3. 创建服务端扩展配置（SAN）
echo "[3/6] 创建服务端扩展配置..."
cat > server.ext <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
DNS.1 = $SERVER_CN
DNS.2 = localhost
DNS.3 = cookie-auto
DNS.4 = cookie-auto.local
IP.1 = 127.0.0.1
IP.2 = 10.0.0.1
IP.3 = 172.16.0.1
IP.4 = 192.168.0.1
EOF
echo "  ✓ server.ext 已生成"

# 4. 用 CA 签署服务端证书
echo "[4/6] 用 CA 签署服务端证书..."
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days "$CERT_DAYS" -sha256 -extfile server.ext 2>/dev/null
echo "  ✓ server.crt 已生成"

# 5. 生成客户端私钥和 CSR
echo "[5/6] 生成客户端私钥和 CSR..."
openssl genrsa -out client.key 2048 2>/dev/null
openssl req -new -key client.key -out client.csr -subj "/C=CN/ST=Beijing/L=Beijing/O=ShunshiErwei/OU=CookieBridge/CN=$CLIENT_CN" 2>/dev/null
echo "  ✓ client.key + client.csr 已生成"

# 6. 用 CA 签署客户端证书（D2：补 clientAuth EKU 扩展，mTLS 客户端身份必需）
echo "[6/6] 用 CA 签署客户端证书（含 clientAuth EKU）..."
cat > client.ext <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = clientAuth
EOF
openssl x509 -req -in client.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out client.crt -days "$CERT_DAYS" -sha256 -extfile client.ext 2>/dev/null
echo "  ✓ client.crt 已生成（EKU=clientAuth）"

# 清理 CSR 和 serial 文件
rm -f server.csr client.csr ca.srl

# 权限设置（仅所有者可读写私钥）
chmod 600 ca.key server.key client.key 2>/dev/null || true
chmod 644 ca.crt server.crt client.crt 2>/dev/null || true

echo ""
echo "============================================================"
echo "✅ mTLS 证书生成完成！"
echo "============================================================"
echo ""
echo "生成的文件清单（位于 $OUTPUT_DIR）:"
ls -la
echo ""
echo "📝 配置方法："
echo "  1. NestJS 后端（backend/.env）："
echo "     COOKIE_AUTO_MTLS_CA=$OUTPUT_DIR/ca.crt"
echo "     COOKIE_AUTO_MTLS_CERT=$OUTPUT_DIR/client.crt"
echo "     COOKIE_AUTO_MTLS_KEY=$OUTPUT_DIR/client.key"
echo ""
echo "  2. Python 子系统（python-services/cookie-auto/.env）："
echo "     SERVER_CERT=$OUTPUT_DIR/server.crt"
echo "     SERVER_KEY=$OUTPUT_DIR/server.key"
echo "     CA_CERT=$OUTPUT_DIR/ca.crt"
echo ""
echo "[D2] Windows 等价权限命令（icacls 说明）:"
echo "     icacls ca.key /inheritance:r /grant:r \"%USERNAME%\":F"
echo "     icacls server.key /inheritance:r /grant:r \"%USERNAME%\":F"
echo "     icacls client.key /inheritance:r /grant:r \"%USERNAME%\":F"
echo ""
echo "⚠️  安全提示："
echo "  - ca.key 是根证书私钥，请妥善保管，切勿提交到 Git"
echo "  - 建议将 $OUTPUT_DIR/ 加入 .gitignore"
echo "  - 生产环境建议使用正式 CA 签发的证书"
echo "============================================================"

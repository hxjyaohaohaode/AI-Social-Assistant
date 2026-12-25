# ============================================================
# Cookie 桥接层 mTLS 证书生成脚本（PowerShell 版本）
#
# 设计意图：
#   - Windows 环境下生成 Cookie 桥接层所需的 mTLS 双向证书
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
#   powershell -ExecutionPolicy Bypass -File scripts\gen-mtls-certs.ps1 [-OutputDir <路径>]
#
# 默认输出目录：backend\certs\
#
# 参数（可选）：
#   -CertDays             叶子证书有效期（默认 825 天，行业上限最佳实践）
#   -CaDays               CA 证书有效期（默认 1825 天 = 5 年）
#   -ServerCN             服务端 CN（默认 cookie-auto.local）
#   -ClientCN             客户端 CN（默认 nest-backend）
#
# 信息时效：截至 2026-08-22
# ============================================================

param(
    [string]$OutputDir = ".\backend\certs",
    [int]$CertDays = 825,
    [int]$CaDays = 1825,
    [string]$ServerCN = "cookie-auto.local",
    [string]$ClientCN = "nest-backend"
)

$ErrorActionPreference = "Stop"

Write-Host "============================================================"
Write-Host "Cookie 桥接层 mTLS 证书生成 (PowerShell)"
Write-Host "============================================================"
Write-Host "输出目录: $OutputDir"
Write-Host "叶子证书有效期: $CertDays 天"
Write-Host "CA 有效期: $CaDays 天"
Write-Host "服务端 CN: $ServerCN"
Write-Host "客户端 CN: $ClientCN"
Write-Host "============================================================"

# 检查 openssl 是否可用
$opensslCmd = Get-Command openssl -ErrorAction SilentlyContinue
if (-not $opensslCmd) {
    # 尝试 Git for Windows 自带的 openssl
    $gitOpenssl = "C:\Program Files\Git\usr\bin\openssl.exe"
    if (Test-Path $gitOpenssl) {
        $env:PATH = "$env:PATH;C:\Program Files\Git\usr\bin"
        Write-Host "[INFO] 使用 Git for Windows 自带的 openssl"
    } else {
        Write-Host "[ERROR] openssl 未安装，请先安装 Git for Windows 或 OpenSSL"
        Write-Host "        下载地址: https://git-scm.com/download/win"
        exit 1
    }
}

# 创建输出目录
if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

Push-Location $OutputDir

try {
    # 1. 生成 CA 私钥和自签名根证书
    Write-Host "[1/6] 生成 CA 根证书..."
    openssl genrsa -out ca.key 4096 2>$null
    openssl req -new -x509 -key ca.key -out ca.crt -days $CaDays -subj "/C=CN/ST=Beijing/L=Beijing/O=ShunshiErwei/OU=CookieBridge/CN=CookieBridgeCA" 2>$null
    Write-Host "  [OK] ca.key + ca.crt 已生成"

    # 2. 生成服务端私钥和 CSR
    Write-Host "[2/6] 生成服务端私钥和 CSR..."
    openssl genrsa -out server.key 2048 2>$null
    openssl req -new -key server.key -out server.csr -subj "/C=CN/ST=Beijing/L=Beijing/O=ShunshiErwei/OU=CookieBridge/CN=$ServerCN" 2>$null
    Write-Host "  [OK] server.key + server.csr 已生成"

    # 3. 创建服务端扩展配置（SAN）
    Write-Host "[3/6] 创建服务端扩展配置..."
    $serverExt = @"
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
DNS.1 = $ServerCN
DNS.2 = localhost
DNS.3 = cookie-auto
DNS.4 = cookie-auto.local
IP.1 = 127.0.0.1
IP.2 = 10.0.0.1
IP.3 = 172.16.0.1
IP.4 = 192.168.0.1
"@
    $serverExt | Out-File -FilePath "server.ext" -Encoding ASCII -NoNewline
    Write-Host "  [OK] server.ext 已生成"

    # 4. 用 CA 签署服务端证书
    Write-Host "[4/6] 用 CA 签署服务端证书..."
    openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days $CertDays -sha256 -extfile server.ext 2>$null
    Write-Host "  [OK] server.crt 已生成"

    # 5. 生成客户端私钥和 CSR
    Write-Host "[5/6] 生成客户端私钥和 CSR..."
    openssl genrsa -out client.key 2048 2>$null
    openssl req -new -key client.key -out client.csr -subj "/C=CN/ST=Beijing/L=Beijing/O=ShunshiErwei/OU=CookieBridge/CN=$ClientCN" 2>$null
    Write-Host "  [OK] client.key + client.csr 已生成"

    # 6. 用 CA 签署客户端证书（D2：补 clientAuth EKU 扩展，mTLS 客户端身份必需）
    Write-Host "[6/6] 用 CA 签署客户端证书（含 clientAuth EKU）..."
    $clientExt = @"
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = clientAuth
"@
    $clientExt | Out-File -FilePath "client.ext" -Encoding ASCII -NoNewline
    openssl x509 -req -in client.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out client.crt -days $CertDays -sha256 -extfile client.ext 2>$null
    Write-Host "  [OK] client.crt 已生成（EKU=clientAuth）"

    # 清理 CSR 和 serial 文件
    Remove-Item -Path "server.csr", "client.csr", "ca.srl" -ErrorAction SilentlyContinue

    # 权限设置（仅所有者可读写私钥）
    try {
        icacls "ca.key" /inheritance:r /grant:r "$($env:USERNAME):F" 2>$null | Out-Null
        icacls "server.key" /inheritance:r /grant:r "$($env:USERNAME):F" 2>$null | Out-Null
        icacls "client.key" /inheritance:r /grant:r "$($env:USERNAME):F" 2>$null | Out-Null
        Write-Host "[OK] 私钥权限已收紧（仅当前用户可读写）"
    } catch {
        Write-Host "[WARN] 私钥权限设置失败，请手动设置"
    }

    Write-Host ""
    Write-Host "============================================================"
    Write-Host "[SUCCESS] mTLS 证书生成完成！"
    Write-Host "============================================================"
    Write-Host ""
    Write-Host "生成的文件清单（位于 $OutputDir）:"
    Get-ChildItem -Force | Format-Table Name, Length, LastWriteTime
    Write-Host ""
    Write-Host "[D2] Linux/macOS 等价权限命令（chmod 说明）:"
    Write-Host "     chmod 600 ca.key server.key client.key"
    Write-Host "     chmod 644 ca.crt server.crt client.crt"
    Write-Host ""
    Write-Host "配置方法："
    Write-Host "  1. NestJS 后端（backend\.env）："
    Write-Host "     COOKIE_AUTO_MTLS_CA=$OutputDir\ca.crt"
    Write-Host "     COOKIE_AUTO_MTLS_CERT=$OutputDir\client.crt"
    Write-Host "     COOKIE_AUTO_MTLS_KEY=$OutputDir\client.key"
    Write-Host ""
    Write-Host "  2. Python 子系统（python-services\cookie-auto\.env）："
    Write-Host "     SERVER_CERT=$OutputDir\server.crt"
    Write-Host "     SERVER_KEY=$OutputDir\server.key"
    Write-Host "     CA_CERT=$OutputDir\ca.crt"
    Write-Host ""
    Write-Host "[!] 安全提示："
    Write-Host "  - ca.key 是根证书私钥，请妥善保管，切勿提交到 Git"
    Write-Host "  - 建议将 $OutputDir\ 加入 .gitignore"
    Write-Host "  - 生产环境建议使用正式 CA 签发的证书"
    Write-Host "============================================================"
} finally {
    Pop-Location
}

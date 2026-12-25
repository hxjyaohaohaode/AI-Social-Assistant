# P9-P11 端到端 API 冒烟测试
# 测试所有 P9 (creator-economy) / P10 (data-platform) / P11 (legal) 关键端点

$ErrorActionPreference = "Continue"
$baseUrl = "http://localhost:3002/api"

# 1. 登录获取 token
$body = '{"username":"admin","password":"admin123"}'
$resp = Invoke-WebRequest -Uri "$baseUrl/auth/login" -Method Post -Body $body -ContentType "application/json" -UseBasicParsing
$loginData = ($resp.Content | ConvertFrom-Json).data
$token = $loginData.tokens.accessToken
Write-Host "================================" -ForegroundColor Cyan
Write-Host "登录成功: admin (token 已获取)" -ForegroundColor Green
Write-Host "================================" -ForegroundColor Cyan

$headers = @{ Authorization = "Bearer $token" }

# 测试结果统计
$pass = 0
$fail = 0
$failedEndpoints = @()

function Test-Endpoint {
    param($method, $path, $body = $null, $description = "")
    $uri = "$baseUrl$path"
    try {
        $params = @{
            Uri             = $uri
            Method          = $method
            Headers         = $headers
            UseBasicParsing = $true
            ErrorAction     = "Stop"
        }
        if ($body) {
            $params.Body = $body
            $params.ContentType = "application/json"
        }
        $r = Invoke-WebRequest @params
        $statusCode = $r.StatusCode
        if ($statusCode -ge 200 -and $statusCode -lt 300) {
            Write-Host "[PASS] $method $path -> $statusCode  $description" -ForegroundColor Green
            $script:pass++
        } else {
            Write-Host "[FAIL] $method $path -> $statusCode  $description" -ForegroundColor Red
            $script:fail++
            $script:failedEndpoints += "$method $path -> $statusCode"
        }
    } catch {
        $statusCode = $_.Exception.Response.StatusCode.value__
        if ($statusCode -ge 200 -and $statusCode -lt 300) {
            Write-Host "[PASS] $method $path -> $statusCode  $description" -ForegroundColor Green
            $script:pass++
        } else {
            $errMsg = $_.Exception.Message
            Write-Host "[FAIL] $method $path -> $statusCode ($errMsg)  $description" -ForegroundColor Red
            $script:fail++
            $script:failedEndpoints += "$method $path -> $statusCode ($errMsg)"
        }
    }
}

Write-Host ""
Write-Host "=== P9 创作者经济 (Task 48-52) ===" -ForegroundColor Yellow

# Task 48 KOL 分层管理
Test-Endpoint "GET" "/creator-economy/kol/tier-criteria" -description "Task48: 获取KOL评级标准"
Test-Endpoint "GET" "/creator-economy/kol/profiles" -description "Task48: 获取KOL列表"
Test-Endpoint "GET" "/creator-economy/kol/tier-distribution" -description "Task48: 获取KOL分层分布"

# Task 49 创作者成长体系
Test-Endpoint "GET" "/creator-economy/growth/levels" -description "Task49: 获取成长等级列表"
Test-Endpoint "GET" "/creator-economy/growth/tasks" -description "Task49: 获取成长任务列表"
Test-Endpoint "GET" "/creator-economy/growth/achievements" -description "Task49: 获取成就列表"

# Task 50 创作者签约
Test-Endpoint "GET" "/creator-economy/contracts" -description "Task50: 获取合同列表"
Test-Endpoint "GET" "/creator-economy/contracts/templates" -description "Task50: 获取合同模板"
Test-Endpoint "GET" "/creator-economy/contracts/clauses" -description "Task50: 获取合同条款"
Test-Endpoint "GET" "/creator-economy/contracts/expiring/30" -description "Task50: 获取30天内到期合同"

# Task 51 MCN 机构管理
Test-Endpoint "GET" "/creator-economy/mcn" -description "Task51: 获取MCN机构列表"

# Task 52 创作者激励计划
Test-Endpoint "GET" "/creator-economy/incentives" -description "Task52: 获取激励计划列表"
Test-Endpoint "GET" "/creator-economy/incentives/records" -description "Task52: 获取激励发放记录"

Write-Host ""
Write-Host "=== P10 数据中台 (Task 53-57) ===" -ForegroundColor Yellow

# Task 53 数据资产管理
Test-Endpoint "GET" "/data-platform/assets?keyword=&category=&tag=&ownerId=&minScore=&maxScore=&page=1&pageSize=10" -description "Task53: 获取数据资产列表"
Test-Endpoint "GET" "/data-platform/assets/categories" -description "Task53: 获取资产分类列表"
Test-Endpoint "GET" "/data-platform/assets/tags" -description "Task53: 获取资产标签列表"

# Task 54 数据血缘追踪
Test-Endpoint "GET" "/data-platform/lineages?sourceType=&sourceId=&targetType=&targetId=&relationType=&page=1&pageSize=10" -description "Task54: 获取数据血缘列表"

# Task 55 数据质量监控
Test-Endpoint "GET" "/data-platform/quality/rules?ruleType=&targetType=&severity=&status=&page=1&pageSize=10" -description "Task55: 获取质量规则列表"
Test-Endpoint "GET" "/data-platform/quality/dashboard" -description "Task55: 获取质量看板"

# Task 56 主数据管理
Test-Endpoint "GET" "/data-platform/master-data?category=&status=&keyword=&page=1&pageSize=10" -description "Task56: 获取主数据列表"

# Task 57 数据治理体系
Test-Endpoint "GET" "/data-platform/governance/policies?category=&status=&page=1&pageSize=10" -description "Task57: 获取治理策略列表"
Test-Endpoint "GET" "/data-platform/governance/roles" -description "Task57: 获取治理角色列表"
Test-Endpoint "GET" "/data-platform/governance/metrics" -description "Task57: 获取治理指标列表"
Test-Endpoint "GET" "/data-platform/governance/dashboard" -description "Task57: 获取治理看板"

Write-Host ""
Write-Host "=== P11 法务合规 (Task 58-62) ===" -ForegroundColor Yellow

# Task 58 合同管理
Test-Endpoint "GET" "/legal/contracts?page=1&pageSize=10" -description "Task58: 获取法务合同列表"
Test-Endpoint "GET" "/legal/contracts/expiring" -description "Task58: 获取到期合同"
Test-Endpoint "GET" "/legal/contracts/templates" -description "Task58: 获取合同模板"
Test-Endpoint "GET" "/legal/contracts/archives" -description "Task58: 获取合同归档"

# Task 59 电子签章
Test-Endpoint "GET" "/legal/seals" -description "Task59: 获取印章列表"
Test-Endpoint "GET" "/legal/seals/certificates" -description "Task59: 获取证书列表"
Test-Endpoint "GET" "/legal/seals/usages" -description "Task59: 获取印章使用记录"
Test-Endpoint "GET" "/legal/seals/signatures" -description "Task59: 获取签名记录"

# Task 60 知识产权
Test-Endpoint "GET" "/legal/ip/assets" -description "Task60: 获取IP资产"
Test-Endpoint "GET" "/legal/ip/registrations" -description "Task60: 获取IP注册"
Test-Endpoint "GET" "/legal/ip/disputes" -description "Task60: 获取IP纠纷"
Test-Endpoint "GET" "/legal/ip/licenses" -description "Task60: 获取IP许可"

# Task 61 法律风险
Test-Endpoint "GET" "/legal/risks" -description "Task61: 获取法律风险列表"
Test-Endpoint "GET" "/legal/risks/dashboard" -description "Task61: 获取风险看板"
Test-Endpoint "GET" "/legal/risks/mitigations" -description "Task61: 获取风险缓解措施"
Test-Endpoint "GET" "/legal/risks/compliance" -description "Task61: 获取合规检查"

# Task 62 纠纷管理
Test-Endpoint "GET" "/legal/disputes" -description "Task62: 获取纠纷列表"
Test-Endpoint "GET" "/legal/disputes/documents" -description "Task62: 获取纠纷文档"
Test-Endpoint "GET" "/legal/disputes/resolutions" -description "Task62: 获取纠纷解决"

Write-Host ""
Write-Host "================================" -ForegroundColor Cyan
Write-Host "总计: PASS=$pass  FAIL=$fail" -ForegroundColor White
if ($fail -gt 0) {
    Write-Host "失败端点列表:" -ForegroundColor Red
    $failedEndpoints | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
}
Write-Host "================================" -ForegroundColor Cyan

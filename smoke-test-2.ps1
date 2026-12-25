# 使用后端 DTO 实际接受字段名重测 6 个失败端点
$ErrorActionPreference = "Continue"
$baseUrl = "http://localhost:3002/api"

$body = '{"username":"admin","password":"admin123"}'
$resp = Invoke-WebRequest -Uri "$baseUrl/auth/login" -Method Post -Body $body -ContentType "application/json" -UseBasicParsing
$token = ($resp.Content | ConvertFrom-Json).data.tokens.accessToken
$headers = @{ Authorization = "Bearer $token" }

function Test-Ep {
    param($path, $desc)
    try {
        $r = Invoke-WebRequest -Uri "$baseUrl$path" -Headers $headers -UseBasicParsing -ErrorAction Stop
        Write-Host "[PASS] $path -> $($r.StatusCode)  $desc" -ForegroundColor Green
    } catch {
        $code = $_.Exception.Response.StatusCode.value__
        Write-Host "[FAIL] $path -> $code  $desc" -ForegroundColor Red
        # 读响应体
        try {
            $stream = $_.Exception.Response.GetResponseStream()
            $reader = New-Object System.IO.StreamReader($stream)
            $respBody = $reader.ReadToEnd()
            Write-Host "  响应: $respBody" -ForegroundColor Yellow
        } catch {}
    }
}

Write-Host "=== 重测 6 个失败端点（使用后端 DTO 正确字段名）===" -ForegroundColor Cyan

# 1. data-platform/assets - 后端 DTO: keyword/type/categoryId/status/owner/tagId/page/limit
Test-Ep "/data-platform/assets?page=1&limit=10" "后端正确字段 page+limit"

# 2. data-platform/lineages
Test-Ep "/data-platform/lineages?page=1&limit=10" "后端正确字段 page+limit"

# 3. data-platform/quality/rules
Test-Ep "/data-platform/quality/rules?page=1&limit=10" "后端正确字段 page+limit"

# 4. data-platform/master-data
Test-Ep "/data-platform/master-data?page=1&limit=10" "后端正确字段 page+limit"

# 5. data-platform/governance/policies
Test-Ep "/data-platform/governance/policies?page=1&limit=10" "后端正确字段 page+limit"

# 6. legal/contracts - 后端 DTO: page/limit
Test-Ep "/legal/contracts?page=1&limit=10" "后端正确字段 page+limit"

Write-Host ""
Write-Host "=== 测试空字符串是否触发 400（forbidNonWhitelisted）===" -ForegroundColor Cyan

# 验证 forbidNonWhitelisted 是否拒绝 pageSize 这个未声明字段
Test-Ep "/data-platform/assets?page=1&pageSize=10" "前端字段 page+pageSize (应触发 forbidNonWhitelisted)"
Test-Ep "/legal/contracts?page=1&pageSize=10" "前端字段 page+pageSize (应触发 forbidNonWhitelisted)"

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$ProjectRef = 'eerqeimqzkgdpvutjfhm'
$HealthUrl = "https://$ProjectRef.supabase.co/functions/v1/copiloto-api/__health"

if ($env:OS -ne 'Windows_NT') {
  throw 'Execute este script no Windows PowerShell ou PowerShell 7 no Windows.'
}
if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
  throw 'Supabase CLI não encontrado. Instale/atualize o Supabase CLI e execute supabase login antes de continuar.'
}

$helpText = (& supabase secrets set --help 2>&1 | Out-String)
if ($helpText -notmatch '--env-file') {
  throw 'A versão instalada do Supabase CLI não oferece --env-file. Atualize o CLI antes de continuar.'
}

$targetArgs = @()
# Supabase CLI v4 uses --remote; prefer it over the deprecated --project-ref.
if ($helpText -match '--remote') {
  $targetArgs += "--remote=$ProjectRef"
} else {
  throw 'A versão atual da CLI não oferece --remote; atualize a CLI antes de continuar. Não será usado destino implícito.'
}
$hasYesFlag = $helpText -match '--yes'

function Read-MaskedValue([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secure.Dispose()
  }
}

Write-Host ''
Write-Host 'Destino fixo: Supabase Homologação / eerqeimqzkgdpvutjfhm'
Write-Host 'A função está bloqueada para Asaas Sandbox; este script não altera Produção.'
Write-Host ''
$apiKey = Read-MaskedValue 'Cole a ASAAS_API_KEY do ambiente Sandbox (entrada oculta)'
$webhookToken = Read-MaskedValue 'Cole a ASAAS_WEBHOOK_TOKEN do webhook Sandbox (entrada oculta)'

if ([string]::IsNullOrWhiteSpace($apiKey)) { throw 'ASAAS_API_KEY não pode ficar vazia.' }
if ([string]::IsNullOrWhiteSpace($webhookToken) -or $webhookToken.Length -lt 32) {
  throw 'ASAAS_WEBHOOK_TOKEN precisa ter pelo menos 32 caracteres.'
}
foreach ($value in @($apiKey, $webhookToken)) {
  if ($value -match '[\r\n"#]') {
    throw 'Os valores não podem conter quebra de linha, aspas duplas ou #. Use o painel Supabase caso seu segredo contenha esses caracteres.'
  }
}

$tempFile = Join-Path $env:TEMP ("copiloto-asaas-" + [guid]::NewGuid().ToString('N') + '.env')
try {
  $lines = @(
    'ASAAS_ENVIRONMENT=sandbox',
    "ASAAS_API_KEY=$apiKey",
    "ASAAS_WEBHOOK_TOKEN=$webhookToken"
  )
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($tempFile, $lines, $encoding)

  # Restrict the short-lived .env file to the current Windows user.
  $currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl = New-Object System.Security.AccessControl.FileSecurity
  $acl.SetOwner($currentSid)
  $acl.SetAccessRuleProtection($true, $false)
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
    $currentSid,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.Security.AccessControl.AccessControlType]::Allow
  )
  [void]$acl.AddAccessRule($rule)
  Set-Acl -LiteralPath $tempFile -AclObject $acl

  Write-Host 'Enviando os três nomes de segredo apenas ao projeto de homologação...' 
  # CLI v3/v4 accepts --yes; keep an env fallback only for older compatible builds.
  $previousSupabaseYes = $env:SUPABASE_YES
  try {
    $setArgs = @('secrets', 'set', '--env-file', $tempFile) + $targetArgs
    if ($hasYesFlag) {
      $setArgs += '--yes'
    } else {
      $env:SUPABASE_YES = '1'
    }
    & supabase @setArgs *> $null
    $supabaseExitCode = $LASTEXITCODE
  } finally {
    if ($null -eq $previousSupabaseYes) {
      Remove-Item Env:SUPABASE_YES -ErrorAction SilentlyContinue
    } else {
      $env:SUPABASE_YES = $previousSupabaseYes
    }
  }
  if ($supabaseExitCode -ne 0) {
    throw 'Supabase CLI não conseguiu gravar os segredos. Confirme supabase login e sua permissão Owner/Administrator no projeto; nenhum valor foi exibido.'
  }
  Write-Host 'Envio concluído. O arquivo temporário será removido.'
} finally {
  if (Test-Path -LiteralPath $tempFile) {
    Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
  }
  $apiKey = $null
  $webhookToken = $null
}

Write-Host 'Verificando somente os indicadores booleanos da Edge Function em São Paulo...'
$health = Invoke-RestMethod -Method Get -Uri $HealthUrl -Headers @{ 'x-region' = 'sa-east-1' } -TimeoutSec 30
if ($health.ok -ne $true -or $health.region -ne 'sa-east-1' -or
    $health.supabaseAdminConfigured -ne $true -or
    $health.asaasConfigured -ne $true -or
    $health.asaasWebhookConfigured -ne $true) {
  Write-Host ("Health: region={0}; Supabase={1}; AsaasSandbox={2}; WebhookToken={3}" -f
    $health.region, $health.supabaseAdminConfigured, $health.asaasConfigured, $health.asaasWebhookConfigured)
  throw 'Os segredos foram enviados, mas a verificação booleana não passou. Confira o resultado no Dashboard Supabase; não cole valores no chat.'
}

Write-Host 'APROVADO: Supabase Edge em sa-east-1, Asaas Sandbox configurado e token webhook com comprimento válido.'
Write-Host 'Nenhuma cobrança foi criada. Nenhuma função foi redeployada; os segredos ficam disponíveis imediatamente.'

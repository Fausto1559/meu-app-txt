[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

# Caminho local oficial do checkout no Windows.
$ExpectedRepoRoot = 'C:\Users\USER\Desktop\MEU APP.TXT'
$ExpectedBranch = 'homologacao/p127-per-experiencia-2026-12-15'
$ExpectedOrigin = 'https://github.com/Fausto1559/meu-app-txt.git'

$ProjectRef = 'eerqeimqzkgdpvutjfhm'
$HealthUrl = "https://$ProjectRef.supabase.co/functions/v1/copiloto-api/__health"
$ExpectedVercelProjectId = 'prj_QQCWl5XprCHmyItlL8fSTFSluMN6'
$PreviewDeploymentId = 'dpl_98uno4X3QmgaWpVeh9hxReCPvknC'

# The script resolves the repository from its own location, not from the
# PowerShell's current directory, then validates the fixed official path.
$ScriptRelativePath = 'scripts\set-supabase-homologation-asaas-secrets.ps1'
$ExpectedScriptPath = [System.IO.Path]::GetFullPath(
  (Join-Path $ExpectedRepoRoot $ScriptRelativePath)
)
if (-not (Test-Path -LiteralPath $ExpectedScriptPath -PathType Leaf)) {
  throw "Script não encontrado no checkout oficial: $ExpectedScriptPath"
}
$ActualScriptPath = [System.IO.Path]::GetFullPath($PSCommandPath)
if (-not [string]::Equals($ActualScriptPath, $ExpectedScriptPath, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Script fora do checkout oficial. Caminho esperado: $ExpectedScriptPath"
}

$RepoRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if (-not [string]::Equals($RepoRoot, [System.IO.Path]::GetFullPath($ExpectedRepoRoot), [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Raiz do repositório incorreta. Esperado: $ExpectedRepoRoot"
}

Set-Location -LiteralPath $RepoRoot
if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))) {
  throw "A pasta não contém um checkout Git: $RepoRoot"
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw 'Git não encontrado no PATH.'
}

$ActualOrigin = (& git -C $RepoRoot remote get-url origin 2>$null | Out-String).Trim()
$AllowedOrigins = @(
  'https://github.com/Fausto1559/meu-app-txt.git',
  'https://github.com/Fausto1559/meu-app-txt',
  'git@github.com:Fausto1559/meu-app-txt.git',
  'git@github.com:Fausto1559/meu-app-txt',
  'ssh://git@github.com/Fausto1559/meu-app-txt.git',
  'ssh://git@github.com/Fausto1559/meu-app-txt'
)
if ($AllowedOrigins -notcontains $ActualOrigin.TrimEnd('/')) {
  throw 'Remote Git não corresponde ao repositório oficial Fausto1559/meu-app-txt.'
}

# Atualiza a cópia local a partir da branch oficial antes de executar qualquer
# configuração. O script é iniciado novamente após o pull para executar o
# conteúdo recém-baixado, não a versão antiga que iniciou esta rotina.
$BootstrapMarker = 'COPILOTO_ASAAS_SCRIPT_BOOTSTRAPPED'
if ($env:COPILOTO_ASAAS_SCRIPT_BOOTSTRAPPED -eq '1') {
  Remove-Item -LiteralPath "Env:$BootstrapMarker" -ErrorAction SilentlyContinue
} else {
  Write-Host "Checkout: $RepoRoot"
  Write-Host "Atualizando a branch oficial: $ExpectedBranch"

  & git -C $RepoRoot fetch origin
  if ($LASTEXITCODE -ne 0) {
    throw 'git fetch falhou. Nenhuma configuração de segredo foi iniciada.'
  }

  & git -C $RepoRoot show-ref --verify --quiet "refs/heads/$ExpectedBranch"
  $localBranchExists = ($LASTEXITCODE -eq 0)

  if ($localBranchExists) {
    & git -C $RepoRoot switch $ExpectedBranch
  } else {
    & git -C $RepoRoot switch --track -c $ExpectedBranch "origin/$ExpectedBranch"
  }
  if ($LASTEXITCODE -ne 0) {
    throw 'Não foi possível entrar na branch oficial. Verifique alterações locais não commitadas; nada foi sobrescrito.'
  }

  & git -C $RepoRoot pull --ff-only origin $ExpectedBranch
  if ($LASTEXITCODE -ne 0) {
    throw 'git pull --ff-only falhou. Nenhuma configuração de segredo foi iniciada.'
  }

  $ActualBranch = (& git -C $RepoRoot branch --show-current 2>$null | Out-String).Trim()
  if ($ActualBranch -ne $ExpectedBranch) {
    throw "Branch incorreta após atualização. Esperado: $ExpectedBranch. Atual: $ActualBranch"
  }
  Write-Host "Checkout atualizado e validado: $RepoRoot"
  Write-Host "Branch validada: $ActualBranch"
  Write-Host 'Reiniciando o script atualizado...'

  $env:COPILOTO_ASAAS_SCRIPT_BOOTSTRAPPED = '1'
  try {
    & $PSCommandPath
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
      throw "A execução da versão atualizada terminou com código $LASTEXITCODE."
    }
  } finally {
    Remove-Item -LiteralPath "Env:$BootstrapMarker" -ErrorAction SilentlyContinue
  }
  return
}

$ActualBranch = (& git -C $RepoRoot branch --show-current 2>$null | Out-String).Trim()
if ($ActualBranch -ne $ExpectedBranch) {
  throw "Branch incorreta. Esperado: $ExpectedBranch. Atual: $ActualBranch"
}
Write-Host "Checkout validado: $RepoRoot"
Write-Host "Branch validada: $ActualBranch"

if ($env:OS -ne 'Windows_NT') {
  throw 'Execute este script no Windows PowerShell ou PowerShell 7 no Windows.'
}
if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
  throw 'Supabase CLI não encontrado. Instale/atualize a CLI e execute supabase login.'
}

$helpText = (& supabase secrets set --help 2>&1 | Out-String)
if ($helpText -notmatch '--env-file' -or $helpText -notmatch '--remote') {
  throw 'Atualize a Supabase CLI: são obrigatórias as opções --env-file e --remote.'
}
$targetArgs = @("--remote=$ProjectRef")
$hasYesFlag = $helpText -match '--yes'

function Set-CurrentUserOnlyAcl([string]$Path, [bool]$IsDirectory) {
  $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  if ($IsDirectory) {
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $inheritance = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
    $propagation = [System.Security.AccessControl.PropagationFlags]::None
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
      $sid,
      [System.Security.AccessControl.FileSystemRights]::FullControl,
      $inheritance,
      $propagation,
      [System.Security.AccessControl.AccessControlType]::Allow
    )
  } else {
    $acl = New-Object System.Security.AccessControl.FileSecurity
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
      $sid,
      [System.Security.AccessControl.FileSystemRights]::FullControl,
      [System.Security.AccessControl.AccessControlType]::Allow
    )
  }
  $acl.SetOwner($sid)
  $acl.SetAccessRuleProtection($true, $false)
  [void]$acl.AddAccessRule($rule)
  Set-Acl -LiteralPath $Path -AclObject $acl
}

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

function Get-DotEnvValue([string]$FilePath, [string]$Name) {
  if (-not (Test-Path -LiteralPath $FilePath)) { return $null }
  $content = [System.IO.File]::ReadAllText($FilePath)
  $pattern = '(?m)^' + [regex]::Escape($Name) + '=(.*)$'
  $match = [regex]::Match($content, $pattern)
  if (-not $match.Success) { return $null }

  $raw = $match.Groups[1].Value.Trim()
  if ($raw.Length -ge 2 -and $raw.StartsWith('"') -and $raw.EndsWith('"')) {
    try { $value = ConvertFrom-Json -InputObject $raw }
    catch { return $null }
  } elseif ($raw.Length -ge 2 -and $raw.StartsWith("'") -and $raw.EndsWith("'")) {
    $value = $raw.Substring(1, $raw.Length - 2)
  } else {
    $value = $raw
  }

  if ([string]::IsNullOrWhiteSpace($value)) { return $null }
  if ($value -match '(?i)placeholder|not.available|undefined|null|<.*>') { return $null }
  return [string]$value
}

function ConvertTo-DotEnvValue([string]$Value) {
  $slash = [string][char]92
  $escaped = $Value.Replace($slash, $slash + $slash)
  $escaped = $escaped.Replace('"', $slash + '"')
  $escaped = $escaped.Replace([string][char]13, $slash + 'r')
  $escaped = $escaped.Replace([string][char]10, $slash + 'n')
  return '"' + $escaped + '"'
}

Write-Host ''
Write-Host 'Destino fixo: Supabase Homologação / eerqeimqzkgdpvutjfhm'
Write-Host 'Asaas da função está hard-pinned a SANDBOX; Produção não será alterada.'
Write-Host ''

$tempDirectory = Join-Path $env:TEMP ("copiloto-asaas-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempDirectory | Out-Null
Set-CurrentUserOnlyAcl -Path $tempDirectory -IsDirectory $true

$vercelEnvFile = Join-Path $tempDirectory 'vercel-preview.env'
$supabaseEnvFile = Join-Path $tempDirectory 'supabase-edge.env'
$apiKey = $null
$webhookToken = $null

try {
  # Try to fetch environment values from the exact P127 Vercel Preview deployment.
  # Only use the local checkout if its .vercel link matches the known Vercel project.
  $vercelCommand = Get-Command vercel -ErrorAction SilentlyContinue
  $vercelConfig = Join-Path $RepoRoot '.vercel/project.json'
  if ($vercelCommand -and (Test-Path -LiteralPath $vercelConfig)) {
    try {
      $projectInfo = Get-Content -LiteralPath $vercelConfig -Raw | ConvertFrom-Json
      if ($projectInfo.projectId -eq $ExpectedVercelProjectId) {
        $vercelHelp = (& vercel env pull --help 2>&1 | Out-String)
        if ($vercelHelp -match '--deployment') {
          $vercelArgs = @('env', 'pull', $vercelEnvFile, '--deployment', $PreviewDeploymentId)
          & vercel @vercelArgs *> $null
          if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $vercelEnvFile)) {
            Set-CurrentUserOnlyAcl -Path $vercelEnvFile -IsDirectory $false
            $apiKey = Get-DotEnvValue -FilePath $vercelEnvFile -Name 'ASAAS_API_KEY'
            $webhookToken = Get-DotEnvValue -FilePath $vercelEnvFile -Name 'ASAAS_WEBHOOK_TOKEN'
          }
        }
      }
    } catch {
      # Vercel may keep secret values write-only. Fall back to hidden local prompts.
      $apiKey = $null
      $webhookToken = $null
    }
  }

  if ([string]::IsNullOrWhiteSpace($apiKey)) {
    $apiKey = Read-MaskedValue 'Informe a ASAAS_API_KEY do Asaas Sandbox (entrada oculta)'
  } else {
    Write-Host 'ASAAS_API_KEY recuperada do Preview P127.'
  }

  if ([string]::IsNullOrWhiteSpace($webhookToken)) {
    $webhookToken = Read-MaskedValue 'Informe o ASAAS_WEBHOOK_TOKEN Sandbox (entrada oculta)'
  } else {
    Write-Host 'ASAAS_WEBHOOK_TOKEN recuperado do Preview P127.'
  }

  if ([string]::IsNullOrWhiteSpace($apiKey)) { throw 'ASAAS_API_KEY está vazia.' }
  if ([string]::IsNullOrWhiteSpace($webhookToken) -or $webhookToken.Length -lt 32) {
    throw 'ASAAS_WEBHOOK_TOKEN precisa ter pelo menos 32 caracteres.'
  }

  $lines = @(
    'ASAAS_ENVIRONMENT=sandbox',
    "ASAAS_API_KEY=$(ConvertTo-DotEnvValue $apiKey)",
    "ASAAS_WEBHOOK_TOKEN=$(ConvertTo-DotEnvValue $webhookToken)"
  )
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($supabaseEnvFile, $lines, $encoding)
  Set-CurrentUserOnlyAcl -Path $supabaseEnvFile -IsDirectory $false

  $previousSupabaseYes = $env:SUPABASE_YES
  try {
    $setArgs = @('secrets', 'set', '--env-file', $supabaseEnvFile) + $targetArgs
    if ($hasYesFlag) { $setArgs += '--yes' }
    else { $env:SUPABASE_YES = '1' }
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
    throw 'Supabase CLI não conseguiu gravar os segredos. Confira supabase login e sua permissão Owner/Administrator; nenhum valor foi exibido.'
  }
  Write-Host 'Segredos enviados somente ao projeto de homologação.'
} finally {
  if (Test-Path -LiteralPath $tempDirectory) {
    Remove-Item -LiteralPath $tempDirectory -Recurse -Force -ErrorAction SilentlyContinue
  }
  $apiKey = $null
  $webhookToken = $null
}

Write-Host 'Verificando somente indicadores booleanos da Edge Function em São Paulo...'
$health = Invoke-RestMethod -Method Get -Uri $HealthUrl -Headers @{ 'x-region' = 'sa-east-1' } -TimeoutSec 30
if ($health.ok -ne $true -or $health.region -ne 'sa-east-1' -or
    $health.supabaseAdminConfigured -ne $true -or
    $health.asaasConfigured -ne $true -or
    $health.asaasWebhookConfigured -ne $true) {
  Write-Host ("Health: region={0}; Supabase={1}; AsaasSandbox={2}; WebhookToken={3}" -f
    $health.region, $health.supabaseAdminConfigured, $health.asaasConfigured, $health.asaasWebhookConfigured)
  throw 'Os segredos foram enviados, mas a verificação booleana não passou. Confira o painel Supabase; não cole valores no chat.'
}

Write-Host 'APROVADO: Supabase Edge em sa-east-1, Asaas Sandbox configurado e token webhook com comprimento válido.'
Write-Host 'Nenhuma cobrança foi criada. Nenhuma função foi redeployada; os segredos ficam disponíveis imediatamente.'

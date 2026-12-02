<#
  Registra uma tarefa agendada que, a cada logon do Windows, fica vigiando
  <Pasta>\_entrada e prepara a pasta para o pendrive do Tizen Retro Loader.

  Instalar:  powershell -ExecutionPolicy Bypass -File instalar-tarefa.ps1 -Pasta "X:\Emuladores"
  Remover:   powershell -ExecutionPolicy Bypass -File instalar-tarefa.ps1 -Remover
#>
param(
  [string]$Pasta,
  [string]$Node = "",
  [string]$SeteZip = "",
  [switch]$Remover
)
$ErrorActionPreference = "Stop"
$nome = "Tizen Retro Loader - Preparar pendrive"

if ($Remover) {
  Stop-ScheduledTask -TaskName $nome -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $nome -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Tarefa removida."
  exit 0
}
if (-not $Pasta) { throw "Informe -Pasta, por exemplo: -Pasta 'X:\Emuladores'" }
if (-not (Test-Path -LiteralPath $Pasta -PathType Container)) { throw "Pasta nao encontrada: $Pasta" }
$Pasta = (Resolve-Path -LiteralPath $Pasta).Path
if (-not $Node) { $Node = (Get-Command node -ErrorAction Stop).Source }
$script = Join-Path $PSScriptRoot "preparar.mjs"

$argsNode = "`"$script`" `"$Pasta`" --vigiar"
if ($SeteZip) { $argsNode += " `"--7z=$SeteZip`"" }
# conhost --headless: roda sem abrir janela de console
$acao = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless `"$Node`" $argsNode" -WorkingDirectory $PSScriptRoot
$gatilho = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$config = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Settings $config -Force | Out-Null
Start-ScheduledTask -TaskName $nome
Write-Host "Tarefa '$nome' instalada e iniciada."
Write-Host "Solte os arquivos em: $(Join-Path $Pasta '_entrada')"
Write-Host "O resultado fica em: $(Join-Path $Pasta 'relatorio-preparacao.txt')"

param(
  [Parameter(Position = 0)]
  [ValidateSet('start', 'stop', 'restart', 'status', 'url', 'health')]
  [string]$Command = 'status'
)
Set-Location -LiteralPath $PSScriptRoot
node ops\cli.mjs $Command
exit $LASTEXITCODE

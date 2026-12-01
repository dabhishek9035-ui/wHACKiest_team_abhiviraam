param([string]$Target)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
if (!$Target) { $Target = Split-Path -Parent $PSScriptRoot }
& git.exe -c "core.hooksPath=$PSScriptRoot" hook run pre-commit -- --inspect-staged $Target
exit $LASTEXITCODE

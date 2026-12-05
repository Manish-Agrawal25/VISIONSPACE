# Run from the project root:
#   powershell -ExecutionPolicy Bypass -File .\generate-library-manifest.ps1
# Scans frontend/public/models/ for .glb files and writes frontend/public/models/library.json.
# GLB files are only read, never modified or deleted.

$ErrorActionPreference = 'Stop'

$root = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$modelsDir = Join-Path $root 'frontend\public\models'

if (-not (Test-Path -LiteralPath $modelsDir -PathType Container)) {
    Write-Error "Folder not found: $modelsDir. Run this script from the project root."
    exit 1
}

$modelsRoot = (Resolve-Path -LiteralPath $modelsDir).Path.TrimEnd('\', '/')
$files = Get-ChildItem -LiteralPath $modelsRoot -Recurse -File -Filter '*.glb'

$items = foreach ($file in $files) {
    $relative = $file.FullName.Substring($modelsRoot.Length).TrimStart('\', '/') -replace '\\', '/'
    $parts = $relative.Split('/')

    # category = first folder under models; a file directly in models/ goes to "other"
    $category = if ($parts.Count -gt 1) { $parts[0].ToLower() } else { 'other' }

    # encode each path segment so spaces and special characters are safe in a URL
    $encoded = ($parts | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join '/'

    [PSCustomObject][ordered]@{
        category = $category
        label    = [System.IO.Path]::GetFileNameWithoutExtension($file.Name)
        url      = "/models/$encoded"
    }
}

$sorted = @($items | Sort-Object category, label)
$json = ConvertTo-Json -InputObject $sorted -Depth 3

# UTF-8 without BOM so the browser can parse it directly
$outFile = Join-Path $modelsRoot 'library.json'
[System.IO.File]::WriteAllText($outFile, $json, (New-Object System.Text.UTF8Encoding $false))

Write-Host "Wrote $($sorted.Count) models to $outFile"
$sorted | Group-Object category | ForEach-Object { Write-Host ("  {0}: {1}" -f $_.Name, $_.Count) }

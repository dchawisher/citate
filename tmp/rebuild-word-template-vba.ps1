param(
    [Parameter(Mandatory = $true)]
    [string] $TemplatePath,

    [Parameter(Mandatory = $true)]
    [string] $SourceDir,

    [switch] $Visible,
    [switch] $SkipCompile
)

$ErrorActionPreference = "Stop"

function Release-ComObject {
    param([object] $Object)
    if ($null -ne $Object) {
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($Object)
    }
}

function Get-ModuleName {
    param([string] $Path)
    $text = Get-Content -LiteralPath $Path -Raw
    $match = [regex]::Match($text, '(?m)^Attribute\s+VB_Name\s*=\s*"([^"]+)"\s*$')
    if (!$match.Success) {
        throw "Could not find Attribute VB_Name in $Path"
    }
    return $match.Groups[1].Value
}

function Get-CodeWithoutAttributes {
    param([string] $Path)
    $lines = Get-Content -LiteralPath $Path
    $codeLines = @()
    foreach ($line in $lines) {
        if ($line -notmatch '^Attribute\s+') {
            $codeLines += $line
        }
    }
    return ($codeLines -join [Environment]::NewLine)
}

function Find-Component {
    param(
        [object] $VBProject,
        [string] $Name
    )
    try {
        return $VBProject.VBComponents.Item($Name)
    }
    catch {
        return $null
    }
}

$template = (Resolve-Path -LiteralPath $TemplatePath).Path
$source = (Resolve-Path -LiteralPath $SourceDir).Path
$sourceFiles = Get-ChildItem -LiteralPath $source -File |
    Where-Object { $_.Extension -in @(".bas", ".cls") } |
    Sort-Object Name

if (!$sourceFiles) {
    throw "No .bas or .cls files found in $source"
}

$word = $null
$doc = $null

try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = [bool]$Visible
    $word.DisplayAlerts = 0

    $doc = $word.Documents.Open($template, $false, $false, $false)
    try {
        $vbProject = $doc.VBProject
    }
    catch {
        throw "Word blocked access to the VBA project. In Word, enable Trust Center > Macro Settings > Trust access to the VBA project object model."
    }

    foreach ($file in $sourceFiles) {
        $moduleName = Get-ModuleName -Path $file.FullName
        $component = Find-Component -VBProject $vbProject -Name $moduleName

        if ($moduleName -eq "ThisDocument") {
            if ($null -eq $component) {
                throw "Document module ThisDocument was not found in $template"
            }
            $codeModule = $component.CodeModule
            if ($codeModule.CountOfLines -gt 0) {
                $codeModule.DeleteLines(1, $codeModule.CountOfLines)
            }
            $code = Get-CodeWithoutAttributes -Path $file.FullName
            if ($code.Trim().Length -gt 0) {
                $codeModule.AddFromString($code)
            }
            Write-Host "Updated document module $moduleName from $($file.Name)"
            continue
        }

        if ($null -ne $component) {
            $vbProject.VBComponents.Remove($component)
        }
        [void]$vbProject.VBComponents.Import($file.FullName)
        Write-Host "Imported module $moduleName from $($file.Name)"
    }

    if (!$SkipCompile) {
        # Word exposes VBA compilation as a VBE command-bar control, not as a
        # direct object-model method. ID 578 is the built-in Compile command.
        $word.Visible = $true
        $compile = $word.VBE.CommandBars.FindControl(1, 578)
        if ($null -eq $compile) {
            throw "Could not find the Word VBA Compile command"
        }
        Write-Host "Compiling VBA project in Word..."
        $compile.Execute()
        Write-Host "Compile command completed"
    }
    else {
        Write-Host "Skipping VBA compile"
    }

    $doc.Save()
    Write-Host "Saved $template"
}
finally {
    if ($null -ne $doc) {
        $doc.Close($false)
        Release-ComObject $doc
    }
    if ($null -ne $word) {
        $word.Quit()
        Release-ComObject $word
    }
}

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
$workDir = Join-Path ([IO.Path]::GetTempPath()) ("citate-word-template-" + [Guid]::NewGuid().ToString("N"))
$workSource = Join-Path $workDir "source"
$workTemplate = Join-Path $workDir "CitateBuild.dotm"
[void](New-Item -ItemType Directory -Path $workSource)
Copy-Item -LiteralPath $template -Destination $workTemplate
Copy-Item -Path (Join-Path $source "*") -Destination $workSource

$sourceFiles = Get-ChildItem -LiteralPath $workSource -File |
    Where-Object { $_.Extension -in @(".bas", ".cls") } |
    Sort-Object Name

if (!$sourceFiles) {
    throw "No .bas or .cls files found in $source"
}

$word = $null
$doc = $null
$saved = $false
$failure = $null

try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = [bool]$Visible
    $word.DisplayAlerts = 0
    # Keep a previously installed template out of this instance's macro lookup.
    foreach ($addin in $word.AddIns) {
        if ($addin.Name -eq "Citate.dotm" -and $addin.Installed) {
            $addin.Installed = $false
        }
    }

    $doc = $word.Documents.Open($workTemplate, $false, $false, $false)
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
            $code = Get-CodeWithoutAttributes -Path $file.FullName
            if ($null -eq $component) {
                if ($code.Trim().Length -gt 0) {
                    throw "Document module ThisDocument was not found in $template"
                }
                Write-Host "Skipped absent, code-empty document module $moduleName"
                continue
            }
            $codeModule = $component.CodeModule
            if ($codeModule.CountOfLines -gt 0) {
                $codeModule.DeleteLines(1, $codeModule.CountOfLines)
            }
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

    $zoteroComponent = Find-Component -VBProject $vbProject -Name "Zotero"
    if ($null -eq $zoteroComponent) {
        throw "Imported VBA project has no Zotero module"
    }
    $zoteroCodeModule = $zoteroComponent.CodeModule
    $zoteroCode = $zoteroCodeModule.Lines(1, $zoteroCodeModule.CountOfLines)
    if ($zoteroCode -notmatch "Public Sub ZoteroExpandMacrosOrCite\(\)") {
        throw "Imported Zotero module has no smart citation shortcut"
    }
    if ($zoteroCode -match "\bwdKeyBackSlash\b" -or
            (Find-Component -VBProject $vbProject -Name "CitationPill")) {
        throw "The Word template must leave the backslash key unbound and omit the retired popup module"
    }

    if (!$SkipCompile) {
        # Word exposes VBA compilation as a VBE command-bar control, not as a
        # direct object-model method. ID 578 is the built-in Compile command.
        $word.VBE.ActiveVBProject = $vbProject
        $compile = $word.VBE.CommandBars.FindControl(1, 578)
        if ($null -eq $compile) {
            throw "Could not find the Word VBA Compile command"
        }
        Write-Host "Compiling VBA project in Word..."
        $compile.Execute()
        if ($compile.Enabled) {
            throw "The template did not compile"
        }
        Write-Host "Compile command completed"
    }
    else {
        Write-Host "Skipping VBA compile"
    }

    $doc.Save()
    $saved = $true
    Write-Host "Saved working template $workTemplate"
}
catch {
    $failure = $_
}
finally {
    if ($null -ne $doc) {
        $doc.Close([ref]0)
        Release-ComObject $doc
    }
    if ($null -ne $word) {
        $word.Quit([ref]0)
        Release-ComObject $word
    }
}

try {
    if ($saved) {
        Copy-Item -LiteralPath $workTemplate -Destination $template -Force
        Write-Host "Updated $template"
    }
}
finally {
    if (Test-Path -LiteralPath $workDir) {
        Remove-Item -LiteralPath $workDir -Recurse -Force
    }
}
if ($null -ne $failure) {
    throw $failure
}

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:LocalRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$script:LocalFolder = Join-Path $script:LocalRoot '.artifacts/local-stack'
$script:LocalStatePath = Join-Path $script:LocalFolder 'processes.json'
$script:LocalPython = Join-Path $script:LocalRoot 'backend/.venv/Scripts/python.exe'
$script:LocalHelper = Join-Path $PSScriptRoot 'local_backend.py'

function Enter-LocalLock {
    [IO.Directory]::CreateDirectory($script:LocalFolder) | Out-Null
    # The operating system releases the exclusive handle after crashes.
    return [IO.File]::Open((Join-Path $script:LocalFolder 'manager.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
}

function Read-LocalRecords {
    if (-not (Test-Path -LiteralPath $script:LocalStatePath)) { return @() }
    $state = Get-Content -LiteralPath $script:LocalStatePath -Raw | ConvertFrom-Json
    if ($state.root -ne $script:LocalRoot) { throw 'Process state belongs to another checkout.' }
    return @($state.processes)
}

function Save-LocalRecords([object[]]$Records) {
    $temp = "$script:LocalStatePath.tmp"
    @{ root = $script:LocalRoot; processes = @($Records) } | ConvertTo-Json -Depth 6 |
        Set-Content -LiteralPath $temp -Encoding utf8
    Move-Item -LiteralPath $temp -Destination $script:LocalStatePath -Force
}

function Get-OwnedProcess($Record) {
    $revalidation = [Diagnostics.Stopwatch]::StartNew()
    do {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$Record.pid)"
        if ($null -eq $process) { return $null }
        $hasCreation = $null -ne $process.CreationDate
        $hasCommand = -not [string]::IsNullOrWhiteSpace($process.CommandLine)
        $hasExecutable = -not [string]::IsNullOrWhiteSpace($process.ExecutablePath)
        # PowerShell can deserialize ISO JSON dates as DateTime. Compare instants.
        if ($hasCreation -and
            $process.CreationDate.ToUniversalTime().Ticks -ne ([DateTimeOffset]$Record.created).UtcDateTime.Ticks) {
            throw "Refusing process $($Record.pid): creation time differs."
        }
        if (($hasCommand -and $process.CommandLine -ne $Record.command) -or
            ($hasExecutable -and $process.ExecutablePath -ne $Record.executable)) {
            throw "Refusing process $($Record.pid): command or executable differs."
        }
        if ($hasCommand -and -not (Test-LocalCheckoutCommand $process.CommandLine)) {
            throw "Refusing process $($Record.pid): checkout ownership differs."
        }
        if ($hasCreation -and $hasCommand -and $hasExecutable) { return $process }
        # Only an incomplete observation is retryable. Never accept a partial identity.
        Start-Sleep -Milliseconds 50
    } while ($revalidation.Elapsed.TotalSeconds -lt 5)
    throw "Refusing process $($Record.pid): CIM identity stayed incomplete for 5 seconds."
}

function Test-LocalCheckoutCommand([string]$Command) {
    # Windows paths are case-insensitive and accept both separators. Require a
    # directory boundary so a sibling such as OpenVigil-other is never owned.
    $rootPrefix = $script:LocalRoot.Replace('/', '\').TrimEnd('\') + '\'
    return $Command.Replace('/', '\').IndexOf($rootPrefix, [StringComparison]::OrdinalIgnoreCase) -ge 0
}

function Stop-OwnedProcess($Record) {
    $parent = Get-OwnedProcess $Record
    if ($null -eq $parent) { return }
    # Discover only descendants of the verified root. Recheck each creation time
    # immediately before stopping it to protect against recycled process IDs.
    $tree = [Collections.Generic.List[object]]::new()
    $tree.Add($parent)
    for ($index = 0; $index -lt $tree.Count; $index++) {
        $item = $tree[$index]
        foreach ($child in @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $($item.ProcessId)")) {
            if ($child.CreationDate -ge $item.CreationDate) { $tree.Add($child) }
        }
    }
    for ($index = $tree.Count - 1; $index -ge 0; $index--) {
        $item = $tree[$index]
        $live = Get-CimInstance Win32_Process -Filter "ProcessId = $($item.ProcessId)"
        if ($null -ne $live -and $live.CreationDate -eq $item.CreationDate -and
            $live.CommandLine -eq $item.CommandLine) {
            $stopped = Stop-Process -Id $live.ProcessId -Force -PassThru -ErrorAction Stop
            if ($null -ne $stopped) {
                try {
                    if (-not $stopped.WaitForExit(5000)) {
                        throw "Owned process $($live.ProcessId) did not exit after stop."
                    }
                } finally { $stopped.Dispose() }
            }
        }
    }
}

function Start-OwnedProcess([string]$Role, [string]$Executable, [string[]]$Arguments) {
    # Windows command-line quoting; these arguments never pass through a shell.
    $quoted = @($Arguments | ForEach-Object {
        if ($_ -match '["\r\n]') { throw 'Unexpected quote or newline in process argument.' }
        '"' + $_ + '"'
    })
    $process = Start-Process -FilePath $Executable -ArgumentList $quoted -WorkingDirectory $script:LocalRoot `
        -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $script:LocalFolder "$Role.stdout.log") `
        -RedirectStandardError (Join-Path $script:LocalFolder "$Role.stderr.log")
    try {
        # A newly launched process may be visible to CIM before its executable
        # and command line are populated. Publish only a complete identity.
        $startup = [Diagnostics.Stopwatch]::StartNew()
        do {
            $observed = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.Id)"
            if ($process.HasExited) { throw "$Role exited immediately; inspect its private log." }
            if ($null -ne $observed -and $null -ne $observed.CreationDate -and
                -not [string]::IsNullOrWhiteSpace($observed.CommandLine) -and
                -not [string]::IsNullOrWhiteSpace($observed.ExecutablePath)) {
                if (-not (Test-LocalCheckoutCommand $observed.CommandLine)) {
                    throw "$Role did not start with a checkout-owned command."
                }
                return [PSCustomObject]@{
                    role = $Role; pid = $observed.ProcessId
                    created = $observed.CreationDate.ToUniversalTime().ToString('o')
                    command = $observed.CommandLine; executable = $observed.ExecutablePath
                }
            }
            Start-Sleep -Milliseconds 50
        } while ($startup.Elapsed.TotalSeconds -lt 5)
        throw "$Role did not publish a complete process identity within 5 seconds."
    } catch {
        # Use the original launch handle because there is no verified CIM identity yet.
        if (-not $process.HasExited) {
            $process.Kill($true)
            if (-not $process.WaitForExit(5000)) { throw "$Role could not be stopped after startup failed." }
        }
        throw
    } finally {
        $process.Dispose()
    }
}

function Get-LocalConfiguration {
    $config = Get-Content -LiteralPath (Join-Path $script:LocalFolder 'configuration.json') -Raw | ConvertFrom-Json
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($script:LocalRoot))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
    if ($config.root -ne $script:LocalRoot -or $config.project -ne "openvigil-dev-$($hash.Substring(0, 10))") {
        throw 'Compose project ownership does not match this checkout.'
    }
    return $config
}

function Invoke-LocalCompose([string[]]$ComposeArguments) {
    $config = Get-LocalConfiguration
    & docker compose --project-name $config.project -f (Join-Path $script:LocalFolder 'compose.json') `
        --env-file (Join-Path $script:LocalFolder '.env.runtime') @ComposeArguments
    if ($LASTEXITCODE -ne 0) { throw "Local Compose operation failed (exit $LASTEXITCODE)." }
}

function Assert-LocalPortFree([int]$Port) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
    try { $listener.Start() }
    catch { throw "Port $Port is already occupied. Its owner will not be stopped." }
    finally { $listener.Stop() }
}

[CmdletBinding()]
param(
  [string]$Username = $env:MA_AUTO_LOGIN_USERNAME,
  [string]$Password = $env:MA_AUTO_LOGIN_PASSWORD,
  [string]$Url = "http://127.0.0.1:8787/",
  [int]$DebugPort = 9222,
  [string]$ChromePath = "",
  [switch]$NoStart
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$script:NextCdpId = 1

function Write-Step {
  param([string]$Message)
  Write-Host "[auto-login] $Message"
}

function Resolve-ProjectRoot {
  $scriptRoot = $PSScriptRoot
  if ([string]::IsNullOrWhiteSpace($scriptRoot)) {
    $scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
  }

  return (Resolve-Path -LiteralPath (Join-Path $scriptRoot "..")).Path
}

function Get-RegistryDefaultValue {
  param([string]$Key)

  try {
    if (Test-Path -LiteralPath $Key) {
      return (Get-Item -LiteralPath $Key).GetValue("")
    }
  } catch {
    return $null
  }

  return $null
}

function Resolve-ChromePath {
  param([string]$RequestedPath)

  if (-not [string]::IsNullOrWhiteSpace($RequestedPath)) {
    if (Test-Path -LiteralPath $RequestedPath) {
      return (Resolve-Path -LiteralPath $RequestedPath).Path
    }

    throw "ChromePath does not exist: $RequestedPath"
  }

  $candidates = New-Object System.Collections.Generic.List[string]
  $command = Get-Command chrome.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command -and $command.Source) {
    [void]$candidates.Add($command.Source)
  }

  if ($env:ProgramFiles) {
    [void]$candidates.Add((Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe"))
  }
  if (${env:ProgramFiles(x86)}) {
    [void]$candidates.Add((Join-Path ${env:ProgramFiles(x86)} "Google\Chrome\Application\chrome.exe"))
  }
  if ($env:LOCALAPPDATA) {
    [void]$candidates.Add((Join-Path $env:LOCALAPPDATA "Google\Chrome\Application\chrome.exe"))
  }

  $registryPaths = @(
    "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe",
    "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe"
  )
  foreach ($key in $registryPaths) {
    $value = Get-RegistryDefaultValue $key
    if ($value) {
      [void]$candidates.Add($value)
    }
  }

  foreach ($candidate in $candidates) {
    if (-not [string]::IsNullOrWhiteSpace($candidate) -and (Test-Path -LiteralPath $candidate)) {
      return (Resolve-Path -LiteralPath $candidate).Path
    }
  }

  throw "Chrome was not found. Pass -ChromePath with the full path to chrome.exe."
}

function Start-DevServer {
  param([string]$ProjectRoot)

  Write-Step "Starting dev server: npm.cmd run dev"
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "cmd.exe"
  $psi.Arguments = '/d /s /c "npm.cmd run dev"'
  $psi.WorkingDirectory = $ProjectRoot
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $false
  $psi.RedirectStandardError = $false
  $psi.CreateNoWindow = $false
  $psi.EnvironmentVariables["MA_AUTO_LOGIN"] = "1"

  $process = New-Object System.Diagnostics.Process
  $process.StartInfo = $psi
  $process.EnableRaisingEvents = $true

  if (-not $process.Start()) {
    throw "Failed to start npm run dev."
  }

  Write-Step "Dev server process started. PID: $($process.Id)"

  return [pscustomobject]@{
    Process = $process
  }
}

function Stop-DevServer {
  param($DevServer)

  if (-not $DevServer) {
    return
  }

  $process = $DevServer.Process
  if ($process -and -not $process.HasExited) {
    Write-Step "Stopping dev server..."
    & taskkill.exe /PID $process.Id /T /F | Out-Null
  }
}

function Test-TcpPortOpen {
  param(
    [string]$HostName,
    [int]$Port
  )

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $async = $client.BeginConnect($HostName, $Port, $null, $null)
    if (-not $async.AsyncWaitHandle.WaitOne(500)) {
      return $false
    }

    $client.EndConnect($async)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

function Wait-HttpReady {
  param(
    [string]$Uri,
    [string]$Name,
    [int]$TimeoutSeconds = 90,
    [System.Diagnostics.Process]$Process = $null
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $lastError = ""
  $nextLogAt = Get-Date
  Write-Step "Waiting for ${Name}: $Uri"

  while ((Get-Date) -lt $deadline) {
    if ($Process -and $Process.HasExited) {
      throw "$Name did not become ready because the dev server process exited with code $($Process.ExitCode). Last error: $lastError"
    }

    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri $Uri -TimeoutSec 2 -ErrorAction Stop
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
        Write-Step "$Name is ready."
        return
      }
      $lastError = "HTTP $($response.StatusCode)"
    } catch {
      $lastError = $_.Exception.Message
    }

    if ((Get-Date) -ge $nextLogAt) {
      Write-Step "$Name not ready yet. Last check: $lastError"
      $nextLogAt = (Get-Date).AddSeconds(5)
    }

    Start-Sleep -Milliseconds 600
  }

  throw "$Name is not ready at $Uri. Last error: $lastError"
}

function Get-CdpVersion {
  param([string]$CdpBaseUrl)

  try {
    return Invoke-RestMethod -Uri "$CdpBaseUrl/json/version" -TimeoutSec 2 -ErrorAction Stop
  } catch {
    return $null
  }
}

function Wait-CdpReady {
  param(
    [string]$CdpBaseUrl,
    [int]$TimeoutSeconds = 20
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $version = Get-CdpVersion $CdpBaseUrl
    if ($version) {
      return $version
    }

    Start-Sleep -Milliseconds 300
  }

  throw "Chrome DevTools Protocol is not available at $CdpBaseUrl."
}

function Start-ChromeForCdp {
  param(
    [string]$ResolvedChromePath,
    [string]$CdpBaseUrl,
    [int]$Port,
    [string]$TargetUrl
  )

  $existing = Get-CdpVersion $CdpBaseUrl
  if ($existing) {
    Write-Step "Using existing Chrome CDP endpoint on port $Port."
    return $null
  }

  if (Test-TcpPortOpen "127.0.0.1" $Port) {
    throw "Port $Port is already in use, but it is not a Chrome CDP endpoint."
  }

  $profileDir = Join-Path ([System.IO.Path]::GetTempPath()) ("ma-auto-login-chrome-{0}-{1}" -f $Port, $PID)
  New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

  Write-Step "Starting Chrome with CDP on port $Port."
  $chromeArgs = @(
    "--remote-debugging-port=$Port",
    "--user-data-dir=$profileDir",
    "--no-first-run",
    "--no-default-browser-check",
    "--new-window",
    $TargetUrl
  )

  $chromeProcess = Start-Process -FilePath $ResolvedChromePath -ArgumentList $chromeArgs -PassThru
  Wait-CdpReady -CdpBaseUrl $CdpBaseUrl | Out-Null
  return $chromeProcess
}

function Open-CdpPage {
  param(
    [string]$CdpBaseUrl,
    [string]$TargetUrl
  )

  $deadline = (Get-Date).AddSeconds(10)
  while ((Get-Date) -lt $deadline) {
    $targets = Invoke-RestMethod -Uri "$CdpBaseUrl/json/list" -TimeoutSec 5 -ErrorAction Stop
    $page = $targets |
      Where-Object {
        $_.type -eq "page" -and
        $_.webSocketDebuggerUrl -and
        ($_.url -eq $TargetUrl -or $_.url -like "$TargetUrl*")
      } |
      Select-Object -First 1

    if ($page) {
      return $page
    }

    Start-Sleep -Milliseconds 300
  }

  $encodedUrl = [System.Uri]::EscapeDataString($TargetUrl)
  $target = $null

  try {
    $target = Invoke-RestMethod -Method Put -Uri "$CdpBaseUrl/json/new?$encodedUrl" -TimeoutSec 5 -ErrorAction Stop
  } catch {
    $target = Invoke-RestMethod -Uri "$CdpBaseUrl/json/new?$encodedUrl" -TimeoutSec 5 -ErrorAction Stop
  }

  if ($target -and $target.webSocketDebuggerUrl) {
    return $target
  }

  throw "Could not create or find a CDP page target for $TargetUrl."
}

function Receive-CdpMessage {
  param([System.Net.WebSockets.ClientWebSocket]$Socket)

  $buffer = New-Object byte[] 65536
  $stream = New-Object System.IO.MemoryStream

  do {
    $segment = New-Object 'System.ArraySegment[byte]' -ArgumentList (,$buffer)
    $result = $Socket.ReceiveAsync($segment, [System.Threading.CancellationToken]::None).GetAwaiter().GetResult()
    if ($result.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) {
      throw "CDP WebSocket closed unexpectedly."
    }
    $stream.Write($buffer, 0, $result.Count)
  } while (-not $result.EndOfMessage)

  return [System.Text.Encoding]::UTF8.GetString($stream.ToArray())
}

function Send-CdpCommand {
  param(
    [System.Net.WebSockets.ClientWebSocket]$Socket,
    [string]$Method,
    [hashtable]$Params = @{}
  )

  $id = $script:NextCdpId
  $script:NextCdpId += 1

  $payload = @{
    id = $id
    method = $Method
    params = $Params
  } | ConvertTo-Json -Depth 20 -Compress

  $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
  $sendSegment = New-Object 'System.ArraySegment[byte]' -ArgumentList (,$bytes)
  $null = $Socket.SendAsync(
    $sendSegment,
    [System.Net.WebSockets.WebSocketMessageType]::Text,
    $true,
    [System.Threading.CancellationToken]::None
  ).GetAwaiter().GetResult()

  while ($true) {
    $text = Receive-CdpMessage -Socket $Socket
    $message = $text | ConvertFrom-Json
    $idProperty = $message.PSObject.Properties["id"]
    if ($idProperty -and [int]$idProperty.Value -eq $id) {
      return $message
    }
  }
}

function Connect-CdpWebSocket {
  param([string]$WebSocketUrl)

  $socket = New-Object System.Net.WebSockets.ClientWebSocket
  $null = $socket.ConnectAsync([System.Uri]$WebSocketUrl, [System.Threading.CancellationToken]::None).GetAwaiter().GetResult()
  return $socket
}

function Close-CdpWebSocket {
  param([object]$Socket)

  if (-not $Socket) {
    return
  }

  $clientSocket = $null
  if ($Socket -is [System.Net.WebSockets.ClientWebSocket]) {
    $clientSocket = $Socket
  } elseif ($Socket -is [array]) {
    $clientSocket = $Socket |
      Where-Object { $_ -is [System.Net.WebSockets.ClientWebSocket] } |
      Select-Object -First 1
  }

  if (-not $clientSocket) {
    return
  }

  if ($clientSocket.State -eq [System.Net.WebSockets.WebSocketState]::Open) {
    $null = $clientSocket.CloseAsync(
      [System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure,
      "done",
      [System.Threading.CancellationToken]::None
    ).GetAwaiter().GetResult()
  }
}

function Assert-CdpSuccess {
  param(
    $Response,
    [string]$Context
  )

  if ($Response.PSObject.Properties["error"]) {
    throw "$Context failed: $($Response.error.message)"
  }
}

function Wait-PageReady {
  param(
    [System.Net.WebSockets.ClientWebSocket]$Socket,
    [string]$TargetUrl,
    [int]$TimeoutSeconds = 30
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $expression = "({ href: location.href, readyState: document.readyState })"
  $lastStatus = "not checked yet"

  while ((Get-Date) -lt $deadline) {
    try {
      $response = Send-CdpCommand -Socket $Socket -Method "Runtime.evaluate" -Params @{
        expression = $expression
        returnByValue = $true
      }
      Assert-CdpSuccess -Response $response -Context "Page ready check"
      $value = $response.result.result.value
      if ($value) {
        $lastStatus = "href=$($value.href), readyState=$($value.readyState)"
      }
      if ($value.href -like "$TargetUrl*" -and ($value.readyState -eq "interactive" -or $value.readyState -eq "complete")) {
        Write-Step "Page is ready: $($value.href)"
        return
      }
    } catch {
      $lastStatus = $_.Exception.Message
      Start-Sleep -Milliseconds 400
      continue
    }

    Start-Sleep -Milliseconds 400
  }

  throw "Page did not become ready at $TargetUrl. Last status: $lastStatus"
}

function Invoke-AutoLogin {
  param(
    [System.Net.WebSockets.ClientWebSocket]$Socket,
    [string]$TargetUrl,
    [string]$LoginUsername,
    [string]$LoginPassword
  )

  $configJson = @{
    username = $LoginUsername
    password = $LoginPassword
    url = $TargetUrl
  } | ConvertTo-Json -Depth 8 -Compress

  $scriptTemplate = @'
(async () => {
  const config = __CONFIG_JSON__;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  for (let i = 0; i < 80 && document.readyState === "loading"; i += 1) {
    await sleep(250);
  }

  function getChineseWeekNumber(date) {
    const rawWeek = date.getDay();
    return rawWeek === 0 ? 7 : rawWeek;
  }

  function generateDynamicToken(date) {
    const yy = date.getFullYear() % 100;
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hour = date.getHours();
    const minute = date.getMinutes();
    const week = getChineseWeekNumber(date);
    const firstPart = yy + month + day;
    const secondPart = hour + minute + week;
    return `${String(firstPart % 100).padStart(2, "0")}${String(secondPart % 100).padStart(2, "0")}`;
  }

  async function getTokenDate() {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (data && data.time) {
        return new Date(data.time);
      }
    } catch (_) {
      // Fall back to browser time. Login will still report backend errors clearly.
    }
    return new Date();
  }

  async function sha256Hex(value) {
    if (!value) {
      return "";
    }
    const bytes = new TextEncoder().encode(value);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash)).map((item) => item.toString(16).padStart(2, "0")).join("");
  }

  const username = String(config.username || "MAMA").trim() || "MAMA";
  const password = config.password ? String(config.password) : "";
  const isMama = username.toUpperCase() === "MAMA";

  if (!isMama && !password) {
    throw new Error("Password is required for non-MAMA users.");
  }

  const body = { username };
  if (isMama) {
    body.dynamicToken = generateDynamicToken(await getTokenDate());
  }
  if (password) {
    body.password = await sha256Hex(password);
  }

  const response = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  const text = await response.text();
  let result = null;
  try {
    result = text ? JSON.parse(text) : null;
  } catch (_) {
    result = null;
  }

  if (!response.ok) {
    throw new Error((result && result.message) || `Login failed (${response.status})`);
  }

  const savedUsername = (result && result.user && result.user.username) || username;
  const normalizedUsername = String(savedUsername).trim().toLowerCase();
  localStorage.setItem("ma_light_app_active_user", savedUsername);
  localStorage.setItem(`ma_light_app_token:${normalizedUsername}`, result.token);
  localStorage.removeItem("ma_light_app_token");

  setTimeout(() => window.location.reload(), 50);
  return {
    ok: true,
    username: savedUsername,
    expiresAt: result.expiresAt || null
  };
})()
'@

  $expression = $scriptTemplate.Replace("__CONFIG_JSON__", $configJson)
  $response = Send-CdpCommand -Socket $Socket -Method "Runtime.evaluate" -Params @{
    expression = $expression
    awaitPromise = $true
    returnByValue = $true
  }
  Assert-CdpSuccess -Response $response -Context "Auto login evaluation"

  if ($response.result.PSObject.Properties["exceptionDetails"]) {
    $details = $response.result.exceptionDetails
    $message = $details.text
    if ($details.PSObject.Properties["exception"] -and $details.exception.PSObject.Properties["description"]) {
      $message = $details.exception.description
    }
    throw "Auto login failed: $message"
  }

  $value = $response.result.result.value
  if (-not $value -or -not $value.ok) {
    throw "Auto login did not return a success result."
  }

  return $value
}

$Username = if ([string]::IsNullOrWhiteSpace($Username)) { "MAMA" } else { $Username.Trim() }
if ($Username.ToUpperInvariant() -ne "MAMA" -and [string]::IsNullOrEmpty($Password)) {
  throw "Password is required for non-MAMA users. Pass -Password or set MA_AUTO_LOGIN_PASSWORD."
}

$projectRoot = Resolve-ProjectRoot
$chrome = Resolve-ChromePath -RequestedPath $ChromePath
$cdpBaseUrl = "http://127.0.0.1:$DebugPort"
$frontUri = [System.Uri]$Url
$frontBaseUrl = $frontUri.GetLeftPart([System.UriPartial]::Authority)
$healthUrl = "$frontBaseUrl/api/health"

$devServer = $null
$chromeProcess = $null
$socket = $null

try {
  Write-Step "Project root: $projectRoot"
  Write-Step "Chrome: $chrome"

  if (-not $NoStart) {
    $devServer = Start-DevServer -ProjectRoot $projectRoot
  } else {
    Write-Step "NoStart enabled; expecting dev server to be already running."
  }

  $devProcess = if ($devServer) { $devServer.Process } else { $null }
  Wait-HttpReady -Uri $Url -Name "Frontend" -Process $devProcess
  Wait-HttpReady -Uri $healthUrl -Name "Backend health" -Process $devProcess

  $chromeProcess = Start-ChromeForCdp -ResolvedChromePath $chrome -CdpBaseUrl $cdpBaseUrl -Port $DebugPort -TargetUrl $Url
  $target = Open-CdpPage -CdpBaseUrl $cdpBaseUrl -TargetUrl $Url
  $socket = Connect-CdpWebSocket -WebSocketUrl $target.webSocketDebuggerUrl

  Send-CdpCommand -Socket $socket -Method "Page.enable" | Out-Null
  Send-CdpCommand -Socket $socket -Method "Runtime.enable" | Out-Null
  Send-CdpCommand -Socket $socket -Method "Page.navigate" -Params @{ url = $Url } | Out-Null
  Wait-PageReady -Socket $socket -TargetUrl $Url

  $loginResult = Invoke-AutoLogin -Socket $socket -TargetUrl $Url -LoginUsername $Username -LoginPassword $Password
  Write-Step "Logged in as $($loginResult.username)."

  if ($devServer) {
    Write-Step "Dev server is running. Press Ctrl+C to stop it."
    while (-not $devServer.Process.HasExited) {
      Start-Sleep -Seconds 1
    }
    exit $devServer.Process.ExitCode
  }
} finally {
  Close-CdpWebSocket -Socket $socket

  if ($devServer) {
    Stop-DevServer -DevServer $devServer
  }
}

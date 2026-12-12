# PhotoDrop tray icon. PhotoDrop.exe starts this (hidden) and talks to it:
#   PhotoDrop -> tray (stdin):  one JSON object per line: labels / status / balloon / quit
#   tray -> PhotoDrop (stdout): one command per line: open / start / stop / restart / exit
# When PhotoDrop.exe goes away, stdin closes and the tray closes too.
param(
  [string]$Icon,
  [string]$Root,
  [string]$Log,
  [int]$Hidden = 0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

function Send([string]$cmd) { [Console]::Out.WriteLine($cmd); [Console]::Out.Flush() }

# Icon: the colour one while the server runs, a grey copy while it does not.
$small = [System.Windows.Forms.SystemInformation]::SmallIconSize
$iconOn = New-Object System.Drawing.Icon($Icon, $small)
$bmp = $iconOn.ToBitmap()
for ($x = 0; $x -lt $bmp.Width; $x++) {
  for ($y = 0; $y -lt $bmp.Height; $y++) {
    $c = $bmp.GetPixel($x, $y)
    $g = [int](($c.R * 0.3 + $c.G * 0.59 + $c.B * 0.11) * 0.75)
    $bmp.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($c.A, $g, $g, $g))
  }
}
$iconOff = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $iconOff
$tray.Text = 'PhotoDrop'

$menu = New-Object System.Windows.Forms.ContextMenuStrip
function Add-Item([string]$cmd) {
  $i = New-Object System.Windows.Forms.ToolStripMenuItem
  if ($cmd) { $i.Tag = $cmd; $i.add_Click({ param($s) Send $s.Tag }) }
  [void]$menu.Items.Add($i)
  return $i
}
function Add-Line { [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) }

$miStatus = Add-Item ''
$miStatus.Enabled = $false
$miStatus.Font = New-Object System.Drawing.Font($miStatus.Font, [System.Drawing.FontStyle]::Bold)
Add-Line
$miOpen = Add-Item 'open'
Add-Line
$miStart = Add-Item 'start'
$miStop = Add-Item 'stop'
$miRestart = Add-Item 'restart'
Add-Line
$miFolder = Add-Item ''
$miFolder.add_Click({ Start-Process explorer.exe -ArgumentList "`"$Root`"" })
$miLog = Add-Item ''
$miLog.add_Click({ if (Test-Path $Log) { Start-Process notepad.exe -ArgumentList "`"$Log`"" } })
Add-Line
$miExit = Add-Item ''
$script:confirmExit = 'Exit PhotoDrop?'
$miExit.add_Click({
  $r = [System.Windows.Forms.MessageBox]::Show($script:confirmExit, 'PhotoDrop',
    [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
  if ($r -eq [System.Windows.Forms.DialogResult]::Yes) { Send 'exit' }
})
$tray.ContextMenuStrip = $menu
$tray.add_MouseDoubleClick({ Send 'open' })

function Close-Tray {
  $script:timer.Stop()
  $tray.Visible = $false
  $tray.Dispose()
  [System.Windows.Forms.Application]::Exit()
}

function Handle([string]$line) {
  $m = $line | ConvertFrom-Json
  switch ($m.type) {
    'labels' {
      $miOpen.Text = $m.open; $miStart.Text = $m.start; $miStop.Text = $m.stop; $miRestart.Text = $m.restart
      $miFolder.Text = $m.folder; $miLog.Text = $m.log; $miExit.Text = $m.exit
      $script:confirmExit = $m.confirmExit
      $miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
    }
    'status' {
      $miStatus.Text = $m.status
      $tray.Text = $m.tip
      $tray.Icon = $(if ($m.running) { $iconOn } else { $iconOff })
      $miOpen.Enabled = -not $m.busy
      $miStart.Enabled = [bool]$m.canStart
      $miStop.Enabled = [bool]$m.canStop
      $miRestart.Enabled = [bool]$m.canRestart
    }
    'balloon' {
      $kind = $(if ($m.warn) { [System.Windows.Forms.ToolTipIcon]::Warning } else { [System.Windows.Forms.ToolTipIcon]::Info })
      if ($tray.Visible) { $tray.ShowBalloonTip(6000, 'PhotoDrop', $m.text, $kind) }
    }
    'quit' { Close-Tray }
  }
}

# Read stdin without blocking the menu: a StreamReader's ReadLineAsync, checked by a timer.
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding($false)))
$script:pending = $reader.ReadLineAsync()
$script:timer = New-Object System.Windows.Forms.Timer
$script:timer.Interval = 150
$script:timer.add_Tick({
  try {
    while ($script:pending.IsCompleted) {
      $line = $null
      if (-not $script:pending.IsFaulted) { $line = $script:pending.Result }
      if ($null -eq $line) { Close-Tray; return }
      $script:pending = $reader.ReadLineAsync()
      if ($line.Trim()) { Handle $line }
    }
  } catch {
    [Console]::Error.WriteLine("tray: $($_.Exception.Message)")
  }
})
$script:timer.Start()

$tray.Visible = ($Hidden -eq 0)
Send 'ready'
[System.Windows.Forms.Application]::Run()

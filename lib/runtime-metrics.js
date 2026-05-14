'use strict';

const fs = require('fs');
const path = require('path');

function buildRuntimeMetricsCollector({
  runPowerShellJson,
  execCommand,
  parseWmicList,
  toNumber,
  processRef,
  osRef,
  logicalCpuCount,
}) {
  let prevProcessSnapshot = new Map();
  let prevProcessSampleAt = null;
  let prevCpuTimes = null;
  const currentProcess = processRef || process;
  const currentCwd = typeof currentProcess.cwd === 'function' ? currentProcess.cwd() : process.cwd();
  const userProfile = process.env.USERPROFILE || process.env.HOME || '';
  const sensorBridgePreferredPath = path.join(currentCwd, 'tools', 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe');
  const sensorBridgeState = {
    mode: String(process.env.TP_SENSOR_BRIDGE_MODE || 'auto').trim().toLowerCase() === 'off' ? 'off' : 'auto',
    status: 'idle',
    helper: null,
    namespace: null,
    processName: null,
    path: null,
    launchedByApp: false,
    lastProbeAt: 0,
    lastLaunchAt: 0,
    note: null,
    preferredDropPath: sensorBridgePreferredPath,
  };

  function buildPowerShellCommand(script) {
    return `"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "${script}"`;
  }

  function parsePowerShellJsonText(stdout, stderr, error) {
    if (error && !stdout) {
      return { __error: String(stderr || error.message || error), __raw: String(stdout || '') };
    }

    const raw = String(stdout || '').trim();
    if (!raw) {
      return { __error: String(stderr || 'empty_output'), __raw: raw };
    }

    try {
      return JSON.parse(raw);
    } catch {}

    const firstObj = raw.indexOf('{');
    const lastObj = raw.lastIndexOf('}');
    if (firstObj !== -1 && lastObj > firstObj) {
      try {
        return JSON.parse(raw.slice(firstObj, lastObj + 1));
      } catch {}
    }

    const firstArr = raw.indexOf('[');
    const lastArr = raw.lastIndexOf(']');
    if (firstArr !== -1 && lastArr > firstArr) {
      try {
        return JSON.parse(raw.slice(firstArr, lastArr + 1));
      } catch {}
    }

    return { __error: String(stderr || 'json_parse_failed'), __raw: raw };
  }

  async function runPowerShellScriptFileJson(script, timeout = 9000, label = 'runtime') {
    const tempRoot = (
      osRef && typeof osRef.tmpdir === 'function'
        ? osRef.tmpdir()
        : (process.env.TEMP || process.env.TMP || currentCwd)
    );
    const fileName = `tp-health-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}.ps1`;
    const filePath = path.join(tempRoot, fileName);
    const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const wrapped = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      '$OutputEncoding = [System.Text.Encoding]::UTF8',
      "$ProgressPreference = 'SilentlyContinue'",
      script,
    ].join('\n');

    try {
      fs.writeFileSync(filePath, `\ufeff${wrapped}`, 'utf8');
      const command = `"${psExe}" -NoProfile -ExecutionPolicy Bypass -File "${filePath}"`;
      const result = await execCommand(command, timeout);
      return parsePowerShellJsonText(result?.stdout || '', result?.stderr || '', result?.error);
    } catch (error) {
      return { __error: String(error?.message || error), __raw: '' };
    } finally {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch {
        // Ignore temporary script cleanup races.
      }
    }
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function clampNumber(value, min, max) {
    if (value === null || value === undefined) {
      return null;
    }
    if (typeof value === 'string' && !value.trim()) {
      return null;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return null;
    }
    return Math.min(max, Math.max(min, n));
  }

  function parseSimpleCsvLine(line) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function safeFileExists(filePath) {
    try {
      return Boolean(filePath) && fs.existsSync(filePath);
    } catch {
      return false;
    }
  }

  function escapePowerShellLiteral(text) {
    return String(text || '').replace(/'/g, "''");
  }

  function uniqueBridgeCandidates(items) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      const filePath = String(item?.path || '').trim();
      if (!filePath) {
        continue;
      }
      const key = filePath.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      out.push({ ...item, path: filePath });
    }
    return out;
  }

  function buildSensorBridgeCandidates() {
    const envPath = String(process.env.TP_SENSOR_BRIDGE_PATH || '').trim();
    const librePaths = [
      envPath && /LibreHardwareMonitor\.exe$/i.test(envPath) ? envPath : null,
      path.join(currentCwd, 'tools', 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe'),
      path.join(currentCwd, 'tools', 'LibreHardwareMonitor.exe'),
      path.join(currentCwd, 'helpers', 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe'),
      path.join(currentCwd, 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe'),
      userProfile ? path.join(userProfile, 'Downloads', 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe') : null,
      userProfile ? path.join(userProfile, 'Desktop', 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe') : null,
      process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'LibreHardwareMonitor', 'LibreHardwareMonitor.exe') : null,
    ];
    const ohmPaths = [
      envPath && /OpenHardwareMonitor\.exe$/i.test(envPath) ? envPath : null,
      path.join(currentCwd, 'tools', 'OpenHardwareMonitor', 'OpenHardwareMonitor.exe'),
      path.join(currentCwd, 'tools', 'OpenHardwareMonitor.exe'),
      path.join(currentCwd, 'helpers', 'OpenHardwareMonitor', 'OpenHardwareMonitor.exe'),
      path.join(currentCwd, 'OpenHardwareMonitor', 'OpenHardwareMonitor.exe'),
      userProfile ? path.join(userProfile, 'Downloads', 'OpenHardwareMonitor', 'OpenHardwareMonitor.exe') : null,
      userProfile ? path.join(userProfile, 'Desktop', 'OpenHardwareMonitor', 'OpenHardwareMonitor.exe') : null,
      process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'OpenHardwareMonitor', 'OpenHardwareMonitor.exe') : null,
    ];
    return uniqueBridgeCandidates([
      ...librePaths.map((item) => item ? {
        helper: 'LibreHardwareMonitor',
        processName: 'LibreHardwareMonitor',
        namespace: 'root\\LibreHardwareMonitor',
        path: item,
      } : null),
      ...ohmPaths.map((item) => item ? {
        helper: 'OpenHardwareMonitor',
        processName: 'OpenHardwareMonitor',
        namespace: 'root\\OpenHardwareMonitor',
        path: item,
      } : null),
    ].filter(Boolean));
  }

  function snapshotSensorBridgeState() {
    return {
      mode: sensorBridgeState.mode,
      status: sensorBridgeState.status,
      helper: sensorBridgeState.helper,
      namespace: sensorBridgeState.namespace,
      processName: sensorBridgeState.processName,
      path: sensorBridgeState.path,
      launchedByApp: Boolean(sensorBridgeState.launchedByApp),
      note: sensorBridgeState.note,
      preferredDropPath: sensorBridgeState.preferredDropPath,
    };
  }

  async function probeSensorBridgeRuntime() {
    const probe = await runPowerShellJson(`
$libreProc = Get-Process LibreHardwareMonitor -ErrorAction SilentlyContinue | Select-Object -First 1 ProcessName
$ohmProc = Get-Process OpenHardwareMonitor -ErrorAction SilentlyContinue | Select-Object -First 1 ProcessName
$libreSensor = Get-CimInstance -Namespace root\\LibreHardwareMonitor -ClassName Sensor -ErrorAction SilentlyContinue | Select-Object -First 1 Name
$ohmSensor = Get-CimInstance -Namespace root\\OpenHardwareMonitor -ClassName Sensor -ErrorAction SilentlyContinue | Select-Object -First 1 Name
$result = [PSCustomObject]@{
  libreRunning = [bool]$libreProc
  ohmRunning = [bool]$ohmProc
  libreWmi = [bool]$libreSensor
  ohmWmi = [bool]$ohmSensor
}
$result | ConvertTo-Json -Compress
`, 4500);
    if (!probe || probe.__error) {
      return {
        libreRunning: false,
        ohmRunning: false,
        libreWmi: false,
        ohmWmi: false,
      };
    }
    return {
      libreRunning: Boolean(probe.libreRunning),
      ohmRunning: Boolean(probe.ohmRunning),
      libreWmi: Boolean(probe.libreWmi),
      ohmWmi: Boolean(probe.ohmWmi),
    };
  }

  function applyReadyBridge(helper, namespace, processName, pathValue, note = null) {
    sensorBridgeState.status = 'ready';
    sensorBridgeState.helper = helper;
    sensorBridgeState.namespace = namespace;
    sensorBridgeState.processName = processName;
    if (pathValue) {
      sensorBridgeState.path = pathValue;
    }
    sensorBridgeState.note = note;
  }

  async function ensureSensorBridgeReady(force = false) {
    if (sensorBridgeState.mode === 'off') {
      sensorBridgeState.status = 'disabled';
      sensorBridgeState.helper = null;
      sensorBridgeState.namespace = null;
      sensorBridgeState.processName = null;
      sensorBridgeState.path = null;
      sensorBridgeState.note = 'disabled';
      return snapshotSensorBridgeState();
    }

    const now = Date.now();
    if (!force) {
      if (sensorBridgeState.status === 'ready' && (now - sensorBridgeState.lastProbeAt) < 15000) {
        return snapshotSensorBridgeState();
      }
      if (sensorBridgeState.status === 'missing' && (now - sensorBridgeState.lastProbeAt) < 60000) {
        return snapshotSensorBridgeState();
      }
      if ((sensorBridgeState.status === 'starting' || sensorBridgeState.status === 'running-no-wmi') && (now - sensorBridgeState.lastProbeAt) < 10000) {
        return snapshotSensorBridgeState();
      }
    }

    sensorBridgeState.lastProbeAt = now;
    const probe = await probeSensorBridgeRuntime();
    const candidates = buildSensorBridgeCandidates();
    const availableCandidate = candidates.find((item) => safeFileExists(item.path)) || null;

    if (probe.libreWmi) {
      applyReadyBridge('LibreHardwareMonitor', 'root\\LibreHardwareMonitor', 'LibreHardwareMonitor', availableCandidate?.helper === 'LibreHardwareMonitor' ? availableCandidate.path : sensorBridgeState.path, 'wmi-ready');
      return snapshotSensorBridgeState();
    }
    if (probe.ohmWmi) {
      applyReadyBridge('OpenHardwareMonitor', 'root\\OpenHardwareMonitor', 'OpenHardwareMonitor', availableCandidate?.helper === 'OpenHardwareMonitor' ? availableCandidate.path : sensorBridgeState.path, 'wmi-ready');
      return snapshotSensorBridgeState();
    }
    if (probe.libreRunning || probe.ohmRunning) {
      sensorBridgeState.status = 'running-no-wmi';
      sensorBridgeState.helper = probe.libreRunning ? 'LibreHardwareMonitor' : 'OpenHardwareMonitor';
      sensorBridgeState.namespace = probe.libreRunning ? 'root\\LibreHardwareMonitor' : 'root\\OpenHardwareMonitor';
      sensorBridgeState.processName = probe.libreRunning ? 'LibreHardwareMonitor' : 'OpenHardwareMonitor';
      sensorBridgeState.path = availableCandidate?.path || sensorBridgeState.path;
      sensorBridgeState.note = 'process-running-no-wmi';
      return snapshotSensorBridgeState();
    }

    if (!availableCandidate) {
      sensorBridgeState.status = 'missing';
      sensorBridgeState.helper = null;
      sensorBridgeState.namespace = null;
      sensorBridgeState.processName = null;
      sensorBridgeState.path = null;
      sensorBridgeState.note = 'helper-not-found';
      return snapshotSensorBridgeState();
    }

    sensorBridgeState.helper = availableCandidate.helper;
    sensorBridgeState.namespace = availableCandidate.namespace;
    sensorBridgeState.processName = availableCandidate.processName;
    sensorBridgeState.path = availableCandidate.path;

    if (sensorBridgeState.lastLaunchAt && (now - sensorBridgeState.lastLaunchAt) < 30000) {
      sensorBridgeState.status = 'starting';
      sensorBridgeState.note = 'waiting-after-launch';
      return snapshotSensorBridgeState();
    }

    const launchScript = `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $p='${escapePowerShellLiteral(availableCandidate.path)}'; if (Test-Path $p) { Start-Process -FilePath $p -WindowStyle Minimized | Out-Null }`;
    await execCommand(buildPowerShellCommand(launchScript), 5000);
    sensorBridgeState.lastLaunchAt = Date.now();
    sensorBridgeState.launchedByApp = true;
    sensorBridgeState.status = 'starting';
    sensorBridgeState.note = 'launch-attempted';

    await delay(1800);
    sensorBridgeState.lastProbeAt = Date.now();
    const reprobe = await probeSensorBridgeRuntime();
    if (reprobe.libreWmi) {
      applyReadyBridge('LibreHardwareMonitor', 'root\\LibreHardwareMonitor', 'LibreHardwareMonitor', availableCandidate.path, 'auto-launched');
    } else if (reprobe.ohmWmi) {
      applyReadyBridge('OpenHardwareMonitor', 'root\\OpenHardwareMonitor', 'OpenHardwareMonitor', availableCandidate.path, 'auto-launched');
    } else if (reprobe.libreRunning || reprobe.ohmRunning) {
      sensorBridgeState.status = 'running-no-wmi';
      sensorBridgeState.helper = reprobe.libreRunning ? 'LibreHardwareMonitor' : 'OpenHardwareMonitor';
      sensorBridgeState.namespace = reprobe.libreRunning ? 'root\\LibreHardwareMonitor' : 'root\\OpenHardwareMonitor';
      sensorBridgeState.processName = reprobe.libreRunning ? 'LibreHardwareMonitor' : 'OpenHardwareMonitor';
      sensorBridgeState.note = 'auto-launched-but-no-wmi';
    } else {
      sensorBridgeState.status = 'launch-failed';
      sensorBridgeState.note = 'launch-failed';
    }

    return snapshotSensorBridgeState();
  }

  function parseActivePowerPlanText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) {
      return null;
    }

    const line = text
      .replace(/\r/g, '\n')
      .split('\n')
      .map((item) => item.trim())
      .find(Boolean);
    if (!line) {
      return null;
    }

    const match = line.match(/\(([^()]+)\)\s*$/);
    if (match && match[1]) {
      return match[1].trim();
    }

    const guidMatch = line.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    const guid = guidMatch ? guidMatch[0].toLowerCase() : null;
    const knownPlans = {
      '381b4222-f694-41f0-9685-ff5bb260df2e': '平衡',
      '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c': '高性能',
      'a1841308-3541-4fab-bc81-f71556f20b4a': '节能',
      'e9a42b02-d5df-448d-aa00-03f14749eb61': '卓越性能',
    };
    if (guid && knownPlans[guid]) {
      return knownPlans[guid];
    }
    if (guid) {
      return `电源方案 ${guid.slice(0, 8)}`;
    }
    return null;
  }

  async function readActivePowerPlanFallback() {
    const command = buildPowerShellCommand("[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; powercfg /getactivescheme");
    const result = await execCommand(command, 5000);
    return parseActivePowerPlanText(result?.stdout || result?.stderr || '');
  }

  async function readCpuUsageFallback() {
    const wmicOut = await execCommand('wmic path Win32_Processor get LoadPercentage /format:list', 5000);
    const rows = parseWmicList(wmicOut?.stdout || '');
    const values = rows
      .map((row) => clampNumber(row.LoadPercentage, 0, 100))
      .filter((value) => value !== null);
    if (values.length) {
      return +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2);
    }
    return null;
  }

  async function readMemoryCommitPctFallback() {
    const command = buildPowerShellCommand("[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; try { $v=(Get-Counter '\\Memory\\% Committed Bytes In Use' -ErrorAction Stop).CounterSamples[0].CookedValue; Write-Output ([Math]::Round([double]$v, 2)) } catch { }");
    const result = await execCommand(command, 7000);
    const line = String(result?.stdout || '')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((item) => item.trim())
      .find(Boolean);
    const counterValue = clampNumber(line, 0, 100);
    if (counterValue !== null) {
      return counterValue;
    }

    const osOut = await execCommand('wmic path Win32_OperatingSystem get FreeVirtualMemory,TotalVirtualMemorySize /format:list', 7000);
    const osInfo = parseWmicList(osOut?.stdout || '')[0] || {};
    const freeVirtual = toNumber(osInfo.FreeVirtualMemory);
    const totalVirtual = toNumber(osInfo.TotalVirtualMemorySize);
    if (freeVirtual !== null && totalVirtual && totalVirtual > 0) {
      return clampNumber((((totalVirtual - freeVirtual) / totalVirtual) * 100).toFixed(2), 0, 100);
    }
    return null;
  }

  function deriveBatteryContext(statusValue, chargePctValue) {
    const status = toNumber(statusValue);
    const chargePct = clampNumber(chargePctValue, 0, 100);
    if (status === null && chargePct === null) {
      return {
        powerSource: null,
        batteryState: null,
      };
    }

    if ([6, 7, 8, 9, 11].includes(status)) {
      return {
        powerSource: 'charging',
        batteryState: 'charging',
      };
    }
    if ([1, 4, 5].includes(status)) {
      return {
        powerSource: 'battery',
        batteryState: 'discharging',
      };
    }
    if ([2, 3].includes(status)) {
      return {
        powerSource: 'ac',
        batteryState: chargePct !== null && chargePct >= 99 ? 'charged' : 'plugged',
      };
    }

    return {
      powerSource: null,
      batteryState: null,
    };
  }

  function normalizeAttempts(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    return value
      .map((item) => String(item || '').trim())
      .filter(Boolean);
  }

  async function collectRuntimePowerShellFallback() {
    const script = [
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
      '$OutputEncoding=[System.Text.Encoding]::UTF8',
      "$ErrorActionPreference='SilentlyContinue'",
      "$cpuInfo = Get-CimInstance Win32_Processor | Select-Object -First 1 CurrentClockSpeed,MaxClockSpeed",
      "$osInfo = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1 FreePhysicalMemory,TotalVisibleMemorySize",
      "$batt = Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus,EstimatedRunTime",
      "$cpuUsage = $null",
      "try { $cpuUsage = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor | Where-Object { $_.Name -eq '_Total' } | Select-Object -ExpandProperty PercentProcessorTime -First 1) } catch {}",
      "if ($cpuUsage -eq $null) { try { $cpuUsage = (Get-Counter '\\Processor(_Total)\\% Processor Time' -ErrorAction Stop).CounterSamples[0].CookedValue } catch {} }",
      "$result = [PSCustomObject]@{",
      "  cpuUsagePct = if ($cpuUsage -ne $null) { [Math]::Round([double]$cpuUsage, 2) } else { $null }",
      "  diskBusyPct = $null",
      "  diskLatencyMs = $null",
      "  diskQueueDepth = $null",
      "  cpuCurrentMHz = $cpuInfo.CurrentClockSpeed",
      "  cpuMaxMHz = $cpuInfo.MaxClockSpeed",
      "  memoryFreeKB = $osInfo.FreePhysicalMemory",
      "  memoryTotalKB = $osInfo.TotalVisibleMemorySize",
      "  batteryChargePct = $batt.EstimatedChargeRemaining",
      "  batteryStatus = $batt.BatteryStatus",
      "  batteryRuntimeMin = $batt.EstimatedRunTime",
      "  temperatureValue = $null",
      "  temperatureUnit = $null",
      "  temperatureSource = $null",
      "  temperatureReason = 'main_runtime_script_unavailable'",
      "  temperatureAttempts = @('main_runtime_script_unavailable')",
      "  fanSpeedValue = $null",
      "  fanSpeedUnit = $null",
      "  fanSpeedSource = $null",
      "  fanSpeedReason = 'main_runtime_script_unavailable'",
      "  fanAttempts = @('main_runtime_script_unavailable')",
      "  fanValue = $null",
      "  fanUnit = $null",
      "  gpuUsagePseudoPct = $null",
      "  source = 'powershell-lite-fallback'",
      "  fanSource = $null",
      "  processes = @()",
      '}',
      '$result | ConvertTo-Json -Compress',
    ].join('; ');

    const out = await execCommand(buildPowerShellCommand(script), 8000);
    const text = String(out?.stdout || '').trim();
    if (!text) {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch {
      const firstObj = text.indexOf('{');
      const lastObj = text.lastIndexOf('}');
      if (firstObj !== -1 && lastObj > firstObj) {
        try {
          return JSON.parse(text.slice(firstObj, lastObj + 1));
        } catch {}
      }
      return null;
    }
  }

  async function collectRuntimeWmicFallback() {
    const [cpuOut, osOut, batteryOut] = await Promise.all([
      execCommand('wmic path Win32_Processor get LoadPercentage,CurrentClockSpeed,MaxClockSpeed /format:list', 7000),
      execCommand('wmic path Win32_OperatingSystem get FreePhysicalMemory,TotalVisibleMemorySize /format:list', 7000),
      execCommand('wmic path Win32_Battery get EstimatedChargeRemaining,BatteryStatus,EstimatedRunTime /format:list', 7000),
    ]);

    const cpu = parseWmicList(cpuOut.stdout)[0] || {};
    const osInfo = parseWmicList(osOut.stdout)[0] || {};
    const batt = parseWmicList(batteryOut.stdout)[0] || {};

    return {
      cpuUsagePct: toNumber(cpu.LoadPercentage),
      diskBusyPct: null,
      diskLatencyMs: null,
      diskQueueDepth: null,
      cpuCurrentMHz: toNumber(cpu.CurrentClockSpeed),
      cpuMaxMHz: toNumber(cpu.MaxClockSpeed),
      memoryFreeKB: toNumber(osInfo.FreePhysicalMemory),
      memoryTotalKB: toNumber(osInfo.TotalVisibleMemorySize),
      batteryChargePct: toNumber(batt.EstimatedChargeRemaining),
      batteryStatus: toNumber(batt.BatteryStatus),
      batteryRuntimeMin: toNumber(batt.EstimatedRunTime),
      temperatureValue: null,
      temperatureUnit: null,
      temperatureSource: null,
      temperatureReason: 'wmic_temperature_unavailable',
      temperatureAttempts: ['wmic_temperature_unavailable'],
      fanSpeedValue: null,
      fanSpeedUnit: null,
      fanSpeedSource: null,
      fanSpeedReason: 'wmic_fan_unavailable',
      fanAttempts: ['wmic_fan_unavailable'],
      fanValue: null,
      fanUnit: null,
      gpuUsagePseudoPct: null,
      source: 'wmic-fallback',
      fanSource: null,
      processes: [],
    };
  }

  async function readDiskMetricsFallback() {
    const [wmicOut, psOut] = await Promise.all([
      execCommand('wmic path Win32_PerfFormattedData_PerfDisk_PhysicalDisk where "Name=\'_Total\'" get PercentDiskTime,DiskBytesPersec,AvgDisksecPerTransfer,CurrentDiskQueueLength /format:list', 7000),
      execCommand(buildPowerShellCommand("[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; try { $x = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -ErrorAction Stop | Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1 PercentDiskTime,DiskBytesPersec,AvgDisksecPerTransfer,CurrentDiskQueueLength; $x | ConvertTo-Json -Compress } catch { }"), 7000),
    ]);

    const wmicRow = parseWmicList(wmicOut?.stdout || '')[0] || {};
    const wmicBusy = clampNumber(wmicRow.PercentDiskTime, 0, 100);
    const wmicBytes = toNumber(wmicRow.DiskBytesPersec);
    const wmicLatencyMs = (() => {
      const sec = toNumber(wmicRow.AvgDisksecPerTransfer);
      return sec !== null && sec >= 0 ? +((sec) * 1000).toFixed(2) : null;
    })();
    const wmicQueueDepth = clampNumber(wmicRow.CurrentDiskQueueLength, 0, 999);

    let psBusy = null;
    let psBytes = null;
    let psLatencyMs = null;
    let psQueueDepth = null;
    const psText = String(psOut?.stdout || '').trim();
    if (psText) {
      try {
        const parsed = JSON.parse(psText);
        psBusy = clampNumber(parsed?.PercentDiskTime, 0, 100);
        psBytes = toNumber(parsed?.DiskBytesPersec);
        const psLatencySec = toNumber(parsed?.AvgDisksecPerTransfer);
        psLatencyMs = psLatencySec !== null && psLatencySec >= 0 ? +((psLatencySec) * 1000).toFixed(2) : null;
        psQueueDepth = clampNumber(parsed?.CurrentDiskQueueLength, 0, 999);
      } catch {}
    }

    const directBusy = [wmicBusy, psBusy].filter((v) => v !== null).sort((a, b) => b - a)[0] ?? null;
    const latencyMs = [wmicLatencyMs, psLatencyMs].filter((v) => v !== null).sort((a, b) => b - a)[0] ?? null;
    const queueDepth = [wmicQueueDepth, psQueueDepth].filter((v) => v !== null).sort((a, b) => b - a)[0] ?? null;

    const bytesPerSec = [wmicBytes, psBytes].filter((v) => v !== null).sort((a, b) => b - a)[0] ?? null;
    let busyFromBytes = null;
    if (bytesPerSec !== null && bytesPerSec > 0) {
      const mbps = bytesPerSec / 1024 / 1024;
      if (mbps >= 1) {
        busyFromBytes = clampNumber((mbps / 4) * 100, 0, 100);
      }
    }

    return {
      diskBusyPct: directBusy !== null && directBusy > 0.1 ? directBusy : busyFromBytes,
      diskLatencyMs: latencyMs,
      diskQueueDepth: queueDepth,
    };
  }

  async function collectProcessListsFallback() {
    const [tasklistOut, perfOut] = await Promise.all([
      execCommand('tasklist /fo csv /nh', 10000),
      execCommand('wmic path Win32_PerfFormattedData_PerfProc_Process get IDProcess,Name,PercentProcessorTime,WorkingSetPrivate,IOReadBytesPersec,IOWriteBytesPersec /format:list', 12000),
    ]);

    const taskMemByPid = new Map();
    const taskLines = String(tasklistOut?.stdout || '')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    for (const line of taskLines) {
      const cols = parseSimpleCsvLine(line);
      if (cols.length < 5) {
        continue;
      }
      const pid = toNumber(cols[1]);
      if (pid === null) {
        continue;
      }
      const memDigits = String(cols[4] || '').replace(/[^\d]/g, '');
      const memKB = toNumber(memDigits);
      if (memKB !== null) {
        taskMemByPid.set(pid, +(memKB / 1024).toFixed(1));
      }
    }

    const perfRows = parseWmicList(perfOut?.stdout || '')
      .map((row) => {
        const pid = toNumber(row.IDProcess);
        const name = String(row.Name || '').trim();
        if (pid === null || !name || name === '_Total' || name === 'Idle') {
          return null;
        }
        const privateBytes = toNumber(row.WorkingSetPrivate);
        const privateMB = privateBytes !== null ? +(privateBytes / 1024 / 1024).toFixed(1) : null;
        const ioRead = toNumber(row.IOReadBytesPersec) || 0;
        const ioWrite = toNumber(row.IOWriteBytesPersec) || 0;
        const cpuRaw = toNumber(row.PercentProcessorTime);
        const cpuPct = cpuRaw !== null
          ? +Math.min(100, Math.max(0, cpuRaw / Math.max(1, Number(logicalCpuCount) || 1))).toFixed(1)
          : null;
        return {
          ProcessName: name,
          WorkingSetMB: taskMemByPid.get(pid) ?? privateMB,
          PrivateMemoryMB: privateMB,
          CpuPct: cpuPct,
          IoMBps: +((ioRead + ioWrite) / 1024 / 1024).toFixed(2),
        };
      })
      .filter(Boolean);

    return {
      topProcesses: [...perfRows]
        .filter((item) => item.WorkingSetMB !== null)
        .sort((a, b) => (b.WorkingSetMB || 0) - (a.WorkingSetMB || 0))
        .slice(0, 6)
        .map((item) => ({ ProcessName: item.ProcessName, WorkingSetMB: item.WorkingSetMB })),
      topCommitProcesses: [...perfRows]
        .filter((item) => item.PrivateMemoryMB !== null)
        .sort((a, b) => (b.PrivateMemoryMB || 0) - (a.PrivateMemoryMB || 0))
        .slice(0, 6)
        .map((item) => ({ ProcessName: item.ProcessName, PrivateMemoryMB: item.PrivateMemoryMB })),
      topCpuNow: [...perfRows]
        .filter((item) => item.CpuPct !== null && item.CpuPct > 0.1)
        .sort((a, b) => (b.CpuPct || 0) - (a.CpuPct || 0))
        .slice(0, 8)
        .map((item) => ({ ProcessName: item.ProcessName, CpuPct: item.CpuPct })),
      topIoNow: [...perfRows]
        .filter((item) => item.IoMBps !== null && item.IoMBps > 0.01)
        .sort((a, b) => (b.IoMBps || 0) - (a.IoMBps || 0))
        .slice(0, 8)
        .map((item) => ({ ProcessName: item.ProcessName, IoMBps: item.IoMBps })),
    };
  }

  function collectRuntimeNodeCore() {
    try {
      const cpus = osRef && typeof osRef.cpus === 'function' ? osRef.cpus() : [];
      const totalMemBytes = osRef && typeof osRef.totalmem === 'function' ? osRef.totalmem() : null;
      const freeMemBytes = osRef && typeof osRef.freemem === 'function' ? osRef.freemem() : null;

      let cpuUsagePct = null;
      let cpuCurrentMHz = null;
      let cpuMaxMHz = null;

      if (Array.isArray(cpus) && cpus.length) {
        const currentTimes = cpus.map((cpu) => cpu && cpu.times ? cpu.times : null).filter(Boolean);
        const totalSpeed = cpus.reduce((sum, cpu) => sum + (toNumber(cpu?.speed) || 0), 0);
        if (totalSpeed > 0) {
          cpuCurrentMHz = +(totalSpeed / cpus.length).toFixed(0);
          cpuMaxMHz = cpuCurrentMHz;
        }

        if (prevCpuTimes && prevCpuTimes.length === currentTimes.length) {
          let totalDelta = 0;
          let idleDelta = 0;
          for (let i = 0; i < currentTimes.length; i += 1) {
            const prev = prevCpuTimes[i];
            const curr = currentTimes[i];
            const prevTotal = Object.values(prev).reduce((sum, value) => sum + (toNumber(value) || 0), 0);
            const currTotal = Object.values(curr).reduce((sum, value) => sum + (toNumber(value) || 0), 0);
            totalDelta += Math.max(0, currTotal - prevTotal);
            idleDelta += Math.max(0, (toNumber(curr.idle) || 0) - (toNumber(prev.idle) || 0));
          }
          if (totalDelta > 0) {
            cpuUsagePct = +(((totalDelta - idleDelta) / totalDelta) * 100).toFixed(2);
          }
        }
        prevCpuTimes = currentTimes.map((item) => ({ ...item }));
      }

      const memoryTotalKB = totalMemBytes ? +(totalMemBytes / 1024).toFixed(0) : null;
      const memoryFreeKB = freeMemBytes ? +(freeMemBytes / 1024).toFixed(0) : null;

      return {
        cpuUsagePct,
        diskBusyPct: null,
        diskLatencyMs: null,
        diskQueueDepth: null,
        cpuCurrentMHz,
        cpuMaxMHz,
        memoryFreeKB,
        memoryTotalKB,
        batteryChargePct: null,
        batteryStatus: null,
        batteryRuntimeMin: null,
        temperatureValue: null,
        temperatureUnit: null,
        temperatureSource: null,
        temperatureReason: 'node_runtime_no_temperature_source',
        temperatureAttempts: ['node_runtime_no_temperature_source'],
        fanSpeedValue: null,
        fanSpeedUnit: null,
        fanSpeedSource: null,
        fanSpeedReason: 'node_runtime_no_fan_source',
        fanAttempts: ['node_runtime_no_fan_source'],
        fanValue: null,
        fanUnit: null,
        gpuUsagePseudoPct: null,
        source: 'node-os-fallback',
        fanSource: null,
        processes: [],
      };
    } catch {
      return null;
    }
  }

  function buildProcessLists(processes) {
    const procList = Array.isArray(processes) ? processes : [];
    const topProcesses = procList
      .filter((item) => item && item.ProcessName)
      .sort((a, b) => (toNumber(b.WorkingSetMB) || 0) - (toNumber(a.WorkingSetMB) || 0))
      .slice(0, 6)
      .map((item) => ({
        ProcessName: item.ProcessName,
        WorkingSetMB: toNumber(item.WorkingSetMB),
      }));
    const topCommitProcesses = procList
      .filter((item) => item && item.ProcessName)
      .sort((a, b) => (toNumber(b.PrivateMemoryMB) || 0) - (toNumber(a.PrivateMemoryMB) || 0))
      .slice(0, 6)
      .map((item) => ({
        ProcessName: item.ProcessName,
        PrivateMemoryMB: toNumber(item.PrivateMemoryMB),
      }));

    const now = Date.now();
    const elapsedSec = prevProcessSampleAt ? Math.max(1, (now - prevProcessSampleAt) / 1000) : null;
    const cpuDenominator = Math.max(1, Number(logicalCpuCount) || 1) * (elapsedSec || 1);
    const nextSnapshot = new Map();
    const topCpuNow = [];
    const topIoNow = [];

    for (const item of procList) {
      const processName = String(item?.ProcessName || '').trim();
      const processId = toNumber(item?.Id);
      const cpuSec = toNumber(item?.CpuSec);
      const ioBytes = toNumber(item?.IoBytes);
      if (!processName || processId === null || cpuSec === null) {
        continue;
      }

      const key = `${processId}:${processName.toLowerCase()}`;
      nextSnapshot.set(key, {
        cpuSec,
        ioBytes: ioBytes === null ? 0 : ioBytes,
      });

      if (!prevProcessSampleAt) {
        continue;
      }

      const prev = prevProcessSnapshot.get(key);
      if (!prev) {
        continue;
      }

      const deltaCpuSec = cpuSec - prev.cpuSec;
      if (!Number.isFinite(deltaCpuSec) || deltaCpuSec <= 0.03) {
        // ignore tiny cpu drift
      } else {
        topCpuNow.push({
          ProcessName: processName,
          CpuPct: +Math.min(100, Math.max(0, (deltaCpuSec / cpuDenominator) * 100)).toFixed(1),
        });
      }

      const currentIoBytes = ioBytes === null ? 0 : ioBytes;
      const deltaIoBytes = currentIoBytes - (prev.ioBytes || 0);
      if (Number.isFinite(deltaIoBytes) && deltaIoBytes > 16 * 1024) {
        topIoNow.push({
          ProcessName: processName,
          IoMBps: +(deltaIoBytes / 1024 / 1024 / (elapsedSec || 1)).toFixed(2),
        });
      }
    }

    prevProcessSnapshot = nextSnapshot;
    prevProcessSampleAt = now;

    topCpuNow.sort((a, b) => (b.CpuPct || 0) - (a.CpuPct || 0));
    topIoNow.sort((a, b) => (b.IoMBps || 0) - (a.IoMBps || 0));

    return {
      topProcesses,
      topCommitProcesses,
      topCpuNow: topCpuNow.slice(0, 8),
      topIoNow: topIoNow.slice(0, 8),
    };
  }

  function mergeDefinedRuntimeFields(target, source) {
    if (!source || source.__error || typeof source !== 'object') {
      return;
    }
    for (const [key, value] of Object.entries(source)) {
      if (key === 'source') {
        continue;
      }
      if (value === null || value === undefined || value === '') {
        continue;
      }
      if (Array.isArray(value) && value.length === 0) {
        continue;
      }
      target[key] = value;
    }
  }

  async function collectRuntimePowerShellCoreSplit() {
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$perfCpu = Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1 PercentProcessorTime
$cpuUsage = if ($perfCpu) { $perfCpu.PercentProcessorTime } else { $null }
if ($cpuUsage -eq $null) {
  try { $cpuUsage = (Get-Counter '\\Processor(_Total)\\% Processor Time' -ErrorAction Stop).CounterSamples[0].CookedValue } catch {}
}

$diskActive = $null
try {
  $diskIdle = (Get-Counter '\\PhysicalDisk(_Total)\\% Idle Time' -ErrorAction Stop).CounterSamples[0].CookedValue
  if ($diskIdle -ne $null) { $diskActive = [Math]::Min(100, [Math]::Max(0, 100 - [double]$diskIdle)) }
} catch {}
if ($diskActive -eq $null) {
  try {
    $diskBusy = (Get-Counter '\\PhysicalDisk(_Total)\\% Disk Time' -ErrorAction Stop).CounterSamples[0].CookedValue
    if ($diskBusy -ne $null) { $diskActive = [Math]::Min(100, [Math]::Max(0, [double]$diskBusy)) }
  } catch {}
}

$diskLatencyMs = $null
try {
  $diskLatency = (Get-Counter '\\PhysicalDisk(_Total)\\Avg. Disk sec/Transfer' -ErrorAction Stop).CounterSamples[0].CookedValue
  if ($diskLatency -ne $null) { $diskLatencyMs = [Math]::Max(0, [Math]::Round(([double]$diskLatency) * 1000, 2)) }
} catch {}

$diskQueueDepth = $null
try {
  $diskQueue = (Get-Counter '\\PhysicalDisk(_Total)\\Current Disk Queue Length' -ErrorAction Stop).CounterSamples[0].CookedValue
  if ($diskQueue -ne $null) { $diskQueueDepth = [Math]::Max(0, [Math]::Round([double]$diskQueue, 2)) }
} catch {}

$cpuInfo = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1 CurrentClockSpeed,MaxClockSpeed
$osInfo = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue | Select-Object -First 1 FreePhysicalMemory,TotalVisibleMemorySize,FreeVirtualMemory,TotalVirtualMemorySize
$batt = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus,EstimatedRunTime

$memCommitPct = $null
try { $memCommitPct = (Get-Counter '\\Memory\\% Committed Bytes In Use' -ErrorAction Stop).CounterSamples[0].CookedValue } catch {}
if ($memCommitPct -eq $null -and $osInfo -and $osInfo.TotalVirtualMemorySize -and $osInfo.FreeVirtualMemory -ne $null) {
  try {
    $tv = [double]$osInfo.TotalVirtualMemorySize
    $fv = [double]$osInfo.FreeVirtualMemory
    if ($tv -gt 0) { $memCommitPct = [Math]::Min(100, [Math]::Max(0, (($tv - $fv) / $tv) * 100)) }
  } catch {}
}

$activePowerPlan = $null
try {
  $activePowerPlanText = powercfg /getactivescheme 2>$null | Select-Object -First 1
  if ($activePowerPlanText) {
    $planText = $activePowerPlanText.ToString().Trim()
    $left = $planText.LastIndexOf('(')
    $right = $planText.LastIndexOf(')')
    if ($left -ge 0 -and $right -gt $left) { $activePowerPlan = $planText.Substring($left + 1, $right - $left - 1).Trim() }
    if (-not $activePowerPlan -and $planText -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') {
      $guid = $Matches[1].ToLowerInvariant()
      $known = @{
        '381b4222-f694-41f0-9685-ff5bb260df2e' = '平衡'
        '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c' = '高性能'
        'a1841308-3541-4fab-bc81-f71556f20b4a' = '节能'
        'e9a42b02-d5df-448d-aa00-03f14749eb61' = '卓越性能'
      }
      if ($known.ContainsKey($guid)) { $activePowerPlan = $known[$guid] } else { $activePowerPlan = "电源方案 " + $guid.Substring(0, 8) }
    }
  }
} catch {}

$gpuUse = $null
try {
  $gpuCounters = Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ErrorAction Stop
  if ($gpuCounters -and $gpuCounters.CounterSamples) {
    $gpuUse = ($gpuCounters.CounterSamples | Measure-Object -Property CookedValue -Sum).Sum
  }
} catch {}

$processes = @()
try {
  $processes = Get-Process | Select-Object Id,ProcessName,@{n='CpuSec';e={ if ($_.CPU -ne $null) { [Math]::Round([double]$_.CPU, 2) } else { 0 } }},@{n='WorkingSetMB';e={[Math]::Round($_.WS/1MB,1)}},@{n='PrivateMemoryMB';e={ if ($_.PrivateMemorySize64 -ne $null) { [Math]::Round([double]$_.PrivateMemorySize64/1MB,1) } else { $null } }},@{n='IoBytes';e={[double](($_.IOReadBytes + $_.IOWriteBytes) -as [double])}}
} catch {}

$result = [PSCustomObject]@{
  cpuUsagePct = if ($cpuUsage -ne $null) { [Math]::Round([double]$cpuUsage, 2) } else { $null }
  diskBusyPct = if ($diskActive -ne $null) { [Math]::Round([double]$diskActive, 2) } else { $null }
  diskLatencyMs = $diskLatencyMs
  diskQueueDepth = $diskQueueDepth
  cpuCurrentMHz = if ($cpuInfo) { $cpuInfo.CurrentClockSpeed } else { $null }
  cpuMaxMHz = if ($cpuInfo) { $cpuInfo.MaxClockSpeed } else { $null }
  memoryFreeKB = if ($osInfo) { $osInfo.FreePhysicalMemory } else { $null }
  memoryTotalKB = if ($osInfo) { $osInfo.TotalVisibleMemorySize } else { $null }
  memoryCommitPct = if ($memCommitPct -ne $null) { [Math]::Round([double]$memCommitPct, 2) } else { $null }
  activePowerPlan = $activePowerPlan
  batteryChargePct = if ($batt) { $batt.EstimatedChargeRemaining } else { $null }
  batteryStatus = if ($batt) { $batt.BatteryStatus } else { $null }
  batteryRuntimeMin = if ($batt) { $batt.EstimatedRunTime } else { $null }
  gpuUsagePseudoPct = if ($gpuUse -ne $null) { [Math]::Round([double]$gpuUse, 2) } else { $null }
  processes = $processes
  source = 'powershell-split-core'
}
$result | ConvertTo-Json -Depth 4 -Compress
`;
    return runPowerShellScriptFileJson(script, 7000, 'runtime-core');
  }

  async function collectRuntimePowerShellThermalSplit() {
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
function Get-HardwareMonitorTemperature {
  param([string]$NamespaceName, [string]$SourcePrefix)
  try {
    $sensors = Get-CimInstance -Namespace $NamespaceName -ClassName Sensor -ErrorAction SilentlyContinue |
      Where-Object { $_.SensorType -eq 'Temperature' -and $_.Value -ne $null }
    if (-not $sensors) { return $null }
    $cpuPatterns = @('cpu package', 'package', 'tdie', 'tctl', 'core max', 'cpu')
    $gpuPatterns = @('gpu core', 'gpu', 'graphics')
    foreach ($pattern in $cpuPatterns) {
      $match = $sensors | Where-Object {
        ($_.Name -and $_.Name.ToString().ToLower().Contains($pattern)) -or
        ($_.Identifier -and $_.Identifier.ToString().ToLower().Contains($pattern))
      } | Select-Object -First 1
      if ($match) { return [PSCustomObject]@{ Value = [Math]::Round([double]$match.Value, 1); Unit = 'C'; Source = "\${SourcePrefix}-cpu-temp" } }
    }
    foreach ($pattern in $gpuPatterns) {
      $match = $sensors | Where-Object {
        ($_.Name -and $_.Name.ToString().ToLower().Contains($pattern)) -or
        ($_.Identifier -and $_.Identifier.ToString().ToLower().Contains($pattern))
      } | Select-Object -First 1
      if ($match) { return [PSCustomObject]@{ Value = [Math]::Round([double]$match.Value, 1); Unit = 'C'; Source = "\${SourcePrefix}-gpu-temp" } }
    }
    $fallback = $sensors | Select-Object -First 1
    if ($fallback) { return [PSCustomObject]@{ Value = [Math]::Round([double]$fallback.Value, 1); Unit = 'C'; Source = "\${SourcePrefix}-temp" } }
  } catch {}
  return $null
}

function Get-AcpiThermalTemperature {
  try {
    $zones = Get-CimInstance -Namespace root\\wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue |
      Where-Object { $_.CurrentTemperature -and $_.CurrentTemperature -gt 0 }
    if (-not $zones) { return $null }
    $raw = ($zones | Measure-Object -Property CurrentTemperature -Maximum).Maximum
    if ($raw -eq $null) { return $null }
    $tempC = ([double]$raw / 10) - 273.15
    if ($tempC -lt 1 -or $tempC -gt 130) { return $null }
    return [PSCustomObject]@{ Value = [Math]::Round($tempC, 1); Unit = 'C'; Source = 'acpi-thermal-zone' }
  } catch {}
  return $null
}

$temperatureValue = $null
$temperatureUnit = $null
$temperatureSource = $null
$temperatureReason = 'driver_or_sensor_not_exposed'
$temperatureAttempts = @()
$fanSpeedValue = $null
$fanSpeedUnit = $null
$fanSpeedSource = $null
$fanSpeedReason = 'driver_or_ec_not_exposed'
$fanAttempts = @()

$helperTemp = Get-HardwareMonitorTemperature -NamespaceName 'root\\LibreHardwareMonitor' -SourcePrefix 'lhm'
if (-not $helperTemp) { $helperTemp = Get-HardwareMonitorTemperature -NamespaceName 'root\\OpenHardwareMonitor' -SourcePrefix 'ohm' }
if ($helperTemp) {
  $temperatureValue = $helperTemp.Value
  $temperatureUnit = $helperTemp.Unit
  $temperatureSource = $helperTemp.Source
  $temperatureReason = $null
  $temperatureAttempts += $helperTemp.Source
} else {
  $temperatureAttempts += 'hardware-monitor-bridge-miss'
}

if (-not $temperatureValue) {
  $acpiTemp = Get-AcpiThermalTemperature
  if ($acpiTemp) {
    $temperatureValue = $acpiTemp.Value
    $temperatureUnit = $acpiTemp.Unit
    $temperatureSource = $acpiTemp.Source
    $temperatureReason = $null
    $temperatureAttempts += $acpiTemp.Source
  } else {
    $temperatureAttempts += 'acpi-thermal-zone-miss'
  }
}

if (-not $temperatureValue -or -not $fanSpeedValue) {
  $nvAttemptStatus = 'nvidia-smi-missing'
  $nvCapturedTemp = $false
  $nvCapturedFan = $false
  try {
    $nvCandidates = @()
    $nvsmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if ($nvsmi -and $nvsmi.Source) { $nvCandidates += $nvsmi.Source }
    $nvCandidates += @(
      "$env:ProgramFiles\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe",
      "$env:ProgramW6432\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe",
      "$env:SystemRoot\\System32\\nvidia-smi.exe"
    )
    $nvExe = $nvCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if ($nvExe) {
      $nvAttemptStatus = 'nvidia-smi-miss'
      $gpuMetrics = & $nvExe --query-gpu=temperature.gpu,fan.speed --format=csv,noheader,nounits 2>$null | Select-Object -First 1
      if ($gpuMetrics) {
        $parts = $gpuMetrics.ToString().Split(',') | ForEach-Object { $_.Trim() }
        $gpuTemp = $null
        $fanPct = $null
        if ($parts.Count -ge 1 -and $parts[0] -match '^-?\\d+(\\.\\d+)?$') { $gpuTemp = [double]$parts[0] }
        if ($parts.Count -ge 2 -and $parts[1] -match '^-?\\d+(\\.\\d+)?$') { $fanPct = [double]$parts[1] }
        if ((-not $temperatureValue) -and $gpuTemp -ne $null -and $gpuTemp -gt 0) {
          $temperatureValue = [Math]::Round($gpuTemp, 1)
          $temperatureUnit = 'C'
          $temperatureSource = 'nvidia-smi-temp'
          $temperatureReason = $null
          $nvCapturedTemp = $true
          $temperatureAttempts += 'nvidia-smi-temp'
        }
        if ((-not $fanSpeedValue) -and $fanPct -ne $null -and $fanPct -ge 0) {
          $fanSpeedValue = [Math]::Round($fanPct, 1)
          $fanSpeedUnit = '%'
          $fanSpeedSource = 'nvidia-smi-fan'
          $fanSpeedReason = $null
          $nvCapturedFan = $true
          $fanAttempts += 'nvidia-smi-fan'
        }
      }
    }
  } catch {}
  if ((-not $temperatureValue) -and (-not $nvCapturedTemp)) { $temperatureAttempts += $nvAttemptStatus }
  if ((-not $fanSpeedValue) -and (-not $nvCapturedFan)) { $fanAttempts += $nvAttemptStatus }
}

if (-not $fanSpeedValue) {
  try {
    $fan = Get-CimInstance Win32_Fan -ErrorAction SilentlyContinue | Select-Object -First 1 DesiredSpeed
    if ($fan -and $fan.DesiredSpeed) {
      $fanSpeedValue = [Math]::Round([double]$fan.DesiredSpeed, 1)
      $fanSpeedUnit = 'RPM'
      $fanSpeedSource = 'win32-fan'
      $fanSpeedReason = $null
      $fanAttempts += 'win32-fan'
    } else {
      $fanAttempts += 'win32-fan-miss'
    }
  } catch {
    $fanAttempts += 'win32-fan-miss'
  }
}

$result = [PSCustomObject]@{
  temperatureValue = $temperatureValue
  temperatureUnit = $temperatureUnit
  temperatureSource = $temperatureSource
  temperatureReason = $temperatureReason
  temperatureAttempts = $temperatureAttempts
  fanSpeedValue = $fanSpeedValue
  fanSpeedUnit = $fanSpeedUnit
  fanSpeedSource = $fanSpeedSource
  fanSpeedReason = $fanSpeedReason
  fanAttempts = $fanAttempts
  fanValue = $temperatureValue
  fanUnit = $temperatureUnit
  fanSource = $temperatureSource
  source = 'powershell-split-thermal'
}
$result | ConvertTo-Json -Depth 4 -Compress
`;
    return runPowerShellScriptFileJson(script, 7000, 'runtime-thermal');
  }

  async function collectRuntimePowerShellSplit(collectionPath) {
    const raw = {
      source: 'powershell-split',
      processes: [],
    };

    const [core, thermal] = await Promise.all([
      collectRuntimePowerShellCoreSplit(),
      collectRuntimePowerShellThermalSplit(),
    ]);

    let ok = false;
    if (core && !core.__error) {
      mergeDefinedRuntimeFields(raw, core);
      collectionPath.push('powershell-split-core');
      ok = true;
    } else {
      collectionPath.push('powershell-split-core-error');
    }

    if (thermal && !thermal.__error) {
      mergeDefinedRuntimeFields(raw, thermal);
      collectionPath.push('powershell-split-thermal');
      ok = true;
    } else {
      collectionPath.push('powershell-split-thermal-error');
      raw.temperatureReason = 'thermal_split_failed';
      raw.temperatureAttempts = ['thermal_split_failed'];
      raw.fanSpeedReason = 'fan_split_failed';
      raw.fanAttempts = ['fan_split_failed'];
    }

    return ok ? raw : { __error: 'powershell_split_failed' };
  }

  return async function collectRuntimeMetrics() {
    const sensorBridge = await ensureSensorBridgeReady();
    const nodeCore = collectRuntimeNodeCore();
    const collectionPath = [];
    let raw = await collectRuntimePowerShellSplit(collectionPath) || {};
    if (raw && !raw.__error) {
      if (!collectionPath.length) {
        collectionPath.push('powershell-split');
      }
    } else {
      collectionPath.push(raw?.__error ? 'powershell-split-error' : 'powershell-split-empty');
      const powerShellLite = await collectRuntimePowerShellFallback();
      if (powerShellLite) {
        raw = powerShellLite;
        collectionPath.push(String(powerShellLite.source || 'powershell-lite-fallback'));
      } else {
        collectionPath.push('powershell-lite-miss');
        const wmicLite = await collectRuntimeWmicFallback();
        if (wmicLite) {
          raw = wmicLite;
          collectionPath.push(String(wmicLite.source || 'wmic-fallback'));
        } else {
          collectionPath.push('wmic-fallback-miss');
          raw = nodeCore || {};
          if (raw?.source) {
            collectionPath.push(String(raw.source));
          }
        }
      }
    }

    let activePowerPlan = String(raw.activePowerPlan || '').trim() || null;
    if (!activePowerPlan) {
      activePowerPlan = await readActivePowerPlanFallback();
    }

    let memoryCommitPct = clampNumber(raw.memoryCommitPct, 0, 100);
    if (memoryCommitPct === null) {
      memoryCommitPct = await readMemoryCommitPctFallback();
    }

    const nodeCpuUsage = toNumber(nodeCore?.cpuUsagePct);
    const rawCpuUsage = toNumber(raw.cpuUsagePct);
    let cpuUsagePct = nodeCpuUsage !== null ? nodeCpuUsage : rawCpuUsage;
    if (cpuUsagePct === null) {
      cpuUsagePct = await readCpuUsageFallback();
      if (cpuUsagePct !== null) {
        collectionPath.push('wmic-cpu-usage');
      }
    }

    const rawCurrentMHz = toNumber(raw.cpuCurrentMHz);
    const rawMaxMHz = toNumber(raw.cpuMaxMHz);
    const nodeCurrentMHz = toNumber(nodeCore?.cpuCurrentMHz);
    const nodeMaxMHz = toNumber(nodeCore?.cpuMaxMHz);
    const cpuCurrentMHz = rawCurrentMHz && rawCurrentMHz > 0 ? rawCurrentMHz : nodeCurrentMHz;
    const cpuMaxMHz = rawMaxMHz && rawMaxMHz > 0 ? rawMaxMHz : (nodeMaxMHz && nodeMaxMHz > 0 ? nodeMaxMHz : cpuCurrentMHz);

    const rawMemTotal = toNumber(raw.memoryTotalKB);
    const rawMemFree = toNumber(raw.memoryFreeKB);
    const nodeMemTotal = toNumber(nodeCore?.memoryTotalKB);
    const nodeMemFree = toNumber(nodeCore?.memoryFreeKB);
    const memTotal = rawMemTotal && rawMemTotal > 0 ? rawMemTotal : nodeMemTotal;
    const memFree = rawMemFree !== null && rawMemFree >= 0 ? rawMemFree : nodeMemFree;
    const memUsedPct = memTotal !== null && memFree !== null && memTotal > 0
      ? +(((memTotal - memFree) / memTotal) * 100).toFixed(2)
      : null;
    const memAvailGB = memFree !== null ? +(memFree / 1024 / 1024).toFixed(2) : null;
    let processLists = buildProcessLists(raw.processes);
    const processListsEmpty = !processLists.topProcesses.length
      && !processLists.topCommitProcesses.length
      && !processLists.topCpuNow.length
      && !processLists.topIoNow.length;
    if (processListsEmpty) {
      const fallbackLists = await collectProcessListsFallback();
      if (fallbackLists.topProcesses.length || fallbackLists.topCommitProcesses.length || fallbackLists.topCpuNow.length || fallbackLists.topIoNow.length) {
        processLists = fallbackLists;
      }
    }

    const legacyThermalValue = toNumber(raw.fanValue);
    const legacyThermalSource = String(raw.fanSource || '');
    const temperatureCandidate = toNumber(raw.temperatureValue);
    const normalizedTemperatureValue = temperatureCandidate !== null && temperatureCandidate > 0
      ? temperatureCandidate
      : (
        legacyThermalValue !== null
        && legacyThermalValue > 0
        && (String(raw.fanUnit || '').toUpperCase() === 'C' || legacyThermalSource.includes('temp'))
          ? legacyThermalValue
          : null
      );
    const fanSpeedCandidate = toNumber(raw.fanSpeedValue);
    const normalizedFanSpeedValue = fanSpeedCandidate !== null && fanSpeedCandidate > 0
      ? fanSpeedCandidate
      : (
        legacyThermalValue !== null
        && legacyThermalValue > 0
        && ['nvidia-smi-fan', 'win32-fan'].includes(legacyThermalSource)
          ? legacyThermalValue
          : null
      );

    let diskLatencyMs = clampNumber(raw.diskLatencyMs, 0, 5000);
    let diskQueueDepth = clampNumber(raw.diskQueueDepth, 0, 999);
    let diskBusyPct = clampNumber(raw.diskBusyPct, 0, 100);
    let totalIoMBps = 0;
    let fallbackDiskMetrics = null;
    if (diskBusyPct === null || diskBusyPct <= 0.1 || diskLatencyMs === null || diskQueueDepth === null) {
      fallbackDiskMetrics = await readDiskMetricsFallback();
    }
    if ((diskBusyPct === null || diskBusyPct <= 0.1) && fallbackDiskMetrics?.diskBusyPct !== null && fallbackDiskMetrics.diskBusyPct > diskBusyPct) {
      diskBusyPct = fallbackDiskMetrics.diskBusyPct;
    }
    if (diskLatencyMs === null && fallbackDiskMetrics?.diskLatencyMs !== null) {
      diskLatencyMs = fallbackDiskMetrics.diskLatencyMs;
    }
    if (diskQueueDepth === null && fallbackDiskMetrics?.diskQueueDepth !== null) {
      diskQueueDepth = fallbackDiskMetrics.diskQueueDepth;
    }
    if ((diskBusyPct === null || diskBusyPct <= 0.1) && processLists.topIoNow.length) {
      totalIoMBps = processLists.topIoNow.reduce((sum, item) => sum + (toNumber(item.IoMBps) || 0), 0);
      if (totalIoMBps > 0.05) {
        diskBusyPct = clampNumber((totalIoMBps / 4) * 100, 0, 100);
      }
    } else if (processLists.topIoNow.length) {
      totalIoMBps = processLists.topIoNow.reduce((sum, item) => sum + (toNumber(item.IoMBps) || 0), 0);
    }
    if (
      diskBusyPct !== null
      && diskBusyPct >= 99
      && (diskLatencyMs === null || diskLatencyMs <= 1)
      && (diskQueueDepth === null || diskQueueDepth <= 0.1)
      && totalIoMBps > 0
      && totalIoMBps < 1
    ) {
      diskBusyPct = clampNumber((totalIoMBps / 4) * 100, 0, 35);
      collectionPath.push('disk-busy-noise-clamped');
    }
    if (diskBusyPct !== null && diskBusyPct <= 0.1) {
      diskBusyPct = 0;
    }

    const batteryChargePct = toNumber(raw.batteryChargePct);
    const batteryStatus = toNumber(raw.batteryStatus);
    const batteryRuntimeMin = toNumber(raw.batteryRuntimeMin);
    const batteryContext = deriveBatteryContext(batteryStatus, batteryChargePct);

    return {
      t: new Date().toISOString(),
      cpuUsagePct,
      diskBusyPct,
      diskLatencyMs,
      diskQueueDepth,
      cpuCurrentMHz,
      cpuMaxMHz,
      cpuFreqRatio: cpuCurrentMHz !== null && cpuMaxMHz !== null && cpuMaxMHz > 0 ? +(cpuCurrentMHz / cpuMaxMHz).toFixed(3) : null,
      memoryUsedPct: memUsedPct,
      memoryAvailGB: memAvailGB,
      memoryCommitPct,
      activePowerPlan,
      powerSource: batteryContext.powerSource,
      batteryState: batteryContext.batteryState,
      batteryChargePct,
      batteryStatus: batteryStatus ?? null,
      batteryRuntimeMin,
      temperatureValue: normalizedTemperatureValue,
      temperatureUnit: normalizedTemperatureValue !== null ? (raw.temperatureUnit || raw.fanUnit || null) : null,
      temperatureSource: normalizedTemperatureValue !== null ? (raw.temperatureSource || raw.fanSource || null) : null,
      temperatureReason: normalizedTemperatureValue !== null ? null : (raw.temperatureReason || 'driver_or_sensor_not_exposed'),
      temperatureAttempts: normalizeAttempts(raw.temperatureAttempts),
      fanSpeedValue: normalizedFanSpeedValue,
      fanSpeedUnit: normalizedFanSpeedValue !== null ? (raw.fanSpeedUnit || raw.fanUnit || null) : null,
      fanSpeedSource: normalizedFanSpeedValue !== null ? (raw.fanSpeedSource || (['nvidia-smi-fan', 'win32-fan'].includes(legacyThermalSource) ? legacyThermalSource : null) || null) : null,
      fanSpeedReason: normalizedFanSpeedValue !== null ? null : (raw.fanSpeedReason || 'driver_or_ec_not_exposed'),
      fanAttempts: normalizeAttempts(raw.fanAttempts),
      fanValue: normalizedTemperatureValue,
      fanUnit: normalizedTemperatureValue !== null ? (raw.temperatureUnit || raw.fanUnit || null) : null,
      fanSource: normalizedTemperatureValue !== null ? (raw.temperatureSource || raw.fanSource || null) : null,
      gpuUsagePseudoPct: toNumber(raw.gpuUsagePseudoPct),
      topProcesses: processLists.topProcesses,
      topCommitProcesses: processLists.topCommitProcesses,
      topCpuProcesses: [],
      topCpuNow: processLists.topCpuNow,
      topIoNow: processLists.topIoNow,
      monitorMemMB: +(((processRef || process).memoryUsage().rss || 0) / 1024 / 1024).toFixed(1),
      sensorBridge,
      collectionPath,
      source: raw.source || nodeCore?.source || 'powershell-counters',
    };
  };
}

module.exports = {
  buildRuntimeMetricsCollector,
};

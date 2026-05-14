const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const { buildEventSignalCollector } = require('./lib/event-signals');
const { buildRuntimeMetricsCollector } = require('./lib/runtime-metrics');
const { buildSessionAnalyzer } = require('./lib/session-analysis');
const { buildSessionManager } = require('./lib/session-manager');

const DEFAULT_PORT = Number(process.env.TP_PORT) > 0 ? Number(process.env.TP_PORT) : 17888;
const MAX_PORT_ATTEMPTS = 11;
const DEEPSEEK_TIMEOUT_MS = Number(process.env.DEEPSEEK_TIMEOUT_MS) > 0 ? Number(process.env.DEEPSEEK_TIMEOUT_MS) : 120000;
const DEEPSEEK_MAX_ATTEMPTS = Number(process.env.DEEPSEEK_MAX_ATTEMPTS) > 0 ? Number(process.env.DEEPSEEK_MAX_ATTEMPTS) : 2;
const AUTO_OPEN_BROWSER = String(process.env.TP_OPEN_BROWSER || '1') !== '0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const REPORT_FOLDER_NAME = 'ThinkPad健康诊断报告';
const REPORT_DIR = path.resolve(process.env.TP_REPORT_DIR || getDefaultReportDir());
const RUNTIME_STATE_FILE = path.resolve(process.env.TP_RUNTIME_STATE_FILE || path.join(__dirname, '.runtime-port.json'));
const BATTERY_REPORT_KEEP = Number(process.env.TP_BATTERY_REPORT_KEEP) >= 0
  ? Number(process.env.TP_BATTERY_REPORT_KEEP)
  : 10;
const APP_META = {
  appName: 'ThinkPad X1 Health Diagnostic',
  appRoot: path.resolve(__dirname),
  pid: process.pid,
};

function getDefaultReportDir() {
  const home = os.homedir();
  if (!home) {
    return path.join(__dirname, 'reports');
  }
  return path.join(home, 'Desktop', REPORT_FOLDER_NAME);
}

const state = {
  session: null,
  systemInfo: null,
  runtimePreview: null,
  runtimePreviewPromise: null,
  runtimePreviewTimer: null,
  port: null,
};

process.on('unhandledRejection', (err) => {
  console.error('[ThinkPad Health] unhandledRejection:', err);
});

process.on('uncaughtException', (err) => {
  console.error('[ThinkPad Health] uncaughtException:', err);
});

function execCommand(cmd, timeout = 12000) {
  return new Promise((resolve) => {
    try {
      exec(cmd, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 * 8 }, (error, stdout, stderr) => {
        resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') });
      });
    } catch (error) {
      resolve({ error, stdout: '', stderr: String(error?.message || error) });
    }
  });
}

function safeJsonParse(input, fallback = null) {
  try {
    return JSON.parse(input);
  } catch {
    return fallback;
  }
}

function toNumber(v) {
  if (v === null || v === undefined) {
    return null;
  }
  if (typeof v === 'string' && !v.trim()) {
    return null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseRegistryQueryValue(raw, valueName) {
  const text = String(raw || '');
  const escaped = String(valueName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = text.match(new RegExp(`^\\s*${escaped}\\s+REG_\\w+\\s+(.+)$`, 'im'));
  return match && match[1] ? match[1].trim() : null;
}

function parseRegistryQueryNumber(raw, valueName) {
  const text = parseRegistryQueryValue(raw, valueName);
  if (!text) {
    return null;
  }
  const clean = String(text).trim();
  const parsed = /^0x/i.test(clean) ? Number.parseInt(clean, 16) : Number.parseInt(clean, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function mergeDefinedFields(base, overlay) {
  const result = { ...(base || {}) };
  const source = overlay || {};
  Object.entries(source).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '') {
      return;
    }
    result[key] = value;
  });
  return result;
}

function guessWindowsProductNameFromBuild(buildValue) {
  const build = toNumber(buildValue);
  if (build && build >= 22000) {
    return 'Windows 11';
  }
  if (build && build >= 10240) {
    return 'Windows 10';
  }
  return 'Windows';
}

function guessDiskForCDrive(cDrive, diskList) {
  const disks = (Array.isArray(diskList) ? diskList : []).filter((item) => item && item.Model);
  if (!disks.length) {
    return null;
  }
  if (disks.length === 1) {
    return disks[0];
  }
  const cSize = toNumber(cDrive?.Size);
  if (cSize && cSize > 0) {
    const match = disks
      .map((item) => ({ ...item, __size: toNumber(item.Size) }))
      .filter((item) => item.__size && item.__size >= cSize)
      .sort((a, b) => (a.__size - cSize) - (b.__size - cSize))[0];
    if (match) {
      const { __size, ...rest } = match;
      return rest;
    }
  }
  return disks[0];
}

const collectEventSignalsImpl = buildEventSignalCollector({ runPowerShellJson, toNumber });
const collectRuntimeMetrics = buildRuntimeMetricsCollector({
  runPowerShellJson,
  execCommand,
  parseWmicList,
  toNumber,
  processRef: process,
  osRef: os,
  logicalCpuCount: (os.cpus() || []).length || 1,
});
const analyzeSession = buildSessionAnalyzer({ toNumber });
const { startSession, stopSession } = buildSessionManager({
  state,
  collectRuntimeMetrics,
  analyzeSession,
  reportDir: REPORT_DIR,
  fsRef: fs,
  pathRef: path,
});

function formatGB(bytesOrText) {
  const n = Number(bytesOrText);
  if (!Number.isFinite(n) || n <= 0) {
    return null;
  }
  return +(n / (1024 ** 3)).toFixed(1);
}

function readTextAuto(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2) {
    const b0 = buf[0];
    const b1 = buf[1];
    if (b0 === 0xff && b1 === 0xfe) {
      return buf.toString('utf16le');
    }
    if (b0 === 0xfe && b1 === 0xff) {
      return buf.swap16().toString('utf16le');
    }
  }
  const utf8 = buf.toString('utf8');
  if (utf8.includes('\u0000')) {
    return buf.toString('utf16le');
  }
  return utf8;
}

async function runPowerShellJson(script, timeout = 15000) {
  const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const wrapped = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$ProgressPreference = 'SilentlyContinue'
${script}`;
  const b64 = Buffer.from(wrapped, 'utf16le').toString('base64');
  const cmd = `"${psExe}" -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${b64}`;
  const { stdout, stderr, error } = await execCommand(cmd, timeout);
  if (error && !stdout) {
    return { __error: String(stderr || error.message || error), __raw: String(stdout || '') };
  }
  const raw = String(stdout || '').trim();
  const direct = safeJsonParse(raw, null);
  if (direct !== null) {
    return direct;
  }

  const firstObj = raw.indexOf('{');
  const lastObj = raw.lastIndexOf('}');
  if (firstObj !== -1 && lastObj > firstObj) {
    const sliced = raw.slice(firstObj, lastObj + 1);
    const parsedObj = safeJsonParse(sliced, null);
    if (parsedObj !== null) {
      return parsedObj;
    }
  }

  const firstArr = raw.indexOf('[');
  const lastArr = raw.lastIndexOf(']');
  if (firstArr !== -1 && lastArr > firstArr) {
    const sliced = raw.slice(firstArr, lastArr + 1);
    const parsedArr = safeJsonParse(sliced, null);
    if (parsedArr !== null) {
      return parsedArr;
    }
  }

  return { __error: String(stderr || 'json_parse_failed'), __raw: raw };
}

function parseWmicList(raw) {
  const text = String(raw || '').replace(/\r/g, '');
  const rows = text.split('\n');
  const items = [];
  let current = {};

  for (const row of rows) {
    const line = row.trim();
    if (!line) {
      if (Object.keys(current).length) {
        items.push(current);
        current = {};
      }
      continue;
    }
    const i = line.indexOf('=');
    if (i === -1) {
      continue;
    }
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim();
    current[key] = value;
  }
  if (Object.keys(current).length) {
    items.push(current);
  }
  return items;
}

async function warmRuntimePreview(force = false) {
  if (state.session?.running) {
    return state.runtimePreview;
  }
  if (!force && state.runtimePreview) {
    return state.runtimePreview;
  }
  if (state.runtimePreviewPromise) {
    return state.runtimePreviewPromise;
  }

  state.runtimePreviewPromise = (async () => {
    try {
      const metric = await collectRuntimeMetrics();
      if (!state.session?.running && metric) {
        state.runtimePreview = metric;
      }
      return state.runtimePreview;
    } catch {
      return state.runtimePreview;
    } finally {
      state.runtimePreviewPromise = null;
    }
  })();

  return state.runtimePreviewPromise;
}

function buildRuntimeDebugPayload(metric, running = false) {
  const latest = metric || null;
  return {
    ok: true,
    running: Boolean(running),
    latest,
    debug: latest ? {
      source: latest.source || null,
      collectionPath: Array.isArray(latest.collectionPath) ? latest.collectionPath : [],
      sensorBridge: latest.sensorBridge || null,
      activePowerPlan: latest.activePowerPlan || null,
      powerSource: latest.powerSource || null,
      batteryState: latest.batteryState || null,
      batteryChargePct: latest.batteryChargePct ?? null,
      diskBusyPct: latest.diskBusyPct ?? null,
      diskLatencyMs: latest.diskLatencyMs ?? null,
      diskQueueDepth: latest.diskQueueDepth ?? null,
      temperature: {
        value: latest.temperatureValue ?? null,
        unit: latest.temperatureUnit || null,
        source: latest.temperatureSource || null,
        reason: latest.temperatureReason || null,
        attempts: Array.isArray(latest.temperatureAttempts) ? latest.temperatureAttempts : [],
      },
      fan: {
        value: latest.fanSpeedValue ?? null,
        unit: latest.fanSpeedUnit || null,
        source: latest.fanSpeedSource || null,
        reason: latest.fanSpeedReason || null,
        attempts: Array.isArray(latest.fanAttempts) ? latest.fanAttempts : [],
      },
    } : null,
  };
}

function parsePnPUtilDisplay(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const items = [];
  let current = null;

  for (const lineRaw of lines) {
    const line = lineRaw.trim();
    if (!line) {
      if (current && current.Name) {
        items.push(current);
      }
      current = null;
      continue;
    }
    if (line.startsWith('Instance ID:')) {
      if (current && current.Name) {
        items.push(current);
      }
      current = { PNPDeviceID: line.slice('Instance ID:'.length).trim() };
      continue;
    }
    if (!current) {
      continue;
    }
    if (line.startsWith('Device Description:')) {
      current.Name = line.slice('Device Description:'.length).trim();
    } else if (line.startsWith('Manufacturer Name:')) {
      current.Manufacturer = line.slice('Manufacturer Name:'.length).trim();
    } else if (line.startsWith('Status:')) {
      current.Status = line.slice('Status:'.length).trim();
    } else if (line.startsWith('Driver Name:')) {
      current.Driver = line.slice('Driver Name:'.length).trim();
    }
  }
  if (current && current.Name) {
    items.push(current);
  }
  return items;
}

async function collectGpuFromPnPUtil() {
  const out = await execCommand('pnputil /enum-devices /class Display', 12000);
  const items = parsePnPUtilDisplay(out.stdout);
  if (!items.length) {
    return null;
  }
  return items.map((x) => ({
    Name: x.Name || null,
    Manufacturer: x.Manufacturer || null,
    PNPDeviceID: x.PNPDeviceID || null,
    Status: x.Status || null,
    DriverName: x.Driver || null,
  }));
}

async function collectGpuFromNvidiaSmi() {
  const out = await execCommand('nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader', 12000);
  const lines = String(out.stdout || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) {
    return null;
  }
  const items = lines.map((line) => {
    const cols = line.split(',').map((item) => item.trim());
    const name = cols[0] || null;
    const memMatch = String(cols[1] || '').match(/([\d.]+)/);
    const memMiB = memMatch ? Number(memMatch[1]) : null;
    return {
      Name: name,
      AdapterRAM: Number.isFinite(memMiB) ? String(Math.round(memMiB * 1024 * 1024)) : null,
      DriverVersion: cols[2] || null,
    };
  }).filter((item) => item.Name);
  return items.length ? items : null;
}

function mergeGpuInfo(preferredList, fallbackList) {
  const preferred = Array.isArray(preferredList) ? preferredList : [];
  const fallback = Array.isArray(fallbackList) ? fallbackList : [];
  const matchedFallback = new Set();
  const normalize = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();

  const merged = preferred.map((gpu) => {
    const gpuName = normalize(gpu?.Name);
    const matchIndex = fallback.findIndex((item) => {
      const itemName = normalize(item?.Name);
      return itemName && gpuName && (itemName === gpuName || itemName.includes(gpuName) || gpuName.includes(itemName));
    });
    if (matchIndex >= 0) {
      matchedFallback.add(matchIndex);
    }
    const detail = matchIndex >= 0 ? fallback[matchIndex] : {};
    return {
      ...detail,
      ...gpu,
      DriverVersion: detail?.DriverVersion || gpu?.DriverVersion || null,
      AdapterRAM: detail?.AdapterRAM || gpu?.AdapterRAM || null,
    };
  });

  fallback.forEach((item, index) => {
    if (!matchedFallback.has(index)) {
      merged.push(item);
    }
  });

  return merged;
}

function mergeGpuTelemetry(baseList, overlayList) {
  const base = Array.isArray(baseList) ? baseList : [];
  const overlay = Array.isArray(overlayList) ? overlayList : [];
  if (!overlay.length) {
    return base;
  }
  const normalize = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const matchedOverlay = new Set();
  const merged = base.map((item) => {
    const itemName = normalize(item?.Name);
    const overlayIndex = overlay.findIndex((gpu) => {
      const gpuName = normalize(gpu?.Name);
      return itemName && gpuName && (itemName === gpuName || itemName.includes(gpuName) || gpuName.includes(itemName));
    });
    if (overlayIndex < 0) {
      return item;
    }
    matchedOverlay.add(overlayIndex);
    const overlayItem = overlay[overlayIndex];
    return {
      ...item,
      AdapterRAM: overlayItem?.AdapterRAM || item?.AdapterRAM || null,
      DriverVersion: overlayItem?.DriverVersion || item?.DriverVersion || null,
    };
  });
  overlay.forEach((item, index) => {
    if (!matchedOverlay.has(index)) {
      merged.push(item);
    }
  });
  return merged;
}

async function collectSystemInfoWmicFallback() {
  const [cpuOut, memOut, osOut, diskOut, gpuOut, batteryOut, cDriveOut, computerOut, biosOut, displayVersionOut, releaseIdOut, currentBuildOut, ubrOut, productNameOut] = await Promise.all([
    execCommand('wmic cpu get Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed /format:list', 8000),
    execCommand('wmic memorychip get Manufacturer,PartNumber,Capacity,Speed,BankLabel,SMBIOSMemoryType /format:list', 8000),
    execCommand('wmic os get Caption,Version,BuildNumber,TotalVisibleMemorySize,FreePhysicalMemory /format:list', 8000),
    execCommand('wmic diskdrive get Model,Manufacturer,Size,MediaType,InterfaceType,PNPDeviceID /format:list', 8000),
    execCommand('wmic path Win32_VideoController get Name,DriverVersion,AdapterRAM /format:list', 8000),
    execCommand('wmic path Win32_Battery get Name,Manufacturer,DeviceID,BatteryStatus,EstimatedChargeRemaining,EstimatedRunTime /format:list', 8000),
    execCommand('wmic logicaldisk where "DeviceID=\'C:\'" get DeviceID,Size,FreeSpace,FileSystem,VolumeName /format:list', 8000),
    execCommand('wmic computersystem get Manufacturer,Model /format:list', 8000),
    execCommand('wmic bios get Manufacturer,SMBIOSBIOSVersion,ReleaseDate /format:list', 8000),
    execCommand('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v DisplayVersion', 8000),
    execCommand('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v ReleaseId', 8000),
    execCommand('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v CurrentBuild', 8000),
    execCommand('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v UBR', 8000),
    execCommand('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v ProductName', 8000),
  ]);

  const cpu = parseWmicList(cpuOut.stdout).map((x) => ({
    Name: x.Name || null,
    Manufacturer: x.Manufacturer || null,
    NumberOfCores: toNumber(x.NumberOfCores),
    NumberOfLogicalProcessors: toNumber(x.NumberOfLogicalProcessors),
    MaxClockSpeed: toNumber(x.MaxClockSpeed),
  }));
  const memory = parseWmicList(memOut.stdout).map((x) => ({
    Manufacturer: x.Manufacturer || null,
    PartNumber: x.PartNumber || null,
    Capacity: x.Capacity || null,
    Speed: toNumber(x.Speed),
    BankLabel: x.BankLabel || null,
    SMBIOSMemoryType: toNumber(x.SMBIOSMemoryType),
  }));
  const osInfo = parseWmicList(osOut.stdout)[0] || {};
  const disk = parseWmicList(diskOut.stdout).map((x) => ({
    Model: x.Model || null,
    Manufacturer: x.Manufacturer || null,
    Size: x.Size || null,
    MediaType: x.MediaType || null,
    InterfaceType: x.InterfaceType || null,
    PNPDeviceID: x.PNPDeviceID || null,
  }));
  const gpu = parseWmicList(gpuOut.stdout).map((x) => ({
    Name: x.Name || null,
    DriverVersion: x.DriverVersion || null,
    AdapterRAM: x.AdapterRAM || null,
  }));
  const battery = parseWmicList(batteryOut.stdout).map((x) => ({
    Name: x.Name || null,
    Manufacturer: x.Manufacturer || null,
    DeviceID: x.DeviceID || null,
    BatteryStatus: toNumber(x.BatteryStatus),
    EstimatedChargeRemaining: toNumber(x.EstimatedChargeRemaining),
    EstimatedRunTime: toNumber(x.EstimatedRunTime),
  }));
  const cDrive = parseWmicList(cDriveOut.stdout)[0] || {};
  const computer = parseWmicList(computerOut.stdout)[0] || {};
  const bios = parseWmicList(biosOut.stdout)[0] || {};
  const osRelease = {
    DisplayVersion: parseRegistryQueryValue(displayVersionOut.stdout, 'DisplayVersion'),
    ReleaseId: parseRegistryQueryValue(releaseIdOut.stdout, 'ReleaseId'),
    CurrentBuild: parseRegistryQueryValue(currentBuildOut.stdout, 'CurrentBuild'),
    UBR: parseRegistryQueryNumber(ubrOut.stdout, 'UBR'),
    ProductName: parseRegistryQueryValue(productNameOut.stdout, 'ProductName'),
  };

  return {
    cpu,
    memory,
    os: {
      Caption: osInfo.Caption || null,
      Version: osInfo.Version || null,
      BuildNumber: osInfo.BuildNumber || null,
      TotalVisibleMemorySize: osInfo.TotalVisibleMemorySize || null,
      FreePhysicalMemory: osInfo.FreePhysicalMemory || null,
    },
    computer: {
      Manufacturer: computer.Manufacturer || null,
      Model: computer.Model || null,
    },
    bios: {
      Manufacturer: bios.Manufacturer || null,
      SMBIOSBIOSVersion: bios.SMBIOSBIOSVersion || null,
      ReleaseDate: bios.ReleaseDate || null,
    },
    osRelease,
    disk,
    cDrive: {
      DeviceID: cDrive.DeviceID || 'C:',
      Size: cDrive.Size || null,
      FreeSpace: cDrive.FreeSpace || null,
      FileSystem: cDrive.FileSystem || null,
      VolumeName: cDrive.VolumeName || null,
    },
    cDriveDisk: guessDiskForCDrive(cDrive, disk),
    gpu,
    battery,
  };
}

async function collectEventSignals(days = 14) {
  return collectEventSignalsImpl(days);
}

function hasBasicHardware(info) {
  const cpu = info?.hardware?.cpu;
  if (Array.isArray(cpu)) {
    return Boolean(cpu[0]?.Name);
  }
  return Boolean(cpu?.Name);
}

function collectSystemInfoNodeFallback() {
  const cpus = os.cpus() || [];
  const first = cpus[0] || {};
  const release = String(os.release() || '');
  const buildNumber = release.split('.').pop() || null;
  const productName = guessWindowsProductNameFromBuild(buildNumber);
  return {
    cpu: [{
      Name: first.model || null,
      Manufacturer: null,
      NumberOfCores: cpus.length || null,
      NumberOfLogicalProcessors: cpus.length || null,
      MaxClockSpeed: null,
      CurrentClockSpeed: null,
    }],
    memory: [{
      Manufacturer: null,
      PartNumber: null,
      SerialNumber: null,
      Capacity: String(os.totalmem()),
      Speed: null,
      ConfiguredClockSpeed: null,
      BankLabel: null,
      SMBIOSMemoryType: null,
    }],
    os: {
      Caption: null,
      Version: release || null,
      BuildNumber: buildNumber,
      TotalVisibleMemorySize: String(Math.round(os.totalmem() / 1024)),
      FreePhysicalMemory: null,
    },
    computer: {
      Manufacturer: null,
      Model: null,
    },
    bios: {
      Manufacturer: null,
      SMBIOSBIOSVersion: null,
      ReleaseDate: null,
    },
    osRelease: {
      DisplayVersion: null,
      ReleaseId: null,
      CurrentBuild: buildNumber,
      UBR: null,
      ProductName: productName,
    },
    disk: [],
    cDrive: {
      DeviceID: 'C:',
      Size: null,
      FreeSpace: null,
      FileSystem: null,
      VolumeName: null,
    },
    cDriveDisk: null,
    gpu: [],
    battery: [],
  };
}

function needsSupplementalHardwareData(data) {
  const memory = Array.isArray(data?.memory) ? data.memory : [];
  const hasMemory = memory.some((item) => toNumber(item?.Capacity) > 0);
  const cDrive = data?.cDrive || {};
  const hasDriveUsage = toNumber(cDrive?.Size) > 0 || toNumber(cDrive?.FreeSpace) >= 0;
  const cDriveDisk = data?.cDriveDisk || {};
  const cDriveDiskStorage = data?.cDriveDiskStorage || {};
  const hasDriveIdentity = Boolean(
    cDriveDisk?.Model
    || cDriveDiskStorage?.Model
    || cDriveDiskStorage?.FriendlyName
  );
  const osRelease = data?.osRelease || {};
  const osInfo = data?.os || {};
  const hasBuild = Boolean(osRelease?.CurrentBuild || osInfo?.BuildNumber);
  return !hasMemory || !hasDriveUsage || !hasDriveIdentity || !hasBuild;
}

async function collectSupplementalHardwareInfo() {
  const script = `
$memory = @()
try {
  $memory = Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | Select-Object Manufacturer,PartNumber,SerialNumber,Capacity,Speed,ConfiguredClockSpeed,BankLabel,SMBIOSMemoryType
} catch {
  $memory = @()
}
$osInfo = $null
try {
  $osInfo = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue | Select-Object -First 1 Caption,Version,BuildNumber,TotalVisibleMemorySize,FreePhysicalMemory
} catch {
  $osInfo = $null
}
$osReleaseRaw = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue
$osRelease = if ($osReleaseRaw) {
  [PSCustomObject]@{
    DisplayVersion = $osReleaseRaw.DisplayVersion
    ReleaseId = $osReleaseRaw.ReleaseId
    CurrentBuild = $osReleaseRaw.CurrentBuild
    UBR = $osReleaseRaw.UBR
    ProductName = $osReleaseRaw.ProductName
  }
} else {
  $null
}
$cDrive = $null
try {
  $cDrive = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" -ErrorAction SilentlyContinue | Select-Object -First 1 DeviceID,Size,FreeSpace,FileSystem,VolumeName
} catch {
  $cDrive = $null
}
if (-not $cDrive) {
  try {
    $vol = Get-Volume -DriveLetter C -ErrorAction SilentlyContinue | Select-Object -First 1 Size,SizeRemaining,FileSystem,FileSystemLabel
    if ($vol) {
      $cDrive = [PSCustomObject]@{
        DeviceID = 'C:'
        Size = $vol.Size
        FreeSpace = $vol.SizeRemaining
        FileSystem = $vol.FileSystem
        VolumeName = $vol.FileSystemLabel
      }
    }
  } catch {
    $cDrive = $null
  }
}
$cDiskStorage = $null
try {
  $part = Get-Partition -DriveLetter C -ErrorAction Stop | Select-Object -First 1 DiskNumber
  if ($part) {
    $cDiskStorage = Get-Disk -Number $part.DiskNumber -ErrorAction SilentlyContinue | Select-Object -First 1 Number,FriendlyName,Model,SerialNumber,BusType,MediaType,Size
  }
} catch {
  $cDiskStorage = $null
}
$result = [PSCustomObject]@{
  memory = $memory
  os = $osInfo
  osRelease = $osRelease
  cDrive = $cDrive
  cDriveDiskStorage = $cDiskStorage
}
$result | ConvertTo-Json -Depth 6 -Compress
`;
  const data = await runPowerShellJson(script, 12000);
  return data && !data.__error ? data : null;
}

function mergeSupplementalHardwareData(baseData, supplemental) {
  const base = baseData || {};
  const extra = supplemental || {};
  const merged = { ...base };
  const extraMemory = Array.isArray(extra?.memory) ? extra.memory : [];
  const baseMemory = Array.isArray(base?.memory) ? base.memory : [];
  const extraHasMemory = extraMemory.some((item) => toNumber(item?.Capacity) > 0);
  const baseHasMemory = baseMemory.some((item) => toNumber(item?.Capacity) > 0);

  if (extraHasMemory && !baseHasMemory) {
    merged.memory = extraMemory;
  } else if (extraHasMemory && baseHasMemory) {
    merged.memory = baseMemory.map((item, index) => mergeDefinedFields(item, extraMemory[index] || {}));
  }

  merged.os = mergeDefinedFields(base?.os, extra?.os);
  merged.osRelease = mergeDefinedFields(base?.osRelease, extra?.osRelease);
  merged.cDrive = mergeDefinedFields(base?.cDrive, extra?.cDrive);
  if (extra?.cDriveDiskStorage) {
    merged.cDriveDiskStorage = mergeDefinedFields(base?.cDriveDiskStorage, extra.cDriveDiskStorage);
  }
  return merged;
}

async function collectSystemInfo() {
  const script = `
$cpu = Get-CimInstance Win32_Processor | Select-Object Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,CurrentClockSpeed
$memory = Get-CimInstance Win32_PhysicalMemory | Select-Object Manufacturer,PartNumber,SerialNumber,Capacity,Speed,ConfiguredClockSpeed,BankLabel,SMBIOSMemoryType
$osInfo = Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,InstallDate,LastBootUpTime,TotalVisibleMemorySize,FreePhysicalMemory
$computerFallback = Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model
$biosReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS' -ErrorAction SilentlyContinue
$computer = if ($biosReg) { [PSCustomObject]@{ Manufacturer = $biosReg.SystemManufacturer; Model = $biosReg.SystemProductName; Family = $biosReg.SystemFamily; BaseBoardProduct = $biosReg.BaseBoardProduct } } else { $computerFallback }
$bios = Get-CimInstance Win32_BIOS | Select-Object Manufacturer,SMBIOSBIOSVersion,ReleaseDate
$osReleaseRaw = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue
$osRelease = if ($osReleaseRaw) { [PSCustomObject]@{ DisplayVersion = $osReleaseRaw.DisplayVersion; ReleaseId = $osReleaseRaw.ReleaseId; CurrentBuild = $osReleaseRaw.CurrentBuild; UBR = $osReleaseRaw.UBR; ProductName = $osReleaseRaw.ProductName } } else { $null }
$disk = Get-CimInstance Win32_DiskDrive | Select-Object Model,Manufacturer,SerialNumber,Size,MediaType,InterfaceType,PNPDeviceID
$cDrive = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" | Select-Object DeviceID,Size,FreeSpace,FileSystem,VolumeName
$cPart = $null
$cDisk = $null
$cDiskStorage = $null
if ($cDrive) {
  $cPart = Get-CimAssociatedInstance -InputObject $cDrive -Association Win32_LogicalDiskToPartition -ErrorAction SilentlyContinue | Select-Object -First 1 DeviceID,Type
  if ($cPart) {
    $cDisk = Get-CimAssociatedInstance -InputObject $cPart -Association Win32_DiskDriveToDiskPartition -ErrorAction SilentlyContinue | Select-Object -First 1 Model,Manufacturer,SerialNumber,Size,MediaType,InterfaceType,PNPDeviceID
  }
  try {
    $part = Get-Partition -DriveLetter C -ErrorAction Stop | Select-Object -First 1 DiskNumber,PartitionNumber
    if ($part) {
      $cDiskStorage = Get-Disk -Number $part.DiskNumber -ErrorAction SilentlyContinue | Select-Object Number,FriendlyName,Model,SerialNumber,BusType,MediaType,Size
    }
  } catch {
    $cDiskStorage = $null
  }
}
$gpu = Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM,VideoProcessor
$battery = Get-CimInstance Win32_Battery | Select-Object Name,Manufacturer,DeviceID,BatteryStatus,EstimatedChargeRemaining,EstimatedRunTime,Chemistry,DesignVoltage
$result = [PSCustomObject]@{
  cpu = $cpu
  memory = $memory
  os = $osInfo
  computer = $computer
  bios = $bios
  osRelease = $osRelease
  disk = $disk
  cDrive = $cDrive
  cDriveDisk = $cDisk
  cDriveDiskStorage = $cDiskStorage
  gpu = $gpu
  battery = $battery
}
$result | ConvertTo-Json -Depth 6 -Compress
`;

  const psData = await runPowerShellJson(script, 20000);
  let data = psData;
  let collector = 'powershell-cim';
  let collectError = null;

  if (!psData || psData.__error) {
    data = await collectSystemInfoWmicFallback();
    collector = 'wmic-fallback';
    collectError = psData?.__error || 'powershell_unavailable';
  }

  if (!hasBasicHardware({ hardware: data })) {
    const wmicData = await collectSystemInfoWmicFallback();
    if (hasBasicHardware({ hardware: wmicData })) {
      data = wmicData;
      collector = 'wmic-fallback';
      collectError = psData?.__error || 'powershell_no_hardware_data';
    }
  }
  if (!hasBasicHardware({ hardware: data })) {
    data = collectSystemInfoNodeFallback();
    collector = 'node-fallback';
    collectError = collectError || psData?.__error || 'powershell_and_wmic_unavailable';
  }

  if (needsSupplementalHardwareData(data)) {
    const supplemental = await collectSupplementalHardwareInfo();
    if (supplemental) {
      data = mergeSupplementalHardwareData(data, supplemental);
    }
  }

  const [batteryHealth, pnpGpu, nvidiaGpu, eventSignals, pcTypeOut] = await Promise.all([
    getBatteryHealthInfo(),
    collectGpuFromPnPUtil(),
    collectGpuFromNvidiaSmi(),
    collectEventSignals(14),
    execCommand('wmic path Win32_ComputerSystem get PCSystemType /format:list', 7000),
  ]);

  const pcTypeRow = parseWmicList(pcTypeOut?.stdout || '')[0] || {};
  const pcSystemType = toNumber(pcTypeRow.PCSystemType);

  if (Array.isArray(pnpGpu) && pnpGpu.length) {
    data.gpu = mergeGpuInfo(pnpGpu, data?.gpu);
  }
  if (Array.isArray(nvidiaGpu) && nvidiaGpu.length) {
    data.gpu = mergeGpuTelemetry(data?.gpu, nvidiaGpu);
  }

  const cDiskStorage = data?.cDriveDiskStorage || null;
  const cDiskLegacy = data?.cDriveDisk || null;
  if (cDiskStorage && typeof cDiskStorage === 'object') {
    data.cDriveDisk = {
      Model: cDiskStorage.Model || cDiskStorage.FriendlyName || cDiskLegacy?.Model || null,
      Manufacturer: cDiskLegacy?.Manufacturer || null,
      SerialNumber: cDiskStorage.SerialNumber || cDiskLegacy?.SerialNumber || null,
      Size: cDiskStorage.Size || cDiskLegacy?.Size || null,
      MediaType: cDiskStorage.MediaType || cDiskLegacy?.MediaType || null,
      InterfaceType: cDiskStorage.BusType || cDiskLegacy?.InterfaceType || null,
      PNPDeviceID: cDiskLegacy?.PNPDeviceID || null,
      FriendlyName: cDiskStorage.FriendlyName || null,
      DiskNumber: cDiskStorage.Number ?? null,
    };
  }

  const result = {
    collectedAt: new Date().toISOString(),
    host: {
      deviceName: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      totalMemoryGB: +(os.totalmem() / (1024 ** 3)).toFixed(2),
      deviceType: detectDeviceType(batteryHealth, pcSystemType),
      pcSystemType,
    },
    hardware: data || {},
    batteryHealth,
    eventSignals,
    collectOk: hasBasicHardware({ hardware: data }),
    collector,
    collectError,
  };

  return result;
}

function parseBatteryReportHtml(html) {
  const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const pick = (patterns) => {
    for (const p of patterns) {
      const m = html.match(p);
      if (m && m[1]) {
        return normalize(m[1]);
      }
    }
    return null;
  };
  const pickNum = (patterns) => {
    const text = pick(patterns);
    if (!text) {
      return null;
    }
    const v = Number(text.replace(/[^\d]/g, ''));
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  const design = pickNum([
    /Design Capacity[\s\S]{0,120}?([\d,]+)\s*mWh/i,
    /设计容量[\s\S]{0,120}?([\d,]+)\s*mWh/i,
  ]);
  const full = pickNum([
    /Full Charge Capacity[\s\S]{0,120}?([\d,]+)\s*mWh/i,
    /完全充电容量[\s\S]{0,120}?([\d,]+)\s*mWh/i,
  ]);

  const noBattery = /No batteries are currently installed/i.test(html) || /当前未安装电池/i.test(html);
  const platformRole = pick([
    /<td class="label">\s*PLATFORM ROLE\s*<\/td>\s*<td>([^<]+)/i,
    /<td class="label">\s*平台角色\s*<\/td>\s*<td>([^<]+)/i,
  ]);

  return {
    noBattery,
    platformRole,
    designCapacitymWh: design,
    fullChargeCapacitymWh: full,
    cycleCount: pickNum([
      /Cycle Count[\s\S]{0,120}?([\d,]+)/i,
      /循环次数[\s\S]{0,120}?([\d,]+)/i,
      /循环计数[\s\S]{0,120}?([\d,]+)/i,
    ]),
    healthRatio: design && full ? +(full / design).toFixed(3) : null,
    manufacturer: pick([
      /Manufacturer[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /制造商[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /<td class="label">\s*MANUFACTURER\s*<\/td>\s*<td>([^<]+)/i,
    ]),
    serialNumber: pick([
      /Serial Number[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /序列号[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /<td class="label">\s*SERIAL NUMBER\s*<\/td>\s*<td>([^<]+)/i,
    ]),
    chemistry: pick([
      /Chemistry[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /化学组成[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /<td class="label">\s*CHEMISTRY\s*<\/td>\s*<td>([^<]+)/i,
    ]),
    manufactureDateText: pick([
      /Manufacture Date[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /生产日期[\s\S]{0,120}?<span class="label">([^<]+)/i,
      /<td class="label">\s*MANUFACTURE DATE\s*<\/td>\s*<td>([^<]+)/i,
    ]),
  };
}

function cleanupOldBatteryReports(currentFile, keep = BATTERY_REPORT_KEEP) {
  const maxKeep = Math.max(0, Number(keep) || 0);
  const currentResolved = currentFile ? path.resolve(currentFile).toLowerCase() : null;
  try {
    if (!fs.existsSync(REPORT_DIR)) {
      return;
    }
    const items = fs.readdirSync(REPORT_DIR)
      .filter((name) => /^battery-report-\d+\.html$/i.test(name))
      .map((name) => {
        const filePath = path.join(REPORT_DIR, name);
        let mtimeMs = 0;
        try {
          mtimeMs = fs.statSync(filePath).mtimeMs;
        } catch {}
        return { name, filePath, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

    for (const item of items.slice(maxKeep)) {
      if (currentResolved && path.resolve(item.filePath).toLowerCase() === currentResolved) {
        continue;
      }
      try {
        fs.unlinkSync(item.filePath);
      } catch {
        // Ignore report cleanup races.
      }
    }
  } catch {
    // Report cleanup should never affect diagnosis.
  }
}

async function getBatteryHealthInfo() {
  const psScript = `
$full = Get-CimInstance -Namespace root\\wmi -ClassName BatteryFullChargedCapacity -ErrorAction SilentlyContinue | Select-Object -First 1 FullChargedCapacity
$static = Get-CimInstance -Namespace root\\wmi -ClassName BatteryStaticData -ErrorAction SilentlyContinue | Select-Object -First 1 DesignedCapacity,ManufactureName,SerialNumber
$win32 = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1 Name,Manufacturer
$result = [PSCustomObject]@{
  full = if ($full) { $full.FullChargedCapacity } else { $null }
  design = if ($static) { $static.DesignedCapacity } else { $null }
  manufacturer = if ($static -and $static.ManufactureName) { $static.ManufactureName } elseif ($win32) { $win32.Manufacturer } else { $null }
  serialNumber = if ($static) { $static.SerialNumber } else { $null }
}
$result | ConvertTo-Json -Compress
`;
  const psData = await runPowerShellJson(psScript, 10000);
  const psDesign = toNumber(psData?.design);
  const psFull = toNumber(psData?.full);

  const file = path.join(REPORT_DIR, `battery-report-${Date.now()}.html`);
  const cmd = `powercfg /batteryreport /output "${file}"`;
  await execCommand(cmd, 15000);
  let htmlParsed = null;
  if (fs.existsSync(file)) {
    try {
      const html = readTextAuto(file);
      htmlParsed = parseBatteryReportHtml(html);
    } catch {
      htmlParsed = null;
    }
  }
  cleanupOldBatteryReports(file);

  const design = psDesign || htmlParsed?.designCapacitymWh || null;
  const full = psFull || htmlParsed?.fullChargeCapacitymWh || null;
  const healthRatio = design && full ? +(full / design).toFixed(3) : (htmlParsed?.healthRatio ?? null);
  const noBattery = Boolean(htmlParsed?.noBattery) && !design && !full;

  return {
    available: !noBattery && Boolean(design || full || htmlParsed?.manufacturer || psData?.manufacturer),
    noBattery,
    platformRole: htmlParsed?.platformRole || null,
    sourceFile: fs.existsSync(file) ? file : null,
    designCapacitymWh: design,
    fullChargeCapacitymWh: full,
    cycleCount: htmlParsed?.cycleCount || null,
    healthRatio,
    manufacturer: psData?.manufacturer || htmlParsed?.manufacturer || null,
    serialNumber: psData?.serialNumber || htmlParsed?.serialNumber || null,
    chemistry: htmlParsed?.chemistry || null,
    manufactureDateText: htmlParsed?.manufactureDateText || null,
  };
}

function detectDeviceType(batteryHealth, pcSystemType) {
  const pst = Number(pcSystemType);
  if (pst === 1) return 'desktop';
  if (pst === 2) return 'laptop';
  const role = String(batteryHealth?.platformRole || '').toLowerCase();
  if (role.includes('desktop')) {
    return 'desktop';
  }
  if (role.includes('mobile') || role.includes('laptop')) {
    return 'laptop';
  }
  if (batteryHealth?.noBattery) {
    return 'desktop';
  }
  return 'laptop';
}

function sendJson(res, statusCode, data) {
  if (!res || res.headersSent || res.writableEnded) {
    return;
  }
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data, null, 2));
}

function serveStatic(req, res) {
  const rawUrl = String(req.url || '/');
  const clean = rawUrl.split('?')[0].split('#')[0];
  const reqPath = !clean || clean === '/' ? '/index.html' : clean;
  const relativePath = reqPath.replace(/^[/\\]+/, '');
  const filePath = path.normalize(path.join(PUBLIC_DIR, relativePath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const typeMap = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    };
    res.writeHead(200, { 'Content-Type': typeMap[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        body = '';
        req.destroy();
      }
    });
    req.on('end', () => {
      resolve(safeJsonParse(body, {}));
    });
  });
}

function writeRuntimeStateFile(port) {
  try {
    fs.writeFileSync(RUNTIME_STATE_FILE, JSON.stringify({
      port,
      pid: process.pid,
      appRoot: APP_META.appRoot,
      updatedAt: new Date().toISOString(),
    }, null, 2), 'utf8');
  } catch {
    // Ignore runtime state persistence failures.
  }
}

function clearRuntimeStateFile() {
  try {
    if (!fs.existsSync(RUNTIME_STATE_FILE)) {
      return;
    }
    const current = safeJsonParse(fs.readFileSync(RUNTIME_STATE_FILE, 'utf8'), {});
    if (Number(current?.pid) === process.pid) {
      fs.unlinkSync(RUNTIME_STATE_FILE);
    }
  } catch {
    // Ignore cleanup failures on shutdown.
  }
}

function openBrowser(port) {
  if (!AUTO_OPEN_BROWSER) {
    return;
  }
  const openCmd = `powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process 'http://127.0.0.1:${port}'"`;
  try {
    exec(openCmd, { windowsHide: true });
  } catch {
    // Ignore browser auto-open failures in restricted environments.
  }
}

function listenOnAvailablePort(server, startPort = DEFAULT_PORT, attemptsLeft = MAX_PORT_ATTEMPTS) {
  return new Promise((resolve, reject) => {
    const tryPort = (port, remaining) => {
      const onError = (err) => {
        server.off('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && remaining > 1) {
          tryPort(port + 1, remaining - 1);
          return;
        }
        reject(err);
      };

      const onListening = () => {
        server.off('error', onError);
        state.port = port;
        writeRuntimeStateFile(port);
        resolve(port);
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    };

    tryPort(startPort, attemptsLeft);
  });
}


function requestDeepSeekChatOnce({ apiKey, model, messages }) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: 900,
    });

    const req = https.request({
      hostname: 'api.deepseek.com',
      path: '/chat/completions',
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
      timeout: DEEPSEEK_TIMEOUT_MS,
    }, (resp) => {
      let raw = '';
      resp.on('data', (chunk) => {
        raw += chunk;
      });
      resp.on('end', () => {
        const data = safeJsonParse(raw, null);
        if (resp.statusCode < 200 || resp.statusCode >= 300) {
          reject(new Error(data?.error?.message || `DeepSeek HTTP ${resp.statusCode}`));
          return;
        }
        const out = data?.choices?.[0]?.message?.content || '';
        resolve(String(out));
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error(`DeepSeek timeout after ${Math.round(DEEPSEEK_TIMEOUT_MS / 1000)}s`));
    });
    req.on('error', (err) => reject(err));
    req.write(payload);
    req.end();
  });
}

function shouldRetryDeepSeekError(err) {
  const text = String(err?.message || err || '').toLowerCase();
  return text.includes('timeout')
    || text.includes('econnreset')
    || text.includes('etimedout')
    || text.includes('eai_again')
    || text.includes('socket hang up')
    || text.includes('client network socket disconnected');
}

async function requestDeepSeekChat({ apiKey, model, messages }) {
  let lastError = null;
  for (let attempt = 1; attempt <= DEEPSEEK_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await requestDeepSeekChatOnce({ apiKey, model, messages });
    } catch (err) {
      lastError = err;
      if (attempt >= DEEPSEEK_MAX_ATTEMPTS || !shouldRetryDeepSeekError(err)) {
        throw err;
      }
    }
  }
  throw lastError || new Error('DeepSeek request failed');
}

function buildStampedReportBase(prefix) {
  return path.join(REPORT_DIR, `${prefix}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
}

function markdownToPlainText(markdown) {
  return String(markdown || '')
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*---+\s*$/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function writeAiExplainArtifacts(text) {
  if (!fs.existsSync(REPORT_DIR)) {
    fs.mkdirSync(REPORT_DIR, { recursive: true });
  }
  const content = String(text || '').trim();
  const base = buildStampedReportBase('ai-explain');
  const mdFile = `${base}.md`;
  const txtFile = `${base}.txt`;
  fs.writeFileSync(mdFile, content, 'utf8');
  fs.writeFileSync(txtFile, markdownToPlainText(content).replace(/\r?\n/g, os.EOL), 'utf8');
  return { mdFile, txtFile };
}

function buildAiExplainMessages({ language, payload }) {
  const isZh = String(language || 'zh').toLowerCase().startsWith('zh');
  const compactPayload = buildAiExplainPayloadSummary(payload);
  const systemPrompt = isZh
    ? '你是电脑健康诊断助手。用户通常只想知道三件事：电脑现在是不是有明显问题、这对自己意味着什么、接下来该怎么做。请用白话解释，尽量像在给普通办公室用户做说明，少用术语；如果必须出现术语，后面要立刻补一句人话解释。必须严格基于给定数据，不得编造，也不要把“不可读”“暂无数据”误判成“没有问题”。如果温度或风扇拿不到数据，要明确说“这次传感器没读到，所以不能据此排除发热问题”。输出请用 Markdown，结构固定为：## 一句话结论、## 这次看到了什么、## 这对你意味着什么、## 现在最值得先做的事、## 如果后面还会复发。每一节都要短句、分点、能直接看懂。'
    : 'You are a PC health assistant. Explain in plain language for non-technical office users. If you mention technical terms, immediately explain what they mean in simple words. Use Markdown with these sections: ## One-line conclusion, ## What we saw, ## What this means, ## What to do now, ## If it happens again.';
  const userPrompt = isZh
    ? `请根据以下检测摘要，重点回答：1. 现在最像是什么问题；2. 这会让用户感觉到什么，比如卡、慢、黑屏、转圈、发烫；3. 最先该做哪几步。请避免堆术语，避免吓人，也不要写得太学术。结论要让普通人一眼看懂，最好连不懂电脑的人也能明白“对我意味着什么”。不要编造数据。\n\n${JSON.stringify(compactPayload)}`
    : `Please explain this diagnostic summary in plain language. Focus on what the user is likely to feel, what it means in daily use, and what to do first. Do not invent data.\n\n${JSON.stringify(compactPayload)}`;
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

function limitText(text, max = 220) {
  const value = String(text || '').trim();
  if (!value) return '';
  return value.length > max ? `${value.slice(0, max - 1)}...` : value;
}

function pickProcessList(list, limit = 3) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, limit).map((item) => ({
    name: String(item?.name || '').trim(),
    cpuPct: Number(item?.cpuPct) || 0,
    memoryMB: Number(item?.memoryMB) || 0,
    ioMBps: Number(item?.ioMBps) || 0,
  })).filter((item) => item.name);
}

function buildAiExplainPayloadSummary(payload) {
  const root = payload && typeof payload === 'object' ? payload : {};
  const system = root.system && typeof root.system === 'object' ? root.system : {};
  const session = root.session && typeof root.session === 'object' ? root.session : {};
  const eventEntries = Array.isArray(system?.eventSignals?.entries) ? system.eventSignals.entries : [];
  const findings = Array.isArray(session?.analysis?.findings) ? session.analysis.findings : [];
  const latest = session.latest && typeof session.latest === 'object' ? session.latest : {};

  return {
    language: String(root.language || 'zh'),
    system: {
      host: {
        deviceName: system?.host?.deviceName || '',
        deviceType: system?.host?.deviceType || '',
        totalMemoryGB: Number(system?.host?.totalMemoryGB) || 0,
      },
      hardware: {
        cpu: {
          name: system?.hardware?.cpu?.name || '',
          cores: Number(system?.hardware?.cpu?.cores) || 0,
          logical: Number(system?.hardware?.cpu?.logical) || 0,
        },
        memory: {
          totalGB: Number(system?.hardware?.memory?.totalGB) || 0,
          speedMHz: Number(system?.hardware?.memory?.speedMHz) || 0,
          slotsUsed: Number(system?.hardware?.memory?.slotsUsed) || 0,
        },
        disk: {
          model: system?.hardware?.cDriveDisk?.model || system?.hardware?.disk?.model || '',
          mediaType: system?.hardware?.cDriveDisk?.mediaType || '',
          sizeGB: Number(system?.hardware?.cDrive?.sizeGB) || Number(system?.hardware?.disk?.sizeGB) || 0,
          freeGB: Number(system?.hardware?.cDrive?.freeGB) || 0,
        },
        gpu: Array.isArray(system?.hardware?.gpu)
          ? system.hardware.gpu.slice(0, 2).map((gpu) => ({
            name: gpu?.name || '',
            memoryGB: Number(gpu?.memoryGB) || 0,
          }))
          : [],
        battery: {
          designWh: Number(system?.hardware?.battery?.designWh) || 0,
          fullChargeWh: Number(system?.hardware?.battery?.fullChargeWh) || 0,
          wearPct: Number(system?.batteryHealth?.wearPct) || 0,
          cycleCount: Number(system?.batteryHealth?.cycleCount) || 0,
        },
      },
      eventSignals: {
        available: Boolean(system?.eventSignals?.available),
        days: Number(system?.eventSignals?.days) || 0,
        total: Number(system?.eventSignals?.total) || 0,
        topEntries: eventEntries.slice(0, 5).map((entry) => ({
          level: entry?.level || '',
          source: entry?.source || '',
          provider: entry?.provider || '',
          id: Number(entry?.id) || 0,
          repeat: Number(entry?.repeat) || 1,
          message: limitText(entry?.message, 160),
        })),
      },
    },
    session: {
      hasSession: Boolean(session.hasSession),
      running: Boolean(session.running),
      samples: Number(session.samples) || 0,
      analysis: {
        findings: findings.slice(0, 5).map((item) => ({
          severity: item?.severity || '',
          title: item?.title || '',
          detail: limitText(item?.detail, 180),
        })),
      },
      latest: {
        cpuUsagePct: Number(latest.cpuUsagePct) || 0,
        cpuFreqRatio: Number(latest.cpuFreqRatio) || 0,
        diskBusyPct: Number(latest.diskBusyPct) || 0,
        memoryUsedPct: Number(latest.memoryUsedPct) || 0,
        memoryAvailGB: Number(latest.memoryAvailGB) || 0,
        memoryCommitPct: Number(latest.memoryCommitPct) || 0,
        activePowerPlan: latest.activePowerPlan || '',
        batteryChargePct: Number(latest.batteryChargePct) || 0,
        batteryStatus: latest.batteryStatus || '',
        batteryRuntimeMin: Number(latest.batteryRuntimeMin) || 0,
        thermalValue: Number(latest.temperatureValue) || Number(latest.fanSpeedValue) || Number(latest.fanValue) || 0,
        thermalSource: latest.temperatureSource || latest.fanSpeedSource || latest.fanSource || '',
        gpuUsagePseudoPct: Number(latest.gpuUsagePseudoPct) || 0,
        topCpuNow: pickProcessList(latest.topCpuNow),
        topIoNow: pickProcessList(latest.topIoNow),
        topCommitProcesses: pickProcessList(latest.topCommitProcesses),
        source: latest.source || '',
      },
    },
  };
}

async function bootstrap() {
  if (!fs.existsSync(REPORT_DIR)) {
    fs.mkdirSync(REPORT_DIR, { recursive: true });
  }

  state.systemInfo = await collectSystemInfo();
  setTimeout(() => {
    warmRuntimePreview(true).catch(() => {});
  }, 1500);
  state.runtimePreviewTimer = setInterval(() => {
    if (state.session?.running) {
      return;
    }
    warmRuntimePreview(true).catch(() => {});
  }, 10000);

  const server = http.createServer(async (req, res) => {
    try {
      if (req.url.startsWith('/api/system') && req.method === 'GET') {
        if (!state.systemInfo || !hasBasicHardware(state.systemInfo)) {
          state.systemInfo = await collectSystemInfo();
        }
        sendJson(res, 200, state.systemInfo);
        return;
      }

      if (req.url.startsWith('/api/refresh-system') && req.method === 'POST') {
        state.systemInfo = await collectSystemInfo();
        sendJson(res, 200, { ok: true, systemInfo: state.systemInfo });
        return;
      }

      if (req.url.startsWith('/api/runtime/refresh') && req.method === 'POST') {
        const s = state.session;
        if (s?.running) {
          if (!s.sampleLock) {
            s.sampleLock = true;
            try {
              const metric = await collectRuntimeMetrics();
              if (state.session?.running) {
                state.session.samples.push(metric);
              }
            } finally {
              if (state.session) {
                state.session.sampleLock = false;
              }
            }
          }
          const latest = state.session?.samples?.length ? state.session.samples[state.session.samples.length - 1] : null;
          sendJson(res, 200, { ok: true, latest });
          return;
        }

        const latest = await warmRuntimePreview(true);
        sendJson(res, 200, { ok: true, latest: latest || null });
        return;
      }

      if (req.url.startsWith('/api/runtime/debug') && req.method === 'GET') {
        const s = state.session;
        if (s?.running) {
          const latest = s.samples.length ? s.samples[s.samples.length - 1] : null;
          sendJson(res, 200, buildRuntimeDebugPayload(latest, true));
          return;
        }

        const latest = await warmRuntimePreview(true);
        sendJson(res, 200, buildRuntimeDebugPayload(latest, false));
        return;
      }

      if (req.url.startsWith('/api/meta') && req.method === 'GET') {
        const bridge = state.session?.samples?.length
          ? state.session.samples[state.session.samples.length - 1]?.sensorBridge
          : state.runtimePreview?.sensorBridge;
        sendJson(res, 200, { ...APP_META, port: state.port, sensorBridge: bridge || null });
        return;
      }

      if (req.url.startsWith('/api/session/start') && req.method === 'POST') {
        const body = await parseBody(req);
        const minutes = Math.max(3, Math.min(120, Number(body.durationMinutes) || 30));
        const ok = await startSession(minutes);
        if (!ok) {
          sendJson(res, 409, { ok: false, message: 'session_running' });
          return;
        }
        sendJson(res, 200, { ok: true, session: state.session });
        return;
      }

      if (req.url.startsWith('/api/session/stop') && req.method === 'POST') {
        const session = stopSession('manual');
        sendJson(res, 200, { ok: true, session });
        return;
      }

      if (req.url.startsWith('/api/session/status') && req.method === 'GET') {
        const s = state.session;
        if (!s) {
          if (!state.runtimePreview && !state.runtimePreviewPromise) {
            warmRuntimePreview(true).catch(() => {});
          }
          sendJson(res, 200, {
            running: false,
            hasSession: false,
            latest: state.runtimePreview || null,
          });
          return;
        }

        const elapsedSec = Math.round((Date.now() - new Date(s.startedAt).getTime()) / 1000);
        const remainingSec = s.running ? Math.max(0, s.durationMinutes * 60 - elapsedSec) : 0;
        const latest = s.samples.length ? s.samples[s.samples.length - 1] : null;

        sendJson(res, 200, {
          hasSession: true,
          running: s.running,
          id: s.id,
          startedAt: s.startedAt,
          endedAt: s.endedAt,
          durationMinutes: s.durationMinutes,
          samples: s.samples.length,
          elapsedSec,
          remainingSec,
          latest,
          analysis: s.analysis,
          reportFile: s.reportFile,
        });
        return;
      }

      if (req.url.startsWith('/api/session/report') && req.method === 'GET') {
        const s = state.session;
        if (!s) {
          sendJson(res, 404, { error: 'no_session' });
          return;
        }
        sendJson(res, 200, {
          id: s.id,
          startedAt: s.startedAt,
          endedAt: s.endedAt,
          running: s.running,
          reportFile: s.reportFile,
          analysis: s.analysis,
          samples: s.samples,
        });
        return;
      }


      if (req.url.startsWith('/api/ai/explain') && req.method === 'POST') {
        const body = await parseBody(req);
        const apiKey = String(body.apiKey || '').trim();
        const model = String(body.model || 'deepseek-reasoner').trim() || 'deepseek-reasoner';
        const language = String(body?.payload?.language || body.language || 'zh');
        const payload = body.payload || {};
        if (!apiKey) {
          sendJson(res, 400, { error: 'missing_api_key' });
          return;
        }
        const messages = buildAiExplainMessages({ language, payload });
        try {
          const textOut = await requestDeepSeekChat({ apiKey, model, messages });
          const files = writeAiExplainArtifacts(textOut);
          sendJson(res, 200, { ok: true, text: textOut, files });
        } catch (err) {
          sendJson(res, 502, { error: 'deepseek_failed', message: String(err?.message || err) });
        }
        return;
      }

      serveStatic(req, res);
    } catch (error) {
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, 500, { error: 'internal_error', message: String(error?.message || error) });
      } else {
        console.error('[ThinkPad Health] request_after_response_error:', error);
      }
    }
  });

  process.on('exit', clearRuntimeStateFile);
  process.on('SIGINT', () => {
    clearRuntimeStateFile();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    clearRuntimeStateFile();
    process.exit(0);
  });

  try {
    const port = await listenOnAvailablePort(server, DEFAULT_PORT, MAX_PORT_ATTEMPTS);
    console.log(`[ThinkPad Health] 检测服务已启动: http://127.0.0.1:${port}`);
    if (port !== DEFAULT_PORT) {
      console.log(`[ThinkPad Health] 默认端口 ${DEFAULT_PORT} 已被占用，已自动切换到 ${port}。`);
    }
    openBrowser(port);
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`[ThinkPad Health] 端口 ${DEFAULT_PORT}-${DEFAULT_PORT + MAX_PORT_ATTEMPTS - 1} 已被占用，请关闭冲突程序后重试。`);
      return;
    }
    console.error('[ThinkPad Health] 服务异常:', err);
  }
}

bootstrap();

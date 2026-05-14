async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  }
  if (!res.ok) throw new Error(data?.message || data?.error || `Request failed: ${res.status}`);
  return data;
}

const F = window.LiveFormat || {
  fmt: (v, suffix = '') => (v === null || v === undefined || v === '' ? '-' : `${v}${suffix}`),
  fmtFixed: (v, digits = 1, suffix = '') => {
    if (v === null || v === undefined || v === '') return '-';
    const n = Number(v);
    return Number.isFinite(n) ? `${n.toFixed(digits)}${suffix}` : '-';
  },
  one: (v) => (Array.isArray(v) ? (v[0] || {}) : (v || {})),
  toNum: (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; },
  formatGB: (bytes) => {
    const n = Number(bytes);
    return Number.isFinite(n) && n > 0 ? `${(n / (1024 ** 3)).toFixed(0)}GB` : null;
  },
  esc: (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  clipText: (text, max = 24) => {
    const s = String(text || '-');
    return s.length <= max ? s : `${s.slice(0, Math.max(4, max - 1))}…`;
  },
  classifyGpu: () => 'GPU',
  isVirtualGpu: () => false,
  detectDiskType: () => '-',
  computeStability: () => ({ level: '-', hit: 0 }),
  toChineseTime: (v) => String(v || '-'),
};

const EVENT_ID_HELP_ZH = window.EVENT_ID_HELP || {};
const EVENT_ID_HELP_EN = {
  14: 'Display or hardware-path warning. If frequent during black-screen windows, check GPU driver and hardware link.',
  17: 'WHEA corrected hardware error, commonly PCIe/GPU link jitter. Frequent bursts indicate hardware stability risk.',
  40: 'Power transition anomaly, often around sleep/wake path.',
  41: 'Unexpected shutdown/reboot marker, common after black-screen forced restart.',
  117: 'Graphics driver reset related event. Frequent occurrences suggest GPU/driver instability.',
  141: 'Common LiveKernelEvent graphics hardware error ID, often tied to black-screen/driver timeout.',
  566: 'Session transition info, usually non-root-cause in boot flow.',
  6008: 'Previous shutdown was unexpected, common after hang/black-screen forced reboot.',
  4101: 'Display driver timeout recovery (TDR), common clue for black-screen/flicker.',
};

const I18N = {
  zh: {
    appTitle: 'ThinkPad X1 健康诊断',
    subtitle: '启动后你正常办公即可，后台持续采样并自动给出诊断结论。',
    controlsTitle: '检测控制',
    settings: '设置',
    settingsDialogTitle: '设置',
    language: '语言',
    theme: '配色方案',
    font: '字体',
    heroMaskOpacity: '标题遮罩',
    sensorBridge: '传感器增强',
    sensorBridgeMissing: '未发现增强桥接',
    sensorBridgeReady: (name) => `已接入 ${name}`,
    sensorBridgeStarting: (name) => `正在尝试启动 ${name}`,
    sensorBridgeRunningNoWmi: (name) => `${name} 已运行，但未接入 WMI`,
    sensorBridgeLaunchFailed: (name) => `未能拉起 ${name}`,
    sensorBridgeDisabled: '已关闭增强桥接',
    sensorBridgeNoteAuto: '如果本机或工具目录存在 LibreHardwareMonitor / OpenHardwareMonitor，本工具会自动尝试接入。',
    sensorBridgeNoteMissing: (p) => `当前未找到桥接器。可把 LibreHardwareMonitor.exe 放到 ${p}`,
    sensorBridgeNoteReady: (p) => p ? `当前使用：${p}` : '当前已接入增强桥接。',
    sensorBridgeNoteRunningNoWmi: '桥接器已经运行，但当前还没看到 WMI 传感器输出。',
    sensorBridgeNoteStarting: '已发起自动启动，请稍等几秒后再刷新一次。',
    sensorBridgeNoteLaunchFailed: (p) => p ? `已发现桥接器，但自动拉起未成功。可手动运行：${p}` : '已发现桥接器，但自动拉起未成功。',
    aiExplain: '报告解读',
    aiExplainRunning: '正在解读报告...',
    aiExplainEmptyKey: '请先在设置中填写 DeepSeek Key',
    aiExplainNoSession: '尚未开始检测，无法解读。请先点击“开始自动检测”。',
    aiExplainNotEnough: (m) => `当前采样不足，建议至少检测 ${m} 分钟后再解读。`,
    save: '保存',
    saveOk: '设置已保存',
    saveFail: '保存失败',
    aiExplainFail: (m) => `AI 解读失败（${m}）`,
    start: '开始自动检测',
    running: '正在检测…',
    stop: '结束检测生成报告',
    duration: '检测时长（分钟）',
    baseTitle: '基础信息',
    liveTitle: '实时状态',
    findingsTitle: '初步诊断',
    refresh: '刷新',
    copy: '一键复制',
    close: '关闭',
    eventsTitle: (d) => `突发黑屏事件（最近 ${d} 天）`,
    colTime: '时间',
    colId: 'ID',
    colProvider: '来源',
    colLevel: '级别',
    colSummary: '摘要',
    statusReady: '状态：准备就绪',
    statusAutoLoading: '状态：正在自动加载基础信息...',
    statusStarting: '状态：正在启动检测...',
    statusRefreshing: '状态：正在刷新基础信息...',
    statusLiveRefreshing: '状态：正在刷新实时状态...',
    statusRunning: (s, r) => `状态：检测中（采样 ${s} 次，剩余 ${r}）`,
    statusEnded: (s) => `状态：已结束（采样 ${s} 次）`,
    statusApiErr: (m) => `状态：接口异常（${m}）`,
    statusStartErr: (m) => `状态：启动失败（${m}）`,
    statusStopErr: (m) => `状态：结束失败（${m}）`,
    statusRefreshErr: (m) => `状态：刷新失败（${m}）`,
    statusNoEvents: '状态：暂无可查看的黑屏事件数据',
    statusCopyOk: '状态：黑屏事件已复制到剪贴板',
    statusCopyFail: '状态：复制失败，请检查浏览器权限',
    statusCollectLimited: (reason) => `状态：基础信息读取受限${reason ? `（${reason}）` : ''}`,
    findingWaitTitle: '等待检测',
    findingWaitDetail: '开始检测并运行一段时间后会给出结论。',
    reportSaved: (p) => `报告已生成：${p}`,
    eventsMeta: (days, total, dedupHint) => `近 ${days} 天，共 ${total} 条异常事件${dedupHint}`,
    dedupHint: (n) => `（已合并重复 ${n} 条）`,
    dedupTag: (n) => `重复${n}次`,
    noReadableSummary: '该事件没有可读摘要（驱动未返回消息文本）。',
    idFallback: '该ID为系统事件代码，需结合来源与消息文本判断。',
    viewEvents: (n) => `查看${n}条`,
    none: '暂无',
    deviceDesktop: '台式机',
    deviceLaptop: '笔记本',
    labels: {
      device: '设备', cpu: 'CPU', memory: '内存', memBrand: '内存品牌', gpu: '显卡', disk: '硬盘', diskUsage: '硬盘空间', system: '系统',
      battery: '电池健康', stability: '稳定性', incidents: '突发黑屏事件（近14天)',
      status: '状态', cpuUsage: 'CPU占用', cpuFreq: 'CPU频率', memUsage: '内存占用', memAvail: '可用内存', diskBusy: '磁盘忙碌',
      temp: '温控', fan: '风扇', diskLatency: '磁盘延迟', commitUsage: '内存紧张度', powerMode: '电源模式', highMem: '高内存进程', highCommit: '内存拖累进程', highCpuNow: '高CPU进程(瞬时%)', highCpuCum: '高CPU进程(累计秒)', highIoNow: '高磁盘进程(MB/s)',
    },
    riskText: (level, days, hit) => `风险${level}（近${days}天关键事件${hit}条）`,
    riskUnknown: '风险未知（日志读取失败）',
    healthPrefix: '健康',
    batteryNoneDesktop: '台式机（无电池）',
    noGpu: '未检测到有效物理显卡',
    noSamples: '暂无采样数据，启动检测后会自动刷新',
    noBusy: '无明显高占用',
    noCommitOwner: '更像是多个后台一起占着内存，不像单个程序特别夸张',
    cDriveUnknown: '未识别C盘物理盘',
    thermalUnavailable: '不可读(驱动/权限限制)',
    fanUnavailable: '不可读(EC/驱动限制)',
    temperatureSourceLabel: {
      'lhm-cpu-temp': 'CPU温度',
      'lhm-gpu-temp': 'GPU温度',
      'lhm-temp': '传感器温度',
      'ohm-cpu-temp': 'CPU温度',
      'ohm-gpu-temp': 'GPU温度',
      'ohm-temp': '传感器温度',
      'acpi-thermal-zone': '系统温区',
      'nvidia-smi-temp': 'GPU温度',
    },
    temperatureAttemptLabel: {
      'lhm-cpu-temp': 'LibreHardwareMonitor',
      'lhm-gpu-temp': 'LibreHardwareMonitor',
      'lhm-temp': 'LibreHardwareMonitor',
      'ohm-cpu-temp': 'OpenHardwareMonitor',
      'ohm-gpu-temp': 'OpenHardwareMonitor',
      'ohm-temp': 'OpenHardwareMonitor',
      'hardware-monitor-bridge-miss': '硬件监控桥',
      'acpi-thermal-zone': 'ACPI温区',
      'acpi-thermal-zone-miss': 'ACPI温区',
      'nvidia-smi-temp': 'NVIDIA驱动接口',
      'nvidia-smi-miss': 'NVIDIA驱动接口',
      'nvidia-smi-missing': 'NVIDIA驱动接口',
      'wmic_temperature_unavailable': 'WMIC温度接口',
      'node_runtime_no_temperature_source': 'Node本地接口',
      'main_runtime_script_unavailable': 'PowerShell主采集',
    },
    fanSourceLabel: {
      'nvidia-smi-fan': 'GPU风扇',
      'win32-fan': '系统风扇',
    },
    fanAttemptLabel: {
      'nvidia-smi-fan': 'NVIDIA驱动接口',
      'nvidia-smi-miss': 'NVIDIA驱动接口',
      'nvidia-smi-missing': 'NVIDIA驱动接口',
      'win32-fan': 'Win32_Fan',
      'win32-fan-miss': 'Win32_Fan',
      'wmic_fan_unavailable': 'WMIC风扇接口',
      'node_runtime_no_fan_source': 'Node本地接口',
      'main_runtime_script_unavailable': 'PowerShell主采集',
    },
    themes: {
      verdant: '雾岭青', dark: '夜幕黑', navy: '咨询蓝', amber: '秋金橙', pink: '猛男粉',
    },
    fonts: {
      sans: '雅黑',
      serif: '等线',
      song: '宋体',
    },
    langNames: { zh: '中文', en: 'English' },
    findingCode: {
      graphics_stability_risk: { title: '\u5b58\u5728\u9ed1\u5c4f\u6216\u663e\u5361\u7a33\u5b9a\u6027\u98ce\u9669', detail: '\u65e5\u5fd7\u91cc\u540c\u65f6\u51fa\u73b0\u663e\u5361\u5f02\u5e38\u548c\u5f02\u5e38\u5173\u673a/\u91cd\u542f\u8bb0\u5f55\uff0c\u5efa\u8bae\u4f18\u5148\u6392\u67e5\u663e\u5361\u9a71\u52a8\u3001\u4f9b\u7535\u548c\u94fe\u8def\u7a33\u5b9a\u6027\u3002' },
      graphics_warning_history: { title: '\u68c0\u6d4b\u5230\u663e\u5361\u76f8\u5173\u5f02\u5e38\u8bb0\u5f55', detail: '\u8fd1\u671f\u51fa\u73b0\u8fc7\u663e\u5361\u6216\u663e\u793a\u94fe\u8def\u5f02\u5e38\uff0c\u5efa\u8bae\u7ee7\u7eed\u7ed3\u5408\u590d\u73b0\u573a\u666f\u590d\u6d4b\u3002' },
      pcie_hardware_warning: { title: '\u5b58\u5728\u8f83\u5bc6\u96c6\u7684\u786c\u4ef6\u7ea0\u9519\u8bb0\u5f55', detail: 'WHEA/PCIe \u7ea0\u9519\u4e8b\u4ef6\u504f\u591a\uff0c\u5efa\u8bae\u6392\u67e5\u663e\u5361\u94fe\u8def\u3001PCIe \u8bbe\u5907\u548c\u4e3b\u677f\u7a33\u5b9a\u6027\u3002' },
      thermal_throttling_suspected: { title: '疑似热降频', detail: '检测到高负载下频率明显低于峰值，可能影响Excel与系统响应。' },
      disk_bottleneck: { title: '磁盘瓶颈明显', detail: '监测到磁盘忙碌度高位持续，可能导致文件夹与Excel加载转圈。' },
      memory_pressure: { title: '内存压力偏高', detail: '内存使用率长期高位，可能导致分页和卡顿。' },
      commit_pressure_high: { title: '系统内存开始发紧', detail: '系统可周转的内存余地长期偏紧。就算单个高内存进程不夸张，也可能是多个后台、浏览器标签页或常驻软件一起把机器拖慢了。' },
      battery_degraded: { title: '电池衰减较明显', detail: '电池健康较低，建议进一步检查电池与散热。' },
      battery_degraded_moderate: { title: '电池存在一定衰减', detail: '电池存在衰减，建议持续观察。' },
      no_major_issue_detected: { title: '未发现显著单点瓶颈', detail: '本轮采样未触发高置信度异常，可延长时长复测。' },
    },
  },
  en: {
    appTitle: 'ThinkPad X1 Health Diagnostics',
    subtitle: 'Work as usual after start; background sampling keeps running and outputs diagnosis automatically.',
    controlsTitle: 'Detection Controls',
    settings: 'Settings',
    settingsDialogTitle: 'Settings',
    language: 'Language',
    theme: 'Theme',
    font: 'Font',
    heroMaskOpacity: 'Title Mask',
    sensorBridge: 'Sensor Bridge',
    sensorBridgeMissing: 'No enhanced bridge found',
    sensorBridgeReady: (name) => `${name} connected`,
    sensorBridgeStarting: (name) => `Starting ${name}`,
    sensorBridgeRunningNoWmi: (name) => `${name} is running but WMI is not visible`,
    sensorBridgeLaunchFailed: (name) => `Could not start ${name}`,
    sensorBridgeDisabled: 'Enhanced bridge disabled',
    sensorBridgeNoteAuto: 'If LibreHardwareMonitor / OpenHardwareMonitor exists locally or in the tool folder, the app will try to attach automatically.',
    sensorBridgeNoteMissing: (p) => `No bridge was found yet. You can place LibreHardwareMonitor.exe at ${p}`,
    sensorBridgeNoteReady: (p) => p ? `Current path: ${p}` : 'Enhanced bridge is connected.',
    sensorBridgeNoteRunningNoWmi: 'The bridge process is running, but no WMI sensor output is visible yet.',
    sensorBridgeNoteStarting: 'An auto-start was attempted. Wait a few seconds and refresh again.',
    sensorBridgeNoteLaunchFailed: (p) => p ? `A bridge file was found, but auto-start failed. Try opening it manually: ${p}` : 'A bridge file was found, but auto-start failed.',
    aiExplain: 'Report Insight',
    aiExplainRunning: 'Reading the report...',
    aiExplainEmptyKey: 'Please fill DeepSeek key in Settings first',
    aiExplainNoSession: 'No detection session yet. Start auto detection first.',
    aiExplainNotEnough: (m) => `Not enough data yet. Please run at least ${m} minutes before explanation.`,
    save: 'Save',
    saveOk: 'Settings saved',
    saveFail: 'Save failed',
    aiExplainFail: (m) => `AI explanation failed (${m})`,
    start: 'Start Auto Detection',
    running: 'Detecting…',
    stop: 'Stop & Generate Report',
    duration: 'Duration (min)',
    baseTitle: 'Basic Info',
    liveTitle: 'Live Status',
    findingsTitle: 'Initial Diagnosis',
    refresh: 'Refresh',
    copy: 'Copy All',
    close: 'Close',
    eventsTitle: (d) => `Black-screen Incidents (Last ${d} Days)`,
    colTime: 'Time',
    colId: 'ID',
    colProvider: 'Source',
    colLevel: 'Level',
    colSummary: 'Summary',
    statusReady: 'Status: Ready',
    statusAutoLoading: 'Status: Auto loading basic info...',
    statusStarting: 'Status: Starting detection...',
    statusRefreshing: 'Status: Refreshing basic info...',
    statusLiveRefreshing: 'Status: Refreshing live status...',
    statusRunning: (s, r) => `Status: Running (${s} samples, ${r} left)`,
    statusEnded: (s) => `Status: Ended (${s} samples)`,
    statusApiErr: (m) => `Status: API error (${m})`,
    statusStartErr: (m) => `Status: Start failed (${m})`,
    statusStopErr: (m) => `Status: Stop failed (${m})`,
    statusRefreshErr: (m) => `Status: Refresh failed (${m})`,
    statusNoEvents: 'Status: No incident data available',
    statusCopyOk: 'Status: Incidents copied to clipboard',
    statusCopyFail: 'Status: Copy failed, please check browser permission',
    statusCollectLimited: (reason) => `Status: Basic info limited${reason ? ` (${reason})` : ''}`,
    findingWaitTitle: 'Waiting',
    findingWaitDetail: 'Start detection and run for a while to get diagnosis.',
    reportSaved: (p) => `Report generated: ${p}`,
    eventsMeta: (days, total, dedupHint) => `Last ${days} days, ${total} abnormal events${dedupHint}`,
    dedupHint: (n) => ` (merged ${n} duplicates)`,
    dedupTag: (n) => `x${n}`,
    noReadableSummary: 'No readable message for this event (driver returned empty text).',
    idFallback: 'System event ID; interpret together with source and message text.',
    viewEvents: (n) => `View ${n}`,
    none: 'None',
    deviceDesktop: 'Desktop',
    deviceLaptop: 'Laptop',
    labels: {
      device: 'Device', cpu: 'CPU', memory: 'Memory', memBrand: 'Memory Brand', gpu: 'GPU', disk: 'Disk', diskUsage: 'Disk Space', system: 'System',
      battery: 'Battery Health', stability: 'Stability', incidents: 'Black-screen Incidents (14d)',
      status: 'Status', cpuUsage: 'CPU Usage', cpuFreq: 'CPU Frequency', memUsage: 'Memory Usage', memAvail: 'Available Memory', diskBusy: 'Disk Busy',
      temp: 'Thermal', fan: 'Fan', diskLatency: 'Disk Latency', commitUsage: 'Memory Tightness', powerMode: 'Power Mode', highMem: 'Top Memory Processes', highCommit: 'Likely Memory Draggers', highCpuNow: 'Top CPU (Instant %)', highCpuCum: 'Top CPU (Cumulative s)', highIoNow: 'Top Disk I/O (MB/s)',
    },
    riskText: (level, days, hit) => `Risk ${level} (${hit} key events / ${days}d)`,
    riskUnknown: 'Risk unknown (log read failed)',
    healthPrefix: 'Health',
    batteryNoneDesktop: 'Desktop (No Battery)',
    noGpu: 'No physical GPU detected',
    noSamples: 'No samples yet. It will auto-refresh after detection starts.',
    noBusy: 'No obvious heavy process',
    noCommitOwner: 'Looks more like many background apps together than one huge process',
    cDriveUnknown: 'C-drive physical disk unknown',
    thermalUnavailable: 'Not readable (driver/permission)',
    fanUnavailable: 'Not readable (EC/driver limits)',
    temperatureSourceLabel: {
      'lhm-cpu-temp': 'CPU Temp',
      'lhm-gpu-temp': 'GPU Temp',
      'lhm-temp': 'Sensor Temp',
      'ohm-cpu-temp': 'CPU Temp',
      'ohm-gpu-temp': 'GPU Temp',
      'ohm-temp': 'Sensor Temp',
      'acpi-thermal-zone': 'System thermal zone',
      'nvidia-smi-temp': 'GPU Temp',
    },
    temperatureAttemptLabel: {
      'lhm-cpu-temp': 'LibreHardwareMonitor',
      'lhm-gpu-temp': 'LibreHardwareMonitor',
      'lhm-temp': 'LibreHardwareMonitor',
      'ohm-cpu-temp': 'OpenHardwareMonitor',
      'ohm-gpu-temp': 'OpenHardwareMonitor',
      'ohm-temp': 'OpenHardwareMonitor',
      'hardware-monitor-bridge-miss': 'hardware-monitor bridge',
      'acpi-thermal-zone': 'ACPI thermal zone',
      'acpi-thermal-zone-miss': 'ACPI thermal zone',
      'nvidia-smi-temp': 'NVIDIA driver path',
      'nvidia-smi-miss': 'NVIDIA driver path',
      'nvidia-smi-missing': 'NVIDIA driver path',
      'wmic_temperature_unavailable': 'WMIC temperature path',
      'node_runtime_no_temperature_source': 'Node local runtime',
      'main_runtime_script_unavailable': 'PowerShell main runtime',
    },
    fanSourceLabel: {
      'nvidia-smi-fan': 'GPU Fan',
      'win32-fan': 'System Fan',
    },
    fanAttemptLabel: {
      'nvidia-smi-fan': 'NVIDIA driver path',
      'nvidia-smi-miss': 'NVIDIA driver path',
      'nvidia-smi-missing': 'NVIDIA driver path',
      'win32-fan': 'Win32_Fan',
      'win32-fan-miss': 'Win32_Fan',
      'wmic_fan_unavailable': 'WMIC fan path',
      'node_runtime_no_fan_source': 'Node local runtime',
      'main_runtime_script_unavailable': 'PowerShell main runtime',
    },
    themes: {
      verdant: 'Verdant', dark: 'Midnight', navy: 'Navy', amber: 'Amber', pink: 'Pink',
    },
    fonts: {
      sans: 'Yahei',
      serif: 'DengXian',
      song: 'Song',
    },
    langNames: { zh: 'Chinese', en: 'English' },
    findingCode: {
      graphics_stability_risk: { title: 'Graphics Stability Risk', detail: 'Graphics-related errors and abnormal shutdown records appeared together, pointing to GPU/driver/link instability risk.' },
      graphics_warning_history: { title: 'Graphics Warning History', detail: 'Recent logs contain graphics or display-path anomalies; recheck GPU driver and display path during repro.' },
      pcie_hardware_warning: { title: 'Dense Hardware Corrected Errors', detail: 'Frequent WHEA/PCIe corrected errors suggest link or device stability issues worth checking.' },
      thermal_throttling_suspected: { title: 'Thermal Throttling Suspected', detail: 'CPU frequency dropped notably under load, likely impacting responsiveness.' },
      disk_bottleneck: { title: 'Disk Bottleneck', detail: 'Disk busy stayed high for long spans, likely causing loading delays.' },
      memory_pressure: { title: 'Memory Pressure', detail: 'Memory usage remained high, paging-related lag may occur.' },
      commit_pressure_high: { title: 'System Memory Stayed Tight', detail: 'The system had less spare memory room than it looked like. Even if no single process looked huge, many background apps or browser tabs could still make the machine feel heavy.' },
      battery_degraded: { title: 'Battery Degradation (High)', detail: 'Battery health appears low; check battery and thermals.' },
      battery_degraded_moderate: { title: 'Battery Degradation (Moderate)', detail: 'Battery degradation observed; continue monitoring.' },
      no_major_issue_detected: { title: 'No Major Single Bottleneck', detail: 'No high-confidence anomaly this run; consider a longer stress session.' },
    },
  },
};

const THEME_KEYS = ['verdant', 'dark', 'navy', 'amber', 'pink'];
const LANG_KEYS = ['zh', 'en'];
const FONT_KEYS = ['sans', 'serif', 'song'];
const AI_MIN_MINUTES = 10;
const AI_MIN_SECONDS = AI_MIN_MINUTES * 60;
const AI_MIN_SAMPLES = 30;
const HERO_MASK_DEFAULT_OPACITY = 75;
const HERO_MASK_SCROLL_DISTANCE = 92;
const IS_DESKTOP_APP = new URLSearchParams(window.location.search).get('desktop') === '1';
const DESKTOP_THEME_RESET_KEY = 'tp_desktop_theme_reset_v1';

function clampHeroMaskOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return HERO_MASK_DEFAULT_OPACITY;
  return Math.max(0, Math.min(100, Math.round(n)));
}

const settings = {
  lang: localStorage.getItem('tp_lang') || 'zh',
  theme: localStorage.getItem('tp_theme') || 'navy',
  font: localStorage.getItem('tp_font') || 'sans',
  heroMaskOpacity: clampHeroMaskOpacity(localStorage.getItem('tp_hero_mask_opacity') ?? HERO_MASK_DEFAULT_OPACITY),
};
if (!LANG_KEYS.includes(settings.lang)) settings.lang = 'zh';
if (!THEME_KEYS.includes(settings.theme)) settings.theme = 'navy';
if (!FONT_KEYS.includes(settings.font)) settings.font = 'sans';
if (IS_DESKTOP_APP && localStorage.getItem(DESKTOP_THEME_RESET_KEY) !== '1') {
  settings.theme = 'navy';
  localStorage.setItem('tp_theme', 'navy');
  localStorage.setItem(DESKTOP_THEME_RESET_KEY, '1');
}

const aiConfig = {
  apiKey: localStorage.getItem('tp_ds_key') || '',
};

function tr() {
  return I18N[settings.lang] || I18N.zh;
}

function t(key, ...args) {
  const dic = tr();
  const val = dic[key];
  if (typeof val === 'function') return val(...args);
  return val ?? key;
}

const els = {
  mainTitle: document.getElementById('mainTitle'),
  subtitle: document.getElementById('subtitle'),
  controlsTitle: document.getElementById('controlsTitle'),
  settingsBtn: document.getElementById('settingsBtn'),
  settingsModal: document.getElementById('settingsModal'),
  settingsModalTitle: document.getElementById('settingsModalTitle'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  langLabel: document.getElementById('langLabel'),
  themeLabel: document.getElementById('themeLabel'),
  fontLabel: document.getElementById('fontLabel'),
  heroMaskLabel: document.getElementById('heroMaskLabel'),
  heroMaskOpacity: document.getElementById('heroMaskOpacity'),
  heroMaskValue: document.getElementById('heroMaskValue'),
  sensorBridgeLabel: document.getElementById('sensorBridgeLabel'),
  sensorBridgeStatus: document.getElementById('sensorBridgeStatus'),
  sensorBridgeNote: document.getElementById('sensorBridgeNote'),
  apiKeyLabel: document.getElementById('apiKeyLabel'),
  dsApiKeyInput: document.getElementById('dsApiKeyInput'),
  saveAiSettingsBtn: document.getElementById('saveAiSettingsBtn'),
  langGroup: document.getElementById('langGroup'),
  themeGroup: document.getElementById('themeGroup'),
  fontGroup: document.getElementById('fontGroup'),
  duration: document.getElementById('duration'),
  durationLabel: document.getElementById('durationLabel'),
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  liveRefreshBtn: document.getElementById('liveRefreshBtn'),
  statusLine: document.getElementById('statusLine'),
  baseTitle: document.getElementById('baseTitle'),
  liveTitle: document.getElementById('liveTitle'),
  findingsTitle: document.getElementById('findingsTitle'),
  baseInfo: document.getElementById('baseInfo'),
  liveInfo: document.getElementById('liveInfo'),
  findings: document.getElementById('findings'),
  aiExplainBtn: document.getElementById('aiExplainBtn'),
  aiExplainBox: document.getElementById('aiExplainBox'),
  reportPath: document.getElementById('reportPath'),
  basePanel: document.getElementById('basePanel'),
  livePanel: document.getElementById('livePanel'),
  eventsModal: document.getElementById('eventsModal'),
  eventsTitle: document.getElementById('eventsTitle'),
  eventsMeta: document.getElementById('eventsMeta'),
  eventsTableBody: document.getElementById('eventsTableBody'),
  copyEventsBtn: document.getElementById('copyEventsBtn'),
  closeEventsBtn: document.getElementById('closeEventsBtn'),
  colTime: document.getElementById('colTime'),
  colId: document.getElementById('colId'),
  colProvider: document.getElementById('colProvider'),
  colLevel: document.getElementById('colLevel'),
  colSummary: document.getElementById('colSummary'),
};

let cachedSystem = null;
let cachedStatus = null;
let cachedAiExplainFiles = null;
let floatingTip = null;
let activeHelpBadge = null;
let floatingTipHovered = false;
let floatingTipHideTimer = null;
let lastLiveMetricValues = {};
let heroMaskPreview = false;
let heroMaskPreviewTimer = null;

function updateHeroMask() {
  const scrollProgress = Math.max(0, Math.min(1, window.scrollY / HERO_MASK_SCROLL_DISTANCE));
  const previewProgress = heroMaskPreview ? 1 : 0;
  const alpha = (settings.heroMaskOpacity / 100) * Math.max(scrollProgress, previewProgress);
  document.documentElement.style.setProperty('--hero-mask-alpha', alpha.toFixed(3));
  document.body.classList.toggle('hero-mask-on', alpha > 0.01);
}

function beginHeroMaskPreview() {
  heroMaskPreview = true;
  updateHeroMask();
}

function scheduleHeroMaskPreviewEnd(delay = 900) {
  clearTimeout(heroMaskPreviewTimer);
  heroMaskPreviewTimer = setTimeout(() => {
    heroMaskPreview = false;
    updateHeroMask();
  }, delay);
}

function applyHeroMaskOpacity({ preview = false } = {}) {
  settings.heroMaskOpacity = clampHeroMaskOpacity(settings.heroMaskOpacity);
  localStorage.setItem('tp_hero_mask_opacity', String(settings.heroMaskOpacity));
  if (els.heroMaskOpacity) {
    els.heroMaskOpacity.value = String(settings.heroMaskOpacity);
    els.heroMaskOpacity.style.setProperty('--mask-range-fill', `${settings.heroMaskOpacity}%`);
  }
  if (els.heroMaskValue) {
    els.heroMaskValue.textContent = `${settings.heroMaskOpacity}%`;
  }
  if (preview) {
    beginHeroMaskPreview();
    scheduleHeroMaskPreviewEnd();
  } else {
    updateHeroMask();
  }
}

function getSensorBridgeDisplay(metric) {
  const bridge = metric?.sensorBridge || null;
  const helperName = String(bridge?.helper || 'LibreHardwareMonitor').trim() || 'LibreHardwareMonitor';
  const preferredPath = String(bridge?.preferredDropPath || '').trim();
  const pathText = String(bridge?.path || '').trim();
  const status = String(bridge?.status || '').trim();

  if (status === 'ready') {
    return {
      summary: t('sensorBridgeReady', helperName),
      note: '',
      title: pathText || helperName,
    };
  }
  if (status === 'starting') {
    return {
      summary: t('sensorBridgeStarting', helperName),
      note: '',
      title: pathText || helperName,
    };
  }
  if (status === 'running-no-wmi') {
    return {
      summary: t('sensorBridgeRunningNoWmi', helperName),
      note: '',
      title: pathText || helperName,
    };
  }
  if (status === 'launch-failed') {
    return {
      summary: t('sensorBridgeLaunchFailed', helperName),
      note: '',
      title: pathText || preferredPath || helperName,
    };
  }
  if (status === 'disabled') {
    return {
      summary: t('sensorBridgeDisabled'),
      note: '',
      title: '',
    };
  }
  if (status === 'missing') {
    return {
      summary: t('sensorBridgeMissing'),
      note: '',
      title: preferredPath || '',
    };
  }
  return {
    summary: t('sensorBridgeMissing'),
    note: '',
    title: preferredPath || '',
  };
}

function renderSensorBridgeStatus(metric) {
  if (!els.sensorBridgeStatus || !els.sensorBridgeNote) {
    return;
  }
  const display = getSensorBridgeDisplay(metric);
  els.sensorBridgeStatus.textContent = display.summary;
  els.sensorBridgeStatus.title = display.title || display.summary;
  els.sensorBridgeNote.textContent = display.note || '';
  els.sensorBridgeNote.title = display.note ? (display.title || display.note) : '';
  els.sensorBridgeNote.classList.toggle('hidden', !display.note);
}

function applyTheme() {
  document.body.setAttribute('data-theme', settings.theme);
  localStorage.setItem('tp_theme', settings.theme);
  updateSettingButtons();
  syncHeroFixedLayout();
}

function applyFont() {
  document.body.setAttribute('data-font', settings.font);
  localStorage.setItem('tp_font', settings.font);
  updateSettingButtons();
  syncHeroFixedLayout();
}

function applyLanguage() {
  document.documentElement.lang = settings.lang === 'zh' ? 'zh-CN' : 'en';
  localStorage.setItem('tp_lang', settings.lang);
  renderStaticTexts();
  updateSettingButtons();
  if (cachedSystem) renderSystem(cachedSystem);
  if (cachedStatus) {
    renderLive(cachedStatus);
    renderFindings(cachedStatus);
    updateStatusLine(cachedSystem, cachedStatus, null);
  }
  syncHeroFixedLayout();
}

function renderStaticTexts() {
  const dic = tr();
  document.title = dic.appTitle;
  if (els.mainTitle) els.mainTitle.textContent = dic.appTitle;
  if (els.subtitle) els.subtitle.textContent = dic.subtitle;
  if (els.controlsTitle) els.controlsTitle.textContent = dic.controlsTitle;
  if (els.settingsBtn) els.settingsBtn.textContent = dic.settings;
  if (els.settingsModalTitle) els.settingsModalTitle.textContent = dic.settingsDialogTitle;
  if (els.closeSettingsBtn) els.closeSettingsBtn.textContent = dic.close;
  if (els.langLabel) els.langLabel.textContent = dic.language;
  if (els.themeLabel) els.themeLabel.textContent = dic.theme;
  if (els.fontLabel) els.fontLabel.textContent = dic.font;
  if (els.heroMaskLabel) els.heroMaskLabel.textContent = dic.heroMaskOpacity;
  if (els.heroMaskOpacity) els.heroMaskOpacity.setAttribute('aria-label', dic.heroMaskOpacity);
  if (els.sensorBridgeLabel) els.sensorBridgeLabel.textContent = dic.sensorBridge;
  if (els.apiKeyLabel) els.apiKeyLabel.textContent = 'DeepSeek API Key';
  if (els.saveAiSettingsBtn) els.saveAiSettingsBtn.textContent = dic.save;
  if (els.durationLabel) els.durationLabel.textContent = dic.duration;
  if (els.stopBtn) els.stopBtn.textContent = dic.stop;
  if (els.baseTitle) els.baseTitle.textContent = dic.baseTitle;
  if (els.liveTitle) els.liveTitle.textContent = dic.liveTitle;
  if (els.liveRefreshBtn) els.liveRefreshBtn.textContent = dic.refresh;
  if (els.findingsTitle) els.findingsTitle.textContent = dic.findingsTitle;
  if (els.aiExplainBtn) els.aiExplainBtn.textContent = dic.aiExplain;
  if (els.copyEventsBtn) els.copyEventsBtn.textContent = dic.copy;
  if (els.closeEventsBtn) els.closeEventsBtn.textContent = dic.close;
  if (els.colTime) els.colTime.textContent = dic.colTime;
  if (els.colId) els.colId.textContent = dic.colId;
  if (els.colProvider) els.colProvider.textContent = dic.colProvider;
  if (els.colLevel) els.colLevel.textContent = dic.colLevel;
  if (els.colSummary) els.colSummary.textContent = dic.colSummary;

  if (els.langGroup) {
    [...els.langGroup.querySelectorAll('[data-lang]')].forEach((btn) => {
      const lang = btn.getAttribute('data-lang');
      btn.textContent = dic.langNames[lang] || lang;
    });
  }
  if (els.themeGroup) {
    [...els.themeGroup.querySelectorAll('[data-theme]')].forEach((btn) => {
      const key = btn.getAttribute('data-theme');
      btn.innerHTML = `<span class="theme-dot dot-${key}"></span>${dic.themes[key] || key}`;
    });
  }
  if (els.fontGroup) {
    [...els.fontGroup.querySelectorAll('[data-font]')].forEach((btn) => {
      const key = btn.getAttribute('data-font');
      btn.textContent = dic.fonts[key] || key;
    });
  }

  updateControls(cachedStatus || { running: false });
  renderSensorBridgeStatus(cachedStatus?.latest || null);
  updateAiExplainVisibility();
}

function updateSettingButtons() {
  if (els.langGroup) {
    [...els.langGroup.querySelectorAll('[data-lang]')].forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-lang') === settings.lang);
    });
  }
  if (els.themeGroup) {
    [...els.themeGroup.querySelectorAll('[data-theme]')].forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-theme') === settings.theme);
    });
  }
  if (els.fontGroup) {
    [...els.fontGroup.querySelectorAll('[data-font]')].forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-font') === settings.font);
    });
  }
}

function kv(label, value) {
  const safe = String(value ?? '-');
  return `<div class="kv-item"><b>${label}</b><span title="${safe}">${safe}</span></div>`;
}

function kvHelp(label, value, helpText, helpKey) {
  const safe = String(value ?? '-');
  const help = F.esc(String(helpText || '')).replace(/\n/g, '<br>');
  return `<div class="kv-item"><b>${label}<button type="button" class="help-badge" data-help-key="${F.esc(helpKey || '')}" data-tip="${help}" aria-label="${F.esc(`${label}说明`)}">?</button></b><span title="${safe}">${safe}</span></div>`;
}

function kvRich(label, html, titleText = '', className = '') {
  const title = String(titleText || '').trim();
  const titleAttr = title ? ` title="${F.esc(title)}"` : '';
  const cls = className ? ` kv-rich ${className}` : ' kv-rich';
  return `<div class="kv-item${cls}"><b>${label}</b><span${titleAttr}>${html}</span></div>`;
}

function metric(label, value) {
  const safe = String(value ?? '-');
  return `<div class="metric"><b>${label}</b><span title="${safe}">${safe}</span></div>`;
}

function metricHelp(label, value, helpText, helpKey, changed = false) {
  const safe = String(value ?? '-');
  const help = F.esc(String(helpText || '')).replace(/\n/g, '<br>');
  const valueClass = changed ? 'metric-value metric-value-updated' : 'metric-value';
  return `<div class="metric"><b>${label}<button type="button" class="help-badge" data-help-key="${F.esc(helpKey || '')}" data-tip="${help}" aria-label="${F.esc(`${label}说明`)}">?</button></b><span class="${valueClass}" title="${safe}">${safe}</span></div>`;
}

function getTemperatureReading(sample) {
  const nextValue = F.toNum(sample?.temperatureValue);
  if (nextValue !== null && nextValue > 0) {
    return {
      value: nextValue,
      unit: sample?.temperatureUnit || null,
      source: sample?.temperatureSource || null,
      reason: sample?.temperatureReason || null,
    };
  }
  const legacyValue = F.toNum(sample?.fanValue);
  const legacySource = String(sample?.fanSource || '');
  if (legacyValue !== null && legacyValue > 0 && ((String(sample?.fanUnit || '').toUpperCase() === 'C') || legacySource.includes('temp'))) {
    return {
      value: legacyValue,
      unit: sample?.fanUnit || null,
      source: sample?.fanSource || null,
      reason: sample?.temperatureReason || null,
    };
  }
  return {
    value: null,
    unit: null,
    source: null,
    reason: sample?.temperatureReason || null,
  };
}

function getFanReading(sample) {
  const nextValue = F.toNum(sample?.fanSpeedValue);
  if (nextValue !== null && nextValue > 0) {
    return {
      value: nextValue,
      unit: sample?.fanSpeedUnit || null,
      source: sample?.fanSpeedSource || null,
      reason: sample?.fanSpeedReason || null,
    };
  }
  const legacyValue = F.toNum(sample?.fanValue);
  const legacySource = String(sample?.fanSource || '');
  if (legacyValue !== null && legacyValue > 0 && ['nvidia-smi-fan', 'win32-fan'].includes(legacySource)) {
    return {
      value: legacyValue,
      unit: sample?.fanUnit || null,
      source: sample?.fanSource || null,
      reason: sample?.fanSpeedReason || null,
    };
  }
  return {
    value: null,
    unit: null,
    source: null,
    reason: sample?.fanSpeedReason || null,
  };
}

function formatSensorReading(reading, unavailableText, sourceMap) {
  if (!Number.isFinite(Number(reading?.value)) || Number(reading?.value) <= 0) {
    return unavailableText;
  }
  const sourceLabel = sourceMap[reading?.source] || '';
  const valueText = `${Number(reading.value).toFixed(1)}${reading?.unit || ''}`;
  return sourceLabel ? `${valueText} (${sourceLabel})` : valueText;
}

function formatAttemptSummary(attempts, attemptMap) {
  const labels = [...new Set((Array.isArray(attempts) ? attempts : [])
    .map((item) => attemptMap[String(item || '').trim()] || '')
    .filter(Boolean))];
  if (!labels.length) {
    return '';
  }
  return settings.lang === 'en' ? labels.join(', ') : labels.join('、');
}

function formatTemperatureValue(sample) {
  return formatSensorReading(
    getTemperatureReading(sample),
    t('thermalUnavailable'),
    tr().temperatureSourceLabel || tr().thermalSourceLabel || {},
  );
}

function formatFanValue(sample) {
  return formatSensorReading(
    getFanReading(sample),
    t('fanUnavailable'),
    tr().fanSourceLabel || {},
  );
}

function formatThermalCardValue(sample) {
  const temperatureReading = getTemperatureReading(sample);
  if (Number.isFinite(Number(temperatureReading?.value)) && Number(temperatureReading?.value) > 0) {
    return formatSensorReading(
      temperatureReading,
      t('thermalUnavailable'),
      tr().temperatureSourceLabel || tr().thermalSourceLabel || {},
    );
  }

  const fanReading = getFanReading(sample);
  if (Number.isFinite(Number(fanReading?.value)) && Number(fanReading?.value) > 0) {
    return formatSensorReading(
      fanReading,
      t('fanUnavailable'),
      tr().fanSourceLabel || {},
    );
  }

  return t('thermalUnavailable');
}

function formatPowerSourceText(sample) {
  const chargePct = F.toNum(sample?.batteryChargePct);
  const state = String(sample?.batteryState || '').trim();
  const hasPct = Number.isFinite(chargePct);

  if (settings.lang === 'en') {
    if (state === 'charging') return hasPct ? `Charging ${chargePct.toFixed(0)}%` : 'Charging';
    if (state === 'discharging') return hasPct ? `Battery ${chargePct.toFixed(0)}%` : 'On Battery';
    if (state === 'charged') return hasPct ? `Plugged ${chargePct.toFixed(0)}%` : 'Fully Charged';
    if (state === 'plugged') return hasPct ? `Plugged ${chargePct.toFixed(0)}%` : 'Plugged';
    return '';
  }

  if (state === 'charging') return hasPct ? `充电 ${chargePct.toFixed(0)}%` : '充电';
  if (state === 'discharging') return hasPct ? `电池 ${chargePct.toFixed(0)}%` : '电池供电';
  if (state === 'charged') return hasPct ? `插电 ${chargePct.toFixed(0)}%` : '已充满';
  if (state === 'plugged') return hasPct ? `插电 ${chargePct.toFixed(0)}%` : '插电';
  return '';
}

function formatPowerPlanName(plan) {
  const raw = String(plan || '').trim();
  if (!raw) {
    return settings.lang === 'zh' ? '未识别' : 'Unknown';
  }
  const normalized = raw.toLowerCase();
  if (settings.lang === 'en') {
    if (raw.includes('高性能') || normalized.includes('high performance')) return 'High performance';
    if (raw.includes('卓越性能') || normalized.includes('ultimate')) return 'Ultimate performance';
    if (raw.includes('节能') || normalized.includes('power saver')) return 'Power saver';
    if (raw.includes('平衡') || normalized.includes('balanced')) return 'Balanced';
    return raw;
  }
  if (raw.includes('高性能')) return '高性能（偏性能）';
  if (raw.includes('卓越性能')) return '卓越性能（全速）';
  if (raw.includes('节能')) return '节能（偏续航）';
  if (raw.includes('平衡')) return '平衡';
  return raw;
}

function formatPowerPlan(sample) {
  const base = formatPowerPlanName(sample?.activePowerPlan);
  const powerText = formatPowerSourceText(sample);
  return powerText ? `${base} | ${powerText}` : base;
}

function formatDiskLatencyValue(sample) {
  const latencyMs = F.toNum(sample?.diskLatencyMs);
  if (latencyMs === null || latencyMs < 0) {
    return '-';
  }
  if (latencyMs < 10) {
    return `${latencyMs.toFixed(1)}ms`;
  }
  if (latencyMs < 100) {
    return `${latencyMs.toFixed(0)}ms`;
  }
  return `${latencyMs.toFixed(0)}ms`;
}

function formatCpuFreqValue(sample) {
  const current = F.toNum(sample?.cpuCurrentMHz);
  const peak = F.toNum(sample?.cpuMaxMHz);
  if (!Number.isFinite(current)) {
    return '-';
  }
  if (!Number.isFinite(peak) || Math.abs(current - peak) < 50) {
    return `${current.toFixed(0)}MHz`;
  }
  return `${current.toFixed(0)}MHz / ${peak.toFixed(0)}MHz`;
}

function formatProcessDisplayName(name) {
  const raw = String(name || '-').trim();
  if (!raw || raw === '-') {
    return '-';
  }
  if (/^memory compression$/i.test(raw)) {
    return settings.lang === 'en' ? 'Windows Memory Compression' : '系统内存压缩（Windows）';
  }
  return raw;
}

function getLiveMetricHelp(key, sample) {
  const currentFreq = F.toNum(sample?.cpuCurrentMHz);
  const peakFreq = F.toNum(sample?.cpuMaxMHz);
  const temperatureReading = getTemperatureReading(sample);
  const fanReading = getFanReading(sample);
  const temperatureReadable = Number.isFinite(Number(temperatureReading?.value)) && Number(temperatureReading?.value) > 0;
  const fanReadable = Number.isFinite(Number(fanReading?.value)) && Number(fanReading?.value) > 0;
  const powerMode = formatPowerPlan(sample);
  const diskLatencyMs = F.toNum(sample?.diskLatencyMs);
  const diskQueueDepth = F.toNum(sample?.diskQueueDepth);
  const latencyText = Number.isFinite(diskLatencyMs) ? `${diskLatencyMs.toFixed(diskLatencyMs < 10 ? 1 : 0)}ms` : '-';
  const queueText = Number.isFinite(diskQueueDepth) ? diskQueueDepth.toFixed(diskQueueDepth < 10 ? 1 : 0) : '-';
  const bridgeDisplay = getSensorBridgeDisplay(sample);
  const temperatureAttemptText = formatAttemptSummary(sample?.temperatureAttempts, tr().temperatureAttemptLabel || {});
  const fanAttemptText = formatAttemptSummary(sample?.fanAttempts, tr().fanAttemptLabel || {});

  if (settings.lang === 'en') {
    const helps = {
      cpuUsage: `This tells you how busy the CPU is at this exact moment. You can think of it as “how much of the processor’s attention is currently being used.”\n\nUnder about 40% usually means the machine is fairly relaxed, 40% to 80% means it is clearly doing work, and if it keeps staying above 80% the machine is much more likely to feel laggy, hot, or noisy.\n\nThis number is most useful together with the process list below: if the machine feels slow and this stays high, we should look for the app or background task that is continuously taking CPU time.`,
      cpuFreq: `This shows the CPU speed right now. If only one number is shown, it usually means the current speed is basically the same as the sampled reference value, so showing it twice would not add much information.\n\nIf two numbers are shown, the left one is the current speed and the right one is the sampled reference/ceiling. Under load, if the current speed stays much lower than expected, that often points to power limits, heat, or conservative performance settings.\n\n${currentFreq && peakFreq ? `In this sample, the current speed is around ${currentFreq}MHz and the reference value is around ${peakFreq}MHz.` : ''}`.trim(),
      temp: temperatureReadable
        ? `This is the temperature signal we managed to read, preferably from CPU package / GPU temperature or a hardware-monitor bridge.\n\nIf this keeps staying high, the laptop is more likely to become hot, reduce performance, and feel less smooth. A brief spike is not always a problem, but a high reading that stays high matters much more.\n\nThe current reading is ${Number(temperatureReading.value).toFixed(1)}${temperatureReading?.unit || ''}.`
        : fanReadable
          ? `This thermal card is currently falling back to fan telemetry because no temperature value was available.\n\nThat still has value: if fan speed keeps rising and the machine remains hot or sluggish, the laptop is likely working hard to shed heat. High fan speed alone is not always a problem, but high fan speed together with lag or heat is meaningful.\n\nThe current fallback reading is ${Number(fanReading.value).toFixed(1)}${fanReading?.unit || ''}.`
          : `This is the thermal field. “Not readable” usually does not mean the laptop has no heat issue.\n\nOn ThinkPad / X1 class machines, Windows often does not expose CPU temperature or EC thermal sensors directly. Fan speed is also often hidden behind EC or vendor interfaces. In practice, this usually means a vendor interface or a monitoring bridge such as LibreHardwareMonitor is missing, not that the machine is definitely cool.\n\n${temperatureAttemptText ? `Temperature path tried: ${temperatureAttemptText}.\n\n` : ''}${fanAttemptText ? `Fan path tried: ${fanAttemptText}.\n\n` : ''}Enhanced bridge status: ${bridgeDisplay.summary}.\n\nSo treat this as “thermal data is unavailable right now,” not as “temperature is normal.”`,
      fan: fanReadable
        ? `This is the fan-related signal we managed to read.\n\nIf the fan value keeps rising and the machine still feels hot or slow, it usually means the laptop is actively trying to remove heat. High fan speed by itself is not always bad, but high fan speed together with lag or heat is meaningful.\n\nThe current reading is ${Number(fanReading.value).toFixed(1)}${fanReading?.unit || ''}.`
        : `This is the fan field. “Not readable” does not mean the laptop fan is not spinning.\n\nMany laptops, including some ThinkPad / X1 configurations, do not publish fan speed to the generic Windows interfaces. That is usually an EC / vendor exposure limit rather than a browser or app permission problem.\n\n${fanAttemptText ? `This run already tried: ${fanAttemptText}.\n\n` : ''}Enhanced bridge status: ${bridgeDisplay.summary}.`,
      powerMode: `This shows the current Windows power / performance policy together with the present battery / plug state when we can read it.\n\n“High performance” usually means the system is less conservative and more willing to keep speed up, which often helps responsiveness. “Balanced” is the common middle option. But on laptops, whether the machine is charging or running on battery also matters a lot.\n\nThis value matters because some machines feel slow mainly because they are stuck in a conservative mode or battery-driven state rather than because the hardware is weak. Current mode: ${powerMode}.`,
      memUsage: `This is physical memory usage, meaning how full the RAM is right now.\n\nUnder about 60% is usually comfortable, 60% to 80% means pressure is building, and if it stays above 80% the system is more likely to slow down when you keep opening apps, browser tabs, or large files.\n\nThis value is easy to understand, but by itself it does not tell the whole story, because a machine can still feel sluggish even when RAM usage looks only moderate.`,
      commitUsage: `This shows how tight the system's memory room feels overall. It is broader than plain RAM usage, and it helps explain the common case where “memory does not look full, but the machine still feels heavy.”\n\nAs a simple rule: under about 60% is usually comfortable, 60% to 80% means the machine is getting less roomy, and if it keeps staying above 80% it becomes easier to feel slow app switching, tab reloads, and that slightly suffocated feeling.\n\nWhen this value is high, the list below will try to show the apps that are most likely contributing to that tightness.`,
      memAvail: `This is how much physical memory is still available to use right now.\n\nIn plain terms, this is the room the system still has before things start feeling tighter. More is better.\n\nIf available memory keeps shrinking and stays low for a long period, the machine is more likely to become slow when you continue opening documents, apps, or browser pages.`,
      diskBusy: `This shows how busy the disk is at this moment.\n\nUnder about 30% is usually light, 30% to 70% means active reading and writing, and if it keeps staying above 70% you are more likely to see loading circles, delayed file opening, or a general “draggy” feeling.\n\nThis value becomes especially important when CPU does not look high but the machine still feels slow, because storage activity can be the real bottleneck.`,
      diskLatency: `This shows how long storage requests are taking to complete.\n\nLower is better. Roughly speaking, single-digit milliseconds usually feel clean, tens of milliseconds start to feel sticky, and when latency stays high you are more likely to notice folders opening slowly, Excel hanging for a moment, or the machine feeling “blocked” even when CPU usage does not look dramatic.\n\nIn this sample, disk latency is ${latencyText} and the queue depth is ${queueText}.`,
    };
    return helps[key] || '';
  }

  const helps = {
    cpuUsage: '表示 CPU 这一刻有多忙，你可以把它理解成“处理器现在有多被占着用”。\n\n一般低于 40% 说明机器还比较轻松，40% 到 80% 说明确实在干活，长期高于 80% 时，机器更容易出现发热、风扇响、切换慢、操作发闷这些感觉。\n\n这个值最好和下面的进程列表一起看。如果你已经感觉卡了，同时这里还一直偏高，那就很像是有某个程序或者后台任务一直在吃 CPU。',
    cpuFreq: `表示 CPU 当前跑在什么频率。如果这里只显示一个数，通常代表当前频率和这次采样拿到的参考值几乎一样，再写两遍意义不大；如果显示两个数，左边是当前频率，右边是参考上限。\n\n一般来说，电脑在有负载时，如果当前频率长期明显上不去，就要怀疑是不是被节能策略压住了，或者因为发热、供电等原因没有把性能真正跑出来。\n\n${currentFreq && peakFreq ? `你这次采样大约是 ${currentFreq}MHz，对比参考值大约 ${peakFreq}MHz。` : ''}`.trim(),
    temp: temperatureReadable
      ? `表示这次成功读到的温度信号，优先会尽量去拿 CPU / GPU 温度，或者硬件监控桥暴露出来的温度。\n\n如果这个值长期偏高，机器就更容易先发热，再掉速，再让人感觉“明明配置不差却不顺手”。偶尔一下冲高不一定有问题，但如果一直高、而且体感也在变差，就很值得重视。\n\n你现在这次读到的是 ${Number(temperatureReading.value).toFixed(1)}${temperatureReading?.unit || ''}。`
      : fanReadable
        ? `这张温控卡现在显示的是风扇相关数据，因为当前没拿到可靠温度值。\n\n这种回退也有意义：如果风扇值持续偏高，同时机器还是热、还是卡，那通常说明机器已经在积极散热了，只是热量或负载本身依旧比较大。单看风扇高不一定是坏事，但“风扇高 + 发热/卡顿”就很值得关注。\n\n你现在这次回退显示的是 ${Number(fanReading.value).toFixed(1)}${fanReading?.unit || ''}。`
        : `这里表示温控数据。现在显示“不可读”，一般不是说机器没有温度，也不是说机器一定不热，而是这台 ThinkPad / X1 没有把 CPU 温度、EC 热区这类传感器通过通用 Windows 接口开放出来；风扇转速很多时候也同样没有公开出来。\n\n${temperatureAttemptText ? `这次温度路径已经依次尝试了：${temperatureAttemptText}。\n\n` : ''}${fanAttemptText ? `这次风扇路径已经依次尝试了：${fanAttemptText}。\n\n` : ''}增强桥接状态：${bridgeDisplay.summary}。\n\n所以它更像“这项现在拿不到”，而不是“温度正常”。如果你实际摸起来很热、机身也在掉速，那仍然可能存在发热问题。`,
    fan: fanReadable
      ? `表示这次成功读到的风扇相关数据。\n\n如果风扇值持续偏高，同时机器还是热、还是卡，那通常说明机器已经在积极散热了，只是热量或负载本身依旧比较大。单看风扇高不一定是坏事，但“风扇高 + 发热/卡顿”就很值得关注。\n\n你现在这次读到的是 ${Number(fanReading.value).toFixed(1)}${fanReading?.unit || ''}。`
      : `这里表示风扇数据。现在显示“不可读”，也不等于风扇没有转，而是很多笔记本，尤其像 ThinkPad / X1 这种机器，并不会把风扇转速通过通用 Windows 接口公开出来。\n\n${fanAttemptText ? `这次已经依次尝试了：${fanAttemptText}。\n\n` : ''}增强桥接状态：${bridgeDisplay.summary}。\n\n这通常更像 EC / 厂商驱动接口限制，不是网页权限问题，也不是你的电脑一定没有风扇数据。`,
    powerMode: `表示当前 Windows 的电源/性能策略，同时尽量带上当前是插电、充电还是电池供电。\n\n像“高性能”通常代表系统更愿意给性能，不会太保守，所以响应一般会更积极一些；“平衡”是最常见的中间状态；但对笔记本来说，是否插电、是不是正在靠电池跑，也会直接影响体感。\n\n这个值很重要，因为有些机器看起来像“配置不够”，其实真正的问题只是模式太保守，或者当前就是在电池策略下运行。\n\n你现在显示的是“${powerMode}”。`,
    memUsage: '表示物理内存用了多少，也就是 RAM 现在表面上被占了多少。\n\n一般低于 60% 比较从容，60% 到 80% 说明压力在往上走，长期高于 80% 时，继续开程序、开网页、开大文件就更容易拖慢系统。\n\n不过这个值只能回答“内存用了多少”，不一定能完整解释“为什么感觉卡”。所以它最好结合下面的“内存紧张度”一起看。',
    commitUsage: '表示系统现在“还有没有内存余地”。它比单看内存占用更容易解释那种“内存看着没满，但电脑已经开始发闷”的情况。\n\n你可以简单理解成：这个值越高，系统就越紧。一般低于 60% 比较轻松，60% 到 80% 说明余地在变少，长期高于 80% 时，就更容易出现切换慢、打开东西发闷、标签页重载这些感觉。\n\n所以它高的时候，不一定代表某一个程序爆了，更常见的是多个后台、浏览器标签页、常驻软件一起把机器拖紧了。为了方便你对号入座，下面左侧那列会优先显示更像“内存拖累来源”的进程。',
    memAvail: '表示现在还剩多少物理内存可以直接拿来用。\n\n这个数越大，说明系统手头越宽松；如果长期偏低，继续开程序、开标签页、开大文件时就更容易卡。\n\n它的好处是比较直观，小白用户也很好理解，你可以把它看成“这台机器眼下还剩多少内存余地”。',
    diskBusy: '表示磁盘当前有多忙。\n\n一般低于 30% 比较轻，30% 到 70% 说明正在有读写动作，长期高于 70% 时，就比较容易出现打开文件慢、文件夹转圈、程序切换拖一下、整机发闷这些感觉。\n\n这个值在“CPU 看着不高，但人就是觉得卡”的场景里特别有价值，因为很多时候真正拖后腿的不是 CPU，而是磁盘或者后台读写。',
    diskLatency: `表示磁盘请求完成得快不快，也就是“每次读写动作要等多久”。\n\n这个值越低越好。大致来说，个位数毫秒通常比较清爽；到了十几、几十毫秒，就更容易出现打开文件慢、Excel 顿一下、系统像被什么东西拽住的感觉。\n\n这次采样里，磁盘延迟大约是 ${latencyText}，当前队列长度大约是 ${queueText}。`,
  };
  return helps[key] || '';
}

function ensureFloatingTip() {
  if (floatingTip) return floatingTip;
  floatingTip = document.createElement('div');
  floatingTip.className = 'floating-tip hidden';
  floatingTip.addEventListener('mouseenter', () => {
    floatingTipHovered = true;
    clearFloatingTipHideTimer();
  });
  floatingTip.addEventListener('mouseleave', () => {
    floatingTipHovered = false;
    if (!activeHelpBadge) {
      hideFloatingTip();
    }
  });
  document.body.appendChild(floatingTip);
  return floatingTip;
}

function clearFloatingTipHideTimer() {
  if (!floatingTipHideTimer) return;
  clearTimeout(floatingTipHideTimer);
  floatingTipHideTimer = null;
}

function showFloatingTip(text, x, y, options = {}) {
  clearFloatingTipHideTimer();
  const tip = ensureFloatingTip();
  tip.innerHTML = String(text || '');
  tip.classList.remove('hidden');
  const side = options.side === 'left' ? 'left' : 'right';
  const vertical = options.vertical === 'above' ? 'above' : 'top';
  const gapX = 12;
  const gapY = 18;
  let initialLeft;
  let initialTop;

  if (side === 'left' && vertical === 'above') {
    initialLeft = Math.max(12, x - tip.offsetWidth + gapX);
    initialTop = Math.max(12, y - tip.offsetHeight - gapY);
  } else {
    initialLeft = side === 'left'
      ? Math.max(12, x - gapX - tip.offsetWidth)
      : Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(12, x + gapX));
    initialTop = vertical === 'above'
      ? Math.max(12, y - tip.offsetHeight - gapY)
      : Math.max(12, y - gapY);
  }

  tip.style.left = `${initialLeft}px`;
  tip.style.top = `${initialTop}px`;
  const rect = tip.getBoundingClientRect();
  if (rect.right > window.innerWidth - 8) tip.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
  if (rect.left < 8) tip.style.left = '8px';
  if (rect.bottom > window.innerHeight - 8) tip.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
}

function hideFloatingTip() {
  if (!floatingTip) return;
  floatingTip.classList.add('hidden');
}

function scheduleFloatingTipHide() {
  clearFloatingTipHideTimer();
  floatingTipHideTimer = setTimeout(() => {
    if (activeHelpBadge || floatingTipHovered) {
      return;
    }
    hideFloatingTip();
  }, 60);
}

function syncPanelHeights() {
  if (!els.basePanel || !els.livePanel) return;
  if (window.innerWidth <= 860) {
    els.livePanel.style.minHeight = '0px';
    return;
  }
  els.livePanel.style.minHeight = `${els.basePanel.offsetHeight}px`;
}

function syncHeroFixedLayout() {
  const hero = document.querySelector('.sticky-hero');
  const shell = document.querySelector('.shell');
  if (!hero || !shell) return;
  const shellRect = shell.getBoundingClientRect();
  document.documentElement.style.setProperty('--hero-fixed-left', `${Math.round(shellRect.left)}px`);
  document.documentElement.style.setProperty('--hero-fixed-width', `${Math.round(shellRect.width)}px`);
  const h = Math.ceil(hero.getBoundingClientRect().height);
  const topOffset = 18;
  const occupied = Math.max(160, h + topOffset);
  document.documentElement.style.setProperty('--hero-occupied-height', `${occupied}px`);
}

function getDeviceTypeText(type) {
  return type === 'desktop' ? t('deviceDesktop') : t('deviceLaptop');
}

function formatMemoryGeneration(memModules) {
  const labels = [...new Set((Array.isArray(memModules) ? memModules : [])
    .map((m) => Number(m?.SMBIOSMemoryType))
    .map((code) => {
      if (code === 20) return 'DDR';
      if (code === 21) return 'DDR2';
      if (code === 24) return 'DDR3';
      if (code === 26) return 'DDR4';
      if (code === 34) return 'DDR5';
      if (code === 35) return 'LPDDR5';
      return null;
    })
    .filter(Boolean))];
  return labels.length ? labels.join(' / ') : null;
}

function formatMemoryLayout(memSizes, totalGB) {
  const parts = (Array.isArray(memSizes) ? memSizes : []).filter((item) => Number.isFinite(item) && item > 0);
  const total = Number(totalGB);
  if (!parts.length || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  const sum = parts.reduce((acc, item) => acc + item, 0);
  if (Math.abs(sum - total) <= 1) {
    if (parts.length >= 4 && new Set(parts).size === 1) {
      return `${parts[0]}GB×${parts.length}`;
    }
    return `${parts.join('+')}GB`;
  }
  if (parts.length === 1 && total > parts[0] && total % parts[0] === 0) {
    const inferredCount = total / parts[0];
    if (inferredCount >= 4) {
      return `${parts[0]}GB×${inferredCount}`;
    }
  }
  return null;
}

function formatMemorySpeed(memSpeeds, memGenerationText) {
  const speeds = (Array.isArray(memSpeeds) ? memSpeeds : []).filter((item) => Number.isFinite(item) && item > 0);
  if (!speeds.length) {
    return null;
  }
  const clocks = speeds.map((item) => Math.round(item / 2));
  return `${clocks.join('/')} MHz`;
}

function getMemorySpecHelp(memGenerationText, memSpeeds) {
  const generation = String(memGenerationText || '').trim() || (settings.lang === 'en' ? 'Memory generation unavailable' : '内存代际暂未识别');
  const speeds = (Array.isArray(memSpeeds) ? memSpeeds : []).filter((item) => Number.isFinite(item) && item > 0);
  const mtText = speeds.length ? speeds.join('/') : '-';
  const clockText = speeds.length ? speeds.map((item) => Math.round(item / 2)).join('/') : '-';

  if (settings.lang === 'en') {
    return [
      `Generation: ${generation}.`,
      `Rated speed: ${mtText} MT/s.`,
      `Equivalent clock: about ${clockText} MHz.`,
    ].join('\n');
  }

  return [
    `这是 ${generation} 内存。`,
    `标称速率大约是 ${mtText} MT/s。`,
    `折合后的实际时钟大约是 ${clockText} MHz。`,
  ].join('\n');
}

function getReportedMemoryTotalGB(data, memSizes) {
  const hostTotal = F.toNum(data?.host?.totalMemoryGB);
  const osVisibleKB = F.toNum(data?.hardware?.os?.TotalVisibleMemorySize);
  const osVisibleGB = osVisibleKB && osVisibleKB > 0 ? Math.round(osVisibleKB / (1024 * 1024)) : null;
  const moduleTotal = (Array.isArray(memSizes) && memSizes.length)
    ? memSizes.reduce((acc, item) => acc + item, 0)
    : null;
  return [hostTotal ? Math.round(hostTotal) : null, osVisibleGB, moduleTotal]
    .filter((item) => Number.isFinite(item) && item > 0)
    .sort((a, b) => b - a)[0] || null;
}

function pickBestDiskForDisplay(cDrive, cDriveDisk, diskList) {
  if (cDriveDisk?.Model) {
    return cDriveDisk;
  }
  const disks = (Array.isArray(diskList) ? diskList : []).filter((item) => item && item.Model);
  if (!disks.length) {
    return null;
  }
  if (disks.length === 1) {
    return disks[0];
  }
  const cSize = F.toNum(cDrive?.Size);
  if (cSize && cSize > 0) {
    const match = disks
      .map((item) => ({ ...item, __size: F.toNum(item.Size) }))
      .filter((item) => item.__size && item.__size >= cSize)
      .sort((a, b) => (a.__size - cSize) - (b.__size - cSize))[0];
    if (match) {
      return match;
    }
  }
  return disks[0];
}

function getGpuMemoryLabel(gpuArr) {
  const labels = [...new Set((Array.isArray(gpuArr) ? gpuArr : [])
    .filter((g) => g && g.Name && !F.isVirtualGpu(g.Name, g.Manufacturer))
    .map((g) => F.formatGB(g.AdapterRAM))
    .filter(Boolean))];
  if (!labels.length) {
    return null;
  }
  return settings.lang === 'en' ? `VRAM ${labels.join(' / ')}` : `${labels.join(' / ')}显存`;
}

function getWindowsFamilyName(buildValue) {
  const build = Number(buildValue);
  if (Number.isFinite(build)) {
    if (build >= 22000) return 'Windows 11';
    if (build >= 10240) return 'Windows 10';
  }
  return 'Windows';
}

function formatSystemName(osInfo, osRelease) {
  const rawCaption = String(osInfo?.Caption || '').trim().replace(/^Microsoft\s+/i, '');
  const productName = String(osRelease?.ProductName || '').trim().replace(/^Microsoft\s+/i, '');
  const buildValue = osRelease?.CurrentBuild || osInfo?.BuildNumber || null;
  const windowsFamily = getWindowsFamilyName(buildValue);
  const normalizeFamily = (text) => {
    const clean = String(text || '').trim();
    if (!clean || clean.includes('�')) {
      return null;
    }
    if (/^Windows 10\b/i.test(clean) && windowsFamily === 'Windows 11') {
      return clean.replace(/^Windows 10\b/i, 'Windows 11');
    }
    return clean;
  };
  const normalizedProduct = normalizeFamily(productName);
  if (normalizedProduct) {
    return normalizedProduct;
  }
  const normalizedCaption = normalizeFamily(rawCaption);
  if (normalizedCaption) {
    return normalizedCaption;
  }
  return windowsFamily;
}

function getEventIdHelp(idNum) {
  if (settings.lang === 'en') return EVENT_ID_HELP_EN[idNum] || t('idFallback');
  return EVENT_ID_HELP_ZH[idNum] || t('idFallback');
}

function renderSystem(data) {
  cachedSystem = data;

  const cpu = F.one(data?.hardware?.cpu);
  const memModules = Array.isArray(data?.hardware?.memory) ? data.hardware.memory : [];
  const gpuArr = Array.isArray(data?.hardware?.gpu) ? data.hardware.gpu : (data?.hardware?.gpu ? [data.hardware.gpu] : []);
  const computerInfo = F.one(data?.hardware?.computer);
  const biosInfo = F.one(data?.hardware?.bios);
  const cDriveDisk = F.one(data?.hardware?.cDriveDisk);
  const diskArr = Array.isArray(data?.hardware?.disk) ? data.hardware.disk : [];
  const osInfo = F.one(data?.hardware?.os);
  const osRelease = F.one(data?.hardware?.osRelease);
  const cDrive = F.one(data?.hardware?.cDrive);
  const batteryHealth = data?.batteryHealth || {};
  const signals = data?.eventSignals || {};

  const memSizes = memModules
    .map((m) => F.toNum(m.Capacity))
    .filter((x) => x && x > 0)
    .map((x) => +(x / (1024 ** 3)).toFixed(0));
  const memTotalGB = getReportedMemoryTotalGB(data, memSizes);
  const memSpeeds = [...new Set(memModules
    .map((m) => F.toNum(m.ConfiguredClockSpeed) || F.toNum(m.Speed))
    .filter((x) => x && x > 0)
    .map((x) => Math.round(x)))]
    .sort((a, b) => a - b);
  const memGenerationText = formatMemoryGeneration(memModules);
  const memLayoutText = formatMemoryLayout(memSizes, memTotalGB);
  const memSpeedText = formatMemorySpeed(memSpeeds, memGenerationText);
  const memoryHelpText = getMemorySpecHelp(memGenerationText, memSpeeds);
  const memBrands = [...new Set(memModules.map((m) => m.Manufacturer).filter(Boolean))].join(' / ') || '-';
  const deviceTypeText = getDeviceTypeText(data?.host?.deviceType);

  const cSize = F.formatGB(cDrive?.Size);
  const cFree = F.formatGB(cDrive?.FreeSpace);
  const cDisk = pickBestDiskForDisplay(cDrive, cDriveDisk, diskArr);
  const diskType = F.detectDiskType(cDisk);
  const diskName = cDisk?.Model || t('cDriveUnknown');
  const diskSummaryText = [diskName, cDisk ? diskType : t('none')].filter(Boolean).join(' | ');
  const diskUsageText = [
    cSize ? `${settings.lang === 'en' ? 'Total' : '总'} ${cSize}` : null,
    cFree ? `${settings.lang === 'en' ? 'Free' : '剩余'} ${cFree}` : null,
  ].filter(Boolean).join(' | ') || t('none');

  const deviceModelText = [
    computerInfo?.Manufacturer,
    computerInfo?.Model || computerInfo?.BaseBoardProduct,
  ].filter((item) => item && !/^default string$/i.test(String(item).trim())).join(' ');
  const biosVersion = biosInfo?.SMBIOSBIOSVersion || biosInfo?.BIOSVersion || null;
  const deviceLine = [
    data?.host?.deviceName || '-',
    deviceTypeText,
    deviceModelText || null,
    biosVersion ? `BIOS ${biosVersion}` : null,
  ].filter(Boolean).join(' | ');

  const batteryRatio = batteryHealth?.healthRatio
    ? `${(batteryHealth.healthRatio * 100).toFixed(1)}%`
    : (batteryHealth?.noBattery ? t('none') : t('none'));
  const batteryLine = [
    `${t('healthPrefix')} ${batteryRatio}`,
    batteryHealth?.cycleCount ? `${settings.lang === 'en' ? 'Cycles' : '循环'} ${batteryHealth.cycleCount}${settings.lang === 'en' ? '' : '次'}` : null,
    batteryHealth?.manufacturer ? `Maker ${batteryHealth.manufacturer}` : null,
    batteryHealth?.manufactureDateText ? `MFG ${batteryHealth.manufactureDateText}` : null,
    batteryHealth?.serialNumber ? `SN ${batteryHealth.serialNumber}` : null,
  ].filter(Boolean).join(' | ');

  const gpuDisplayItems = gpuArr.filter((g) => g && g.Name && !F.isVirtualGpu(g.Name, g.Manufacturer));
  const gpuLines = gpuArr
    .filter((g) => g && g.Name && !F.isVirtualGpu(g.Name, g.Manufacturer))
    .map((g) => `${F.classifyGpu(g.Name, g.Manufacturer)} ${g.Name}`);
  const gpuMemoryText = getGpuMemoryLabel(gpuDisplayItems);
  const gpuText = gpuLines.length
    ? [gpuLines.join('; '), gpuMemoryText].filter(Boolean).join(' | ')
    : t('noGpu');

  const systemName = formatSystemName(osInfo, osRelease);
  const systemVersionText = osRelease?.DisplayVersion || osRelease?.ReleaseId || null;
  const buildValue = osRelease?.CurrentBuild || osInfo?.BuildNumber || null;
  const buildText = buildValue ? `Build ${buildValue}${osRelease?.UBR ? `.${osRelease.UBR}` : ''}` : null;
  const systemLine = [systemName || '-', systemVersionText, buildText].filter(Boolean).join(' | ');

  const stab = F.computeStability(signals);
  const riskText = signals?.available ? t('riskText', stab.level, signals?.days || 14, stab.hit) : t('riskUnknown');

  const L = tr().labels;
  els.baseInfo.innerHTML = [
    kv(L.device, deviceLine),
    kv(L.cpu, `${cpu.Name || '-'} (${cpu.NumberOfCores || '-'}c/${cpu.NumberOfLogicalProcessors || '-'}t)`),
    kv(L.memBrand, [memBrands, memGenerationText].filter(Boolean).join(' | ')),
    kvHelp(L.memory, [`${memTotalGB ? `${memTotalGB}GB` : '-'}` + (memLayoutText ? ` (${memLayoutText})` : ''), memSpeedText].filter(Boolean).join(' | '), memoryHelpText, 'memorySpec'),
    kv(L.gpu, gpuText),
    kv(L.disk, diskSummaryText),
    kv(L.diskUsage, diskUsageText),
    kv(L.system, systemLine),
    kv(L.battery, data?.host?.deviceType === 'desktop' ? t('batteryNoneDesktop') : batteryLine),
    `<div class="kv-item action-row"><b>${L.incidents}</b><span></span>${signals?.available ? `<button id="openEventsBtn" class="mini">${t('viewEvents', signals?.total || 0)}</button>` : `<span style="color:var(--ink-soft);">${t('none')}</span>`}</div>`,
  ].join('');

  const btn = document.getElementById('openEventsBtn');
  if (btn) btn.addEventListener('click', openEventsModal);

  syncPanelHeights();
  syncHeroFixedLayout();
}

function renderLive(status) {
  const previousLatest = cachedStatus?.latest || null;
  cachedStatus = status;
  const m = status?.latest;
  const L = tr().labels;
  if (!m) {
    if (previousLatest && (status?.running || status?.hasSession)) {
      cachedStatus = { ...status, latest: previousLatest };
      renderLive(cachedStatus);
      return;
    }
    els.liveInfo.innerHTML = `<div class="metric"><b>${L.status}</b><span>${t('noSamples')}</span></div>`;
    renderSensorBridgeStatus(null);
    syncPanelHeights();
    return;
  }

  const memList = (m.topProcesses || []).slice(0, 6);
  const commitList = (m.topCommitProcesses || []).slice(0, 6);
  const cpuNowList = (m.topCpuNow || []).slice(0, 6);
  const ioNowList = (m.topIoNow || []).slice(0, 6);
  const cpuCumuList = (m.topCpuProcesses || []).slice(0, 6);
  const commitPressureHigh = F.toNum(m.memoryCommitPct) !== null && F.toNum(m.memoryCommitPct) >= 70;
  const primaryListTitle = commitPressureHigh && commitList.length ? L.highCommit : L.highMem;
  const primaryList = commitPressureHigh && commitList.length ? commitList : memList;
  const primaryUnitKey = commitPressureHigh && commitList.length ? 'PrivateMemoryMB' : 'WorkingSetMB';
  const primaryEmptyText = commitPressureHigh ? t('noCommitOwner') : t('noBusy');
  const secondListTitle = ioNowList.length ? L.highIoNow : (cpuNowList.length ? L.highCpuNow : L.highCpuCum);
  const secondList = ioNowList.length ? ioNowList : (cpuNowList.length ? cpuNowList : cpuCumuList);
  const secondUnitKey = ioNowList.length ? 'IoMBps' : (cpuNowList.length ? 'CpuPct' : 'CpuSec');
  const secondUnit = ioNowList.length ? 'MB/s' : (cpuNowList.length ? '%' : 's');

  const renderProcList = (title, list, unitKey, unit, emptyText = t('noBusy')) => {
    if (!list.length) {
      return `<div class="proc-col"><b>${title}</b><ul><li class="muted">${emptyText}</li></ul></div>`;
    }
    const lis = list.map((p) => {
      const displayName = formatProcessDisplayName(p.ProcessName);
      const name = F.clipText(displayName, 20);
      const rawVal = p[unitKey];
      const valText = Number.isFinite(Number(rawVal)) ? Number(rawVal).toFixed(1) : '-';
      const full = `${displayName} ${valText}${unit}`;
      return `<li title="${F.esc(full)}"><span>${F.esc(name)}</span><em>${F.esc(`${valText}${unit}`)}</em></li>`;
    }).join('');
    return `<div class="proc-col"><b>${title}</b><ul>${lis}</ul></div>`;
  };

  const metricValues = {
    cpuUsage: F.fmtFixed(m.cpuUsagePct, 1, '%'),
    cpuFreq: formatCpuFreqValue(m),
    temp: formatThermalCardValue(m),
    powerMode: formatPowerPlan(m),
    memUsage: F.fmtFixed(m.memoryUsedPct, 1, '%'),
    commitUsage: F.fmtFixed(m.memoryCommitPct, 1, '%'),
    memAvail: F.fmtFixed(m.memoryAvailGB, 1, 'GB'),
    diskBusy: F.fmtFixed(m.diskBusyPct, 1, '%'),
  };

  const changed = Object.fromEntries(
    Object.entries(metricValues).map(([key, value]) => [key, lastLiveMetricValues[key] !== undefined && lastLiveMetricValues[key] !== value]),
  );
  lastLiveMetricValues = { ...metricValues };

  els.liveInfo.innerHTML = [
    metricHelp(L.cpuUsage, metricValues.cpuUsage, getLiveMetricHelp('cpuUsage', m), 'cpuUsage', changed.cpuUsage),
    metricHelp(L.cpuFreq, metricValues.cpuFreq, getLiveMetricHelp('cpuFreq', m), 'cpuFreq', changed.cpuFreq),
    metricHelp(L.temp, metricValues.temp, getLiveMetricHelp('temp', m), 'temp', changed.temp),
    metricHelp(L.powerMode, metricValues.powerMode, getLiveMetricHelp('powerMode', m), 'powerMode', changed.powerMode),
    metricHelp(L.memUsage, metricValues.memUsage, getLiveMetricHelp('memUsage', m), 'memUsage', changed.memUsage),
    metricHelp(L.commitUsage, metricValues.commitUsage, getLiveMetricHelp('commitUsage', m), 'commitUsage', changed.commitUsage),
    metricHelp(L.memAvail, metricValues.memAvail, getLiveMetricHelp('memAvail', m), 'memAvail', changed.memAvail),
    metricHelp(L.diskBusy, metricValues.diskBusy, getLiveMetricHelp('diskBusy', m), 'diskBusy', changed.diskBusy),
    `<div class="proc-grid">${renderProcList(primaryListTitle, primaryList, primaryUnitKey, 'MB', primaryEmptyText)}${renderProcList(secondListTitle, secondList, secondUnitKey, secondUnit)}</div>`,
  ].join('');

  renderSensorBridgeStatus(m);
  syncPanelHeights();
  syncHeroFixedLayout();
}

function translateFinding(f) {
  const map = tr().findingCode || {};
  const item = map[f.code];
  if (!item) return f;
  return { ...f, title: item.title, detail: item.detail };
}

function renderFindings(status) {
  const analysis = status?.analysis;
  if (!analysis) {
    els.findings.innerHTML = `<div class="finding info"><b>${t('findingWaitTitle')}</b> ${t('findingWaitDetail')}</div>`;
    els.reportPath.textContent = '';
    return;
  }
  const findings = (analysis.findings || []).map(translateFinding);
  els.findings.innerHTML = findings.map((f) => `<div class="finding ${f.level}"><b>${f.title}</b> ${f.detail}</div>`).join('');
  renderReportPaths(status.reportFile, cachedAiExplainFiles);
}

function renderReportPaths(reportFile, aiFiles) {
  const lines = [];
  if (reportFile) lines.push(t('reportSaved', reportFile));
  if (aiFiles?.mdFile) lines.push(`AI 解读已保存（Markdown）：${aiFiles.mdFile}`);
  if (aiFiles?.txtFile) lines.push(`AI 解读已保存（文本）：${aiFiles.txtFile}`);
  els.reportPath.innerHTML = lines.map((line) => `<div>${F.esc(line)}</div>`).join('');
}

function openSettingsModal() {
  if (!els.settingsModal) return;
  els.settingsModal.classList.remove('hidden');
  els.settingsModal.setAttribute('aria-hidden', 'false');
}

function closeSettingsModal() {
  if (!els.settingsModal) return;
  els.settingsModal.classList.add('hidden');
  els.settingsModal.setAttribute('aria-hidden', 'true');
}

function loadAiConfigToUi() {
  if (els.dsApiKeyInput) els.dsApiKeyInput.value = aiConfig.apiKey || '';
}

function updateAiExplainVisibility() {
  const hasKey = Boolean(String(aiConfig.apiKey || '').trim());
  if (els.aiExplainBtn) {
    els.aiExplainBtn.hidden = !hasKey;
  }
  if (!hasKey && els.aiExplainBox) {
    els.aiExplainBox.classList.add('hidden');
    els.aiExplainBox.textContent = '';
  }
}

function saveAiConfigFromUi() {
  try {
    aiConfig.apiKey = String(els.dsApiKeyInput?.value || '').trim();
    localStorage.setItem('tp_ds_key', aiConfig.apiKey);
    updateAiExplainVisibility();
    els.statusLine.textContent = t('saveOk');
  } catch {
    els.statusLine.textContent = t('saveFail');
  }
}

function buildAiPayload() {
  const system = cachedSystem || {};
  const status = cachedStatus || {};
  return {
    language: settings.lang,
    system: {
      host: system.host || {},
      batteryHealth: system.batteryHealth || {},
      eventSignals: system.eventSignals || {},
      hardware: system.hardware || {},
    },
    session: {
      hasSession: Boolean(status.hasSession),
      running: Boolean(status.running),
      samples: Number(status.samples) || 0,
      analysis: status.analysis || null,
      latest: status.latest || null,
    },
  };
}

function getAnalysisTextLength(status) {
  const findings = Array.isArray(status?.analysis?.findings) ? status.analysis.findings : [];
  const text = findings
    .map((f) => `${f?.title || ''} ${f?.detail || ''}`.trim())
    .filter(Boolean)
    .join(' ');
  return text.length;
}

function getAiExplainGate(status) {
  if (!status?.hasSession) {
    return { ok: false, message: t('aiExplainNoSession') };
  }

  const elapsedSec = Number(status?.elapsedSec) || 0;
  const samples = Number(status?.samples) || 0;
  const enough = elapsedSec >= AI_MIN_SECONDS || samples >= AI_MIN_SAMPLES;

  if (!enough) {
    return { ok: false, message: t('aiExplainNotEnough', AI_MIN_MINUTES) };
  }

  return { ok: true, message: '' };
}

async function runAiExplain() {
  const gate = getAiExplainGate(cachedStatus);
  if (!gate.ok) {
    els.statusLine.textContent = gate.message;
    return;
  }

  const key = String(aiConfig.apiKey || '').trim();
  if (!key) {
    els.statusLine.textContent = t('aiExplainEmptyKey');
    openSettingsModal();
    return;
  }
  try {
    els.aiExplainBtn.disabled = true;
    els.aiExplainBox.classList.remove('hidden');
    els.aiExplainBox.innerHTML = `<div class="ai-report ai-report-loading">${F.esc(t('aiExplainRunning'))}</div>`;
    const body = {
      apiKey: key,
      model: 'deepseek-reasoner',
      payload: buildAiPayload(),
    };
    const data = await api('/api/ai/explain', { method: 'POST', body: JSON.stringify(body) });
    const text = String(data?.text || '').trim();
    cachedAiExplainFiles = data?.files || null;
    renderReportPaths(cachedStatus?.reportFile, cachedAiExplainFiles);
    els.aiExplainBox.innerHTML = renderAiExplainHtml(text || '-');
  } catch (err) {
    els.aiExplainBox.classList.remove('hidden');
    els.aiExplainBox.innerHTML = `<div class="ai-report ai-report-error">${F.esc(t('aiExplainFail', err.message || 'unknown'))}</div>`;
  } finally {
    els.aiExplainBtn.disabled = false;
  }
}

function applyInlineMarkdown(text) {
  return F.esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function renderAiExplainHtml(markdown) {
  const source = String(markdown || '').replace(/\r/g, '').trim();
  if (!source) {
    return '<div class="ai-report"><p>-</p></div>';
  }

  const lines = source.split('\n');
  const parts = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push('</ol>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^---+$/.test(line)) {
      closeList();
      parts.push('<hr>');
      continue;
    }
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      closeList();
      parts.push(`<h3>${applyInlineMarkdown(h2[1])}</h3>`);
      continue;
    }
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      closeList();
      parts.push(`<h4>${applyInlineMarkdown(h3[1])}</h4>`);
      continue;
    }
    const ordered = line.match(/^\d+\.\s+(.+)$/);
    if (ordered) {
      if (!inList) {
        parts.push('<ol>');
        inList = true;
      }
      parts.push(`<li>${applyInlineMarkdown(ordered[1])}</li>`);
      continue;
    }
    closeList();
    parts.push(`<p>${applyInlineMarkdown(line)}</p>`);
  }

  closeList();
  return `<div class="ai-report">${parts.join('')}</div>`;
}

function updateControls(status) {
  const running = Boolean(status?.running);
  els.startBtn.disabled = running;
  els.duration.disabled = running;
  els.startBtn.classList.toggle('running', running);
  els.startBtn.textContent = running ? t('running') : t('start');
}

function fmtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function renderEventsTable(signals) {
  const entries = Array.isArray(signals?.entries) ? signals.entries : [];
  const days = signals?.days || 14;
  if (els.eventsTitle) els.eventsTitle.textContent = t('eventsTitle', days);
  const rawTotal = Number(signals?.rawTotal) || entries.length;
  const dedupHint = rawTotal > entries.length ? t('dedupHint', rawTotal - entries.length) : '';
  els.eventsMeta.textContent = t('eventsMeta', days, entries.length, dedupHint);

  els.eventsTableBody.innerHTML = entries.map((e, idx) => {
    const rawMsg = String(e.message || '').trim();
    const msg = rawMsg || t('noReadableSummary');
    const idNum = Number(e.id);
    const idTip = getEventIdHelp(idNum);
    const repeat = Number(e.repeat) > 1 ? `<span class="dup-tag">${t('dedupTag', Number(e.repeat))}</span>` : '';

    let dateLine = '-';
    let timeLine = '-';
    if (settings.lang === 'zh') {
      const cn = F.toChineseTime(e.time);
      [dateLine, timeLine] = String(cn).split(' ');
    } else {
      const d = new Date(e.time);
      if (Number.isFinite(d.getTime())) {
        dateLine = d.toLocaleDateString('en-US');
        timeLine = d.toLocaleTimeString('en-US', { hour12: false });
      } else {
        dateLine = String(e.time || '-');
      }
    }

    return `<tr>
      <td>${idx + 1}</td>
      <td><div class="time-two"><span>${dateLine || '-'}</span><span>${timeLine || '-'}</span></div></td>
      <td><span class="id-pill" data-tip="${F.esc(idTip)}">${e.id || '-'}</span></td>
      <td>${e.provider || '-'}</td>
      <td>${e.level || '-'}</td>
      <td class="summary-cell" title="${F.esc(msg)}"><div class="summary-text">${F.esc(msg).replace(/\n/g, '<br>')}${repeat}</div></td>
    </tr>`;
  }).join('');
}

function openEventsModal() {
  const signals = cachedSystem?.eventSignals;
  if (!signals?.available) {
    els.statusLine.textContent = t('statusNoEvents');
    return;
  }
  renderEventsTable(signals);
  els.eventsModal.classList.remove('hidden');
  els.eventsModal.setAttribute('aria-hidden', 'false');
}

function closeEventsModal() {
  els.eventsModal.classList.add('hidden');
  els.eventsModal.setAttribute('aria-hidden', 'true');
  hideFloatingTip();
}

async function copyEvents() {
  const signals = cachedSystem?.eventSignals;
  const entries = Array.isArray(signals?.entries) ? signals.entries : [];
  const text = entries.map((e) => {
    const timeText = settings.lang === 'zh'
      ? F.toChineseTime(e.time)
      : (new Date(e.time).toLocaleString('en-US', { hour12: false }));
    const msg = String(e.message || '').trim() || t('noReadableSummary');
    return `[${timeText}] ID=${e.id || '-'} ${e.provider || '-'} ${e.level || '-'}\n${msg}`;
  }).join('\n\n');

  try {
    await navigator.clipboard.writeText(text || '');
    els.statusLine.textContent = t('statusCopyOk');
  } catch {
    els.statusLine.textContent = t('statusCopyFail');
  }
}

function updateStatusLine(system, status, explicitError) {
  if (explicitError) {
    els.statusLine.textContent = t('statusApiErr', explicitError);
    return;
  }
  if (status?.running) {
    els.statusLine.textContent = t('statusRunning', status.samples, fmtTime(status.remainingSec));
    return;
  }
  if (status?.hasSession) {
    els.statusLine.textContent = t('statusEnded', status.samples);
    return;
  }
  if (system?.collectOk === false) {
    els.statusLine.textContent = t('statusCollectLimited', system?.collectError || '');
    return;
  }
  els.statusLine.textContent = t('statusReady');
}

async function refreshAll() {
  try {
    const [system, status] = await Promise.all([api('/api/system'), api('/api/session/status')]);
    updateControls(status);
    renderSystem(system);
    renderLive(status);
    renderFindings(status);
    updateStatusLine(system, status, null);
  } catch (err) {
    updateControls({ running: false });
    updateStatusLine(null, null, err.message);
  }
}

function bindSettings() {
  els.settingsBtn.addEventListener('click', openSettingsModal);
  if (els.closeSettingsBtn) els.closeSettingsBtn.addEventListener('click', closeSettingsModal);

  els.langGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn) return;
    settings.lang = btn.getAttribute('data-lang');
    applyLanguage();
  });

  els.themeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme]');
    if (!btn) return;
    settings.theme = btn.getAttribute('data-theme');
    applyTheme();
  });

  if (els.fontGroup) {
    els.fontGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-font]');
      if (!btn) return;
      settings.font = btn.getAttribute('data-font');
      applyFont();
    });
  }

  if (els.heroMaskOpacity) {
    els.heroMaskOpacity.addEventListener('input', () => {
      settings.heroMaskOpacity = clampHeroMaskOpacity(els.heroMaskOpacity.value);
      applyHeroMaskOpacity({ preview: true });
    });
    els.heroMaskOpacity.addEventListener('pointerdown', beginHeroMaskPreview);
    els.heroMaskOpacity.addEventListener('pointerup', () => scheduleHeroMaskPreviewEnd());
    els.heroMaskOpacity.addEventListener('change', () => {
      settings.heroMaskOpacity = clampHeroMaskOpacity(els.heroMaskOpacity.value);
      applyHeroMaskOpacity({ preview: true });
    });
    els.heroMaskOpacity.addEventListener('focus', beginHeroMaskPreview);
    els.heroMaskOpacity.addEventListener('blur', () => scheduleHeroMaskPreviewEnd(120));
  }

  if (els.settingsModal) {
    els.settingsModal.addEventListener('click', (e) => {
      if (e.target === els.settingsModal) closeSettingsModal();
    });
  }

  if (els.saveAiSettingsBtn) {
    els.saveAiSettingsBtn.addEventListener('click', saveAiConfigFromUi);
  }
}

els.startBtn.addEventListener('click', async () => {
  try {
    updateControls({ running: true });
    els.statusLine.textContent = t('statusStarting');
    const durationMinutes = Number(els.duration.value) || 30;
    await api('/api/session/start', { method: 'POST', body: JSON.stringify({ durationMinutes }) });
    await refreshAll();
  } catch (err) {
    updateControls({ running: false });
    els.statusLine.textContent = t('statusStartErr', err.message);
  }
});

els.stopBtn.addEventListener('click', async () => {
  try {
    await api('/api/session/stop', { method: 'POST' });
    await refreshAll();
  } catch (err) {
    els.statusLine.textContent = t('statusStopErr', err.message);
  }
});

if (els.liveRefreshBtn) els.liveRefreshBtn.addEventListener('click', async () => {
  try {
    els.statusLine.textContent = t('statusLiveRefreshing');
    try {
      await api('/api/runtime/refresh', { method: 'POST' });
    } catch (err) {
      if (String(err?.message || '') !== 'not_found') {
        throw err;
      }
    }
    await refreshAll();
  } catch (err) {
    els.statusLine.textContent = t('statusRefreshErr', err.message);
  }
});

if (els.aiExplainBtn) {
  els.aiExplainBtn.addEventListener('click', runAiExplain);
}

els.closeEventsBtn.addEventListener('click', closeEventsModal);
els.copyEventsBtn.addEventListener('click', copyEvents);
els.eventsModal.addEventListener('click', (e) => {
  if (e.target === els.eventsModal) closeEventsModal();
});

els.eventsTableBody.addEventListener('mouseover', (e) => {
  const pill = e.target.closest('.id-pill');
  if (!pill) return;
  showFloatingTip(pill.getAttribute('data-tip') || '', e.clientX, e.clientY);
});

els.eventsTableBody.addEventListener('mousemove', (e) => {
  const pill = e.target.closest('.id-pill');
  if (!pill) return;
  showFloatingTip(pill.getAttribute('data-tip') || '', e.clientX, e.clientY);
});

els.eventsTableBody.addEventListener('mouseout', (e) => {
  if (!e.target.closest('.id-pill')) return;
  hideFloatingTip();
});

function bindHelpBadgeHover(container) {
  if (!container) return;

  container.addEventListener('mouseover', (e) => {
    const badge = e.target.closest('.help-badge');
    if (!badge) return;
    activeHelpBadge = badge;
    floatingTipHovered = false;
    clearFloatingTipHideTimer();
    const rect = badge.getBoundingClientRect();
    const itemCard = badge.closest('.metric, .kv-item');
    const itemRect = itemCard?.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const containerMidX = containerRect ? (containerRect.left + containerRect.width / 2) : (window.innerWidth / 2);
    const itemMidX = itemRect ? (itemRect.left + itemRect.width / 2) : (rect.left + rect.width / 2);
    const isRightColumn = itemMidX > containerMidX;
    const side = isRightColumn ? 'left' : 'right';
    const vertical = 'above';
    const anchorX = isRightColumn ? rect.left : rect.right;
    const anchorY = rect.top;
    showFloatingTip(badge.getAttribute('data-tip') || '', anchorX, anchorY, { side, vertical });
  });

  container.addEventListener('mousemove', (e) => {
    const badge = e.target.closest('.help-badge');
    if (!badge) return;
    activeHelpBadge = badge;
    clearFloatingTipHideTimer();
    const rect = badge.getBoundingClientRect();
    const itemCard = badge.closest('.metric, .kv-item');
    const itemRect = itemCard?.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const containerMidX = containerRect ? (containerRect.left + containerRect.width / 2) : (window.innerWidth / 2);
    const itemMidX = itemRect ? (itemRect.left + itemRect.width / 2) : (rect.left + rect.width / 2);
    const isRightColumn = itemMidX > containerMidX;
    const side = isRightColumn ? 'left' : 'right';
    const vertical = 'above';
    const anchorX = isRightColumn ? rect.left : rect.right;
    const anchorY = rect.top;
    showFloatingTip(badge.getAttribute('data-tip') || '', anchorX, anchorY, { side, vertical });
  });

  container.addEventListener('mouseout', (e) => {
    const badge = e.target.closest('.help-badge');
    if (!badge) return;
    const next = e.relatedTarget;
    if (next && (next.closest('.help-badge') || next.closest('.floating-tip'))) {
      activeHelpBadge = next.closest('.help-badge') || activeHelpBadge;
      return;
    }
    if (activeHelpBadge === badge) {
      activeHelpBadge = null;
    }
    scheduleFloatingTipHide();
  });
}

bindHelpBadgeHover(els.liveInfo);
bindHelpBadgeHover(els.baseInfo);

document.addEventListener('mousemove', (e) => {
  if (e.target.closest('.id-pill') || e.target.closest('.help-badge') || e.target.closest('.floating-tip')) return;
  activeHelpBadge = null;
  floatingTipHovered = false;
  hideFloatingTip();
});

document.addEventListener('scroll', () => hideFloatingTip(), true);
window.addEventListener('scroll', updateHeroMask, { passive: true });
window.addEventListener('blur', hideFloatingTip);
window.addEventListener('resize', () => {
  syncHeroFixedLayout();
  syncPanelHeights();
  updateHeroMask();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.eventsModal.classList.contains('hidden')) closeEventsModal();
  if (e.key === 'Escape' && els.settingsModal && !els.settingsModal.classList.contains('hidden')) closeSettingsModal();
});

bindSettings();
loadAiConfigToUi();
applyTheme();
applyFont();
applyLanguage();
applyHeroMaskOpacity();
setInterval(refreshAll, 4000);
syncHeroFixedLayout();
updateHeroMask();

(async () => {
  els.statusLine.textContent = t('statusAutoLoading');
  try {
    await api('/api/runtime/refresh', { method: 'POST' });
  } catch {
    // ignore
  }
  await refreshAll();
})();


window.LiveFormat = {
  fmt(v, suffix = '') {
    if (v === null || v === undefined || v === '') return '-';
    return `${v}${suffix}`;
  },

  fmtFixed(v, digits = 1, suffix = '') {
    if (v === null || v === undefined || v === '') return '-';
    const n = Number(v);
    if (!Number.isFinite(n)) return '-';
    return `${n.toFixed(digits)}${suffix}`;
  },

  one(v) {
    if (Array.isArray(v)) return v[0] || {};
    return v || {};
  },

  toNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  },

  formatGB(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return null;
    return `${(n / (1024 ** 3)).toFixed(0)}GB`;
  },

  esc(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  clipText(text, max = 24) {
    const s = String(text || '-');
    if (s.length <= max) return s;
    return `${s.slice(0, Math.max(4, max - 1))}…`;
  },

  classifyGpu(name, manufacturer = '') {
    const txt = `${name || ''} ${manufacturer || ''}`.toLowerCase();
    if (/(nvidia|geforce|rtx|gtx|radeon\s+rx)/i.test(txt)) return '独显';
    if (/(intel|uhd|iris|radeon\s+vega|radeon\s+graphics)/i.test(txt)) return '核显';
    return '显卡';
  },

  isVirtualGpu(name, manufacturer = '') {
    const txt = `${name || ''} ${manufacturer || ''}`.toLowerCase();
    return /(virtual|meta|microsoft basic render|remote|rdp|mirror|parsec)/i.test(txt);
  },

  detectDiskType(disk) {
    const media = String(disk?.MediaType || '').toUpperCase();
    const bus = String(disk?.InterfaceType || '').toUpperCase();
    const model = String(disk?.Model || '').toUpperCase();
    const pnp = String(disk?.PNPDeviceID || '').toUpperCase();

    const nvmePatterns = [
      /\bNVME\b/,
      /\bPCIE\b/,
      /\bNV1\b/,
      /\bSNV2[\w-]*\b/,
      /\bOM8PDP[\w-]*\b/,
      /\bOM3PDP[\w-]*\b/,
      /\bKC\d{4}\b/,
      /\bMZVL[\w-]*\b/,
      /\bMZVLB[\w-]*\b/,
      /\bMZVKW[\w-]*\b/,
      /\bMZHPV[\w-]*\b/,
      /\bMZALQ[\w-]*\b/,
      /\bMZ1L[\w-]*\b/,
      /\bPM9A1\b/,
      /\bPM981\b/,
      /\bPM991\b/,
      /\bPM983\b/,
      /\bPM961\b/,
      /\bSM951\b/,
      /\bSM961\b/,
      /\bSM981\b/,
      /\b980(?:\s+PRO)?\b/,
      /\b990(?:\s+PRO)?\b/,
      /\b970(?:\s+EVO|\s+PRO|\s+PLUS)?\b/,
      /\b960(?:\s+EVO|\s+PRO)?\b/,
      /\bSN5\d{2}\b/,
      /\bSN7\d{2}\b/,
      /\bSN8\d{2}\b/,
      /\bSN9\d{2}\b/,
      /\bSN530\b/,
      /\bSN550\b/,
      /\bSN570\b/,
      /\bSN580\b/,
      /\bSN750\b/,
      /\bSN770\b/,
      /\bSN850\b/,
      /\bSN850X\b/,
      /\bBLACK SN[\dX]+\b/,
      /\bWD[\s_-]?BLACK\b/,
      /\bWD BLUE SN\b/,
      /\bP2\b/,
      /\bP3(?:\s+PLUS)?\b/,
      /\bP5(?:\s+PLUS)?\b/,
      /\bCT\d+P[235]\b/,
      /\bCT\d+T500\b/,
      /\bT500\b/,
      /\b2200S\b/,
      /\b2210\b/,
      /\b2230\b/,
      /\b2300\b/,
      /\b2400\b/,
      /\bNM620\b/,
      /\bNM710\b/,
      /\bNM790\b/,
      /\bNM800\b/,
      /\bNM610\b/,
      /\bNQ790\b/,
      /\bMP600\b/,
      /\bMP510\b/,
      /\bMP400\b/,
      /\bFORCE MP\b/,
      /\bSSDPEKNW\b/,
      /\bSSDPEKNU\b/,
      /\bSSDPE2KX\b/,
      /\bSSDPE2MD\b/,
      /\b670P\b/,
      /\b660P\b/,
      /\b760P\b/,
      /\b600P\b/,
      /\bPRO 7600P\b/,
      /\bP41\b/,
      /\bP44\b/,
      /\bPC711\b/,
      /\bBC711\b/,
      /\bBC901\b/,
      /\bHFS[\w-]*\b/,
      /\b2450\b/,
      /\b3500\b/,
    ];
    const sataSsdPatterns = [
      /\bSA400\b/,
      /\bA400\b/,
      /\bKC600\b/,
      /\bUV400\b/,
      /\bUV500\b/,
      /\bSUV400\b/,
      /\bSU630\b/,
      /\bSU650\b/,
      /\bSU700\b/,
      /\bSU800\b/,
      /\bSU900\b/,
      /\bSP550\b/,
      /\bSP580\b/,
      /\bSP900\b/,
      /\bSP920\b/,
      /\bS55\b/,
      /\bS60\b/,
      /\bLNS100\b/,
      /\bMX500\b/,
      /\bBX500\b/,
      /\bM500\b/,
      /\bM550\b/,
      /\bM4-CT\b/,
      /\b870\s*EVO\b/,
      /\b870\s*QVO\b/,
      /\b860\s*EVO\b/,
      /\b860\s*QVO\b/,
      /\b850\s*EVO\b/,
      /\b850\s*PRO\b/,
      /\bSSD\s*PLUS\b/,
      /\bULTRA\s*3D\b/,
      /\bEXTREME\s*PRO\b/,
      /\bWD\s*BLUE\s*3D\b/,
      /\bBLUE\s*SA510\b/,
      /\bBLUE PC SSD\b/,
      /\bNS100\b/,
      /\bNS200\b/,
      /\bGX2\b/,
      /\bCX2\b/,
      /\bAX2\b/,
      /\bVULCAN\b/,
    ];
    const hddPatterns = [
      /\bHDD\b/,
      /^WDC WD/,
      /^WD\d/,
      /^ST\d/,
      /^TOSHIBA/,
      /^HGST/,
      /^HITACHI/,
      /^HTS\d/,
      /^HUA\d/,
      /^HUS\d/,
      /\bBARRACUDA\b/,
      /\bBLUE\b/,
      /\bPURPLE\b/,
      /\bIRONWOLF\b/,
    ];

    const looksKnownNvmeModel = nvmePatterns.some((pattern) => pattern.test(model));
    const looksKnownSataSsdModel = sataSsdPatterns.some((pattern) => pattern.test(model));
    const looksNvme = bus.includes('NVME') || model.includes('NVME') || pnp.includes('NVME') || looksKnownNvmeModel;
    const looksSsd = looksNvme
      || media.includes('SSD')
      || bus.includes('SSD')
      || model.includes('SSD')
      || pnp.includes('SSD')
      || looksKnownSataSsdModel;
    const looksKnownHdd = hddPatterns.some((pattern) => pattern.test(model));

    if (looksNvme) return 'NVMe SSD';
    if (looksKnownSataSsdModel) return 'SATA SSD';
    if (looksSsd && (bus.includes('SATA') || bus.includes('ATA') || bus.includes('AHCI') || bus.includes('IDE') || pnp.includes('ATA') || pnp.includes('SATA'))) {
      return 'SATA SSD';
    }
    if (looksSsd) return 'SSD';
    if (media.includes('HDD')) return 'HDD';
    if (media.includes('HARD DISK') && !looksSsd && (bus.includes('IDE') || looksKnownHdd)) return 'HDD';
    if (bus.includes('USB')) return model.includes('SSD') ? 'USB SSD' : 'USB 磁盘';
    return '未知类型';
  },

  computeStability(signals) {
    const entries = Array.isArray(signals?.entries) ? signals.entries : [];
    const critical = new Set([41, 6008, 4101, 141, 117, 17]);
    const hit = entries.filter((e) => critical.has(Number(e.id))).length;
    if (hit >= 6) return { level: '高', hit };
    if (hit >= 2) return { level: '中', hit };
    return { level: '低', hit };
  },

  toChineseTime(value) {
    if (!value) return '-';
    let d = null;
    if (/^\/Date\(\d+\)\/$/.test(value)) {
      const ms = Number(value.replace(/[^\d]/g, ''));
      if (Number.isFinite(ms)) d = new Date(ms);
    } else {
      d = new Date(value);
    }
    if (!d || Number.isNaN(d.getTime())) return String(value);
    const yy = d.getFullYear();
    const mm = d.getMonth() + 1;
    const dd = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${yy}年${mm}月${dd}日 ${hh}:${mi}:${ss}`;
  },
};

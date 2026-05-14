'use strict';

function parseEventTimeMs(timeText) {
  const s = String(timeText || '').trim();
  if (!s) return null;
  const d = new Date(s.replace(' ', 'T'));
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function buildEventSignalCollector({ runPowerShellJson, toNumber }) {
  return async function collectEventSignals(days = 14) {
    const safeDays = Math.max(1, Math.min(30, Number(days) || 14));
    const script = `
$start = (Get-Date).AddDays(-${safeDays})
$all = Get-WinEvent -FilterHashtable @{ LogName='System'; StartTime=$start } -ErrorAction SilentlyContinue
$filtered = $all | Where-Object {
  ($_.Id -in 41,4101,6008,117,141) -or
  (($_.Id -eq 153) -and ($_.ProviderName -match 'nvlddmkm|Display|DxgKrnl')) -or
  (($_.Id -eq 14) -and ($_.ProviderName -match 'nvlddmkm|amdkmdag|Display|WHEA|DxgKrnl')) -or
  ($_.ProviderName -match 'Display|nvlddmkm|amdkmdag|igfx|WHEA-Logger|DxgKrnl')
} | Sort-Object TimeCreated -Descending | Select-Object -First 1800
$rows = $filtered | ForEach-Object {
  [PSCustomObject]@{
    TimeText = $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
    Id = $_.Id
    ProviderName = $_.ProviderName
    LevelDisplayName = $_.LevelDisplayName
    Message = $_.Message
  }
}
$rows | ConvertTo-Json -Depth 4 -Compress
`;

    let data = await runPowerShellJson(script, 22000);
    if (!data || data.__error) {
      const compactScript = `
$start = (Get-Date).AddDays(-${safeDays})
$all = Get-WinEvent -FilterHashtable @{ LogName='System'; StartTime=$start } -ErrorAction SilentlyContinue
$filtered = $all | Where-Object {
  ($_.Id -in 41,4101,6008,117,141) -or
  (($_.Id -eq 153) -and ($_.ProviderName -match 'nvlddmkm|Display|DxgKrnl')) -or
  (($_.Id -eq 14) -and ($_.ProviderName -match 'nvlddmkm|amdkmdag|Display|WHEA|DxgKrnl')) -or
  ($_.ProviderName -match 'Display|nvlddmkm|amdkmdag|igfx|WHEA-Logger|DxgKrnl')
} | Sort-Object TimeCreated -Descending | Select-Object -First 320
$rows = $filtered | ForEach-Object {
  $msg = ''
  if ($_.Message) {
    $msg = $_.Message.ToString().Replace([char]13," ").Replace([char]10," ").Trim()
    if ($msg.Length -gt 240) { $msg = $msg.Substring(0, 240) }
  }
  [PSCustomObject]@{
    TimeText = $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
    Id = $_.Id
    ProviderName = $_.ProviderName
    LevelDisplayName = $_.LevelDisplayName
    Message = $msg
  }
}
$rows | ConvertTo-Json -Depth 3 -Compress
`;
      data = await runPowerShellJson(compactScript, 16000);
    }
    if (!data || data.__error) {
      return { available: false, days: safeDays, total: 0, entries: [], error: data?.__error || 'event_query_failed' };
    }

    const arr = Array.isArray(data) ? data : [data];
    const rawEntries = arr.map((e) => ({
      time: e.TimeText || e.TimeCreated || null,
      id: toNumber(e.Id),
      provider: e.ProviderName || null,
      level: e.LevelDisplayName || null,
      message: String(e.Message || '').replace(/\r\n/g, '\n').trim(),
    }));

    // 5 秒窗口去重：同类事件（ID/来源/摘要）在极短时间风暴里合并成一条，保留重复次数
    const byKey = new Map();
    const deduped = [];
    for (const item of rawEntries) {
      const msgKey = String(item.message || '').replace(/\s+/g, ' ').toLowerCase().slice(0, 300);
      const ms = parseEventTimeMs(item.time);
      const timeBucket = ms === null ? String(item.time || '').slice(0, 19) : String(Math.floor(ms / 5000));
      const key = [timeBucket, item.id || '-', item.provider || '-', item.level || '-', msgKey].join('|');
      const idx = byKey.get(key);
      if (idx !== undefined) {
        deduped[idx].repeat = (deduped[idx].repeat || 1) + 1;
      } else {
        const row = { ...item, repeat: 1 };
        byKey.set(key, deduped.length);
        deduped.push(row);
      }
    }

    return {
      available: true,
      days: safeDays,
      total: deduped.length,
      rawTotal: rawEntries.length,
      entries: deduped.slice(0, 320),
    };
  };
}

module.exports = {
  buildEventSignalCollector,
};

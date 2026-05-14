'use strict';

function buildSessionAnalyzer({ toNumber }) {
  function getTemperatureValue(sample) {
    const next = toNumber(sample?.temperatureValue);
    if (next !== null) {
      return next;
    }
    const legacy = toNumber(sample?.fanValue);
    const legacySource = String(sample?.fanSource || '');
    return legacy !== null && (String(sample?.fanUnit || '').toUpperCase() === 'C' || legacySource.includes('temp'))
      ? legacy
      : null;
  }

  function getFanSpeedValue(sample) {
    const next = toNumber(sample?.fanSpeedValue);
    if (next !== null) {
      return next;
    }
    const legacy = toNumber(sample?.fanValue);
    const legacySource = String(sample?.fanSource || '');
    return legacy !== null && ['nvidia-smi-fan', 'win32-fan'].includes(legacySource)
      ? legacy
      : null;
  }

  function sumRepeats(entries, predicate) {
    return entries.reduce((sum, item) => {
      if (!predicate(item)) {
        return sum;
      }
      return sum + Math.max(1, toNumber(item.repeat) || 1);
    }, 0);
  }

  function buildThermalSummary(samples) {
    const validSamples = samples.filter((item) => getTemperatureValue(item) !== null);
    const sourceCounts = {};

    for (const item of validSamples) {
      const key = String(item?.temperatureSource || item?.fanSource || 'unknown');
      sourceCounts[key] = (sourceCounts[key] || 0) + 1;
    }

    const dominantSource = Object.entries(sourceCounts)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    const latest = [...validSamples].reverse().find((item) => getTemperatureValue(item) !== null) || null;

    return {
      available: validSamples.length > 0,
      dominantSource,
      sampleCount: validSamples.length,
      sourceCounts,
      latest: latest ? {
        value: getTemperatureValue(latest),
        unit: latest.temperatureUnit || latest.fanUnit || null,
        source: latest.temperatureSource || latest.fanSource || null,
        time: latest.t || null,
      } : null,
    };
  }

  function buildFanSummary(samples) {
    const validSamples = samples.filter((item) => getFanSpeedValue(item) !== null);
    const sourceCounts = {};

    for (const item of validSamples) {
      const key = String(item?.fanSpeedSource || 'unknown');
      sourceCounts[key] = (sourceCounts[key] || 0) + 1;
    }

    const dominantSource = Object.entries(sourceCounts)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    const latest = [...validSamples].reverse().find((item) => getFanSpeedValue(item) !== null) || null;

    return {
      available: validSamples.length > 0,
      dominantSource,
      sampleCount: validSamples.length,
      sourceCounts,
      latest: latest ? {
        value: getFanSpeedValue(latest),
        unit: latest.fanSpeedUnit || null,
        source: latest.fanSpeedSource || null,
        time: latest.t || null,
      } : null,
    };
  }

  function buildPowerPlanSummary(samples) {
    const plans = samples
      .map((item) => String(item?.activePowerPlan || '').trim())
      .filter(Boolean);
    const powerSources = samples
      .map((item) => String(item?.powerSource || '').trim())
      .filter(Boolean);
    const batteryStates = samples
      .map((item) => String(item?.batteryState || '').trim())
      .filter(Boolean);

    const counts = {};
    for (const plan of plans) {
      counts[plan] = (counts[plan] || 0) + 1;
    }
    const powerSourceCounts = {};
    for (const source of powerSources) {
      powerSourceCounts[source] = (powerSourceCounts[source] || 0) + 1;
    }
    const batteryStateCounts = {};
    for (const state of batteryStates) {
      batteryStateCounts[state] = (batteryStateCounts[state] || 0) + 1;
    }

    const dominant = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const dominantPowerSource = Object.entries(powerSourceCounts)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const dominantBatteryState = Object.entries(batteryStateCounts)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    return {
      available: plans.length > 0 || powerSources.length > 0 || batteryStates.length > 0,
      dominant,
      seen: counts,
      powerSources: powerSourceCounts,
      dominantPowerSource,
      batteryStates: batteryStateCounts,
      dominantBatteryState,
    };
  }

  return function analyzeSession(session, systemInfo) {
    const samples = Array.isArray(session?.samples) ? session.samples : [];
    const signals = Array.isArray(systemInfo?.eventSignals?.entries) ? systemInfo.eventSignals.entries : [];
    const hit = (predicate) => samples.filter(predicate).length;
    const max = (key) => {
      const vals = samples.map((x) => toNumber(x[key])).filter((x) => x !== null);
      return vals.length ? Math.max(...vals) : null;
    };

    const throttleCount = hit((s) =>
      s.cpuFreqRatio !== null
      && s.cpuFreqRatio < 0.58
      && s.cpuUsagePct !== null
      && s.cpuUsagePct > 55
    );
    const diskBusyCount = hit((s) => s.diskBusyPct !== null && s.diskBusyPct > 92);
    const diskLatencyCount = hit((s) => s.diskLatencyMs !== null && s.diskLatencyMs > 25);
    const memCount = hit((s) => s.memoryUsedPct !== null && s.memoryUsedPct > 88);
    const commitCount = hit((s) => s.memoryCommitPct !== null && s.memoryCommitPct > 75);

    const graphicsCount = sumRepeats(signals, (item) => [14, 117, 141, 153, 4101].includes(toNumber(item.id)));
    const wheaCount = sumRepeats(signals, (item) => toNumber(item.id) === 17);
    const powerLossCount = sumRepeats(signals, (item) => [41, 6008].includes(toNumber(item.id)));

    const findings = [];

    if (graphicsCount >= 1 && powerLossCount >= 1) {
      findings.push({
        level: 'high',
        code: 'graphics_stability_risk',
        title: '\u5b58\u5728\u9ed1\u5c4f\u6216\u663e\u5361\u7a33\u5b9a\u6027\u98ce\u9669',
        detail: `\u8fd1 ${systemInfo?.eventSignals?.days || 14} \u5929\u5185\u540c\u65f6\u51fa\u73b0\u4e86\u663e\u5361\u5f02\u5e38\u4e8b\u4ef6\u4e0e\u5f02\u5e38\u5173\u673a/\u91cd\u542f\u8bb0\u5f55\uff0c\u548c\u9ed1\u5c4f\u3001\u9a71\u52a8\u8d85\u65f6\u6216\u663e\u5361\u94fe\u8def\u4e0d\u7a33\u5b9a\u7684\u75c7\u72b6\u76f8\u7b26\u3002`,
      });
    } else if (graphicsCount >= 1) {
      findings.push({
        level: 'medium',
        code: 'graphics_warning_history',
        title: '\u68c0\u6d4b\u5230\u663e\u5361\u76f8\u5173\u5f02\u5e38\u8bb0\u5f55',
        detail: `\u8fd1 ${systemInfo?.eventSignals?.days || 14} \u5929\u5185\u51fa\u73b0\u8fc7\u663e\u5361\u6216\u663e\u793a\u94fe\u8def\u5f02\u5e38\u4e8b\u4ef6\uff0c\u5efa\u8bae\u4f18\u5148\u68c0\u67e5\u663e\u5361\u9a71\u52a8\u3001\u5916\u63a5\u663e\u793a\u94fe\u8def\u548c\u4f9b\u7535\u7a33\u5b9a\u6027\u3002`,
      });
    }

    if (wheaCount >= 20) {
      findings.push({
        level: 'high',
        code: 'pcie_hardware_warning',
        title: '\u5b58\u5728\u8f83\u5bc6\u96c6\u7684\u786c\u4ef6\u7ea0\u9519\u8bb0\u5f55',
        detail: `\u8fd1 ${systemInfo?.eventSignals?.days || 14} \u5929\u5185\u68c0\u6d4b\u5230\u8f83\u591a WHEA/PCIe \u7ea0\u9519\u4e8b\u4ef6\uff0c\u5e38\u89c1\u4e8e\u663e\u5361\u94fe\u8def\u3001PCIe \u8bbe\u5907\u6216\u4e3b\u677f\u901a\u9053\u7a33\u5b9a\u6027\u6ce2\u52a8\u3002`,
      });
    }

    if (throttleCount >= 4) {
      findings.push({
        level: 'high',
        code: 'thermal_throttling_suspected',
        title: '\u7591\u4f3c\u70ed\u964d\u9891',
        detail: '\u68c0\u6d4b\u5230\u591a\u6b21\u9ad8\u8d1f\u8f7d\u4e0b CPU \u9891\u7387\u660e\u663e\u4f4e\u4e8e\u5cf0\u503c\uff0c\u53ef\u80fd\u5df2\u7ecf\u5f71\u54cd\u7cfb\u7edf\u54cd\u5e94\u548c\u529e\u516c\u6d41\u7545\u5ea6\u3002',
      });
    }

    if (diskBusyCount >= 5 || diskLatencyCount >= 5) {
      findings.push({
        level: 'high',
        code: 'disk_bottleneck',
        title: '\u78c1\u76d8\u6d3b\u8dc3\u5ea6\u6301\u7eed\u504f\u9ad8',
        detail: '\u68c0\u6d4b\u671f\u95f4\u78c1\u76d8\u5fd9\u788c\u5ea6\u6216\u4f20\u8f93\u5ef6\u8fdf\u591a\u6b21\u504f\u9ad8\uff0c\u53ef\u80fd\u5bfc\u81f4\u6587\u4ef6\u3001Excel \u6216\u5e94\u7528\u6253\u5f00\u8f6c\u5708\u3001\u53cd\u5e94\u53d8\u6162\u3002',
      });
    }

    if (memCount >= 5) {
      findings.push({
        level: 'medium',
        code: 'memory_pressure',
        title: '\u5185\u5b58\u538b\u529b\u504f\u9ad8',
        detail: '\u5185\u5b58\u4f7f\u7528\u7387\u6301\u7eed\u5904\u4e8e\u9ad8\u4f4d\uff0c\u53ef\u80fd\u5f15\u53d1\u5206\u9875\u3001\u5207\u6362\u5361\u987f\u548c\u54cd\u5e94\u53d8\u6162\u3002',
      });
    }

    if (commitCount >= 5) {
      findings.push({
        level: 'medium',
        code: 'commit_pressure_high',
        title: '\u63d0\u4ea4\u538b\u529b\u6301\u7eed\u504f\u9ad8',
        detail: '\u68c0\u6d4b\u5230\u7cfb\u7edf\u63d0\u4ea4\u538b\u529b\u957f\u65f6\u95f4\u5904\u4e8e\u9ad8\u4f4d\u3002\u8fd9\u79cd\u60c5\u51b5\u4e0b\uff0c\u5373\u4f7f\u201c\u9ad8\u5185\u5b58\u8fdb\u7a0b\u201d\u770b\u8d77\u6765\u4e0d\u7a81\u51fa\uff0c\u4e5f\u53ef\u80fd\u662f\u591a\u4e2a\u540e\u53f0\u8fdb\u7a0b\u3001\u6d4f\u89c8\u5668\u6807\u7b7e\u3001\u9a71\u52a8\u6216\u5df2\u627f\u8bfa\u4f46\u672a\u5e38\u9a7b\u7684\u5185\u5b58\u5171\u540c\u628a\u7cfb\u7edf\u53d8\u7d27\u4e86\u3002',
      });
    }

    const healthRatio = systemInfo?.batteryHealth?.healthRatio;
    if (healthRatio !== null && healthRatio !== undefined) {
      if (healthRatio < 0.7) {
        findings.push({
          level: 'high',
          code: 'battery_degraded',
          title: '\u7535\u6c60\u8870\u51cf\u8f83\u660e\u663e',
          detail: `\u5f53\u524d\u6ee1\u5145\u5bb9\u91cf\u7ea6\u4e3a\u8bbe\u8ba1\u5bb9\u91cf\u7684 ${(healthRatio * 100).toFixed(1)}%\uff0c\u5efa\u8bae\u91cd\u70b9\u68c0\u67e5\u7535\u6c60\u5065\u5eb7\u4e0e\u6563\u70ed\u72b6\u6001\u3002`,
        });
      } else if (healthRatio < 0.8) {
        findings.push({
          level: 'medium',
          code: 'battery_degraded_moderate',
          title: '\u7535\u6c60\u5b58\u5728\u4e00\u5b9a\u8870\u51cf',
          detail: `\u5f53\u524d\u6ee1\u5145\u5bb9\u91cf\u7ea6\u4e3a\u8bbe\u8ba1\u5bb9\u91cf\u7684 ${(healthRatio * 100).toFixed(1)}%\uff0c\u5efa\u8bae\u7ee7\u7eed\u89c2\u5bdf\u7eed\u822a\u4e0e\u53d1\u70ed\u8868\u73b0\u3002`,
        });
      }
    }

    if (findings.length === 0) {
      findings.push({
        level: 'info',
        code: 'no_major_issue_detected',
        title: '\u672a\u53d1\u73b0\u663e\u8457\u5355\u70b9\u74f6\u9888',
        detail: '\u672c\u8f6e\u91c7\u6837\u6ca1\u6709\u89e6\u53d1\u9ad8\u7f6e\u4fe1\u5ea6\u5f02\u5e38\uff0c\u5efa\u8bae\u5728\u66f4\u63a5\u8fd1\u65e5\u5e38\u95ee\u9898\u590d\u73b0\u573a\u666f\u7684\u8d1f\u8f7d\u4e0b\u5ef6\u957f\u68c0\u6d4b\u65f6\u95f4\u518d\u590d\u6d4b\u3002',
      });
    }

    const summary = {
      samples: samples.length,
      durationSec: Math.round((new Date(session.endedAt) - new Date(session.startedAt)) / 1000),
      peaks: {
        cpuUsagePct: max('cpuUsagePct'),
        diskBusyPct: max('diskBusyPct'),
        diskLatencyMs: max('diskLatencyMs'),
        diskQueueDepth: max('diskQueueDepth'),
        memoryUsedPct: max('memoryUsedPct'),
        memoryCommitPct: max('memoryCommitPct'),
        temperatureValue: samples.reduce((out, item) => {
          const v = getTemperatureValue(item);
          return v !== null ? Math.max(out ?? v, v) : out;
        }, null),
        fanSpeedValue: samples.reduce((out, item) => {
          const v = getFanSpeedValue(item);
          return v !== null ? Math.max(out ?? v, v) : out;
        }, null),
        gpuUsagePseudoPct: max('gpuUsagePseudoPct'),
      },
      eventSummary: {
        graphicsCount,
        wheaCount,
        powerLossCount,
        commitCount,
        diskBusyCount,
        diskLatencyCount,
      },
      thermal: buildThermalSummary(samples),
      fan: buildFanSummary(samples),
      powerPlan: buildPowerPlanSummary(samples),
    };

    return {
      generatedAt: new Date().toISOString(),
      summary,
      findings,
      suggestions: [
        '\u5148\u5728 Lenovo Vantage \u66f4\u65b0 BIOS\u3001\u82af\u7247\u7ec4\u3001\u7535\u6e90\u7ba1\u7406\u548c\u663e\u5361\u9a71\u52a8\u3002',
        '\u590d\u6d4b\u65f6\u5c3d\u91cf\u4fdd\u6301\u548c\u95ee\u9898\u53d1\u751f\u65f6\u63a5\u8fd1\u7684\u529e\u516c\u6d41\u7a0b\uff0c\u4fbf\u4e8e\u524d\u540e\u5bf9\u6bd4\u3002',
        '\u5982\u679c\u4ecd\u53cd\u590d\u9ed1\u5c4f\u6216\u5f02\u5e38\u91cd\u542f\uff0c\u4f18\u5148\u6392\u67e5\u663e\u5361\u9a71\u52a8\u7248\u672c\u3001\u5916\u63a5\u8bbe\u5907\u3001\u4f9b\u7535\u548c\u6563\u70ed\u3002',
      ],
    };
  };
}

module.exports = {
  buildSessionAnalyzer,
};

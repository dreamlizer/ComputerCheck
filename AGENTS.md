# Agent Notes

## Project Overview

This is a local Windows health diagnostic tool for ThinkPad/X1-style machines. It has a Node HTTP server, a static browser UI, and an Electron desktop wrapper.

## Main Entry Points

- `server.js`: HTTP API, system information collection, report output, DeepSeek report explanation.
- `lib/runtime-metrics.js`: runtime telemetry collection for CPU, memory, disk, power, thermal, fan, and process lists.
- `lib/session-manager.js`: detection session lifecycle and JSON report writing.
- `public/index.html`, `public/app.js`, `public/styles.css`: browser UI.
- `electron/main.cjs`: desktop wrapper that starts the server and opens the UI.
- `Launch-ThinkPad-Health.bat`: portable script entry.
- `Start-ThinkPad-Health.bat`: user-facing launcher that calls `Launch-ThinkPad-Health.bat`.

## Current Runtime Decisions

- New reports default to the desktop folder `ThinkPad健康诊断报告`.
- `TP_REPORT_DIR` can override the report directory.
- Battery reports are written to the same report directory and old battery report HTML files are trimmed by `TP_BATTERY_REPORT_KEEP`, defaulting to 10.
- The UI title mask is a user setting stored in localStorage. Default opacity is 75%; 0 disables the behavior.
- The title mask setting appears before the DeepSeek API Key setting.
- Runtime metric collection is intentionally split into smaller PowerShell/WMI paths so one failed chain does not collapse all live metrics.
- Power plan display maps common Windows power scheme GUIDs to readable labels.
- CPU temperature is best-effort only. Standard Windows interfaces often do not expose it, so the app may show system thermal zone or GPU temperature instead.
- Optional sensor bridges live under `tools/LibreHardwareMonitor/` and `tools/OpenHardwareMonitor/`.

## Useful Commands

- `node --check server.js`
- `node --check lib/runtime-metrics.js`
- `node --check public/app.js`
- `node --check electron/main.cjs`
- `Start-ThinkPad-Health.bat`
- `打包发布.bat`

## Packaging Notes

Run `打包发布.bat` to regenerate the distributable desktop build in `dist`. The repository also contains generated folders such as `dist`, `release`, `reports`, and `node_modules`; avoid treating those as source documentation.

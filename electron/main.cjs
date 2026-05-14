const { app, BrowserWindow, Menu } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const APP_HOST = '127.0.0.1';
const DEFAULT_PORT = 17888;
const MAX_PORT_ATTEMPTS = 11;
const SPLASH_POLL_INTERVAL_MS = 220;
const START_TIMEOUT_MS = 25000;
const REPORT_FOLDER_NAME = 'ThinkPad健康诊断报告';

let splashWindow = null;
let mainWindow = null;
let serverProcess = null;
let shuttingDown = false;

app.setName('ThinkPad X1 健康诊断');

function getIconPath() {
  return path.join(app.getAppPath(), 'build', 'icon.png');
}

function getRuntimeRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app-runtime');
  }
  return app.getAppPath();
}

function getServerEntry() {
  return path.join(getRuntimeRoot(), 'server.js');
}

function getReportDir() {
  return path.join(app.getPath('desktop'), REPORT_FOLDER_NAME);
}

function getRuntimeStateFile() {
  return path.join(app.getPath('userData'), '.runtime-port.json');
}

function setSplashProgress(percent, phase) {
  if (!splashWindow || splashWindow.isDestroyed()) {
    return;
  }
  const safePhase = JSON.stringify(String(phase || '正在准备诊断界面...'));
  splashWindow.webContents
    .executeJavaScript(`window.__setProgress(${Number(percent) || 0}, ${safePhase});`, true)
    .catch(() => {});
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 520,
    height: 320,
    frame: false,
    show: true,
    transparent: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    backgroundColor: '#0f2340',
    icon: getIconPath(),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: false,
    },
  });

  const html = `
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      :root {
        --bg0: #0f2340;
        --bg1: #17365d;
        --bg2: #2f5f93;
        --ink: #f5f9ff;
        --muted: #c7d7ea;
      }
      html, body { margin: 0; width: 100%; height: 100%; }
      body {
        font-family: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
        color: var(--ink);
        background:
          radial-gradient(circle at 16% 12%, rgba(139, 192, 255, 0.22), transparent 36%),
          linear-gradient(135deg, var(--bg0), var(--bg1) 54%, var(--bg2));
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .card {
        width: 430px;
        padding: 22px 22px 20px;
        border-radius: 18px;
        background: rgba(255, 255, 255, 0.08);
        box-shadow: 0 18px 48px rgba(0, 0, 0, 0.24);
        border: 1px solid rgba(255, 255, 255, 0.16);
      }
      .row {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-bottom: 16px;
      }
      .badge {
        width: 62px;
        height: 62px;
        border-radius: 16px;
        background: rgba(8, 18, 36, 0.34);
        display: grid;
        place-items: center;
        border: 1px solid rgba(255, 255, 255, 0.12);
      }
      .title {
        font-size: 24px;
        font-weight: 700;
        margin: 0 0 6px;
      }
      .sub {
        margin: 0;
        color: var(--muted);
        font-size: 13px;
      }
      .meta {
        display: flex;
        justify-content: space-between;
        margin-bottom: 8px;
        font-size: 13px;
      }
      .bar {
        height: 12px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.18);
        overflow: hidden;
      }
      .fill {
        width: 0%;
        height: 100%;
        background: linear-gradient(90deg, #77a8df, #c3e0ff);
        transition: width 180ms linear;
      }
      .footer {
        margin-top: 14px;
        color: rgba(238, 245, 255, 0.82);
        font-size: 12px;
      }
      svg { display: block; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="row">
        <div class="badge" aria-hidden="true">
          <svg viewBox="0 0 72 72" width="38" height="38" xmlns="http://www.w3.org/2000/svg">
            <rect x="11" y="14" width="50" height="35" rx="4" fill="#101212"/>
            <rect x="15" y="18" width="42" height="27" rx="2" fill="#212626"/>
            <rect x="6" y="50" width="60" height="7" rx="3.5" fill="#121515"/>
            <circle cx="54" cy="22" r="2.1" fill="#d23c4d"/>
          </svg>
        </div>
        <div>
          <p class="title">ThinkPad X1 健康诊断</p>
          <p class="sub">正在初始化本机检测环境，请稍等片刻...</p>
        </div>
      </div>
      <div class="meta">
        <span id="phase">正在启动诊断引擎...</span>
        <span id="percent">0%</span>
      </div>
      <div class="bar"><div class="fill" id="fill"></div></div>
      <div class="footer">本地诊断，不上传电脑数据。首次启动稍慢是正常现象。</div>
    </div>
    <script>
      window.__setProgress = (percent, phase) => {
        const p = Math.max(0, Math.min(100, Math.floor(percent || 0)));
        document.getElementById('fill').style.width = p + '%';
        document.getElementById('percent').textContent = p + '%';
        if (phase) document.getElementById('phase').textContent = phase;
      };
    </script>
  </body>
</html>`;

  splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  splashWindow.on('closed', () => {
    splashWindow = null;
  });
}

function readSavedPort() {
  try {
    const file = getRuntimeStateFile();
    if (!fs.existsSync(file)) {
      return null;
    }
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const port = Number(data?.port);
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

function requestMeta(port) {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: APP_HOST,
      port,
      path: '/api/meta',
      timeout: 1800,
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const data = JSON.parse(raw || '{}');
          resolve(data);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('meta-timeout')));
    req.on('error', reject);
  });
}

function startServerProcess() {
  const runtimeRoot = getRuntimeRoot();
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    TP_OPEN_BROWSER: '0',
    TP_REPORT_DIR: getReportDir(),
    TP_RUNTIME_STATE_FILE: getRuntimeStateFile(),
  };

  serverProcess = spawn(process.execPath, [getServerEntry()], {
    cwd: runtimeRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout?.on('data', (chunk) => {
    process.stdout.write(`[desktop-server] ${chunk}`);
  });
  serverProcess.stderr?.on('data', (chunk) => {
    process.stderr.write(`[desktop-server] ${chunk}`);
  });
  serverProcess.once('exit', (code) => {
    if (!shuttingDown && code !== 0) {
      const detail = `诊断服务提前退出（code=${code ?? 'null'}）。`;
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="font-family:Segoe UI,Microsoft YaHei UI,sans-serif;background:#0f2340;color:#fff;display:flex;align-items:center;justify-content:center;height:100%;margin:0"><div><h2>启动失败</h2><p>${detail}</p></div></body></html>`)}`);
      }
    }
  });
}

async function waitForServerReady() {
  const startedAt = Date.now();
  let lastPort = null;

  while (Date.now() - startedAt < START_TIMEOUT_MS) {
    const elapsed = Date.now() - startedAt;
    const percent = Math.min(92, 12 + Math.round((elapsed / START_TIMEOUT_MS) * 72));
    let phase = '正在启动诊断引擎...';
    if (elapsed > 3500) phase = '正在加载本机监控模块...';
    if (elapsed > 8500) phase = '正在准备诊断界面...';

    setSplashProgress(percent, phase);

    const port = readSavedPort() || lastPort || DEFAULT_PORT;
    lastPort = port;
    try {
      const meta = await requestMeta(port);
      if (meta?.appName) {
        setSplashProgress(100, '启动完成，正在打开界面...');
        return port;
      }
    } catch {
      for (let offset = 0; offset < MAX_PORT_ATTEMPTS; offset += 1) {
        const probe = DEFAULT_PORT + offset;
        try {
          const meta = await requestMeta(probe);
          if (meta?.appName) {
            setSplashProgress(100, '启动完成，正在打开界面...');
            return probe;
          }
        } catch {
          // Continue probing.
        }
      }
    }

    await new Promise((resolve) => setTimeout(resolve, SPLASH_POLL_INTERVAL_MS));
  }

  throw new Error('诊断服务启动超时。');
}

function createMainWindow(port) {
  mainWindow = new BrowserWindow({
    title: 'ThinkPad X1 健康诊断',
    width: 1400,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    show: false,
    backgroundColor: '#edf4ef',
    autoHideMenuBar: true,
    icon: getIconPath(),
    webPreferences: {
      preload: path.join(app.getAppPath(), 'electron', 'preload.cjs'),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
    }
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://${APP_HOST}:${port}/?desktop=1`);
}

async function bootstrapDesktop() {
  Menu.setApplicationMenu(null);
  createSplashWindow();
  setSplashProgress(6, '正在准备启动环境...');
  startServerProcess();
  const port = await waitForServerReady();
  createMainWindow(port);
}

app.whenReady().then(async () => {
  try {
    await bootstrapDesktop();
  } catch (err) {
    console.error('[desktop] startup failed:', err);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  shuttingDown = true;
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // Ignore shutdown races.
    }
  }
});

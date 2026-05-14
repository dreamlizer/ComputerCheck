const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const serverFile = path.join(__dirname, 'server.js');
let child = null;
let restarting = false;
let crashRestartTimer = null;

function runServer() {
  child = spawn(process.execPath, [serverFile], {
    stdio: 'inherit',
    windowsHide: false,
  });

  child.on('exit', (code, signal) => {
    if (restarting) {
      return;
    }
    if (signal) {
      console.log(`[runner] server exited by signal: ${signal}`);
      return;
    }
    if (code !== 0) {
      console.log(`[runner] server exited with code: ${code}, retry in 1.2s...`);
      clearTimeout(crashRestartTimer);
      crashRestartTimer = setTimeout(() => {
        runServer();
      }, 1200);
    }
  });
}

function restartServer() {
  if (!child) {
    runServer();
    return;
  }
  restarting = true;
  console.log('[runner] detected backend change, restarting server...');
  child.once('exit', () => {
    restarting = false;
    runServer();
  });
  child.kill();
}

runServer();

let timer = null;
fs.watch(serverFile, { persistent: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(restartServer, 220);
});

process.on('SIGINT', () => {
  if (child) {
    child.kill('SIGINT');
  }
  process.exit(0);
});

'use strict';
/* Node-Wrapper für den Electron-UI-Test (Reiter/Auswahl/Slicen).
   Ohne Anzeige wird xvfb-run genutzt, wenn vorhanden. */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const electron = require(path.join(root, 'node_modules', 'electron'));
const main = path.join(__dirname, 'slicer-ui-main.js');
const args = ['--disable-gpu', '--no-sandbox', main];
let cmd = electron, cmdArgs = args;
if (!process.env.DISPLAY && process.platform === 'linux' &&
    fs.existsSync('/usr/bin/xvfb-run')) {
  cmd = 'xvfb-run'; cmdArgs = ['-a', electron, ...args];
}
const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit',
  timeout: 90000, cwd: root });
if (r.error) { console.error(r.error); process.exit(1); }
process.exit(r.status === null ? 1 : r.status);

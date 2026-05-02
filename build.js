const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const SRC = '.';
const OUT = 'dist';

const FILES = [
  'manifest.json',
  'background.js',
  'content.js',
  'main-world.js',
  'content.css',
];

const DIRS = ['icons', 'popup'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const f of FILES) {
  fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));
}

for (const d of DIRS) {
  const srcDir = path.join(SRC, d);
  const outDir = path.join(OUT, d);
  if (!fs.existsSync(srcDir)) continue;
  fs.mkdirSync(outDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isFile()) {
      fs.copyFileSync(path.join(srcDir, entry.name), path.join(outDir, entry.name));
    }
  }
}

console.log(`✓ Extension built to ${OUT}/`);

if (process.argv.includes('--package')) {
  const isWin = process.platform === 'win32';
  const zipCmd = isWin
    ? `powershell Compress-Archive -Path * -DestinationPath ../belay.zip -Force`
    : `zip -r ../belay.zip .`;

  execSync(zipCmd, { cwd: OUT, stdio: 'inherit', shell: true });
  console.log('✓ Extension packaged to belay.zip');
}

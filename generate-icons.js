const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const SIZES = [16, 48, 128];
const COLORS = {
  deepwater: '#081b29',
  steel: '#b8c4ce',
  steelDark: '#8a9aa8',
  signalOrange: '#ff5f1f',
  orangeGlow: '#ff7f3f',
  frost: '#e8f4f8',
};

function svgIcon(hue, showBolt) {
  const rim = hue === 'steel' ? COLORS.steel : COLORS.signalOrange;
  const boltColor = COLORS.signalOrange;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${COLORS.deepwater}"/>
      <stop offset="100%" stop-color="#04121e"/>
    </linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${rim}"/>
      <stop offset="100%" stop-color="${hue === 'steel' ? COLORS.steelDark : COLORS.orangeGlow}"/>
    </linearGradient>
    <linearGradient id="bolt" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${showBolt ? COLORS.signalOrange : COLORS.steel}"/>
      <stop offset="100%" stop-color="${showBolt ? COLORS.orangeGlow : COLORS.steelDark}"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="3" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>

  <!-- Background rounded rect -->
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>

  <!-- Outer rim -->
  <circle cx="64" cy="64" r="50" fill="none" stroke="url(#rim)" stroke-width="10"/>

  <!-- Inner subtle ring -->
  <circle cx="64" cy="64" r="38" fill="none" stroke="${COLORS.steel}" stroke-opacity="0.3" stroke-width="2"/>

  <!-- Vertical spoke -->
  <rect x="60" y="14" width="8" height="100" rx="4" fill="${COLORS.steel}" opacity="0.7"/>

  <!-- Horizontal spoke -->
  <rect x="14" y="60" width="100" height="8" rx="4" fill="${COLORS.steel}" opacity="0.7"/>

  <!-- Center hub outer -->
  <circle cx="64" cy="64" r="14" fill="${COLORS.steel}" opacity="0.9"/>

  <!-- Center hub inner -->
  <circle cx="64" cy="64" r="6" fill="${COLORS.deepwater}"/>

  ${showBolt ? `
  <!-- Lock bolt glow -->
  <rect x="22" y="22" width="84" height="16" rx="8" fill="${COLORS.signalOrange}" opacity="0.3" transform="rotate(45, 64, 64)" filter="url(#glow)"/>

  <!-- Lock bolt -->
  <rect x="22" y="55" width="84" height="18" rx="9" fill="url(#bolt)" transform="rotate(45, 64, 64)"/>

  <!-- Bolt highlight -->
  <rect x="24" y="57" width="80" height="4" rx="2" fill="${COLORS.frost}" opacity="0.4" transform="rotate(45, 64, 64)"/>

  <!-- Keyhole on bolt -->
  <circle cx="64" cy="64" r="4" fill="${COLORS.deepwater}"/>
  ` : `
  <!-- Retracted bolt track (subtle) -->
  <rect x="8" y="60" width="20" height="8" rx="4" fill="${COLORS.steel}" opacity="0.25"/>
  `}
</svg>`;
}

async function generate() {
  const iconsDir = path.join(__dirname, 'icons');
  if (!fs.existsSync(iconsDir)) {
    fs.mkdirSync(iconsDir, { recursive: true });
  }

  for (const size of SIZES) {
    // Monitoring (steel, no bolt)
    const svgMonitor = svgIcon('steel', false);
    await sharp(Buffer.from(svgMonitor))
      .resize(size, size)
      .png()
      .toFile(path.join(iconsDir, `icon${size}.png`));

    console.log(`  ✓ icon${size}.png (monitoring)`);

    // Locked (orange bolt)
    const svgLocked = svgIcon('steel', true);
    await sharp(Buffer.from(svgLocked))
      .resize(size, size)
      .png()
      .toFile(path.join(iconsDir, `icon${size}-locked.png`));

    console.log(`  ✓ icon${size}-locked.png (locked)`);
  }

  console.log('\n✅ All icons generated in icons/');
}

generate().catch(console.error);

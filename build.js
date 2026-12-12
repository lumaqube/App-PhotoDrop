'use strict';
// Builds dist/PhotoDrop/PhotoDrop.exe (+ README, templates) and dist/PhotoDrop.zip.
// Node single executable application: https://nodejs.org/api/single-executable-applications.html
//   npm run build
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');
const { inject } = require('postject');
const sharp = require('sharp');

// A Windows GUI program: no console window opens. (PE header, Subsystem 3 → 2.)
function setGuiSubsystem(file) {
  const fd = fs.openSync(file, 'r+');
  try {
    const b = Buffer.alloc(4);
    fs.readSync(fd, b, 0, 4, 0x3c);
    const pe = b.readUInt32LE(0);
    fs.readSync(fd, b, 0, 4, pe);
    if (b.toString('latin1') !== 'PE\0\0') throw new Error('not a PE file');
    const at = pe + 24 + 68;                     // optional header + Subsystem (PE32 and PE32+)
    fs.readSync(fd, b, 0, 2, at);
    if (b.readUInt16LE(0) !== 3 && b.readUInt16LE(0) !== 2) throw new Error('unexpected subsystem ' + b.readUInt16LE(0));
    b.writeUInt16LE(2, 0);
    fs.writeSync(fd, b, 0, 2, at);
  } finally {
    fs.closeSync(fd);
  }
}

// public/icon.svg → a Windows .ico (PNG entries, 16–256 px).
async function makeIco(svgPath, icoPath) {
  const svg = fs.readFileSync(svgPath);
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = await Promise.all(sizes.map(s => sharp(svg, { density: 384 }).resize(s, s).png().toBuffer()));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(s >= 256 ? 0 : s, e);       // 0 = 256
    head.writeUInt8(s >= 256 ? 0 : s, e + 1);
    head.writeUInt16LE(1, e + 4);               // planes
    head.writeUInt16LE(32, e + 6);              // bits per pixel
    head.writeUInt32LE(pngs[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(icoPath, Buffer.concat([head, ...pngs]));
}

const ROOT = __dirname;
const BUILD = path.join(ROOT, 'build');
// The zip is made from a clean copy in build/, never from dist/PhotoDrop: that
// folder is also a working copy (its config.json, data\ and PhotoDrop-AI.qso
// belong to whoever runs it) and is only updated, never wiped.
const STAGE = path.join(BUILD, 'PhotoDrop');
const EXE = path.join(STAGE, 'PhotoDrop.exe');
const OUT = path.join(ROOT, 'dist', 'PhotoDrop');
const ZIP = path.join(ROOT, 'dist', 'PhotoDrop.zip');

async function main() {
  fs.rmSync(BUILD, { recursive: true, force: true });
  fs.rmSync(ZIP, { force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });

  console.log('1/5 bundle server.js');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'server.js')],
    bundle: true, platform: 'node', format: 'cjs', target: 'node22',
    outfile: path.join(BUILD, 'bundle.cjs'), logLevel: 'warning'
  });

  console.log('2/5 pack pages and sample templates');
  const templates = fs.readdirSync(path.join(ROOT, 'templates'))
    .filter(f => f.endsWith('.json'))
    .map(f => ({ file: f, content: fs.readFileSync(path.join(ROOT, 'templates', f), 'utf8') }));
  fs.writeFileSync(path.join(BUILD, 'templates.json'), JSON.stringify(templates));
  // The icon: in Explorer (rcedit, below) and in the tray.
  const ico = path.join(BUILD, 'icon.ico');
  await makeIco(path.join(ROOT, 'public', 'icon.svg'), ico);
  fs.writeFileSync(path.join(BUILD, 'sea-config.json'), JSON.stringify({
    main: path.join(BUILD, 'bundle.cjs'),
    output: path.join(BUILD, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    assets: {
      'mobile.html': path.join(ROOT, 'public', 'mobile.html'),
      'booth.html': path.join(ROOT, 'public', 'booth.html'),
      'i18n.js': path.join(ROOT, 'public', 'i18n.js'),
      'compose.js': path.join(ROOT, 'public', 'compose.js'),
      'icon.svg': path.join(ROOT, 'public', 'icon.svg'),
      'icon.ico': ico,
      'tray.ps1': path.join(ROOT, 'tray.ps1'),
      'templates.json': path.join(BUILD, 'templates.json')
    }
  }, null, 2));

  console.log('3/5 make the SEA blob');
  execFileSync(process.execPath, ['--experimental-sea-config', path.join(BUILD, 'sea-config.json')], { stdio: 'inherit' });

  console.log('4/5 PhotoDrop.exe');
  fs.copyFileSync(process.execPath, EXE);
  // Icon + name in Explorer / Task Manager. Before the blob goes in.
  const { rcedit } = await import('rcedit');
  const version = require('./package.json').version;
  await rcedit(EXE, {
    icon: ico,
    'file-version': version,
    'product-version': version,
    'version-string': {
      ProductName: 'PhotoDrop',
      FileDescription: 'PhotoDrop',
      CompanyName: 'Lumaqube',
      LegalCopyright: 'Lumaqube',
      OriginalFilename: 'PhotoDrop.exe',
      InternalName: 'PhotoDrop'
    }
  });
  await inject(EXE, 'NODE_SEA_BLOB', fs.readFileSync(path.join(BUILD, 'sea-prep.blob')), {
    sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
  });
  setGuiSubsystem(EXE);

  console.log('5/5 portable folder + zip');
  fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(STAGE, 'README.md'));
  fs.cpSync(path.join(ROOT, 'templates'), path.join(STAGE, 'templates'), { recursive: true });
  execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `Compress-Archive -Path '${STAGE}' -DestinationPath '${ZIP}' -Force`], { stdio: 'inherit' });

  // Update the working copy in dist/PhotoDrop; its own files stay.
  fs.copyFileSync(path.join(STAGE, 'README.md'), path.join(OUT, 'README.md'));
  fs.cpSync(path.join(STAGE, 'templates'), path.join(OUT, 'templates'), { recursive: true });
  let exeNote = '';
  try {
    fs.copyFileSync(EXE, path.join(OUT, 'PhotoDrop.exe'));
  } catch (e) {
    if (e.code !== 'EBUSY' && e.code !== 'EPERM') throw e;
    exeNote = ' — dist/PhotoDrop/PhotoDrop.exe is running, so it was NOT replaced: close it and build again (the zip is up to date)';
  }

  const mb = n => (fs.statSync(n).size / 1048576).toFixed(1) + ' MB';
  console.log(`done: dist/PhotoDrop/PhotoDrop.exe (${mb(EXE)}), dist/PhotoDrop.zip (${mb(ZIP)})${exeNote}`);
}

main().catch(e => { console.error(e); process.exit(1); });

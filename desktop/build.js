'use strict';
// Windows x64, Node 24 and the .NET Framework compiler. No npm dependencies.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {deflateRawSync} = require('node:zlib');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '..');
const app = 'ARDC Receipts.exe';
const assets = ['server.js', 'receipt-data.js', 'transactions.js', 'app.js',
  'GENERATE.html', 'style.css', 'receipt-guide.svg'];

// A receipt on a dark green tile, drawn as a 32-bit Windows icon.
function receiptIcon() {
  const size = 32, bytes = size * size * 4;
  const icon = Buffer.alloc(22 + 40 + bytes + size * 4);
  icon.writeUInt16LE(1, 2);
  icon.writeUInt16LE(1, 4);
  icon[6] = icon[7] = size;
  icon.writeUInt16LE(1, 10);
  icon.writeUInt16LE(32, 12);
  icon.writeUInt32LE(icon.length - 22, 14);
  icon.writeUInt32LE(22, 18);
  icon.writeUInt32LE(40, 22);
  icon.writeUInt32LE(size, 26);
  icon.writeUInt32LE(size * 2, 30);
  icon.writeUInt16LE(1, 34);
  icon.writeUInt16LE(32, 36);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(0, Math.abs(x - 15.5) - 9);
      const dy = Math.max(0, Math.abs(y - 15.5) - 9);
      const pos = (size - y - 1) * size + x;
      if (dx * dx + dy * dy > 42) {
        icon[62 + bytes + (pos >> 3)] |= 128 >> (pos % 8);
        continue;
      }
      let color = 0xff123d38;
      if (x >= 7 && x <= 24 && y >= 5 && y <= 26 - Math.abs(x % 6 - 3)) color = 0xfff5fff8;
      if (x >= 10 && x <= 21 && [10,11,15,16,20,21].includes(y) && (y < 20 || x >= 15))
        color = 0xff187158;
      icon.writeUInt32LE(color, 62 + pos * 4);
    }
  }
  return icon;
}

async function build() {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !process.version.startsWith('v24.'))
    throw new Error('Build with Windows x64 Node.js 24.');
  const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const licenseFile = process.argv[2] || path.join(path.dirname(process.execPath), 'LICENSE');
  let license;
  if (fs.existsSync(licenseFile)) license = fs.readFileSync(licenseFile);
  else {
    const response = await fetch('https://raw.githubusercontent.com/nodejs/node/' + process.version + '/LICENSE');
    if (!response.ok) throw new Error('Provide the Node.js LICENSE file as the first argument.');
    license = Buffer.from(await response.arrayBuffer());
  }
  if (!license.toString().startsWith('Node.js is licensed')) throw new Error('Expected the Node.js LICENSE file.');

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ardc-build-'));
  try {
    fs.writeFileSync(path.join(work, 'receipt.ico'), receiptIcon());
    const args = ['/nologo', '/target:winexe', '/optimize+', '/platform:x64',
      '/win32icon:receipt.ico', '/out:' + app, '/reference:System.Windows.Forms.dll'];
    function embed(name, data) {
      fs.writeFileSync(path.join(work, name + '.deflate'), deflateRawSync(data));
      args.push('/resource:' + name + '.deflate,' + name);
    }
    embed('node.exe', fs.readFileSync(process.execPath));
    embed('Node-LICENSE.txt', license);
    for (const file of assets) embed(file, fs.readFileSync(path.join(root, file)));
    args.push(path.join(__dirname, 'Receipts.cs'));
    execFileSync(compiler, args, {cwd: work, stdio: 'inherit', windowsHide: true});
    fs.copyFileSync(path.join(work, app), path.join(root, app));
    console.log('Built ' + app + ' with Node ' + process.version);
  } finally {
    for (const file of fs.readdirSync(work)) fs.unlinkSync(path.join(work, file));
    fs.rmdirSync(work);
  }
}

build().catch(error => {console.error(error); process.exitCode = 1;});

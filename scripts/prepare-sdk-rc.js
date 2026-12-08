#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const verifyDemoSdk = require('./verify-demo-sdk');

const repository = path.resolve(__dirname, '..');
const output = path.join(repository, 'artifacts', 'npm');
const packageJson = JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8'));
const installDemo = process.argv.includes('--install-demo');
if (process.argv.some(argument => argument.startsWith('--') && argument !== '--install-demo')) {
  throw new Error('Supported option: --install-demo');
}
if (!/^\d+\.\d+\.\d+-rc(?:-non-production)?\.\d+$/.test(packageJson.version)) {
  throw new Error('RC preparation requires an explicit x.y.z-rc.n or x.y.z-rc-non-production.n version.');
}
if (packageJson.publishConfig.tag !== 'rc_non_production') {
  throw new Error('RC publication must use the rc_non_production dist-tag.');
}

fs.mkdirSync(output, { recursive: true });
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'ngenius-rc-pack-'));
const pack = JSON.parse(execFileSync(npm, [
  'pack', '--json', '--ignore-scripts', '--offline', '--cache', cache, '--pack-destination', output,
], { cwd: repository, encoding: 'utf8' }))[0];
if (pack.name !== packageJson.name || pack.version !== packageJson.version) {
  throw new Error('Packed SDK name/version differs from package.json.');
}
const paths = pack.files.map(file => file.path);
const forbidden = paths.filter(file =>
  /(^|\/)(?:node_modules|SimpleIntegration|__tests__|\.git|\.env(?:\..*)?)(?:\/|$)/.test(file) ||
  /\.(?:keystore|jks|p12|pfx|pem|key|test\.js|class|aar|apk|ipa)$/.test(file) ||
  /(^|\/)android\/src\/test\//.test(file)
);
if (forbidden.length) throw new Error(`Unexpected files in SDK package: ${forbidden.join(', ')}`);
for (const required of [
  'index.js', 'index.d.ts', 'RC_NON_PRODUCTION.md', 'react-native-ni-sdk.podspec', 'android/build.gradle',
  'src/tokenization/NgeniusTokenization.js', 'ios/NiTokenizationCard.m',
  'android/src/main/java/ae/network/TokenizationCard.java',
]) {
  if (!paths.includes(required)) throw new Error(`Required SDK package file missing: ${required}`);
}

const artifact = path.join(output, pack.filename);
const bytes = fs.readFileSync(artifact);
const integrity = `sha512-${crypto.createHash('sha512').update(bytes).digest('base64')}`;
if (pack.integrity !== integrity) throw new Error('Package integrity verification failed.');
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim();
const sourceDirty = Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: repository, encoding: 'utf8' }).trim());
const manifest = {
  name: pack.name,
  version: pack.version,
  releaseChannel: 'rc_non_production',
  productionReady: false,
  filename: pack.filename,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  integrity,
  bytes: bytes.length,
  sourceCommit,
  sourceDirty,
  files: paths,
  fileSha256: Object.fromEntries(paths.map(file => [file,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(repository, file))).digest('hex')])),
  publishedToNpm: false,
};
fs.writeFileSync(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
if (installDemo) {
  const yarn = process.platform === 'win32' ? 'yarn.cmd' : 'yarn';
  execFileSync(yarn, ['install', '--offline', '--ignore-scripts', '--non-interactive'], {
    cwd: path.join(repository, 'SimpleIntegration'), stdio: 'inherit',
  });
  manifest.demo = verifyDemoSdk();
  fs.writeFileSync(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}
console.log(JSON.stringify({ ...manifest, files: undefined, fileSha256: undefined, artifact }, null, 2));

#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const repository = path.resolve(__dirname, '..');
const app = path.join(repository, 'SimpleIntegration');
const sdkName = '@network-international/react-native-ngenius';

function verifyDemoSdk() {
  const expected = JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8'));
  const packageJson = require.resolve(`${sdkName}/package.json`, { paths: [app] });
  const installedRoot = fs.realpathSync(path.dirname(packageJson));
  const expectedRoot = path.join(app, 'node_modules', sdkName);
  if (installedRoot !== expectedRoot || fs.lstatSync(expectedRoot).isSymbolicLink()) {
    throw new Error('Demo SDK must be an installed package, not a link to the SDK checkout. Run npm run rc:prepare -- --install-demo.');
  }
  const installed = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
  if (installed.name !== sdkName || installed.version !== expected.version) {
    throw new Error(`Expected ${sdkName}@${expected.version}; found ${installed.name}@${installed.version}.`);
  }
  const demo = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
  const dependency = demo.dependencies[sdkName];
  if (!dependency || dependency === 'file:../' || dependency === 'file:..') {
    throw new Error('Demo dependency must identify the versioned package artifact.');
  }
  const manifestPath = path.join(repository, 'artifacts', 'npm', 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('RC package manifest is missing.');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.name !== sdkName || manifest.version !== installed.version || !manifest.fileSha256 ||
      manifest.releaseChannel !== 'rc_non_production' || manifest.productionReady !== false ||
      installed.publishConfig.tag !== 'rc_non_production') {
    throw new Error('RC manifest does not identify this installed package.');
  }
  const expectedDependency = `file:../artifacts/npm/${manifest.filename}`;
  if (dependency !== expectedDependency || path.basename(manifest.filename) !== manifest.filename) {
    throw new Error('Demo dependency must identify the exact released RC tarball.');
  }
  const artifact = path.join(repository, 'artifacts', 'npm', manifest.filename);
  if (crypto.createHash('sha256').update(fs.readFileSync(artifact)).digest('hex') !== manifest.sha256) {
    throw new Error('RC tarball checksum differs from the manifest.');
  }
  for (const [file, expectedSha] of Object.entries(manifest.fileSha256)) {
    const installedFile = path.join(installedRoot, file);
    if (!fs.existsSync(installedFile) ||
        crypto.createHash('sha256').update(fs.readFileSync(installedFile)).digest('hex') !== expectedSha) {
      throw new Error(`Installed SDK does not match the RC artifact: ${file}`);
    }
  }
  return { name: installed.name, version: installed.version, releaseChannel: manifest.releaseChannel,
    productionReady: false, dependency, installedRoot,
    sourceLinked: false, verifiedFiles: Object.keys(manifest.fileSha256).length, artifactSha256: manifest.sha256 };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(verifyDemoSdk(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = verifyDemoSdk;

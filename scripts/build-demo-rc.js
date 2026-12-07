#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const verifyDemoSdk = require('./verify-demo-sdk');
const repository = path.resolve(__dirname, '..');
const app = path.join(repository, 'SimpleIntegration');
const platform = process.argv[2];
if (!['android', 'ios'].includes(platform)) throw new Error('Usage: node scripts/build-demo-rc.js android|ios');
const installed = verifyDemoSdk();
const output = path.join(repository, 'artifacts', 'npm');
const env = { ...process.env };
function run(command, args, cwd, logName) {
  const log = fs.openSync(path.join(output, logName), 'w');
  const result = spawnSync(command, args, { cwd, env, stdio: ['inherit', log, log] });
  fs.closeSync(log);
  if (result.error || result.status !== 0) {
    throw new Error(`${command} failed. See artifacts/npm/${logName}`);
  }
}

if (platform === 'android') {
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Set ANDROID_HOME to the installed Android SDK.');
  const tools = path.join(sdk, 'build-tools');
  const versions = fs.readdirSync(tools).filter(version => /^\d+\.\d+\.\d+$/.test(version));
  versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const latest = path.join(tools, versions[versions.length - 1] || '');
  const d8 = path.join(latest, 'lib', 'd8.jar');
  // The RN 0.70 demo needs a recent compiler for the current SDK dependencies.
  if (!env.NI_QA_D8_JAR && fs.existsSync(d8)) env.NI_QA_D8_JAR = d8;
  const aapt2 = path.join(latest, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
  const args = ['--no-daemon', '-I', path.join(__dirname, 'rc-android.init.gradle')];
  if (fs.existsSync(aapt2)) args.push(`-Pandroid.aapt2FromMavenOverride=${aapt2}`);
  args.push(':app:assembleRelease');
  run(process.platform === 'win32' ? 'gradlew.bat' : './gradlew', args,
    path.join(app, 'android'), 'android-release-build.log');
} else {
  if (process.platform !== 'darwin') throw new Error('An iOS simulator build requires macOS and Xcode.');
  run('pod', ['install', '--no-repo-update'], path.join(app, 'ios'), 'ios-pod-install.log');
  env.FORCE_BUNDLING = '1';
  env.EXTRA_PACKAGER_ARGS = `--config ${path.join(app, 'metro.config.js')}`;
  env.SOURCEMAP_FILE = path.join(output, 'ios-main.jsbundle.map');
  run('xcodebuild', ['-workspace', 'SimpleIntegration.xcworkspace', '-scheme', 'SimpleIntegration',
    '-configuration', 'Release', '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator',
    '-derivedDataPath', path.join(output, 'ios-derived-data'), '-jobs', '4', 'ARCHS=arm64',
    'ONLY_ACTIVE_ARCH=YES', 'CODE_SIGNING_ALLOWED=NO', 'build'], path.join(app, 'ios'), 'ios-release-build.log');
}
const receipt = { platform, package: installed, verifiedAfterBuild: verifyDemoSdk(), builtAt: new Date().toISOString() };
fs.writeFileSync(path.join(output, `${platform}-build.json`), `${JSON.stringify(receipt, null, 2)}\n`);
console.log(JSON.stringify(receipt, null, 2));

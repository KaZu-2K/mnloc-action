'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const DEFAULT_PACKAGE_VERSION = '0.1.1';
const PACKAGE_RELEASES = Object.freeze({
  '0.1.1': Object.freeze({
    asset: 'mongolian_localization_toolkit-0.1.1-py3-none-any.whl',
    sha256: '83f5d381adb75f81326e86186fd1929508bbcf2957eb1264a85392458c8ef75f',
  }),
  '0.1.0': Object.freeze({
    asset: 'mongolian_localization_toolkit-0.1.0-py3-none-any.whl',
    sha256: '4d3bed8ebff96a36aed7989907d13d27ad5c4d2a9247b14e34f38d20cc04a537',
  }),
});

function resolveWorkspaceFile(workspace, value, name) {
  if (!value || !value.trim()) throw new Error(`${name} input is required.`);
  const root = path.resolve(workspace);
  const resolved = path.resolve(root, value);
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${name} must name a file inside the checked-out workspace.`);
  }
  return resolved;
}

function resolveExistingWorkspaceFile(workspace, file, name) {
  const root = fs.realpathSync(workspace);
  const resolved = fs.realpathSync(file);
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${name} must resolve inside the checked-out workspace.`);
  }
  return resolved;
}

function validateInputs(values) {
  const localePattern = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
  if (!localePattern.test(values.locale)) throw new Error('locale must contain letters, digits, and hyphens only.');
  if (values.sourceLocale && !localePattern.test(values.sourceLocale)) {
    throw new Error('source-locale must contain letters, digits, and hyphens only.');
  }
  if (!['error', 'warning', 'never'].includes(values.failOn)) {
    throw new Error('fail-on must be error, warning, or never.');
  }
  if (!/^\d+(?:\.\d+){1,3}(?:[A-Za-z0-9.+-]*)$/.test(values.packageVersion)) {
    throw new Error('package-version must be an exact numeric version.');
  }
  if (!Object.hasOwn(PACKAGE_RELEASES, values.packageVersion)) {
    throw new Error(`package-version ${values.packageVersion} is not pinned by this action release.`);
  }
}

function packageWheelUrl(version) {
  const release = PACKAGE_RELEASES[version];
  if (!release) throw new Error(`package-version ${version} is not pinned by this action release.`);
  return `https://github.com/KaZu-2K/mongolian-localization-toolkit/releases/download/v${version}/${release.asset}#sha256=${release.sha256}`;
}

function buildValidationArgs(source, translation, values) {
  const args = ['-m', 'mnloc.cli', 'validate', source, translation, '--locale', values.locale];
  if (values.sourceLocale) args.push('--source-locale', values.sourceLocale);
  args.push('--format', 'json', '--fail-on', values.failOn);
  return args;
}

function parseReport(stdout) {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error('mnloc returned an invalid JSON report.');
  }
  if (!report || typeof report !== 'object' || !Array.isArray(report.issues)) {
    throw new Error('mnloc returned an incomplete JSON report.');
  }
  const errors = Number(report.errors);
  const warnings = Number(report.warnings);
  if (!Number.isInteger(errors) || errors < 0 || !Number.isInteger(warnings) || warnings < 0) {
    throw new Error('mnloc returned invalid issue counts.');
  }
  return { errors, warnings, status: errors || warnings ? 'findings' : 'clean' };
}

function appendOutputs(result, locale) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `status=${result.status}\nerror-count=${result.errors}\nwarning-count=${result.warnings}\n`);
  }
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(
      summaryPath,
      `## mnloc catalog QA\n\n- Locale: \`${locale}\`\n- Status: **${result.status}**\n- Errors: ${result.errors}\n- Warnings: ${result.warnings}\n\nThe action did not modify either catalog.\n`,
    );
  }
}

function buildPythonEnvironment(target, source = process.env) {
  const env = {};
  for (const name of ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'SSL_CERT_FILE', 'REQUESTS_CA_BUNDLE']) {
    if (source[name]) env[name] = source[name];
  }
  env.PYTHONIOENCODING = 'utf-8';
  env.PYTHONPATH = target;
  return env;
}

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    let totalBytes = 0;
    let tooLarge = false;
    const collect = (target) => (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_OUTPUT_BYTES) {
        tooLarge = true;
        child.kill();
        return;
      }
      if (target === 'stdout') stdout.push(chunk);
      else stderr.push(chunk);
    };
    child.stdout.on('data', collect('stdout'));
    child.stderr.on('data', collect('stderr'));
    child.once('error', reject);
    child.once('close', (code) => {
      if (tooLarge) return reject(new Error('The command output exceeded the 20 MiB safety limit.'));
      resolve({ code, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') });
    });
  });
}

function readInputs(env = process.env) {
  // GitHub's runner uppercases input IDs and preserves hyphens.
  // Accept underscore aliases for callers running the entry point directly.
  return {
    source: (env.INPUT_SOURCE || '').trim(),
    translation: (env.INPUT_TRANSLATION || '').trim(),
    locale: (env.INPUT_LOCALE || 'mn').trim(),
    sourceLocale: (env['INPUT_SOURCE-LOCALE'] ?? env.INPUT_SOURCE_LOCALE ?? '').trim(),
    failOn: (env['INPUT_FAIL-ON'] ?? env.INPUT_FAIL_ON ?? 'error').trim(),
    packageVersion: (env['INPUT_PACKAGE-VERSION'] ?? env.INPUT_PACKAGE_VERSION ?? DEFAULT_PACKAGE_VERSION).trim(),
  };
}

async function main() {
  const values = readInputs();
  validateInputs(values);
  const wheelUrl = packageWheelUrl(values.packageVersion);
  const workspace = process.env.GITHUB_WORKSPACE;
  if (!workspace) throw new Error('GITHUB_WORKSPACE is unavailable.');
  const source = resolveWorkspaceFile(workspace, values.source, 'source');
  const translation = resolveWorkspaceFile(workspace, values.translation, 'translation');
  for (const [name, file] of [['source', source], ['translation', translation]]) {
    if (!fs.statSync(file).isFile()) throw new Error(`${name} must be a regular file.`);
  }
  const safeSource = resolveExistingWorkspaceFile(workspace, source, 'source');
  const safeTranslation = resolveExistingWorkspaceFile(workspace, translation, 'translation');

  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mnloc-action-'));
  const target = path.join(temp, 'packages');
  fs.mkdirSync(target);
  const env = buildPythonEnvironment(target);
  try {
    const install = await run(
      python,
      [
        '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--no-deps',
        '--no-cache-dir', '--no-index', '--require-hashes', '--target', target, wheelUrl,
      ],
      { cwd: temp, env },
    );
    if (install.code !== 0) {
      throw new Error(`Could not install mnloc ${values.packageVersion} from the GitHub release (exit ${install.code}).`);
    }
    const result = await run(python, buildValidationArgs(safeSource, safeTranslation, values), { cwd: temp, env });
    if (result.code !== 0 && result.code !== 1) {
      throw new Error(`mnloc could not validate the catalogs (exit ${result.code}).`);
    }
    const summary = parseReport(result.stdout);
    appendOutputs(summary, values.locale);
    if (result.code === 1) {
      throw new Error(`mnloc found ${summary.errors} error(s) and ${summary.warnings} warning(s).`);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`mnloc action: ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  buildPythonEnvironment,
  buildValidationArgs,
  packageWheelUrl,
  PACKAGE_RELEASES,
  parseReport,
  readInputs,
  resolveExistingWorkspaceFile,
  resolveWorkspaceFile,
  validateInputs,
};

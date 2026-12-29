'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const {
  buildPythonEnvironment,
  buildValidationArgs,
  packageWheelUrl,
  PACKAGE_RELEASES,
  parseReport,
  readInputs,
  resolveWorkspaceFile,
  validateInputs,
} = require('./index');

test('catalog paths stay within the workspace and preserve spaces', () => {
  const root = path.resolve('workspace');
  assert.equal(resolveWorkspaceFile(root, 'local files/source.json', 'source'), path.join(root, 'local files/source.json'));
  assert.throws(() => resolveWorkspaceFile(root, '../outside.json', 'source'), /inside the checked-out workspace/);
});

test('validation arguments keep paths as separate argv entries', () => {
  const values = { locale: 'mn', sourceLocale: 'en', failOn: 'warning' };
  assert.deepEqual(
    buildValidationArgs('source file.csv', 'target file.csv', values),
    ['-m', 'mnloc.cli', 'validate', 'source file.csv', 'target file.csv', '--locale', 'mn', '--source-locale', 'en', '--format', 'json', '--fail-on', 'warning'],
  );
});

test('input validation rejects unsupported flags and non-exact versions', () => {
  const values = { locale: 'mn', sourceLocale: '', failOn: 'error', packageVersion: '0.1.0' };
  assert.doesNotThrow(() => validateInputs(values));
  assert.throws(() => validateInputs({ ...values, failOn: 'all' }), /fail-on/);
  assert.throws(() => validateInputs({ ...values, packageVersion: 'latest; echo bad' }), /exact numeric version/);
  assert.throws(() => validateInputs({ ...values, packageVersion: '0.2.0' }), /not pinned/);
});

test('the package wheel URL is pinned to a SHA-256 release asset', () => {
  const url = packageWheelUrl('0.1.0');
  assert.match(url, /releases\/download\/v0\.1\.0\/mongolian_localization_toolkit-0\.1\.0-py3-none-any\.whl/);
  assert.match(url, new RegExp(`#sha256=${PACKAGE_RELEASES['0.1.0'].sha256}$`));
});

test('report parsing returns counts only and rejects malformed reports', () => {
  assert.deepEqual(parseReport('{"errors":1,"warnings":2,"issues":[{"key":"private.key"}]}'), {
    errors: 1,
    warnings: 2,
    status: 'findings',
  });
  assert.throws(() => parseReport('{broken'), /invalid JSON/);
  assert.throws(() => parseReport('{"errors":0,"warnings":0}'), /incomplete/);
});

test('Python subprocess receives a minimal environment without workflow secrets', () => {
  const env = buildPythonEnvironment('temporary/packages', {
    PATH: 'runner-path',
    GITHUB_TOKEN: 'do-not-copy',
    INPUT_TRANSLATION: 'do-not-copy-either',
  });
  assert.equal(env.PATH, 'runner-path');
  assert.equal(env.PYTHONPATH, 'temporary/packages');
  assert.equal(env.PYTHONIOENCODING, 'utf-8');
  assert.equal(Object.hasOwn(env, 'GITHUB_TOKEN'), false);
  assert.equal(Object.hasOwn(env, 'INPUT_TRANSLATION'), false);
});

test('runner hyphenated inputs reach the CSV validator and override aliases', () => {
  const values = readInputs({
    INPUT_SOURCE: 'src.csv',
    INPUT_TRANSLATION: 'mn.csv',
    'INPUT_SOURCE-LOCALE': 'ru',
    'INPUT_FAIL-ON': 'never',
    'INPUT_PACKAGE-VERSION': '0.1.0',
    INPUT_SOURCE_LOCALE: 'en',
    INPUT_FAIL_ON: 'error',
    INPUT_PACKAGE_VERSION: '0.1.1',
  });
  validateInputs(values);
  assert.equal(values.packageVersion, '0.1.0');
  assert.deepEqual(buildValidationArgs(values.source, values.translation, values), [
    '-m', 'mnloc.cli', 'validate', 'src.csv', 'mn.csv', '--locale', 'mn',
    '--source-locale', 'ru', '--format', 'json', '--fail-on', 'never',
  ]);
});

test('runner input for an unpinned release is rejected before installation', () => {
  const values = readInputs({ 'INPUT_PACKAGE-VERSION': '99.0.0' });
  assert.throws(() => validateInputs(values), /not pinned/);
});

test('default wheel matches the v0.1.1 release asset and checksum', () => {
  const values = readInputs({});
  validateInputs(values);
  assert.equal(values.failOn, 'error');
  assert.equal(values.sourceLocale, '');
  assert.equal(values.packageVersion, '0.1.1');
  assert.equal(packageWheelUrl(values.packageVersion),
    'https://github.com/KaZu-2K/mongolian-localization-toolkit/releases/download/v0.1.1/' +
    'mongolian_localization_toolkit-0.1.1-py3-none-any.whl' +
    '#sha256=83f5d381adb75f81326e86186fd1929508bbcf2957eb1264a85392458c8ef75f');
});

test('direct callers using underscore aliases remain compatible', () => {
  const values = readInputs({
    INPUT_SOURCE_LOCALE: 'uk', INPUT_FAIL_ON: 'warning', INPUT_PACKAGE_VERSION: '0.1.0',
  });
  assert.equal(values.sourceLocale, 'uk');
  assert.equal(values.failOn, 'warning');
  assert.equal(values.packageVersion, '0.1.0');
});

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

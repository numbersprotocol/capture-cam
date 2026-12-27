const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const files = [
  'package.json',
  'android/app/build.gradle',
  'ios/App/App.xcodeproj/project.pbxproj',
  'CHANGELOG.md',
];
const script = 'scripts/check-version-consistency.js';

function check(t, mutate = () => {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-version-check-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));

  for (const file of [...files, script]) {
    const target = path.join(temp, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // In a red replay against the old tree, there is no version checker.
    if (fs.existsSync(path.join(root, file))) {
      fs.copyFileSync(path.join(root, file), target);
    }
  }

  const replace = (file, before, after) => {
    const target = path.join(temp, file);
    const original = fs.readFileSync(target, 'utf8');
    const changed = original.replace(before, after);
    assert.notEqual(
      changed,
      original,
      `Fixture mutation did not change ${file}`
    );
    fs.writeFileSync(target, changed);
  };

  mutate(replace, temp);
  return spawnSync(process.execPath, [path.join(temp, script)], {
    // The checker must resolve paths from its own location, not the caller's cwd.
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
}

test('the exact checked-out release versions agree', t => {
  const result = check(t);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /is consistent/);
});

test('detects stale platform and changelog versions after a package-only bump', t => {
  const result = check(t, replace =>
    replace(files[0], /"version":\s*"[^"]+"/, '"version": "99.0.0"')
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /build\.gradle: versionName .*expected 99\.0\.0/);
  assert.match(
    result.stderr,
    /project\.pbxproj: MARKETING_VERSION .*expected 99\.0\.0/
  );
  assert.match(
    result.stderr,
    /CHANGELOG\.md: latest release heading .*expected 99\.0\.0/
  );
});

test('detects Android version drift', t => {
  const result = check(t, replace =>
    replace(files[1], /(versionName\s*=\s*")[^"]+"/, '$199.0.0"')
  );
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /build\.gradle: versionName is 99\.0\.0, expected/
  );
});

test('detects drift even in the second iOS configuration', t => {
  const result = check(t, replace => {
    let index = 0;
    replace(files[2], /MARKETING_VERSION = [^;]+;/g, match =>
      ++index === 2 ? 'MARKETING_VERSION = 99.0.0;' : match
    );
  });
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /project\.pbxproj: MARKETING_VERSION #2 is 99\.0\.0, expected/
  );
});

test('detects a missing iOS version setting', t => {
  const result = check(t, replace =>
    replace(files[2], /MARKETING_VERSION = [^;]+;/g, '')
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /project\.pbxproj: missing MARKETING_VERSION/);
});

test('detects changelog drift while ignoring the Unreleased heading', t => {
  const result = check(t, replace =>
    replace(files[3], /^## \[[0-9][^\]]*\]/m, '## [99.0.0]')
  );
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /CHANGELOG\.md: latest release heading is 99\.0\.0, expected/
  );
});

test('accepts a Gradle test-build versionCode-only bump', t => {
  const result = check(t, replace =>
    replace(files[1], /versionCode\s*=\s*\d+/, 'versionCode = 99999')
  );
  assert.equal(result.status, 0, result.stderr);
});

test('fails clearly when a tracked file is missing', t => {
  const result = check(t, (_, temp) =>
    fs.unlinkSync(path.join(temp, files[1]))
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ENOENT.*build\.gradle/);
});

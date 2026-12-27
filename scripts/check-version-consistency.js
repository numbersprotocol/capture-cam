const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

const androidFile = 'android/app/build.gradle';
const iosFile = 'ios/App/App.xcodeproj/project.pbxproj';
const changelogFile = 'CHANGELOG.md';

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function checkVersions() {
  const packageVersion = JSON.parse(read('package.json')).version;
  if (typeof packageVersion !== 'string' || !packageVersion.trim()) {
    throw new Error('Missing package.json version');
  }

  // Check the public version, not the internal build numbers: DEPLOYMENT.md
  // permits Android versionCode and iOS build numbers to diverge for test builds.
  const androidVersions = Array.from(
    read(androidFile).matchAll(
      /^[ \t]*versionName[ \t]*(?:=[ \t]*)?["']([^"']+)["'][ \t]*(?:\/\/.*)?$/gm
    ),
    match => match[1]
  );
  const iosVersions = Array.from(
    read(iosFile).matchAll(
      /^[ \t]*MARKETING_VERSION[ \t]*=[ \t]*"?([^";\s]+)"?[ \t]*;/gm
    ),
    match => match[1]
  );
  // Ignore [Unreleased], which intentionally precedes the latest release.
  const changelogVersion = read(changelogFile).match(
    /^##[ \t]+\[([0-9][^\]]*)\]/m
  )?.[1];

  const mismatches = [];
  for (const [file, field, versions] of [
    [androidFile, 'versionName', androidVersions],
    [iosFile, 'MARKETING_VERSION', iosVersions],
    [
      changelogFile,
      'latest release heading',
      changelogVersion ? [changelogVersion] : [],
    ],
  ]) {
    if (versions.length === 0) {
      mismatches.push(`${file}: missing ${field}`);
      continue;
    }

    versions.forEach((version, index) => {
      if (version !== packageVersion) {
        const position = versions.length > 1 ? ` #${index + 1}` : '';
        mismatches.push(
          `${file}: ${field}${position} is ${version}, expected ${packageVersion} (package.json)`
        );
      }
    });
  }

  if (mismatches.length > 0) {
    throw new Error(`Version mismatch detected:\n${mismatches.join('\n')}`);
  }

  console.log(
    `Release version ${packageVersion} is consistent across package.json, Android, iOS and CHANGELOG.md.`
  );
}

try {
  checkVersions();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

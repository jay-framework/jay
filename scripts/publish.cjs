#!/usr/bin/env node

const { execSync, exec } = require('child_process');
const { promisify } = require('util');
const readline = require('readline');

const execAsync = promisify(exec);

const CONCURRENCY = Number(process.env.PUBLISH_CONCURRENCY) || 8;
const OTP_TTL_SECONDS = 20;

function askOtp(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function getPackages() {
  const output = execSync('yarn workspaces list --json', { encoding: 'utf-8', cwd: process.cwd() });
  return output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((pkg) => {
      if (pkg.location === '.') return false;
      try {
        const pkgJson = require(require('path').resolve(pkg.location, 'package.json'));
        return !pkgJson.private;
      } catch {
        return false;
      }
    });
}

// One OTP shared by all concurrent publishes. A refresh is a single shared prompt, so
// publishes that hit an expired or rejected OTP at the same time ask the user only once.
function createOtpSource(initialOtp) {
  let otp = initialOtp;
  let otpStart = Date.now();
  let pending;

  const refresh = () => {
    if (!pending) {
      pending = askOtp('Enter new OTP: ').then((answer) => {
        otp = answer;
        otpStart = Date.now();
        pending = undefined;
        return answer;
      });
    }
    return pending;
  };

  return {
    current() {
      if (pending) return pending;
      const elapsed = (Date.now() - otpStart) / 1000;
      if (elapsed > OTP_TTL_SECONDS) {
        console.log(`\n⏱️  OTP expired (${Math.round(elapsed)}s elapsed)`);
        return refresh();
      }
      return Promise.resolve(otp);
    },
    replace(rejectedOtp) {
      if (pending) return pending;
      // Another publish already replaced the rejected OTP.
      if (otp !== rejectedOtp) return Promise.resolve(otp);
      return refresh();
    },
  };
}

function publish(pkg, otp) {
  return execAsync(
    `yarn workspace "${pkg.name}" npm publish --access public --tolerate-republish --otp ${otp}`,
    { cwd: process.cwd(), encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
  );
}

async function publishOne(pkg, otpSource, stats) {
  const otp = await otpSource.current();
  try {
    await publish(pkg, otp);
    stats.published++;
    console.log(`  ✅ ${pkg.name}`);
  } catch (err) {
    const output = (err.stdout || '') + (err.stderr || '');

    if (output.includes('already been published') || output.includes('EALREADY')) {
      stats.skipped++;
      console.log(`  ⏭️  ${pkg.name} (already published)`);
      return;
    }

    if (output.includes('OTP') || output.includes('one-time pass') || output.includes('EOTP')) {
      console.log(`  ❌ ${pkg.name} — OTP rejected`);
      const newOtp = await otpSource.replace(otp);

      try {
        await publish(pkg, newOtp);
        stats.published++;
        console.log(`  ✅ ${pkg.name} (retry succeeded)`);
      } catch (retryErr) {
        stats.failed++;
        console.log(`  ❌ ${pkg.name} (retry failed)`);
      }
      return;
    }

    stats.failed++;
    console.log(`  ❌ ${pkg.name}: ${output.slice(-200)}`);
  }
}

async function runPool(items, concurrency, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) await worker(items[next++]);
  });
  await Promise.all(runners);
}

async function main() {
  // DL #258: never publish a package without homepage/repository/bugs/keywords.
  execSync('node scripts/check-package-metadata.mjs', { stdio: 'inherit', cwd: process.cwd() });

  let otp = process.argv[2] || process.env.NPM_OTP;

  if (!otp) {
    otp = await askOtp('Enter OTP from authenticator app: ');
  }

  const packages = getPackages();
  console.log(`Publishing ${packages.length} packages (${CONCURRENCY} at a time)...\n`);

  const otpSource = createOtpSource(otp);
  const stats = { published: 0, skipped: 0, failed: 0 };

  await runPool(packages, CONCURRENCY, (pkg) => publishOne(pkg, otpSource, stats));

  console.log(`\n${stats.published} published, ${stats.skipped} skipped, ${stats.failed} failed`);
  if (stats.failed > 0) process.exit(1);
}

main();

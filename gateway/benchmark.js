const { ethers } = require('ethers');
const { performance } = require('perf_hooks');
const fs = require('fs');

const GATEWAY_URL = 'http://127.0.0.1:4000';
const DEVICE_ID = 'CAM-01';

const ADMIN_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const HACKER_KEY =
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';

const adminWallet = new ethers.Wallet(ADMIN_KEY);
const hackerWallet = new ethers.Wallet(HACKER_KEY);

function calcStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const variance = sorted.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / n;
  const stdDev = Math.sqrt(variance);
  const median =
    n % 2 === 0
      ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2
      : sorted[Math.floor(n / 2)];
  const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
  return {
    min: Number(sorted[0].toFixed(3)),
    mean: Number(mean.toFixed(3)),
    median: Number(median.toFixed(3)),
    p95: Number(p95.toFixed(3)),
    max: Number(sorted[n - 1].toFixed(3)),
    stdDev: Number(stdDev.toFixed(3)),
  };
}

async function signedHeaders(wallet, tag) {
  const timestamp = Date.now().toString();
  const nonce = `bench-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const message = `ACCESS:${DEVICE_ID}:${timestamp}:${nonce}`;
  const signature = await wallet.signMessage(message);
  return {
    'x-wallet-address': wallet.address,
    'x-signature': signature,
    'x-timestamp': timestamp,
    'x-nonce': nonce,
  };
}

async function main() {
  console.log('=== PHASE 5 SCIENTIFIC BENCHMARK STARTED ===\n');

  // 1. TEST 100 SIMULATED ATTACKS (5 Vectors x 20 each)
  const attackSummary = {
    missingHeaders: { sent: 20, blocked: 0 },
    unauthorizedWallet: { sent: 20, blocked: 0 },
    forgedSignature: { sent: 20, blocked: 0 },
    replayAttack: { sent: 20, blocked: 0 },
    directStreamBypass: { sent: 20, blocked: 0 },
  };

  // Capture one legitimate signed header first to simulate a Wi-Fi Replay Attack
  const capturedHeaders = await signedHeaders(adminWallet, 'replay-seed');
  await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
    method: 'POST',
    headers: capturedHeaders,
  });

  // 1a. Missing Headers (20)
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
      method: 'POST',
    });
    if (res.status === 403) attackSummary.missingHeaders.blocked++;
  }

  // 1b. Unauthorized Wallet (20)
  for (let i = 0; i < 20; i++) {
    const headers = await signedHeaders(hackerWallet, `unauth-${i}`);
    const res = await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
      method: 'POST',
      headers,
    });
    if (res.status === 403) attackSummary.unauthorizedWallet.blocked++;
  }

  // 1c. Forged Signature: Claims to be Admin, signed by Hacker key (20)
  for (let i = 0; i < 20; i++) {
    const headers = await signedHeaders(hackerWallet, `forged-${i}`);
    headers['x-wallet-address'] = adminWallet.address;
    const res = await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
      method: 'POST',
      headers,
    });
    if (res.status === 403) attackSummary.forgedSignature.blocked++;
  }

  // 1d. Replay Attack: Reusing already-used valid Admin headers (20)
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
      method: 'POST',
      headers: capturedHeaders,
    });
    if (res.status === 403) attackSummary.replayAttack.blocked++;
  }

  // 1e. Direct Data-Plane Stream Bypass with fake token (20)
  for (let i = 0; i < 20; i++) {
    const res = await fetch(
      `${GATEWAY_URL}/api/camera/${DEVICE_ID}/stream?token=fake_hacker_token_${i}`
    );
    if (res.status === 403) attackSummary.directStreamBypass.blocked++;
  }

  const totalAttacksSent = 100;
  const totalAttacksBlocked = Object.values(attackSummary).reduce(
    (sum, item) => sum + item.blocked,
    0
  );
  const blockRatePct = Number(
    ((totalAttacksBlocked / totalAttacksSent) * 100).toFixed(2)
  );

  // 2. TEST 100 VALID ZERO-TRUST BLOCKCHAIN REQUESTS
  const ztNet = [];
  const ztGate = [];
  const ztCrypto = [];
  const ztTotal = [];
  let ztPassed = 0;

  for (let i = 0; i < 100; i++) {
    const headers = await signedHeaders(adminWallet, `valid-${i}`);
    const start = performance.now();
    const res = await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
      method: 'POST',
      headers,
    });
    const totalMs = Number((performance.now() - start).toFixed(3));
    const data = await res.json();

    if (res.ok && data.allowed) {
      ztPassed++;
      const tGate = Number(data.metrics.tGateMs);
      const tCrypto = Number(data.metrics.tCryptoMs);
      const tNet = Math.max(0, Number((totalMs - tGate - tCrypto).toFixed(3)));
      ztNet.push(tNet);
      ztGate.push(tGate);
      ztCrypto.push(tCrypto);
      ztTotal.push(totalMs);
    }
  }

  // 3. TEST 100 TRADITIONAL PASSWORD BASELINE REQUESTS (NO BLOCKCHAIN)
  const baseNet = [];
  const baseGate = [];
  const baseTotal = [];
  let basePassed = 0;

  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    const res = await fetch(
      `${GATEWAY_URL}/api/baseline/camera/${DEVICE_ID}/authorize`,
      {
        method: 'POST',
        headers: { 'x-password': 'admin-camera-password-2026' },
      }
    );
    const totalMs = Number((performance.now() - start).toFixed(3));
    const data = await res.json();

    if (res.ok && data.allowed) {
      basePassed++;
      const tGate = Number(data.metrics.tGateMs);
      const tNet = Math.max(0, Number((totalMs - tGate).toFixed(3)));
      baseNet.push(tNet);
      baseGate.push(tGate);
      baseTotal.push(totalMs);
    }
  }

  const ztStats = {
    tNet: calcStats(ztNet),
    tGate: calcStats(ztGate),
    tCrypto: calcStats(ztCrypto),
    tTotal: calcStats(ztTotal),
  };

  const baseStats = {
    tNet: calcStats(baseNet),
    tGate: calcStats(baseGate),
    tTotal: calcStats(baseTotal),
  };

  const addedOverheadMeanMs = Number(
    (ztStats.tTotal.mean - baseStats.tTotal.mean).toFixed(3)
  );
  const addedOverheadP95Ms = Number(
    (ztStats.tTotal.p95 - baseStats.tTotal.p95).toFixed(3)
  );

  const report = {
    timestamp: new Date().toISOString(),
    securityTest: {
      totalAttacksSent,
      totalAttacksBlocked,
      blockRatePct,
      breakdown: attackSummary,
    },
    zeroTrustBlockchainLatency: {
      validRequestsPassed: ztPassed,
      statsMs: ztStats,
      meets200msTarget: ztStats.tTotal.max <= 200,
    },
    traditionalPasswordBaselineLatency: {
      validRequestsPassed: basePassed,
      statsMs: baseStats,
    },
    scientificComparison: {
      addedOverheadMeanMs,
      addedOverheadP95Ms,
      headroomBelow200msMeanMs: Number((200 - ztStats.tTotal.mean).toFixed(3)),
    },
  };

  fs.writeFileSync('benchmark-results.json', JSON.stringify(report, null, 2));

  console.log('1) SECURITY BENCHMARK (100 ATTACKS ACROSS 5 VECTORS)');
  console.log('   - Missing Headers:      ', `${attackSummary.missingHeaders.blocked}/20 blocked`);
  console.log('   - Unauthorized Wallet:  ', `${attackSummary.unauthorizedWallet.blocked}/20 blocked`);
  console.log('   - Forged Signature:     ', `${attackSummary.forgedSignature.blocked}/20 blocked`);
  console.log('   - Replay Attack:        ', `${attackSummary.replayAttack.blocked}/20 blocked`);
  console.log('   - Direct Stream Bypass: ', `${attackSummary.directStreamBypass.blocked}/20 blocked`);
  console.log(`   => OVERALL BLOCK RATE:   ${totalAttacksBlocked}/${totalAttacksSent} (${blockRatePct}%)\n`);

  console.log('2) ZERO-TRUST BLOCKCHAIN GATEWAY LATENCY (100 VALID REQUESTS)');
  console.log(`   - Valid Passed: ${ztPassed}/100`);
  console.log('   - T_net   (ms):', JSON.stringify(ztStats.tNet));
  console.log('   - T_gate  (ms):', JSON.stringify(ztStats.tGate));
  console.log('   - T_crypto(ms):', JSON.stringify(ztStats.tCrypto));
  console.log('   - T_total (ms):', JSON.stringify(ztStats.tTotal));
  console.log(`   => UNDER 200ms TARGET (EVEN WORST CASE MAX)?: ${report.zeroTrustBlockchainLatency.meets200msTarget}\n`);

  console.log('3) TRADITIONAL PASSWORD BASELINE LATENCY (100 VALID REQUESTS)');
  console.log(`   - Valid Passed: ${basePassed}/100`);
  console.log('   - T_total (ms):', JSON.stringify(baseStats.tTotal), '\n');

  console.log('4) SCIENTIFIC COMPARISON');
  console.log(`   - Extra Latency Added by Zero-Trust + Blockchain (Mean): +${addedOverheadMeanMs} ms`);
  console.log(`   - Extra Latency Added by Zero-Trust + Blockchain (P95):  +${addedOverheadP95Ms} ms`);
  console.log(`   - Safety Margin Below 200 ms Real-Time Limit (Mean):      ${report.scientificComparison.headroomBelow200msMeanMs} ms`);
  console.log('\nSaved full JSON results to gateway/benchmark-results.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

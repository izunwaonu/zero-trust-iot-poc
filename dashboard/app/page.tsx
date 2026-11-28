'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ethers } from 'ethers';

const GATEWAY_URL = 'http://127.0.0.1:4000';
const DEVICE_ID = 'CAM-01';

// Local Hardhat PoC test wallets (Account #1 = Authorized Admin, Account #2 = Simulated Hacker)
const ADMIN_PRIVATE_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const HACKER_PRIVATE_KEY =
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';

interface AuditLog {
  id: number;
  timestamp: string;
  deviceId: string;
  actor: string;
  allowed: boolean;
  reason: string;
  tGateMs: number;
  tCryptoMs: number;
  txHash: string;
}

interface StreamFrame {
  deviceId: string;
  frameNumber: number;
  timestamp: string;
  uptimeSec: number;
  protocol: string;
  simulatedBitrateKbps: number;
  blockchainCallsForFrame: number;
  authorizedActor: string;
}

interface LatencySnapshot {
  mode: string;
  allowed: boolean;
  reason: string;
  tNetMs: number;
  tGateMs: number;
  tCryptoMs: number;
  tTotalMs: number;
}

function shortHex(val: string, start = 6, end = 4) {
  if (!val || val.length < start + end + 2) return val || '—';
  return `${val.slice(0, start)}...${val.slice(-end)}`;
}

export default function DashboardPage() {
  const [gatewayStatus, setGatewayStatus] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [latestFrame, setLatestFrame] = useState<StreamFrame | null>(null);
  const [lastResult, setLastResult] = useState<LatencySnapshot | null>(null);
  const [lastAdminHeaders, setLastAdminHeaders] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const fetchLogsAndStatus = async () => {
    try {
      const [statusRes, logsRes] = await Promise.all([
        fetch(`${GATEWAY_URL}/api/status`),
        fetch(`${GATEWAY_URL}/api/audit-logs`),
      ]);
      if (statusRes.ok) setGatewayStatus(await statusRes.json());
      if (logsRes.ok) {
        const data = await logsRes.json();
        setAuditLogs(data.logs || []);
      }
    } catch {
      setGatewayStatus(null);
    }
  };

  useEffect(() => {
    fetchLogsAndStatus();
    const poll = setInterval(fetchLogsAndStatus, 2000);
    return () => {
      clearInterval(poll);
      if (eventSourceRef.current) eventSourceRef.current.close();
    };
  }, []);

  // Draw live simulated camera feed onto canvas when Traffic-Split frames arrive
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !latestFrame || !isStreaming) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, w, h);

    // Subtle security grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Animated surveillance scan line
    const scanY = (latestFrame.frameNumber * 11) % h;
    ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
    ctx.fillRect(0, scanY, w, 18);

    // Simulated monitored perimeter box
    const bx = 90 + Math.sin(latestFrame.frameNumber * 0.12) * 35;
    const by = 85 + Math.cos(latestFrame.frameNumber * 0.08) * 18;
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, 140, 82);
    ctx.fillStyle = '#22c55e';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('PERIMETER OK', bx + 8, by - 6);

    // Top-left REC HUD
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(22, 24, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`LIVE | ${latestFrame.deviceId} | ${latestFrame.protocol}`, 36, 29);

    // Bottom telemetry bar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(0, h - 42, w, 42);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '12px monospace';
    ctx.fillText(
      `Frame #${latestFrame.frameNumber}  |  ${latestFrame.simulatedBitrateKbps} kbps  |  On-Chain Calls/Frame: ${latestFrame.blockchainCallsForFrame}`,
      14,
      h - 16
    );
  }, [latestFrame, isStreaming]);

  const stopStream = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setIsStreaming(false);
    setLatestFrame(null);
  };

  const buildSignedHeaders = async (privateKey: string) => {
    const wallet = new ethers.Wallet(privateKey);
    const timestamp = Date.now().toString();
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const message = `ACCESS:${DEVICE_ID}:${timestamp}:${nonce}`;
    const signature = await wallet.signMessage(message);

    return {
      'x-wallet-address': wallet.address,
      'x-signature': signature,
      'x-timestamp': timestamp,
      'x-nonce': nonce,
    };
  };

  const sendAuthRequest = async (modeLabel: string, headers: Record<string, string>) => {
    setBusy(true);
    const reqStart = performance.now();
    try {
      const res = await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
        method: 'POST',
        headers,
      });
      const clientTotalMs = Number((performance.now() - reqStart).toFixed(3));
      const data = await res.json();

      const tGateMs = Number(data?.metrics?.tGateMs ?? 0);
      const tCryptoMs = Number(data?.metrics?.tCryptoMs ?? 0);
      const tNetMs = Math.max(0, Number((clientTotalMs - tGateMs - tCryptoMs).toFixed(3)));

      setLastResult({
        mode: modeLabel,
        allowed: Boolean(data.allowed),
        reason: data.reason || (res.ok ? 'ACCESS_GRANTED' : 'FORBIDDEN'),
        tNetMs,
        tGateMs,
        tCryptoMs,
        tTotalMs: clientTotalMs,
      });

      if (res.ok && data.allowed && data.streamUrl) {
        stopStream();
        setIsStreaming(true);
        const es = new EventSource(`${GATEWAY_URL}${data.streamUrl}`);
        es.onmessage = (event) => {
          try {
            setLatestFrame(JSON.parse(event.data));
          } catch {}
        };
        es.onerror = () => {
          stopStream();
        };
        eventSourceRef.current = es;
      } else {
        stopStream();
      }
    } finally {
      setBusy(false);
      setTimeout(fetchLogsAndStatus, 350);
    }
  };

  const handleAuthorizedAdmin = async () => {
    const headers = await buildSignedHeaders(ADMIN_PRIVATE_KEY);
    setLastAdminHeaders(headers);
    await sendAuthRequest('Authorized Admin (Valid ECDSA Key)', headers);
  };

  const handleUnauthorizedWalletAttack = async () => {
    const headers = await buildSignedHeaders(HACKER_PRIVATE_KEY);
    await sendAuthRequest('Hacker Attack: Unauthorized Wallet', headers);
  };

  const handleReplayAttack = async () => {
    let stolenHeaders = lastAdminHeaders;
    if (!stolenHeaders) {
      // First perform one valid request so the attacker has a real captured header to replay
      stolenHeaders = await buildSignedHeaders(ADMIN_PRIVATE_KEY);
      setLastAdminHeaders(stolenHeaders);
      await fetch(`${GATEWAY_URL}/api/camera/${DEVICE_ID}/authorize`, {
        method: 'POST',
        headers: stolenHeaders,
      });
    }
    await sendAuthRequest('Hacker Attack: Replay Captured Signature', stolenHeaders);
  };

  const handleMissingSignatureAttack = async () => {
    await sendAuthRequest('Hacker Attack: Raw Request (No Signature)', {});
  };

  const totalLogs = auditLogs.length;
  const blockedCount = auditLogs.filter((l) => !l.allowed).length;
  const allowedCount = auditLogs.filter((l) => l.allowed).length;

  return (
    <main style={{ maxWidth: 1220, margin: '0 auto', padding: '24px 20px 48px' }}>
      {/* Header */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          backgroundColor: '#ffffff',
          border: '1px solid #e5e7eb',
          borderRadius: 12,
          padding: '18px 22px',
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: '#0f172a' }}>
            Zero-Trust Blockchain IoT Edge Gateway
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#475569' }}>
            Traffic-Split Surveillance Control Plane (NestJS + Hardhat Smart Contract + Next.js)
          </p>
        </div>
        <div style={{ textAlign: 'right', fontSize: 12 }}>
          <span
            style={{
              display: 'inline-block',
              padding: '4px 10px',
              borderRadius: 999,
              fontWeight: 700,
              backgroundColor: gatewayStatus ? '#dcfce7' : '#fee2e2',
              color: gatewayStatus ? '#166534' : '#991b1b',
            }}
          >
            {gatewayStatus ? 'GATEWAY ONLINE' : 'GATEWAY OFFLINE'}
          </span>
          {gatewayStatus && (
            <div style={{ marginTop: 6, color: '#475569', fontFamily: 'monospace' }}>
              Contract: {shortHex(gatewayStatus.contractAddress, 10, 6)}
            </div>
          )}
        </div>
      </header>

      {/* Main 2-Column Layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(340px, 1.1fr) minmax(360px, 1.2fr)',
          gap: 20,
          alignItems: 'start',
        }}
      >
        {/* Left Column: Controls, Video Feed & Latency */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Action Buttons Card */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: 12,
              padding: 18,
            }}
          >
            <h2 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>
              1. Access &amp; Attack Simulation Controls ({DEVICE_ID})
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                disabled={busy}
                onClick={handleAuthorizedAdmin}
                style={{
                  padding: '11px 12px',
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: '#15803d',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Authorized Admin (Valid Key)
              </button>
              <button
                disabled={busy}
                onClick={handleUnauthorizedWalletAttack}
                style={{
                  padding: '11px 12px',
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: '#b91c1c',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Hacker: Unauthorized Wallet
              </button>
              <button
                disabled={busy}
                onClick={handleReplayAttack}
                style={{
                  padding: '11px 12px',
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: '#c2410c',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Hacker: Replay Attack
              </button>
              <button
                disabled={busy}
                onClick={handleMissingSignatureAttack}
                style={{
                  padding: '11px 12px',
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: '#7f1d1d',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Hacker: Missing Signature
              </button>
            </div>
          </div>

          {/* Live Surveillance Viewport Card */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: 12,
              padding: 18,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                2. Data Plane: Live Proxied Video Feed
              </h2>
              {isStreaming && (
                <button
                  onClick={stopStream}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 6,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  Stop Stream
                </button>
              )}
            </div>

            {isStreaming ? (
              <canvas
                ref={canvasRef}
                width={520}
                height={250}
                style={{
                  width: '100%',
                  height: 'auto',
                  borderRadius: 8,
                  display: 'block',
                  backgroundColor: '#0b1220',
                }}
              />
            ) : (
              <div
                style={{
                  height: 230,
                  borderRadius: 8,
                  backgroundColor: lastResult && !lastResult.allowed ? '#1f1012' : '#0f172a',
                  border:
                    lastResult && !lastResult.allowed
                      ? '2px solid #ef4444'
                      : '1px solid #1e293b',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#e2e8f0',
                  padding: 20,
                  textAlign: 'center',
                }}
              >
                {lastResult && !lastResult.allowed ? (
                  <>
                    <div style={{ fontSize: 18, fontWeight: 800, color: '#f87171' }}>
                      HTTP 403 FORBIDDEN — ACCESS BLOCKED
                    </div>
                    <div
                      style={{
                        marginTop: 8,
                        fontFamily: 'monospace',
                        fontSize: 13,
                        color: '#fecaca',
                      }}
                    >
                      Reason: {lastResult.reason}
                    </div>
                    <div style={{ marginTop: 8, fontSize: 12, color: '#94a3b8' }}>
                      Zero-Trust Gateway dropped payload before reaching {DEVICE_ID}.
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>
                      Stream Locked (Zero-Trust Default Deny)
                    </div>
                    <div style={{ marginTop: 6, fontSize: 12, color: '#94a3b8' }}>
                      Click &ldquo;Authorized Admin&rdquo; to sign with ECDSA key and open the
                      Traffic-Split stream.
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Latency Breakdown Card */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: 12,
              padding: 18,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                3. Real-Time Latency Verification (Target ≤ 200 ms)
              </h2>
              {lastResult && (
                <span
                  style={{
                    padding: '3px 9px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    backgroundColor: lastResult.tTotalMs <= 200 ? '#dcfce7' : '#fee2e2',
                    color: lastResult.tTotalMs <= 200 ? '#166534' : '#991b1b',
                  }}
                >
                  {lastResult.tTotalMs <= 200 ? 'PASS (≤ 200 ms)' : 'EXCEEDS 200 ms'}
                </span>
              )}
            </div>

            {lastResult ? (
              <>
                <div style={{ fontSize: 12, color: '#475569', marginBottom: 10 }}>
                  Last Test: <strong>{lastResult.mode}</strong> ({lastResult.reason})
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 8,
                    textAlign: 'center',
                  }}
                >
                  {[
                    { label: 'T_net (Network)', value: `${lastResult.tNetMs} ms` },
                    { label: 'T_gate (ECDSA)', value: `${lastResult.tGateMs} ms` },
                    { label: 'T_crypto (Chain)', value: `${lastResult.tCryptoMs} ms` },
                    { label: 'T_total', value: `${lastResult.tTotalMs} ms`, highlight: true },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        padding: '10px 6px',
                        borderRadius: 8,
                        backgroundColor: item.highlight ? '#eff6ff' : '#f8fafc',
                        border: item.highlight ? '1px solid #93c5fd' : '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#64748b' }}>{item.label}</div>
                      <div
                        style={{
                          marginTop: 4,
                          fontSize: 15,
                          fontWeight: 700,
                          color: item.highlight ? '#1d4ed8' : '#0f172a',
                          fontFamily: 'monospace',
                        }}
                      >
                        {item.value}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13, color: '#64748b' }}>
                Run any access or attack test above to measure real-time latency.
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Real-Time Immutable Security Audit Log */}
        <section
          style={{
            backgroundColor: '#ffffff',
            border: '1px solid #e5e7eb',
            borderRadius: 12,
            padding: 18,
          }}
        >
          <h2 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>
            4. Real-Time On-Chain Security Audit Log
          </h2>

          {/* Summary Counters */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <div style={{ fontSize: 11, color: '#64748b' }}>Total Logged Events</div>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{totalLogs}</div>
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#f0fdf4',
                border: '1px solid #bbf7d0',
              }}
            >
              <div style={{ fontSize: 11, color: '#166534' }}>Verified Allowed</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#15803d' }}>
                {allowedCount}
              </div>
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
              }}
            >
              <div style={{ fontSize: 11, color: '#991b1b' }}>Attacks Blocked</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#b91c1c' }}>
                {blockedCount}
              </div>
            </div>
          </div>

          {/* Audit Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', textAlign: 'left' }}>
                  <th style={{ padding: '8px 6px', borderBottom: '1px solid #e2e8f0' }}>#</th>
                  <th style={{ padding: '8px 6px', borderBottom: '1px solid #e2e8f0' }}>Result</th>
                  <th style={{ padding: '8px 6px', borderBottom: '1px solid #e2e8f0' }}>Actor</th>
                  <th style={{ padding: '8px 6px', borderBottom: '1px solid #e2e8f0' }}>Reason</th>
                  <th style={{ padding: '8px 6px', borderBottom: '1px solid #e2e8f0' }}>
                    T_gate / T_crypto
                  </th>
                  <th style={{ padding: '8px 6px', borderBottom: '1px solid #e2e8f0' }}>
                    Chain Tx
                  </th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      style={{ padding: 20, textAlign: 'center', color: '#64748b' }}
                    >
                      No access events recorded yet. Click a test button on the left.
                    </td>
                  </tr>
                ) : (
                  auditLogs.slice(0, 14).map((log) => (
                    <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '8px 6px', fontFamily: 'monospace' }}>{log.id}</td>
                      <td style={{ padding: '8px 6px' }}>
                        <span
                          style={{
                            padding: '2px 7px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            backgroundColor: log.allowed ? '#dcfce7' : '#fee2e2',
                            color: log.allowed ? '#166534' : '#991b1b',
                          }}
                        >
                          {log.allowed ? 'ALLOWED' : 'BLOCKED'}
                        </span>
                      </td>
                      <td style={{ padding: '8px 6px', fontFamily: 'monospace' }}>
                        {shortHex(log.actor)}
                      </td>
                      <td style={{ padding: '8px 6px', fontFamily: 'monospace', fontSize: 11 }}>
                        {log.reason}
                      </td>
                      <td style={{ padding: '8px 6px', fontFamily: 'monospace' }}>
                        {log.tGateMs} / {log.tCryptoMs} ms
                      </td>
                      <td style={{ padding: '8px 6px', fontFamily: 'monospace', color: '#2563eb' }}>
                        {shortHex(log.txHash, 8, 4)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

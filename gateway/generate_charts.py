import json
import os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

with open('benchmark-results.json', 'r') as f:
    data = json.load(f)

os.makedirs('charts', exist_ok=True)

plt.rcParams.update({
    'font.family': 'DejaVu Sans',
    'font.size': 10,
    'axes.edgecolor': '#333333',
    'axes.linewidth': 0.8
})

zt = data['zeroTrustBlockchainLatency']['statsMs']
base = data['traditionalPasswordBaselineLatency']['statsMs']
sec = data['securityTest']['breakdown']
comp = data['scientificComparison']

# ==========================================================
# CHART 1: Latency Breakdown (T_net, T_gate, T_crypto, T_total)
# ==========================================================
fig, ax = plt.subplots(figsize=(8, 4.8))
labels = [
    'T_net\n(Network)',
    'T_gate\n(ECDSA + Replay)',
    'T_crypto\n(Smart Contract)',
    'T_total\n(End-to-End)'
]
means = [zt['tNet']['mean'], zt['tGate']['mean'], zt['tCrypto']['mean'], zt['tTotal']['mean']]
stds = [zt['tNet']['stdDev'], zt['tGate']['stdDev'], zt['tCrypto']['stdDev'], zt['tTotal']['stdDev']]
lower_err = [min(m, s) for m, s in zip(means, stds)]
colors = ['#3b82f6', '#f59e0b', '#10b981', '#1e3a8a']

bars = ax.bar(labels, means, yerr=[lower_err, stds], capsize=6, color=colors, width=0.55, edgecolor='#222222', linewidth=0.7)
ax.set_ylabel('Latency (ms)', fontweight='bold')
ax.set_title('Zero-Trust Blockchain Gateway Latency Breakdown (Mean ± Std Dev, n = 100)', fontweight='bold', pad=12)
ax.set_ylim(0, max(m + s for m, s in zip(means, stds)) * 1.25)
ax.grid(axis='y', linestyle='--', alpha=0.5)
ax.set_axisbelow(True)

total_mean = zt['tTotal']['mean']
for i, (bar, m, s) in enumerate(zip(bars, means, stds)):
    pct = (m / total_mean) * 100
    label_txt = f"{m:.3f} ms\n({pct:.1f}%)" if i < 3 else f"{m:.3f} ms\n(100%)"
    ax.text(bar.get_x() + bar.get_width() / 2, m + s + 0.55, label_txt,
            ha='center', va='bottom', fontsize=9, fontweight='bold', color='#111111')

plt.tight_layout()
plt.savefig('charts/fig_chart_latency_breakdown.png', dpi=300)
plt.close()

# ==========================================================
# CHART 2: Zero-Trust vs Traditional Password Baseline
# ==========================================================
fig, ax = plt.subplots(figsize=(8.2, 4.8))
metrics = ['Min', 'Mean', 'Median', 'P95', 'Max']
keys = ['min', 'mean', 'median', 'p95', 'max']
zt_vals = [zt['tTotal'][k] for k in keys]
base_vals = [base['tTotal'][k] for k in keys]

x = np.arange(len(metrics))
width = 0.36

b1 = ax.bar(x - width/2, zt_vals, width, label='Zero-Trust Blockchain Gateway', color='#1d4ed8', edgecolor='#222222', linewidth=0.7)
b2 = ax.bar(x + width/2, base_vals, width, label='Traditional Password Baseline', color='#64748b', edgecolor='#222222', linewidth=0.7)

ax.set_ylabel('End-to-End Authorization Latency (ms)', fontweight='bold')
ax.set_title('Zero-Trust Gateway vs. Password Baseline Latency (n = 100)', fontweight='bold', pad=12)
ax.set_xticks(x)
ax.set_xticklabels(metrics, fontweight='bold')
ax.set_ylim(0, max(zt_vals) * 1.22)
ax.grid(axis='y', linestyle='--', alpha=0.5)
ax.set_axisbelow(True)
ax.legend(frameon=True, facecolor='white')

for bar, v in zip(b1, zt_vals):
    ax.text(bar.get_x() + bar.get_width()/2, v + 0.7, f'{v:.2f}', ha='center', va='bottom', fontsize=8.5, fontweight='bold', color='#1e3a8a')
for bar, v in zip(b2, base_vals):
    ax.text(bar.get_x() + bar.get_width()/2, v + 0.7, f'{v:.2f}', ha='center', va='bottom', fontsize=8.5, fontweight='bold', color='#334155')

plt.tight_layout()
plt.savefig('charts/fig_chart_baseline_comparison.png', dpi=300)
plt.close()

# ==========================================================
# CHART 3: Real-Time Headroom Against 200 ms Target Limit
# ==========================================================
fig, ax = plt.subplots(figsize=(8, 4.8))
h_labels = [
    'Password\nBaseline\n(Mean)',
    'Zero-Trust\nGateway\n(Mean)',
    'Zero-Trust\nGateway\n(P95)',
    'Zero-Trust\nGateway\n(Worst Max)'
]
h_vals = [base['tTotal']['mean'], zt['tTotal']['mean'], zt['tTotal']['p95'], zt['tTotal']['max']]
h_colors = ['#64748b', '#10b981', '#2563eb', '#f59e0b']

bars = ax.bar(h_labels, h_vals, color=h_colors, width=0.5, edgecolor='#222222', linewidth=0.7)
ax.axhline(200, color='#dc2626', linestyle='--', linewidth=2.0, label='Real-Time Surveillance Limit (200 ms)')

ax.set_ylabel('Latency (ms)', fontweight='bold')
ax.set_title('Real-Time Performance Verification Against 200 ms Threshold', fontweight='bold', pad=12)
ax.set_ylim(0, 235)
ax.grid(axis='y', linestyle='--', alpha=0.5)
ax.set_axisbelow(True)
ax.legend(loc='upper right', frameon=True, facecolor='white')

for bar, v in zip(bars, h_vals):
    ax.text(bar.get_x() + bar.get_width()/2, v + 4, f'{v:.2f} ms', ha='center', va='bottom', fontsize=9.5, fontweight='bold')

ax.annotate(
    f"Safety Margin: {comp['headroomBelow200msMeanMs']:.2f} ms\n(92.4% below limit)",
    xy=(1, zt['tTotal']['mean'] + 14),
    xytext=(1, 118),
    ha='center',
    fontsize=9,
    fontweight='bold',
    color='#065f46',
    bbox=dict(boxstyle='round,pad=0.35', facecolor='#ecfdf5', edgecolor='#10b981'),
    arrowprops=dict(arrowstyle='<->', color='#059669', lw=1.6)
)

plt.tight_layout()
plt.savefig('charts/fig_chart_headroom_200ms.png', dpi=300)
plt.close()

# ==========================================================
# CHART 4: Security Benchmark Across 5 Attack Vectors
# ==========================================================
fig, ax = plt.subplots(figsize=(8.2, 4.6))
atk_labels = [
    'Missing\nHeaders',
    'Unauthorized\nWallet',
    'Forged\nSignature',
    'Replay\nAttack',
    'Direct Stream\nBypass'
]
atk_keys = ['missingHeaders', 'unauthorizedWallet', 'forgedSignature', 'replayAttack', 'directStreamBypass']
sent_vals = [sec[k]['sent'] for k in atk_keys]
blocked_vals = [sec[k]['blocked'] for k in atk_keys]

bars = ax.bar(atk_labels, blocked_vals, color='#059669', width=0.52, edgecolor='#222222', linewidth=0.7, label='Blocked (HTTP 403 Forbidden)')
ax.set_ylabel('Number of Simulated Attacks', fontweight='bold')
ax.set_title('Security Evaluation: Attack Block Rate Across 5 Threat Vectors (100/100 Blocked)', fontweight='bold', pad=12)
ax.set_ylim(0, 26)
ax.set_yticks([0, 5, 10, 15, 20])
ax.grid(axis='y', linestyle='--', alpha=0.5)
ax.set_axisbelow(True)
ax.legend(loc='upper right', frameon=True, facecolor='white')

for bar, b, s in zip(bars, blocked_vals, sent_vals):
    pct = (b / s) * 100
    ax.text(bar.get_x() + bar.get_width()/2, b + 0.6, f'{b}/{s}\n({pct:.0f}%)',
            ha='center', va='bottom', fontsize=9, fontweight='bold', color='#065f46')

plt.tight_layout()
plt.savefig('charts/fig_chart_security_attacks.png', dpi=300)
plt.close()

print("SUCCESS: Generated 4 charts in gateway/charts/:")
for fn in sorted(os.listdir('charts')):
    print("  -", fn)

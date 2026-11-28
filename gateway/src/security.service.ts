import { Injectable } from '@nestjs/common';
import { ethers } from 'ethers';
import { performance } from 'perf_hooks';
import { BlockchainService } from './blockchain.service';

export interface VerificationResult {
  allowed: boolean;
  reason: string;
  actor: string;
  tGateMs: number;
  tCryptoMs: number;
  tGatewayTotalMs: number;
}

@Injectable()
export class SecurityService {
  private readonly usedNonces = new Map<string, number>();
  private readonly MAX_TIME_DRIFT_MS = 30_000; // 30 seconds

  constructor(private readonly blockchainService: BlockchainService) {}

  private readHeader(
    headers: Record<string, string | string[] | undefined>,
    key: string,
  ): string {
    const value = headers[key.toLowerCase()];
    return Array.isArray(value) ? value[0] || '' : value || '';
  }

  private pruneOldNonces(now: number) {
    for (const [nonce, seenAt] of this.usedNonces.entries()) {
      if (now - seenAt > 60_000) {
        this.usedNonces.delete(nonce);
      }
    }
  }

  async verifyAccessRequest(
    headers: Record<string, string | string[] | undefined>,
    deviceId: string,
  ): Promise<VerificationResult> {
    const gateStart = performance.now();
    const now = Date.now();
    this.pruneOldNonces(now);

    const walletAddress = this.readHeader(headers, 'x-wallet-address');
    const signature = this.readHeader(headers, 'x-signature');
    const timestampStr = this.readHeader(headers, 'x-timestamp');
    const nonce = this.readHeader(headers, 'x-nonce');

    const reject = (reason: string, actor: string, tCryptoMs = 0) => {
      const tGateMs = Number((performance.now() - gateStart).toFixed(3));
      this.blockchainService.recordAuditAsync(
        deviceId,
        actor,
        false,
        reason,
        tGateMs,
        tCryptoMs,
      );
      return {
        allowed: false,
        reason,
        actor: actor || 'UNKNOWN',
        tGateMs,
        tCryptoMs,
        tGatewayTotalMs: Number((tGateMs + tCryptoMs).toFixed(3)),
      };
    };

    // 1. Check required Zero-Trust headers
    if (!walletAddress || !signature || !timestampStr || !nonce) {
      return reject('MISSING_CRYPTOGRAPHIC_HEADERS', walletAddress);
    }

    // 2. Replay Defense A: Fresh timestamp check (within 30 seconds)
    const timestamp = Number(timestampStr);
    if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > this.MAX_TIME_DRIFT_MS) {
      return reject('EXPIRED_OR_INVALID_TIMESTAMP', walletAddress);
    }

    // 3. Replay Defense B: One-time nonce check
    if (this.usedNonces.has(nonce)) {
      return reject('REPLAY_ATTACK_NONCE_REUSED', walletAddress);
    }

    // 4. Mathematical ECDSA signature verification
    const expectedMessage = `ACCESS:${deviceId}:${timestampStr}:${nonce}`;
    let recoveredAddress: string;
    try {
      recoveredAddress = ethers.verifyMessage(expectedMessage, signature);
    } catch {
      return reject('MALFORMED_ECDSA_SIGNATURE', walletAddress);
    }

    if (recoveredAddress.toLowerCase() !== walletAddress.toLowerCase()) {
      return reject('SIGNATURE_WALLET_MISMATCH', walletAddress);
    }

    // Lock this nonce so it can never be replayed
    this.usedNonces.set(nonce, now);
    const tGateMs = Number((performance.now() - gateStart).toFixed(3));

    // 5. Fast read-only Blockchain permission verification (T_crypto)
    const { authorized, tCryptoMs } = await this.blockchainService.verifyOnChain(
      deviceId,
      recoveredAddress,
    );

    if (!authorized) {
      this.blockchainService.recordAuditAsync(
        deviceId,
        recoveredAddress,
        false,
        'UNAUTHORIZED_WALLET_ON_BLOCKCHAIN',
        tGateMs,
        tCryptoMs,
      );
      return {
        allowed: false,
        reason: 'UNAUTHORIZED_WALLET_ON_BLOCKCHAIN',
        actor: recoveredAddress,
        tGateMs,
        tCryptoMs,
        tGatewayTotalMs: Number((tGateMs + tCryptoMs).toFixed(3)),
      };
    }

    // 6. Access Approved
    this.blockchainService.recordAuditAsync(
      deviceId,
      recoveredAddress,
      true,
      'ACCESS_GRANTED',
      tGateMs,
      tCryptoMs,
    );

    return {
      allowed: true,
      reason: 'ACCESS_GRANTED',
      actor: recoveredAddress,
      tGateMs,
      tCryptoMs,
      tGatewayTotalMs: Number((tGateMs + tCryptoMs).toFixed(3)),
    };
  }
}

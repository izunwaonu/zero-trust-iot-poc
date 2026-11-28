import { Injectable, OnModuleInit } from '@nestjs/common';
import { ethers } from 'ethers';
import * as fs from 'fs';
import * as path from 'path';
import { performance } from 'perf_hooks';

export interface AuditLogEntry {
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

@Injectable()
export class BlockchainService implements OnModuleInit {
  private provider!: ethers.JsonRpcProvider;
  private readContract!: ethers.Contract;
  private writeContract!: ethers.Contract;
  private deployment: any;
  private recentLogs: AuditLogEntry[] = [];
  private nextLogId = 1;
  private logQueue: Promise<void> = Promise.resolve();

  onModuleInit() {
    const deploymentPath = path.resolve(
      __dirname,
      '../../blockchain/deployment.json',
    );
    if (!fs.existsSync(deploymentPath)) {
      throw new Error('Missing blockchain/deployment.json. Deploy contract first.');
    }

    this.deployment = JSON.parse(fs.readFileSync(deploymentPath, 'utf-8'));
    this.provider = new ethers.JsonRpcProvider(this.deployment.rpcUrl);

    // Read-only connection for fast millisecond permission checks
    this.readContract = new ethers.Contract(
      this.deployment.contractAddress,
      this.deployment.abi,
      this.provider,
    );

    // Local Hardhat Account #0 key used only for local PoC audit logging
    const authorityKey =
      process.env.AUTHORITY_PRIVATE_KEY ||
      '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
    const authorityWallet = new ethers.Wallet(authorityKey, this.provider);

    this.writeContract = new ethers.Contract(
      this.deployment.contractAddress,
      this.deployment.abi,
      authorityWallet,
    );
  }

  async verifyOnChain(
    deviceId: string,
    walletAddress: string,
  ): Promise<{ authorized: boolean; tCryptoMs: number }> {
    const start = performance.now();
    const authorized: boolean = await this.readContract.isAuthorized(
      deviceId,
      walletAddress,
    );
    const tCryptoMs = Number((performance.now() - start).toFixed(3));
    return { authorized, tCryptoMs };
  }

  recordAuditAsync(
    deviceId: string,
    actor: string,
    allowed: boolean,
    reason: string,
    tGateMs: number,
    tCryptoMs: number,
  ): AuditLogEntry {
    const entry: AuditLogEntry = {
      id: this.nextLogId++,
      timestamp: new Date().toISOString(),
      deviceId,
      actor: actor || 'UNKNOWN',
      allowed,
      reason,
      tGateMs,
      tCryptoMs,
      txHash: 'PENDING_ON_CHAIN',
    };

    this.recentLogs.unshift(entry);
    if (this.recentLogs.length > 100) {
      this.recentLogs.pop();
    }

    const safeActor = ethers.isAddress(actor) ? actor : ethers.ZeroAddress;

    // Queue blockchain writes asynchronously so video streaming never waits
    this.logQueue = this.logQueue
      .then(async () => {
        const tx = await this.writeContract.logAccessAttempt(
          deviceId,
          safeActor,
          allowed,
          reason,
        );
        entry.txHash = tx.hash;
        await tx.wait();
      })
      .catch(() => {
        entry.txHash = 'LOCAL_LOG_ONLY';
      });

    return entry;
  }

  getAuditLogs(): AuditLogEntry[] {
    return this.recentLogs;
  }

  getDeploymentSummary() {
    return {
      contractAddress: this.deployment.contractAddress,
      deviceId: this.deployment.deviceId,
      authorizedAdminAddress: this.deployment.authorizedAdminAddress,
      attackerAddress: this.deployment.attackerAddress,
    };
  }
}

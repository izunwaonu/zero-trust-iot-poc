import {
  Controller,
  Get,
  Post,
  Param,
  Headers,
  Query,
  Res,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import * as crypto from 'crypto';
import { performance } from 'perf_hooks';
import { BlockchainService } from './blockchain.service';
import { SecurityService } from './security.service';

interface StreamSession {
  deviceId: string;
  actor: string;
  expiresAt: number;
}

@Controller('api')
export class GatewayController {
  // Fast in-memory Data-Plane sessions (Traffic Split: zero blockchain calls per frame)
  private readonly activeSessions = new Map<string, StreamSession>();
  private readonly SESSION_TTL_MS = 5 * 60 * 1000; // 5 minutes
  private readonly BASELINE_PASSWORD_HASH = crypto
    .createHash('sha256')
    .update('admin-camera-password-2026')
    .digest();

  constructor(
    private readonly securityService: SecurityService,
    private readonly blockchainService: BlockchainService,
  ) {}

  @Get('status')
  getStatus() {
    return {
      status: 'ONLINE',
      architecture: 'Zero-Trust Blockchain Edge Gateway (Traffic Split)',
      activeStreamSessions: this.activeSessions.size,
      ...this.blockchainService.getDeploymentSummary(),
    };
  }

  @Get('audit-logs')
  getAuditLogs() {
    return {
      logs: this.blockchainService.getAuditLogs(),
    };
  }

  // CONTROL PLANE: Cryptographic Signature + Blockchain Verification
  @Post('camera/:deviceId/authorize')
  async authorizeCamera(
    @Param('deviceId') deviceId: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    const result = await this.securityService.verifyAccessRequest(
      headers,
      deviceId,
    );

    if (!result.allowed) {
      throw new HttpException(
        {
          allowed: false,
          reason: result.reason,
          actor: result.actor,
          metrics: {
            tGateMs: result.tGateMs,
            tCryptoMs: result.tCryptoMs,
            tGatewayTotalMs: result.tGatewayTotalMs,
          },
        },
        HttpStatus.FORBIDDEN,
      );
    }

    // Issue a short-lived Data-Plane token for the Traffic-Split video tunnel
    const streamToken = crypto.randomBytes(24).toString('hex');
    this.activeSessions.set(streamToken, {
      deviceId,
      actor: result.actor,
      expiresAt: Date.now() + this.SESSION_TTL_MS,
    });

    return {
      allowed: true,
      reason: result.reason,
      actor: result.actor,
      deviceId,
      streamToken,
      streamUrl: `/api/camera/${deviceId}/stream?token=${streamToken}`,
      metrics: {
        tGateMs: result.tGateMs,
        tCryptoMs: result.tCryptoMs,
        tGatewayTotalMs: result.tGatewayTotalMs,
      },
    };
  }

  // DATA PLANE: High-Bandwidth Video Tunnel (Bypasses Blockchain Completely)
  @Get('camera/:deviceId/stream')
  streamCamera(
    @Param('deviceId') deviceId: string,
    @Query('token') token: string,
    @Res() res: Response,
  ) {
    const session = token ? this.activeSessions.get(token) : undefined;

    if (!session || session.deviceId !== deviceId || Date.now() > session.expiresAt) {
      if (token) this.activeSessions.delete(token);
      this.blockchainService.recordAuditAsync(
        deviceId,
        'UNAUTHENTICATED_STREAM_CLIENT',
        false,
        'BLOCKED_INVALID_STREAM_TOKEN',
        0.1,
        0,
      );
      res.status(HttpStatus.FORBIDDEN).json({
        allowed: false,
        reason: 'BLOCKED_INVALID_STREAM_TOKEN',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let frameNumber = 0;
    const streamStartedAt = Date.now();

    // Simulated RTSP/H.264 camera telemetry frames at ~10 FPS (lightweight for PoC)
    const timer = setInterval(() => {
      if (Date.now() > session.expiresAt) {
        clearInterval(timer);
        res.end();
        return;
      }

      frameNumber += 1;
      const framePayload = {
        deviceId,
        frameNumber,
        timestamp: new Date().toISOString(),
        uptimeSec: Math.floor((Date.now() - streamStartedAt) / 1000),
        protocol: 'RTSP-PROXY (TRAFFIC-SPLIT)',
        simulatedBitrateKbps: 2048 + Math.floor(Math.random() * 180),
        blockchainCallsForFrame: 0,
        authorizedActor: session.actor,
      };

      res.write(`data: ${JSON.stringify(framePayload)}\n\n`);
    }, 100);

    res.on('close', () => {
      clearInterval(timer);
    });
  }

  // SCIENTIFIC BASELINE: Traditional Password Gateway (No Blockchain) for Phase 5 Comparison
  @Post('baseline/camera/:deviceId/authorize')
  authorizeBaseline(
    @Param('deviceId') deviceId: string,
    @Headers('x-password') password: string,
  ) {
    const start = performance.now();
    const providedHash = crypto
      .createHash('sha256')
      .update(password || '')
      .digest();

    const valid = crypto.timingSafeEqual(
      providedHash,
      this.BASELINE_PASSWORD_HASH,
    );
    const tGateMs = Number((performance.now() - start).toFixed(3));

    if (!valid) {
      throw new HttpException(
        { allowed: false, reason: 'INVALID_PASSWORD', tGateMs },
        HttpStatus.FORBIDDEN,
      );
    }

    return {
      allowed: true,
      mode: 'TRADITIONAL_PASSWORD_BASELINE',
      deviceId,
      metrics: {
        tGateMs,
        tCryptoMs: 0,
        tGatewayTotalMs: tGateMs,
      },
    };
  }
}

import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../../infrastructure/database/prisma';
import { emailService } from '../../infrastructure/email/email.service';
import { env } from '../../config/env';
import { AppError, ConflictError, UnauthorizedError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseDurationMs(spec: string, fallbackMs: number): number {
  const match = /^(\d+)([smhd])$/.exec(spec.trim());
  if (!match) return fallbackMs;
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return value * (multipliers[unit] ?? 1000);
}

export class AuthService {
  async register(data: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    phone?: string;
    country?: string;
    expectedSalaryDay?: number;
  }) {
    const normalizedEmail = data.email.toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictError('Email already registered');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const otp = String(crypto.randomInt(100000, 1000000));
    const emailVerifyToken = `${otp}-${uuidv4()}`;

    const user = await prisma.user.create({
      data: {
        firstName: data.firstName,
        lastName: data.lastName,
        email: normalizedEmail,
        passwordHash,
        phone: data.phone,
        country: (data.country ?? 'NG').toUpperCase(),
        expectedSalaryDay: data.expectedSalaryDay,
        emailVerifyToken,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        country: true,
        expectedSalaryDay: true,
        emailVerified: true,
        kycStatus: true,
        role: true,
        createdAt: true,
      },
    });

    const emailResult = await emailService.sendVerificationEmail(
      user.email,
      user.firstName,
      emailVerifyToken,
      otp
    );
    await recordAuditLog({
      userId: user.id,
      action: 'AUTH_REGISTER',
      resource: 'User',
      resourceId: user.id,
    });

    const exposeSandboxToken = env.NODE_ENV !== 'production' || env.ALLOW_MOCK_PROVIDERS;

    return {
      user,
      emailDelivered: emailResult.delivered,
      message: 'Registration successful. Please verify your email.',
      ...(exposeSandboxToken
        ? {
            verificationToken: emailVerifyToken,
            verificationOtp: otp,
            ...(emailResult.error ? { emailWarning: emailResult.error } : {}),
          }
        : {}),
    };
  }

  async login(email: string, password: string, meta?: { ip?: string; userAgent?: string }) {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (!user.emailVerified) {
      throw new AppError('Please verify your email before logging in', 403, 'EMAIL_NOT_VERIFIED');
    }

    const tokens = await this.issueAndPersistTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    await recordAuditLog({
      userId: user.id,
      action: 'AUTH_LOGIN',
      resource: 'User',
      resourceId: user.id,
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        kycStatus: user.kycStatus,
        role: user.role,
      },
      ...tokens,
    };
  }

  async refresh(refreshToken: string) {
    let payload: { userId: string; email: string; role: string };
    try {
      payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as {
        userId: string;
        email: string;
        role: string;
      };
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    const tokenHash = hashToken(refreshToken);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.revokedAt || stored.expiresAt <= new Date()) {
      throw new UnauthorizedError('Refresh token has been revoked or expired');
    }

    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const tokens = await this.issueAndPersistTokens({
      userId: stored.user.id,
      email: stored.user.email,
      role: stored.user.role,
    });

    return {
      ...tokens,
      user: {
        id: stored.user.id,
        email: stored.user.email,
        role: stored.user.role,
      },
    };
  }

  async logout(refreshToken: string) {
    const tokenHash = hashToken(refreshToken);
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { message: 'Logged out successfully' };
  }

  async verifyEmail(token: string) {
    const user = await prisma.user.findFirst({
      where: { emailVerifyToken: token },
    });
    if (!user) {
      throw new AppError('Invalid or expired verification token', 400, 'INVALID_TOKEN');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, emailVerifyToken: null },
    });

    await recordAuditLog({
      userId: user.id,
      action: 'AUTH_EMAIL_VERIFIED',
      resource: 'User',
      resourceId: user.id,
    });

    return { message: 'Email verified successfully' };
  }

  async verifyEmailOtp(email: string, otp: string) {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (!user) {
      throw new AppError('Invalid email or OTP', 400, 'INVALID_OTP');
    }
    if (user.emailVerified) {
      return { message: 'Email is already verified' };
    }
    if (!user.emailVerifyToken) {
      throw new AppError('No pending verification code. Request a new one.', 400, 'INVALID_OTP');
    }

    const storedOtp = user.emailVerifyToken.split('-')[0];
    if (
      storedOtp.length !== otp.length ||
      !crypto.timingSafeEqual(Buffer.from(storedOtp), Buffer.from(otp))
    ) {
      throw new AppError('Invalid verification OTP', 400, 'INVALID_OTP');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, emailVerifyToken: null },
    });

    await recordAuditLog({
      userId: user.id,
      action: 'AUTH_EMAIL_VERIFIED',
      resource: 'User',
      resourceId: user.id,
      metadata: { method: 'OTP' },
    });

    return { message: 'Email verified successfully' };
  }

  async resendVerification(email: string) {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!user || user.emailVerified) {
      return { message: 'If that account requires verification, an email has been sent.' };
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const emailVerifyToken = `${otp}-${uuidv4()}`;
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerifyToken },
    });

    const emailResult = await emailService.sendVerificationEmail(
      user.email,
      user.firstName,
      emailVerifyToken,
      otp
    );
    const exposeSandboxToken = env.NODE_ENV !== 'production' || env.ALLOW_MOCK_PROVIDERS;

    return {
      message: 'If that account requires verification, an email has been sent.',
      emailDelivered: emailResult.delivered,
      ...(exposeSandboxToken
        ? {
            verificationToken: emailVerifyToken,
            verificationOtp: otp,
            ...(emailResult.error ? { emailWarning: emailResult.error } : {}),
          }
        : {}),
    };
  }

  async forgotPassword(email: string) {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!user) {
      return { message: 'If an account with that email exists, a reset link has been sent.' };
    }

    const rawToken = uuidv4();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { resetToken: tokenHash, resetTokenExpires: expiresAt },
    });

    const emailResult = await emailService.sendPasswordResetEmail(
      user.email,
      user.firstName,
      rawToken
    );
    await recordAuditLog({
      userId: user.id,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      resource: 'User',
      resourceId: user.id,
    });

    const exposeSandboxToken = env.NODE_ENV !== 'production' || env.ALLOW_MOCK_PROVIDERS;

    return {
      message: 'If an account with that email exists, a reset link has been sent.',
      ...(exposeSandboxToken
        ? {
            resetToken: rawToken,
            emailDelivered: emailResult.delivered,
            ...(emailResult.error ? { emailWarning: emailResult.error } : {}),
          }
        : {}),
    };
  }

  async resetPassword(token: string, newPassword: string) {
    const tokenHash = hashToken(token);
    const user = await prisma.user.findFirst({
      where: {
        resetToken: tokenHash,
        resetTokenExpires: { gt: new Date() },
      },
    });

    if (!user) {
      throw new AppError('Invalid or expired password reset token', 400, 'INVALID_TOKEN');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetToken: null,
          resetTokenExpires: null,
        },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await recordAuditLog({
      userId: user.id,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      resource: 'User',
      resourceId: user.id,
    });

    return { message: 'Password reset successful. Please log in with your new password.' };
  }

  generateTokens(payload: { userId: string; email: string; role: string }) {
    const accessToken = jwt.sign(payload, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    } as jwt.SignOptions);

    const refreshToken = jwt.sign(
      { ...payload, jti: uuidv4() },
      env.JWT_REFRESH_SECRET,
      { expiresIn: env.JWT_REFRESH_EXPIRES_IN } as jwt.SignOptions
    );

    return { accessToken, refreshToken };
  }

  private async issueAndPersistTokens(payload: { userId: string; email: string; role: string }) {
    const tokens = this.generateTokens(payload);
    const expiresAt = new Date(
      Date.now() + parseDurationMs(env.JWT_REFRESH_EXPIRES_IN, 7 * 86_400_000)
    );

    await prisma.refreshToken.create({
      data: {
        userId: payload.userId,
        tokenHash: hashToken(tokens.refreshToken),
        expiresAt,
      },
    });

    return tokens;
  }
}

export const authService = new AuthService();

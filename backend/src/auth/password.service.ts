import { Injectable, type OnModuleInit } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * argon2id with OWASP-recommended parameters (19 MiB, t=2, p=1).
 * Kept behind a tiny service so the cost parameters live in one place and can
 * be tuned (or swapped for a fake in tests) without touching the auth flow.
 */
@Injectable()
export class PasswordService implements OnModuleInit {
  private static readonly OPTIONS = {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  } as const;

  /** Used to spend the same time on unknown emails as on wrong passwords. */
  private dummyHash = '';

  async onModuleInit(): Promise<void> {
    this.dummyHash = await this.hash('not-a-real-password-just-burning-cpu');
  }

  hash(password: string): Promise<string> {
    return argon2.hash(password, PasswordService.OPTIONS);
  }

  async verify(hash: string | null | undefined, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash ?? this.dummyHash, password);
    } catch {
      return false;
    }
  }
}

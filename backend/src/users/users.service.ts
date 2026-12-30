import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity.js';
import { colorForUserId } from './user-colors.js';
import { randomUUID } from 'node:crypto';

export interface CreateUserInput {
  email: string;
  displayName: string;
  passwordHash: string;
}

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  static normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  async create(input: CreateUserInput): Promise<User> {
    const email = UsersService.normalizeEmail(input.email);
    if (await this.users.existsBy({ email })) {
      throw new ConflictException('An account with this email already exists');
    }
    const id = randomUUID();
    const user = this.users.create({
      id,
      email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      avatarColor: colorForUserId(id),
    });
    try {
      return await this.users.save(user);
    } catch (err) {
      // Lost a race with a concurrent signup for the same address.
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException('An account with this email already exists');
      }
      throw err;
    }
  }

  /** Includes the password hash; only the auth flow should call this. */
  findByEmailWithSecret(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email: UsersService.normalizeEmail(email) })
      .getOne();
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOneBy({ email: UsersService.normalizeEmail(email) });
  }

  async getById(id: string): Promise<User> {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateDisplayName(id: string, displayName: string): Promise<User> {
    const user = await this.getById(id);
    user.displayName = displayName;
    return this.users.save(user);
  }
}

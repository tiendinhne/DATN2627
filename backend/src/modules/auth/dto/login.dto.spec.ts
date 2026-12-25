import { describe, expect, it } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { LoginDto } from './login.dto.js';

// POST /auth/login: body đi qua ValidationPipe cùng cấu hình main.ts
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const validate = (body: unknown) => pipe.transform(body, { type: 'body', metatype: LoginDto, data: '' });

const body = { identifier: 'student_1', password: '123456' };

describe('LoginDto — activationToken', () => {
  it.each([
    ['không có token', body],
    ['token 64 ký tự hex', { ...body, activationToken: 'a'.repeat(64) }],
  ])('nhận %s', async (_case, input) => {
    await expect(validate(input)).resolves.toMatchObject(input);
  });

  it.each([
    ['token sai độ dài', 'abc'],
    ['token không phải hex', 'z'.repeat(64)],
    ['token không phải chuỗi', { $ne: null }],
  ])('từ chối %s', async (_case, activationToken) => {
    await expect(validate({ ...body, activationToken })).rejects.toBeInstanceOf(BadRequestException);
  });
});

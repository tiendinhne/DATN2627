import { describe, expect, it } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { RegisterDto } from './register.dto.js';

// POST /auth/register: body đi qua ValidationPipe cùng cấu hình main.ts
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const validate = (body: unknown) =>
  pipe.transform(body, { type: 'body', metatype: RegisterDto, data: '' }) as Promise<RegisterDto>;

const body = { email: 'a@example.com', username: 'student_1', displayName: 'Sinh viên', password: '123456' };

describe('RegisterDto — displayName', () => {
  it('trim displayName before validating', async () => {
    await expect(validate({ ...body, displayName: '  Sinh viên  ' })).resolves.toMatchObject({
      displayName: 'Sinh viên',
    });
  });

  it.each([
    ['displayName toàn khoảng trắng', { ...body, displayName: '    ' }],
    ['displayName quá 20 ký tự', { ...body, displayName: 'A'.repeat(21) }],
    ['displayName không phải chuỗi', { ...body, displayName: 123 }],
  ])('rejects %s', async (_case, input) => {
    await expect(validate(input)).rejects.toBeInstanceOf(BadRequestException);
  });
});

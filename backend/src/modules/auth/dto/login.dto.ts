import { IsHexadecimal, IsOptional, IsString, Length } from 'class-validator';

export class LoginDto {
  // identifier có thể là email hoặc username, giống GitHub cho phép login bằng cả 2
  @IsString()
  identifier!: string;

  @IsString()
  password!: string;

  // Chỉ có khi mở link kích hoạt trong email: /login?activate=<token>
  @IsOptional()
  @IsString()
  @Length(64, 64, { message: 'Liên kết kích hoạt không hợp lệ' })
  @IsHexadecimal({ message: 'Liên kết kích hoạt không hợp lệ' })
  activationToken?: string;
}

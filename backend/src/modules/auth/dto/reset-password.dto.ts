import { IsHexadecimal, IsString, Length, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @IsString()
  @Length(64, 64, { message: 'Liên kết khôi phục không hợp lệ' })
  @IsHexadecimal({ message: 'Liên kết khôi phục không hợp lệ' })
  token!: string;

  @IsString()
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  newPassword!: string;
}

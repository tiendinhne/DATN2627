import { IsNotEmpty, IsString } from 'class-validator';

export class ValidateResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  token!: string;
}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from './schemas/user.schema.js';
import { File, FileSchema } from '../rooms/schemas/file.schema.js';
import { ObjectStorageModule } from '../../common/object-storage.module.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: File.name, schema: FileSchema },
    ]),
    ObjectStorageModule,
  ],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

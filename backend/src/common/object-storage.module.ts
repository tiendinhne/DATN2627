import { Global, Module } from '@nestjs/common';
import { S3ObjectStorageAdapter } from '../modules/chat/adapters/s3-object-storage.adapter.js';
import {
  OBJECT_STORAGE_PORT,
  type ObjectStoragePort,
} from '../modules/chat/ports/object-storage.port.js';

// Dùng chung giữa chat và avatar; bucket private, mọi URL PUT/GET đều presigned.
@Global()
@Module({
  providers: [
    S3ObjectStorageAdapter,
    {
      provide: OBJECT_STORAGE_PORT,
      inject: [S3ObjectStorageAdapter],
      useFactory: (storage: ObjectStoragePort) => storage,
    },
  ],
  exports: [OBJECT_STORAGE_PORT],
})
export class ObjectStorageModule {}

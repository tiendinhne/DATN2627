import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { FileStatus } from '../rooms/schemas/file.schema.js';
import { MessageType } from '../../shared/enums.js';
import { RoomAction } from '../../shared/permissions.js';
import { ChatService, validateChatFileMetadata } from './chat.service.js';

const userId = new Types.ObjectId().toString();
const roomId = new Types.ObjectId().toString();
const meetingId = new Types.ObjectId().toString();

function query(result: unknown) {
  const chain: any = {
    lean: vi.fn(() => chain),
    select: vi.fn(() => chain),
    sort: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    exec: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

function build() {
  const messageModel = {
    findOne: vi.fn(() => query(null)),
    find: vi.fn(() => query([])),
    create: vi.fn(),
    updateOne: vi.fn(() => query({ modifiedCount: 1 })),
    countDocuments: vi.fn(() => query(0)),
  };
  const fileModel = {
    create: vi.fn(),
    findOne: vi.fn(() => query(null)),
  };
  const meetingModel = {
    findById: vi.fn(() => query(null)),
    updateOne: vi.fn(() => query({ modifiedCount: 1 })),
  };
  const roomAccess = {
    assertRoomAccess: vi.fn().mockResolvedValue({}),
    assertRoomPermission: vi.fn().mockResolvedValue({}),
    assertMeetingTag: vi.fn().mockResolvedValue(undefined),
  };
  const redis = { incr: vi.fn().mockResolvedValue(1) };
  const storage = {
    createUploadUrl: vi.fn().mockResolvedValue('https://storage.test/upload'),
    createDownloadUrl: vi
      .fn()
      .mockResolvedValue('https://storage.test/download'),
    headObject: vi
      .fn()
      .mockResolvedValue({ sizeBytes: 12, mimeType: 'image/png' }),
  };
  const service = new ChatService(
    messageModel as any,
    fileModel as any,
    meetingModel as any,
    roomAccess as any,
    redis as any,
    storage as any,
  );
  return {
    service,
    messageModel,
    fileModel,
    meetingModel,
    roomAccess,
    redis,
    storage,
  };
}

describe('validateChatFileMetadata', () => {
  it('accepts a supported filename, MIME type and size', () => {
    expect(
      validateChatFileMetadata({
        originalName: '  note.pdf ',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      }),
    ).toBe('note.pdf');
  });

  it('rejects mismatched extensions, unsupported MIME types and oversized files', () => {
    expect(() =>
      validateChatFileMetadata({
        originalName: 'image.exe',
        mimeType: 'image/png',
        sizeBytes: 10,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateChatFileMetadata({
        originalName: 'image.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 10,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateChatFileMetadata({
        originalName: 'large.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 20 * 1024 * 1024 + 1,
      }),
    ).toThrow(BadRequestException);
  });
});

describe('createUpload', () => {
  it('checks room membership before issuing a direct-to-storage upload URL', async () => {
    const { service, fileModel, storage } = build();
    fileModel.create.mockResolvedValue({
      _id: new Types.ObjectId(),
      originalName: 'note.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12,
      status: FileStatus.PENDING,
    });

    const result = await service.createUpload(userId, roomId, {
      originalName: 'note.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12,
    });

    expect(storage.createUploadUrl).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: 'application/pdf', sizeBytes: 12 }),
    );
    expect(fileModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: FileStatus.PENDING,
        roomId: new Types.ObjectId(roomId),
      }),
    );
    expect(result.upload.method).toBe('PUT');
    expect(result.file.status).toBe(FileStatus.PENDING);
  });

  it('does not contact object storage when room access is denied', async () => {
    const { service, roomAccess, storage } = build();
    roomAccess.assertRoomAccess.mockRejectedValue(new ForbiddenException());

    await expect(
      service.createUpload(userId, roomId, {
        originalName: 'note.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 12,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(storage.createUploadUrl).not.toHaveBeenCalled();
  });

  it('checks meeting presence when an upload is tagged to a meeting', async () => {
    const { service, roomAccess, fileModel } = build();
    fileModel.create.mockResolvedValue({
      _id: new Types.ObjectId(),
      originalName: 'note.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12,
      status: FileStatus.PENDING,
    });

    await service.createUpload(userId, roomId, {
      originalName: 'note.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12,
      meetingId,
    });
    expect(roomAccess.assertMeetingTag).toHaveBeenCalledWith(
      userId,
      roomId,
      meetingId,
    );
  });
});

describe('completeUpload', () => {
  it('marks a file ready only when stored size and MIME match the declared metadata', async () => {
    const { service, fileModel, storage } = build();
    const file = {
      _id: new Types.ObjectId(),
      storageKey: `chat/${roomId}/random`,
      sizeBytes: 12,
      mimeType: 'image/png',
      status: FileStatus.PENDING,
      originalName: 'image.png',
      save: vi.fn().mockResolvedValue(undefined),
    };
    const pending = {
      exec: vi.fn().mockResolvedValue(file),
    };
    fileModel.findOne.mockReturnValue(pending as any);

    const result = await service.completeUpload(
      userId,
      roomId,
      String(file._id),
    );

    expect(storage.headObject).toHaveBeenCalledWith(file.storageKey);
    expect(file.save).toHaveBeenCalledOnce();
    expect(result.status).toBe(FileStatus.READY);
  });

  it('does not mark a file ready when object metadata does not match', async () => {
    const { service, fileModel, storage } = build();
    storage.headObject.mockResolvedValue({
      sizeBytes: 13,
      mimeType: 'image/png',
    });
    const file = {
      _id: new Types.ObjectId(),
      storageKey: `chat/${roomId}/random`,
      sizeBytes: 12,
      mimeType: 'image/png',
      status: FileStatus.PENDING,
      save: vi.fn(),
    };
    fileModel.findOne.mockReturnValue({
      exec: vi.fn().mockResolvedValue(file),
    } as any);

    await expect(
      service.completeUpload(userId, roomId, String(file._id)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(file.save).not.toHaveBeenCalled();
  });
});

describe('createDownloadUrl', () => {
  it('requires room membership and returns a short-lived URL without exposing the object key', async () => {
    const { service, fileModel, roomAccess, storage } = build();
    fileModel.findOne.mockReturnValue(
      query({
        _id: new Types.ObjectId(),
        storageKey: `chat/${roomId}/opaque-key`,
        originalName: 'image.png',
        mimeType: 'image/png',
        status: FileStatus.READY,
      }),
    );

    const result = await service.createDownloadUrl(
      userId,
      roomId,
      new Types.ObjectId().toString(),
    );

    expect(roomAccess.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(storage.createDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: 'image/png', fileName: 'image.png' }),
    );
    expect(result).toEqual({
      url: 'https://storage.test/download',
      expiresInSeconds: 900,
    });
    expect(result).not.toHaveProperty('storageKey');
  });

  it('nút tải xuống (download = true) xin link attachment, xem trước thì không', async () => {
    const { service, fileModel, storage } = build();
    fileModel.findOne.mockReturnValue(
      query({
        _id: new Types.ObjectId(),
        storageKey: `chat/${roomId}/opaque-key`,
        originalName: 'image.png',
        mimeType: 'image/png',
        status: FileStatus.READY,
      }),
    );
    const fileId = new Types.ObjectId().toString();

    await service.createDownloadUrl(userId, roomId, fileId, true);
    expect(storage.createDownloadUrl).toHaveBeenLastCalledWith(
      expect.objectContaining({ download: true }),
    );

    await service.createDownloadUrl(userId, roomId, fileId);
    expect(storage.createDownloadUrl).toHaveBeenLastCalledWith(
      expect.objectContaining({ download: false }),
    );
  });
});

describe('sendMessage', () => {
  it('persists text messages and returns id instead of _id', async () => {
    const { service, messageModel } = build();
    messageModel.create.mockResolvedValue({
      _id: new Types.ObjectId(),
      roomId: new Types.ObjectId(roomId),
      meetingId: null,
      senderId: new Types.ObjectId(userId),
      senderName: 'Student',
      type: MessageType.TEXT,
      content: 'hello',
      fileId: null,
      createdAt: new Date(),
    });

    const result = await service.sendMessage(userId, 'Student', {
      roomId,
      clientMsgId: '4bf92f30-7f38-4d71-9e7c-8f3b18d4f1b3',
      content: ' hello ',
    });

    expect(result.created).toBe(true);
    expect(result.message).toHaveProperty('id');
    expect(result.message).not.toHaveProperty('_id');
    expect(messageModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'hello', type: MessageType.TEXT }),
    );
  });

  it('returns an existing message for a retry without creating a duplicate', async () => {
    const { service, messageModel } = build();
    const existing = {
      _id: new Types.ObjectId(),
      roomId: new Types.ObjectId(roomId),
      meetingId: null,
      senderId: new Types.ObjectId(userId),
      senderName: 'Student',
      type: MessageType.TEXT,
      content: 'hello',
      fileId: null,
      createdAt: new Date(),
    };
    messageModel.findOne.mockReturnValue(query(existing));

    const result = await service.sendMessage(userId, 'Student', {
      roomId,
      clientMsgId: '4bf92f30-7f38-4d71-9e7c-8f3b18d4f1b3',
      content: 'hello',
    });

    expect(result.created).toBe(false);
    expect(messageModel.create).not.toHaveBeenCalled();
  });

  it('checks meeting access before persisting a tagged message', async () => {
    const { service, roomAccess, messageModel } = build();
    roomAccess.assertMeetingTag.mockRejectedValue(new ForbiddenException());

    await expect(
      service.sendMessage(userId, 'Student', {
        roomId,
        clientMsgId: '4bf92f30-7f38-4d71-9e7c-8f3b18d4f1b3',
        content: 'hello',
        meetingId,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(messageModel.create).not.toHaveBeenCalled();
  });

  it('stores an attachment message only when its file is ready and owned in the same room', async () => {
    const { service, fileModel, messageModel } = build();
    const file = {
      _id: new Types.ObjectId(),
      roomId: new Types.ObjectId(roomId),
      uploaderId: new Types.ObjectId(userId),
      meetingId: null,
      originalName: 'image.png',
      mimeType: 'image/png',
      sizeBytes: 12,
      status: FileStatus.READY,
    };
    fileModel.findOne.mockReturnValue(query(file));
    messageModel.create.mockResolvedValue({
      _id: new Types.ObjectId(),
      roomId: new Types.ObjectId(roomId),
      meetingId: null,
      senderId: new Types.ObjectId(userId),
      senderName: 'Student',
      type: MessageType.FILE,
      content: '',
      fileId: file._id,
      createdAt: new Date(),
    });

    const result = await service.sendMessage(userId, 'Student', {
      roomId,
      clientMsgId: '4bf92f30-7f38-4d71-9e7c-8f3b18d4f1b3',
      fileId: String(file._id),
    });

    expect(messageModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: MessageType.FILE, fileId: file._id }),
    );
    expect(result.message.file).toEqual(
      expect.objectContaining({
        originalName: 'image.png',
        mimeType: 'image/png',
        sizeBytes: 12,
      }),
    );
  });
});

describe('searchMessages', () => {
  it('searches all room messages with an escaped, case-insensitive substring', async () => {
    const { service, messageModel, roomAccess } = build();
    const message = {
      _id: new Types.ObjectId(),
      senderName: 'Student',
      content: 'a+b is literal text',
      createdAt: new Date(),
    };
    messageModel.find.mockReturnValue(query([message]));

    const result = await service.searchMessages(userId, roomId, {
      q: 'a+b',
      limit: 20,
    });

    expect(roomAccess.assertRoomAccess).toHaveBeenCalledWith(userId, roomId);
    expect(messageModel.find).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: new Types.ObjectId(roomId),
        deletedAt: null,
        content: { $regex: 'a\\+b', $options: 'i' },
      }),
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        id: String(message._id),
        senderName: 'Student',
        content: 'a+b is literal text',
      }),
    ]);
  });

  it('limits meeting search results to messages tagged with a meeting', async () => {
    const { service, messageModel } = build();
    messageModel.find.mockReturnValue(query([]));

    await service.searchMessages(userId, roomId, {
      q: 'review',
      limit: 20,
      scope: 'meeting',
    });

    expect(messageModel.find).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: new Types.ObjectId(roomId),
        deletedAt: null,
        meetingId: { $ne: null },
      }),
    );
  });

  it('limits room chat search results to messages without a meeting tag', async () => {
    const { service, messageModel } = build();
    messageModel.find.mockReturnValue(query([]));

    await service.searchMessages(userId, roomId, {
      q: 'review',
      limit: 20,
      scope: 'room',
    });

    expect(messageModel.find).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: new Types.ObjectId(roomId),
        deletedAt: null,
        meetingId: null,
      }),
    );
  });
});

describe('setPinned', () => {
  const messageId = new Types.ObjectId().toString();
  const pinnedMessage = {
    _id: new Types.ObjectId(messageId),
    roomId: new Types.ObjectId(roomId),
    meetingId: null,
    senderId: new Types.ObjectId(userId),
    senderName: 'Student',
    type: MessageType.TEXT,
    content: 'pinned',
    fileId: null,
    createdAt: new Date(),
  };

  it('chỉ HOST được ghim: kiểm quyền PIN_MESSAGE trước khi đụng DB', async () => {
    const { service, roomAccess, messageModel } = build();
    roomAccess.assertRoomPermission.mockRejectedValue(new ForbiddenException());

    await expect(
      service.setPinned(userId, { roomId, messageId, pinned: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(roomAccess.assertRoomPermission).toHaveBeenCalledWith(
      userId,
      roomId,
      RoomAction.PIN_MESSAGE,
    );
    expect(messageModel.updateOne).not.toHaveBeenCalled();
  });

  it('từ chối tin không thuộc Room hoặc đã xoá', async () => {
    const { service, messageModel } = build();
    messageModel.findOne.mockReturnValue(query(null));

    await expect(
      service.setPinned(userId, { roomId, messageId, pinned: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(messageModel.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: messageId, roomId, deletedAt: null }),
    );
    expect(messageModel.updateOne).not.toHaveBeenCalled();
  });

  it('ghim tin và trả về danh sách ghim mới', async () => {
    const { service, messageModel } = build();
    messageModel.findOne.mockReturnValue(query({ _id: pinnedMessage._id, pinnedAt: null }));
    messageModel.find.mockReturnValue(query([pinnedMessage]));

    const items = await service.setPinned(userId, { roomId, messageId, pinned: true });

    expect(messageModel.updateOne).toHaveBeenCalledWith(
      { _id: pinnedMessage._id, pinnedAt: null },
      { $set: { pinnedAt: expect.any(Date), pinnedBy: new Types.ObjectId(userId) } },
    );
    expect(items).toEqual([expect.objectContaining({ id: messageId, content: 'pinned' })]);
  });

  it('từ chối tin thứ 4 khi Room đã có 3 tin ghim', async () => {
    const { service, messageModel } = build();
    messageModel.findOne.mockReturnValue(query({ _id: pinnedMessage._id, pinnedAt: null }));
    messageModel.countDocuments.mockReturnValue(query(3));

    await expect(
      service.setPinned(userId, { roomId, messageId, pinned: true }),
    ).rejects.toThrow('Tối đa 3 tin nhắn được ghim');
    expect(messageModel.updateOne).not.toHaveBeenCalled();
  });

  it('hai lệnh ghim cùng lúc vượt 3 thì gỡ lại tin vừa ghim', async () => {
    const { service, messageModel } = build();
    messageModel.findOne.mockReturnValue(query({ _id: pinnedMessage._id, pinnedAt: null }));
    // Lúc kiểm còn 2, ghim xong đếm lại thành 4 (tab khác vừa ghim)
    messageModel.countDocuments
      .mockReturnValueOnce(query(2))
      .mockReturnValueOnce(query(4));

    await expect(
      service.setPinned(userId, { roomId, messageId, pinned: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(messageModel.updateOne).toHaveBeenLastCalledWith(
      { _id: pinnedMessage._id },
      { $set: { pinnedAt: null, pinnedBy: null } },
    );
  });

  it('ghim lại tin đã ghim / bỏ ghim tin chưa ghim thì không đổi gì (null)', async () => {
    const { service, messageModel } = build();
    messageModel.findOne.mockReturnValue(query({ _id: pinnedMessage._id, pinnedAt: new Date() }));
    expect(await service.setPinned(userId, { roomId, messageId, pinned: true })).toBeNull();

    messageModel.findOne.mockReturnValue(query({ _id: pinnedMessage._id, pinnedAt: null }));
    expect(await service.setPinned(userId, { roomId, messageId, pinned: false })).toBeNull();

    expect(messageModel.updateOne).not.toHaveBeenCalled();
  });

  it('bỏ ghim tin đang ghim', async () => {
    const { service, messageModel } = build();
    messageModel.findOne.mockReturnValue(query({ _id: pinnedMessage._id, pinnedAt: new Date() }));
    messageModel.find.mockReturnValue(query([]));

    const items = await service.setPinned(userId, { roomId, messageId, pinned: false });

    expect(messageModel.updateOne).toHaveBeenCalledWith(
      { _id: pinnedMessage._id },
      { $set: { pinnedAt: null, pinnedBy: null } },
    );
    expect(items).toEqual([]);
  });
});

describe('listPinned', () => {
  it('đọc tin ghim qua partial index, mới ghim trước, tối đa 3', async () => {
    const { service, messageModel } = build();
    const chain = query([]);
    messageModel.find.mockReturnValue(chain);

    await service.listPinned(roomId);

    expect(messageModel.find).toHaveBeenCalledWith({
      roomId: new Types.ObjectId(roomId),
      pinnedAt: { $type: 'date' },
      deletedAt: null,
    });
    expect(chain.sort).toHaveBeenCalledWith({ pinnedAt: -1 });
    expect(chain.limit).toHaveBeenCalledWith(3);
  });
});

describe('listMessages around a match', () => {
  it('returns a chronological window centered on the selected message', async () => {
    const { service, messageModel } = build();
    const makeMessage = (minute: number) => ({
      _id: new Types.ObjectId(),
      roomId: new Types.ObjectId(roomId),
      meetingId: null,
      senderId: new Types.ObjectId(userId),
      senderName: 'Student',
      type: MessageType.TEXT,
      content: `message ${minute}`,
      fileId: null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
    });
    const older = [makeMessage(2), makeMessage(1)];
    const target = makeMessage(3);
    const newer = [makeMessage(4), makeMessage(5)];
    messageModel.findOne.mockReturnValue(query(target));
    messageModel.find
      .mockReturnValueOnce(query(older))
      .mockReturnValueOnce(query(newer));

    const result = await service.listMessages(userId, roomId, {
      around: String(target._id),
      limit: 5,
    });

    expect(result.items.map((message) => message.id)).toEqual([
      String(newer[1]._id),
      String(newer[0]._id),
      String(target._id),
      String(older[0]._id),
      String(older[1]._id),
    ]);
  });
});

// Tab Tài liệu [phát triển thêm]: lọc tin theo kind (ảnh / file / link) + tìm theo tên file
describe('listMessages theo kind (tab Tài liệu)', () => {
  it('kind=link → chỉ lấy tin có http(s):// trong nội dung', async () => {
    const { service, messageModel } = build();

    await service.listMessages(userId, roomId, { limit: 30, kind: 'link' });

    expect(messageModel.find.mock.calls[0][0].content).toEqual({ $regex: 'https?://', $options: 'i' });
  });

  it('kind=image → lọc file ảnh của phòng (đã upload xong), lấy tin có fileId thuộc danh sách', async () => {
    const { service, messageModel, fileModel } = build();
    const imageId = new Types.ObjectId();
    (fileModel as any).find = vi.fn(() => query([{ _id: imageId }]));

    await service.listMessages(userId, roomId, { limit: 30, kind: 'image' });

    const fileFilter = (fileModel as any).find.mock.calls[0][0];
    expect(String(fileFilter.roomId)).toBe(roomId);
    expect(fileFilter.status).toBe(FileStatus.READY);
    expect(fileFilter.mimeType).toEqual({ $regex: '^image/' });
    expect(messageModel.find.mock.calls[0][0].fileId).toEqual({ $in: [imageId] });
  });

  it('kind=file + q → file không phải ảnh, tên chứa q (không phân biệt hoa thường, escape ký tự regex)', async () => {
    const { service, fileModel } = build();
    (fileModel as any).find = vi.fn(() => query([]));

    await service.listMessages(userId, roomId, { limit: 30, kind: 'file', q: 'báo cáo (v2)' });

    const fileFilter = (fileModel as any).find.mock.calls[0][0];
    expect(fileFilter.mimeType).toEqual({ $not: /^image\// });
    expect(fileFilter.originalName).toEqual({ $regex: 'báo cáo \\(v2\\)', $options: 'i' });
  });

  it('q không đi kèm kind=image|file → 400', async () => {
    const { service } = build();

    await expect(
      service.listMessages(userId, roomId, { limit: 30, kind: 'link', q: 'abc' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.listMessages(userId, roomId, { limit: 30, q: 'abc' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

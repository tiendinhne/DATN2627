import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RoomsService } from './rooms.service.js';
import { MembershipRequestsService } from './membership-requests.service.js';
import { CreateRoomDto } from './dto/create-room.dto.js';
import { JoinRoomDto } from './dto/join-room.dto.js';
import { ListRoomsQueryDto } from './dto/list-rooms-query.dto.js';
import { UpdateRoomDto } from './dto/update-room.dto.js';
import { AddMemberDto } from './dto/add-member.dto.js';
import { SearchRoomUsersQueryDto } from './dto/search-room-users-query.dto.js';
import { SearchMyRoomsQueryDto } from './dto/search-my-rooms-query.dto.js';

// Mọi route room đều cần đăng nhập (ADR-008).
// req.user là user đã xác thực (JwtStrategy.validate trả về document User → dùng req.user.id).
@UseGuards(JwtAuthGuard)
@Controller('rooms')
export class RoomsController {
  constructor(
    private roomsService: RoomsService,
    // Yêu cầu vào phòng + lời mời (spec membership §5.1)
    private requests: MembershipRequestsService,
  ) {}

  // POST /rooms  { name, description? }
  @Post()
  create(@Req() req: any, @Body() dto: CreateRoomDto) {
    return this.roomsService.createRoom(req.user.id, dto);
  }

  // POST /rooms/join  { code } — link /join/:code ở frontend gọi cùng API này
  @Post('join')
  @HttpCode(200)
  join(@Req() req: any, @Body() dto: JoinRoomDto) {
    return this.roomsService.joinRoom(req.user.id, dto.code);
  }

  // GET /rooms?page=1&limit=20 — phòng của tôi
  @Get()
  list(@Req() req: any, @Query() query: ListRoomsQueryDto) {
    return this.roomsService.listMyRooms(req.user.id, query.page, query.limit);
  }

  // GET /rooms/search?q=... — tìm trong các phòng user tham gia
  @Get('search')
  searchMyRooms(@Req() req: any, @Query() query: SearchMyRoomsQueryDto) {
    return this.roomsService.searchMyRooms(req.user.id, query.q);
  }

  // GET /rooms/invitations — lời mời vào phòng của tôi. Phải khai báo trước ':roomId'
  @Get('invitations')
  myInvitations(@Req() req: any) {
    return this.requests.listMyInvitations(req.user.id);
  }

  // GET /rooms/:roomId
  @Get(':roomId')
  get(@Req() req: any, @Param('roomId') roomId: string) {
    return this.roomsService.getRoom(req.user.id, roomId);
  }

  // PATCH /rooms/:roomId  { name?, description? } — chỉ HOST
  @Patch(':roomId')
  update(@Req() req: any, @Param('roomId') roomId: string, @Body() dto: UpdateRoomDto) {
    return this.roomsService.updateRoom(req.user.id, roomId, dto);
  }

  // GET /rooms/:roomId/members
  @Get(':roomId/members')
  members(@Req() req: any, @Param('roomId') roomId: string) {
    return this.roomsService.listMembers(req.user.id, roomId);
  }

  // GET /rooms/:roomId/members/search?q=...
  @Get(':roomId/members/search')
  searchMembers(
    @Req() req: any,
    @Param('roomId') roomId: string,
    @Query() query: SearchRoomUsersQueryDto,
  ) {
    return this.roomsService.searchUsers(req.user.id, roomId, query.q);
  }

  // GET /rooms/:roomId/requests — HOST xem yêu cầu vào phòng + lời mời đang chờ
  @Get(':roomId/requests')
  listRequests(@Req() req: any, @Param('roomId') roomId: string) {
    return this.requests.listRoomRequests(req.user.id, roomId);
  }

  // POST /rooms/:roomId/requests/:userId/approve — HOST duyệt
  @Post(':roomId/requests/:userId/approve')
  @HttpCode(204)
  approve(@Req() req: any, @Param('roomId') roomId: string, @Param('userId') userId: string) {
    return this.requests.approveRequest(req.user.id, roomId, userId);
  }

  // DELETE /rooms/:roomId/requests/:userId — HOST từ chối yêu cầu hoặc hủy lời mời
  @Delete(':roomId/requests/:userId')
  @HttpCode(204)
  removeRequest(@Req() req: any, @Param('roomId') roomId: string, @Param('userId') userId: string) {
    return this.requests.removeRequest(req.user.id, roomId, userId);
  }

  // POST /rooms/:roomId/invitations  { email } — HOST mời người đã có tài khoản (thay cho thêm trực tiếp)
  @Post(':roomId/invitations')
  invite(@Req() req: any, @Param('roomId') roomId: string, @Body() dto: AddMemberDto) {
    return this.requests.invite(req.user.id, roomId, dto.email);
  }

  // POST /rooms/:roomId/invitations/accept — người được mời chấp nhận → trả phòng (đã là thành viên)
  @Post(':roomId/invitations/accept')
  @HttpCode(200)
  async acceptInvitation(@Req() req: any, @Param('roomId') roomId: string) {
    await this.requests.acceptInvitation(req.user.id, roomId);
    return { room: await this.roomsService.getRoom(req.user.id, roomId) };
  }

  // DELETE /rooms/:roomId/invitations/me — người được mời từ chối
  @Delete(':roomId/invitations/me')
  @HttpCode(204)
  declineInvitation(@Req() req: any, @Param('roomId') roomId: string) {
    return this.requests.declineInvitation(req.user.id, roomId);
  }

  // DELETE /rooms/:roomId/members/me — tự rời phòng. Phải khai báo trước members/:userId
  @Delete(':roomId/members/me')
  @HttpCode(204)
  leave(@Req() req: any, @Param('roomId') roomId: string) {
    return this.roomsService.leaveRoom(req.user.id, roomId);
  }

  // DELETE /rooms/:roomId/members/:userId — HOST kick thành viên
  @Delete(':roomId/members/:userId')
  @HttpCode(204)
  kick(@Req() req: any, @Param('roomId') roomId: string, @Param('userId') userId: string) {
    return this.roomsService.kickMember(req.user.id, roomId, userId);
  }

  // POST /rooms/:roomId/dissolve — HOST giải tán phòng
  @Post(':roomId/dissolve')
  @HttpCode(204)
  dissolve(@Req() req: any, @Param('roomId') roomId: string) {
    return this.roomsService.dissolveRoom(req.user.id, roomId);
  }
}

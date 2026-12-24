import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MeetingSchedulesService } from './meeting-schedules.service.js';
import { CreateScheduleDto } from './dto/create-schedule.dto.js';

// Lịch hẹn họp [phát triển thêm]. Mọi route cần đăng nhập (ADR-008)
@UseGuards(JwtAuthGuard)
@Controller()
export class MeetingSchedulesController {
  constructor(private schedules: MeetingSchedulesService) {}

  // POST /rooms/:roomId/schedules  { title, scheduledAt, durationMinutes } — HOST hẹn lịch
  @Post('rooms/:roomId/schedules')
  create(@Req() req: any, @Param('roomId') roomId: string, @Body() dto: CreateScheduleDto) {
    return this.schedules.create(req.user.id, roomId, dto);
  }

  // GET /rooms/:roomId/schedules — lịch chưa kết thúc của phòng
  @Get('rooms/:roomId/schedules')
  listByRoom(@Req() req: any, @Param('roomId') roomId: string) {
    return this.schedules.listByRoom(req.user.id, roomId);
  }

  // GET /schedules/upcoming — lịch sắp tới cho dashboard
  @Get('schedules/upcoming')
  listUpcoming(@Req() req: any) {
    return this.schedules.listUpcoming(req.user.id);
  }

  // DELETE /schedules/:scheduleId — HOST huỷ lịch
  @Delete('schedules/:scheduleId')
  @HttpCode(204)
  remove(@Req() req: any, @Param('scheduleId') scheduleId: string) {
    return this.schedules.remove(req.user.id, scheduleId);
  }
}

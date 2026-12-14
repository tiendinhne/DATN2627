import type { Metadata } from "next";
import { MeetingWorkspace } from "@/features/meeting";

export const metadata: Metadata = {
  title: "Cuộc họp trực tuyến — RusSra",
  description: "Không gian họp trực tuyến WebRTC tích hợp bảng vẽ cộng tác và AI.",
};

interface MeetingPageProps {
  params: Promise<{
    meetingId: string;
  }>;
  searchParams: Promise<{
    roomId?: string;
    // Host vừa xem trước ở hộp thoại "Bắt đầu cuộc họp" → vào thẳng, không hiện PreJoin lần 2
    mic?: string;
    cam?: string;
    micId?: string;
    camId?: string;
  }>;
}

export default async function MeetingPage({ params, searchParams }: MeetingPageProps) {
  const [{ meetingId }, { roomId, mic, cam, micId, camId }] = await Promise.all([params, searchParams]);
  // Chỉ nhận đúng "0" / "1"; sai dạng → coi như không có, người dùng thấy PreJoin như bình thường
  const isFlag = (v?: string) => v === "0" || v === "1";
  const startChoices =
    isFlag(mic) && isFlag(cam)
      ? {
          audioEnabled: mic === "1",
          videoEnabled: cam === "1",
          audioDeviceId: (micId ?? "default").slice(0, 200),
          videoDeviceId: (camId ?? "default").slice(0, 200),
        }
      : undefined;
  return <MeetingWorkspace meetingId={meetingId} initialRoomId={roomId} startChoices={startChoices} />;
}

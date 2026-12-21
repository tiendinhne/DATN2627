import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ChevronDown, PenTool, Plus, Users, Video } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "Trợ giúp — RusSra",
  description: "Hướng dẫn sử dụng và giải đáp các vấn đề thường gặp trên RusSra.",
};

// Nội dung tĩnh: các bước bắt đầu nhanh
const guides = [
  {
    icon: Plus,
    title: "Tạo phòng học",
    text: "Ở trang Tổng quan, bấm “Tạo phòng mới”, nhập tên và mô tả. Người tạo phòng là chủ phòng.",
  },
  {
    icon: Users,
    title: "Tham gia phòng",
    text: "Bấm “Tham gia phòng” và nhập mã phòng 8 ký tự do chủ phòng chia sẻ.",
  },
  {
    icon: Video,
    title: "Họp video",
    text: "Chủ phòng bấm “Bắt đầu cuộc họp”, thành viên bấm “Tham gia cuộc họp” khi buổi học đang diễn ra.",
  },
  {
    icon: PenTool,
    title: "Bảng vẽ & AI",
    text: "Mỗi cuộc họp có bảng vẽ chung cập nhật realtime. Mở “AI hỗ trợ” để tạo sơ đồ từ mô tả.",
  },
];

// Nội dung tĩnh: câu hỏi thường gặp
const faqs = [
  {
    q: "Không bật được micro hoặc camera?",
    a: "Kiểm tra trình duyệt đã được cấp quyền micro/camera (biểu tượng ổ khóa cạnh thanh địa chỉ) và thiết bị không bị ứng dụng khác chiếm. Có thể đặt bật/tắt micro, camera mặc định khi tham gia trong Cài đặt → Thiết bị cuộc họp.",
  },
  {
    q: "Nhập mã phòng nhưng không vào được?",
    a: "Mã phòng gồm 8 ký tự, hãy kiểm tra lại với chủ phòng. Nếu vẫn lỗi, nhờ chủ phòng kiểm tra mã và trạng thái phòng.",
  },
  {
    q: "Vì sao tôi không thấy nút “Bắt đầu cuộc họp”?",
    a: "Chỉ chủ phòng mới bắt đầu được cuộc họp. Khi đang có buổi học, mọi thành viên sẽ thấy nút “Tham gia cuộc họp”.",
  },
  {
    q: "Mất kết nối giữa buổi họp thì sao?",
    a: "Hệ thống tự kết nối lại khi mạng ổn định. Nếu không tự vào lại, hãy tải lại trang — nội dung bảng vẽ đã được lưu nên không bị mất.",
  },
  {
    q: "Hình vẽ của người khác không hiện trên bảng?",
    a: "Kiểm tra kết nối mạng rồi tải lại trang để đồng bộ lại toàn bộ bảng vẽ mới nhất.",
  },
  {
    q: "Tôi quên mật khẩu?",
    a: "Ở trang Đăng nhập, chọn “Quên mật khẩu?” và làm theo hướng dẫn gửi về email để đặt lại mật khẩu.",
  },
  {
    q: "Làm sao chuyển giao diện sáng/tối?",
    a: "Bấm biểu tượng mặt trăng/mặt trời trên thanh trên cùng, hoặc vào Cài đặt → Giao diện.",
  },
];

export default function SupportPage() {
  return (
    // activePage="support" để không mục nào trong sidebar bị tô đậm
    <AppShell activePage="support">
      <div className="content-wrap">
        {/* Liên kết duy nhất: quay lại Tổng quan */}
        <Link href="/dashboard" className="back-link">
          <ArrowLeft size={16} /> Quay lại Tổng quan
        </Link>

        <section className="welcome-row">
          <div>
            <p className="eyebrow">TRỢ GIÚP</p>
            <h1>Chúng tôi có thể giúp gì cho bạn?</h1>
            <p>Hướng dẫn nhanh và giải đáp các vấn đề thường gặp khi học nhóm trên RusSra.</p>
          </div>
        </section>

        <section className="section-block">
          <div className="section-heading">
            <div>
              <h2>Bắt đầu nhanh</h2>
              <p>Bốn bước cơ bản để bắt đầu một buổi học nhóm</p>
            </div>
          </div>
          {/* 1 cột trên mobile, 2 cột tablet, 4 cột desktop */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {guides.map((guide, index) => (
              <article key={guide.title} className="panel-card mt-0!">
                <span className="help-icon">
                  <guide.icon size={19} aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-slate-800">
                  {index + 1}. {guide.title}
                </h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {guide.text}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section className="section-block">
          <div className="section-heading">
            <div>
              <h2>Câu hỏi thường gặp</h2>
              <p>Bấm vào câu hỏi để xem câu trả lời</p>
            </div>
          </div>
          {/* <details> có sẵn của HTML: mở/đóng không cần JS, dùng được bằng bàn phím */}
          <div className="panel-card mt-0! py-1">
            {faqs.map((faq) => (
              <details
                key={faq.q}
                className="group border-b border-slate-100 last:border-b-0 dark:border-slate-700/60"
              >
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-md py-3 text-sm font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-slate-100 [&::-webkit-details-marker]:hidden">
                  {faq.q}
                  <ChevronDown
                    size={18}
                    aria-hidden="true"
                    className="shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <p className="pb-4 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {faq.a}
                </p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

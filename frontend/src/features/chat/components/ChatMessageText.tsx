import type { ReactNode } from "react";

// Link http(s) trong nội dung tin nhắn. Dùng chung cho bong bóng chat và tab Tài liệu
const LINK_PATTERN = /https?:\/\/[^\s<>"']+/g;
// Dấu câu dính cuối link không thuộc link: "xem https://a.com." → "https://a.com"
const TRAILING_PUNCTUATION = /[.,;:!?)]+$/;

export function extractLinks(text: string): string[] {
  return (text.match(LINK_PATTERN) ?? []).map((url) => url.replace(TRAILING_PUNCTUATION, ""));
}

// Nội dung tin: link thành thẻ <a> (mở tab mới), phần còn lại giữ nguyên chữ.
// React tự escape chữ → nội dung tin không chèn được HTML
export function ChatMessageText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, "");
    const start = match.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      // noopener noreferrer: trang mới không truy cập ngược được trang của app.
      // target _blank → không rời trang hiện tại (không làm rớt kết nối cuộc họp)
      <a key={start} className="chat-message-link" href={url} target="_blank" rel="noopener noreferrer">
        {url}
      </a>,
    );
    last = start + url.length;
  }
  parts.push(text.slice(last));
  return <span className="chat-message-text">{parts}</span>;
}

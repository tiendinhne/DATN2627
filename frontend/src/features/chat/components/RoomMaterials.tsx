"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, FileText, FolderOpen, Image as ImageIcon, LayoutGrid, Link2, Search } from "lucide-react";
import { chatService } from "../services/chat.service";
import type { ChatMessage } from "../types";
import { ChatFileAttachment } from "./ChatFileAttachment";
import { extractLinks } from "./ChatMessageText";

// Tab "Tài liệu" của phòng [phát triển thêm] — ảnh, tệp, liên kết đã gửi trong chat.
// Dữ liệu lấy từ GET /rooms/:roomId/messages?kind=..., quyền xem như chat (thành viên phòng)

type Kind = "image" | "file" | "link";
type Tab = "all" | Kind;

const TABS: { value: Tab; label: string; icon: typeof LayoutGrid }[] = [
  { value: "all", label: "Tất cả", icon: LayoutGrid },
  { value: "image", label: "Ảnh", icon: ImageIcon },
  { value: "file", label: "Tệp", icon: FileText },
  { value: "link", label: "Liên kết", icon: Link2 },
];

const KIND_LABEL: Record<Kind, string> = { image: "Ảnh", file: "Tệp", link: "Liên kết" };

const EMPTY_TEXT: Record<Tab, string> = {
  all: "Chưa có tài liệu nào được gửi",
  image: "Chưa có ảnh nào được gửi",
  file: "Chưa có tệp nào được gửi",
  link: "Chưa có liên kết nào được gửi",
};

// Tab "Tất cả": mỗi nhóm chỉ lấy vài mục mới nhất, còn nữa thì "Xem tất cả" sang tab riêng.
// Ảnh lấy 24 (đủ 2 hàng × 12 cột, màn ~1920px), rồi chỉ hiện đúng 2 hàng theo số cột thực tế
const OVERVIEW_LIMIT: Record<Kind, number> = { image: 24, file: 4, link: 4 };
const OVERVIEW_IMAGE_ROWS = 2;

type Overview = Record<Kind, { items: ChatMessage[]; hasMore: boolean }>;

function formatDate(createdAt: string) {
  return new Date(createdAt).toLocaleDateString("vi-VN");
}

// Tiêu đề nhóm ảnh theo ngày, vd "Thứ Năm, 24/12/2026"
function formatDayHeading(createdAt: string) {
  return new Date(createdAt).toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

// Gom ảnh liền nhau cùng ngày thành 1 nhóm (danh sách đã sắp mới nhất trước)
function groupByDay(list: ChatMessage[]) {
  const groups: { day: string; list: ChatMessage[] }[] = [];
  for (const message of list) {
    const day = formatDate(message.createdAt);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.list.push(message);
    else groups.push({ day, list: [message] });
  }
  return groups;
}

// "https://react.dev/learn" → "react.dev"
function hostnameOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

interface RoomMaterialsProps {
  token: string;
  roomId: string;
  currentUserId?: string;
}

export function RoomMaterials({ token, roomId, currentUserId }: RoomMaterialsProps) {
  const [tab, setTab] = useState<Tab>("all");
  // searchInput: đang gõ; search: đã gửi đi (chờ 300 ms sau lần gõ cuối)
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // Tab Ảnh / Tệp / Liên kết: danh sách có phân trang
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // Tab Tất cả: vài mục mới nhất của từng nhóm
  const [overview, setOverview] = useState<Overview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  // Số cột thật của lưới ảnh ở tab Tất cả (đổi theo bề rộng màn hình) → hiện đúng 2 hàng
  const [imageColumns, setImageColumns] = useState(2);

  // Đo số cột của lưới (đếm cột trong grid-template-columns đã tính), đo lại khi đổi kích thước
  const measureImageGrid = useCallback((grid: HTMLDivElement | null) => {
    if (!grid) return;
    const update = () => setImageColumns(getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Đổi tab / buổi họp / từ khoá → tải lại từ đầu
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError("");

    const load =
      tab === "all"
        ? // 3 nhóm gọi song song
          Promise.all(
            (["image", "file", "link"] as Kind[]).map((kind) =>
              chatService.getRoomMaterials(token, roomId, currentUserId ?? "", {
                kind,
                limit: OVERVIEW_LIMIT[kind],
              }),
            ),
          ).then(([image, file, link]) => {
            if (cancelled) return;
            setOverview({
              image: { items: image.items, hasMore: Boolean(image.nextCursor) },
              file: { items: file.items, hasMore: Boolean(file.nextCursor) },
              link: { items: link.items, hasMore: Boolean(link.nextCursor) },
            });
          })
        : chatService
            .getRoomMaterials(token, roomId, currentUserId ?? "", {
              kind: tab,
              // Tìm theo tên tệp chỉ có ở tab Tệp
              q: tab === "file" && search ? search : undefined,
            })
            .then((page) => {
              if (cancelled) return;
              setItems(page.items);
              setNextCursor(page.nextCursor);
            });

    load
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Không tải được tài liệu");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, roomId, currentUserId, tab, search]);

  const loadMore = () => {
    if (!nextCursor || tab === "all") return;
    setIsLoading(true);
    chatService
      .getRoomMaterials(token, roomId, currentUserId ?? "", {
        kind: tab,
        q: tab === "file" && search ? search : undefined,
        before: nextCursor,
      })
      .then((page) => {
        setItems((current) => [...current, ...page.items]);
        setNextCursor(page.nextCursor);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Không tải được tài liệu"))
      .finally(() => setIsLoading(false));
  };

  // Lưới ảnh ô vuông. Bấm 1 ảnh xem được cả bộ ảnh trong galleryFrom (trình xem ảnh của chat)
  const renderImages = (
    list: ChatMessage[],
    galleryFrom: ChatMessage[] = list,
    gridRef?: (grid: HTMLDivElement | null) => void,
  ) => {
    const gallery = galleryFrom.flatMap((message) => (message.file ? [message.file] : []));
    return (
      <div className="materials-image-grid" ref={gridRef}>
        {list.map((message) =>
          message.file ? (
            <ChatFileAttachment
              key={message.id}
              token={token}
              roomId={roomId}
              file={message.file}
              galleryImages={gallery}
            />
          ) : null,
        )}
      </div>
    );
  };

  // Tệp: thẻ tệp của chat (tên, dung lượng, nút tải) + người gửi / ngày, 2 cột
  const renderFiles = (list: ChatMessage[]) => (
    <div className="materials-file-list grid gap-3 sm:grid-cols-2">
      {list.map((message) =>
        message.file ? (
          <div key={message.id} className="min-w-0">
            <ChatFileAttachment token={token} roomId={roomId} file={message.file} galleryImages={[]} />
            <small className="mt-1 block text-xs text-slate-400">
              {message.name} · {formatDate(message.createdAt)}
            </small>
          </div>
        ) : null,
      )}
    </div>
  );

  // Liên kết: tách link khỏi nội dung tin, mỗi link 1 thẻ (cả thẻ bấm được), 2 cột
  const renderLinks = (list: ChatMessage[], max?: number) => {
    const links = list.flatMap((message) =>
      extractLinks(message.text).map((url, index) => ({ key: `${message.id}-${index}`, url, message })),
    );
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {links.slice(0, max).map(({ key, url, message }) => (
          // rel noopener noreferrer: tab mới không truy cập ngược được trang của app
          <a
            key={key}
            className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-3 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={url}
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-500 dark:bg-indigo-950 dark:text-indigo-300">
              <Link2 size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-sm text-slate-700 dark:text-slate-100">{hostnameOf(url)}</strong>
              <small className="block truncate text-xs text-slate-400">
                {message.name} · {formatDate(message.createdAt)}
              </small>
            </span>
            <ArrowUpRight size={16} className="shrink-0 text-slate-400" />
          </a>
        ))}
      </div>
    );
  };

  // Tab Ảnh: chia nhóm theo ngày gửi, mỗi ngày 1 tiêu đề + 1 lưới (xem ảnh lướt được qua mọi ngày)
  const renderImagesByDay = (list: ChatMessage[]) => (
    <div className="flex flex-col gap-5">
      {groupByDay(list).map((group) => (
        <div key={group.day}>
          <h3 className="mb-2 text-sm font-semibold text-slate-700 first-letter:uppercase dark:text-slate-100">
            {formatDayHeading(group.list[0].createdAt)}
          </h3>
          {renderImages(group.list, list)}
        </div>
      ))}
    </div>
  );

  const renderKind = (kind: Kind, list: ChatMessage[], max?: number) =>
    kind === "image" ? renderImagesByDay(list) : kind === "file" ? renderFiles(list) : renderLinks(list, max);

  // Tab Tất cả: ảnh chỉ hiện đủ 2 hàng; còn ảnh bị ẩn hoặc còn trang sau thì có "Xem tất cả"
  const overviewImageCount = imageColumns * OVERVIEW_IMAGE_ROWS;
  const overviewHasMore = (kind: Kind) =>
    Boolean(overview?.[kind].hasMore) ||
    (kind === "image" && (overview?.image.items.length ?? 0) > overviewImageCount);

  const isEmpty =
    tab === "all"
      ? !overview || (["image", "file", "link"] as Kind[]).every((kind) => overview[kind].items.length === 0)
      : items.length === 0;

  return (
    <section className="panel-card materials-card">
      <div className="section-heading">
        <div>
          <h2>Tài liệu</h2>
          <p>Ảnh, tệp và liên kết đã gửi trong phòng</p>
        </div>
      </div>

      {/* Thanh tab: nút không viền, tab đang chọn nền tím nhạt (CSS .materials-tabs) */}
      <div className="materials-tabs">
        {TABS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            className={`materials-tab${tab === value ? " active" : ""}`}
            onClick={() => setTab(value)}
            type="button"
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === "file" && (
        <label className="mb-4 flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-slate-400 dark:border-slate-700">
          <Search size={15} />
          <input
            className="w-full bg-transparent text-xs text-slate-700 outline-none dark:text-slate-200"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên tệp"
            maxLength={100}
          />
        </label>
      )}

      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

      {isEmpty ? (
        isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>
        ) : (
          // Cùng kiểu với "Chưa có cuộc họp nào" ở MeetingsTab
          <div className="flex flex-col items-center justify-center gap-2 pt-10 pb-12 text-center">
            <FolderOpen size={28} className="mb-1 text-slate-300 dark:text-slate-600" />
            <h3 className="text-base font-semibold text-slate-700 dark:text-slate-100">
              {tab === "file" && search ? "Không tìm thấy tệp phù hợp" : EMPTY_TEXT[tab]}
            </h3>
          </div>
        )
      ) : tab === "all" && overview ? (
        // Tất cả: từng nhóm có tiêu đề nhỏ, nhóm rỗng thì ẩn
        <div className="flex flex-col gap-5">
          {(["image", "file", "link"] as Kind[]).map((kind) =>
            overview[kind].items.length > 0 ? (
              <div key={kind}>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-100">{KIND_LABEL[kind]}</h3>
                  {overviewHasMore(kind) && (
                    <button
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                      onClick={() => setTab(kind)}
                      type="button"
                    >
                      Xem tất cả
                    </button>
                  )}
                </div>
                {kind === "image"
                  ? renderImages(
                      overview.image.items.slice(0, overviewImageCount),
                      overview.image.items.slice(0, overviewImageCount),
                      measureImageGrid,
                    )
                  : renderKind(kind, overview[kind].items, OVERVIEW_LIMIT[kind])}
              </div>
            ) : null,
          )}
        </div>
      ) : (
        tab !== "all" && renderKind(tab, items)
      )}

      {tab !== "all" && nextCursor && (
        <div className="mt-4 flex justify-center">
          <button className="button small secondary" onClick={loadMore} disabled={isLoading} type="button">
            {isLoading ? "Đang tải..." : "Xem thêm"}
          </button>
        </div>
      )}
    </section>
  );
}

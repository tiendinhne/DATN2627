"use client";

import { useEffect, useState } from "react";
import {
  Download,
  FileText,
  Image as ImageIcon,
} from "lucide-react";
import Image from "next/image";
import { chatService } from "../services/chat.service";
import type { ChatFileMetadata } from "../types";
import { ChatImageViewer } from "./ChatImageViewer";

export function ChatFileAttachment({
  token,
  roomId,
  file,
  galleryImages,
}: {
  token: string | null;
  roomId: string;
  file: ChatFileMetadata;
  galleryImages: ChatFileMetadata[];
}) {
  const isImage = file.mimeType.startsWith("image/");
  const displayName =
    file.originalName.length > 32
      ? `${file.originalName.slice(0, 17)}…${file.originalName.slice(-12)}`
      : file.originalName;
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [previewFile, setPreviewFile] = useState<ChatFileMetadata | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewError, setPreviewError] = useState("");
  const previewIndex = previewFile
    ? galleryImages.findIndex((image) => image.id === previewFile.id)
    : -1;

  useEffect(() => {
    if (!isImage) return;
    if (!token) {
      setError("Phiên đăng nhập không hợp lệ.");
      return;
    }

    let cancelled = false;
    setError("");
    chatService
      .getDownloadUrl(token, roomId, file.id)
      .then((downloadUrl) => {
        if (!cancelled) setUrl(downloadUrl);
      })
      .catch((downloadError: unknown) => {
        if (!cancelled) {
          setError(
            downloadError instanceof Error
              ? downloadError.message
              : "Không thể tải ảnh."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, roomId, file.id, isImage]);

  useEffect(() => {
    if (!previewFile) return;

    let cancelled = false;
    setPreviewUrl("");
    setPreviewError("");

    if (!token) {
      setPreviewError("Phiên đăng nhập không hợp lệ.");
      return;
    }

    chatService
      .getDownloadUrl(token, roomId, previewFile.id)
      .then((downloadUrl) => {
        if (!cancelled) setPreviewUrl(downloadUrl);
      })
      .catch((downloadError: unknown) => {
        if (!cancelled) {
          setPreviewError(
            downloadError instanceof Error
              ? downloadError.message
              : "Không thể tải ảnh.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [previewFile, roomId, token]);

  const downloadFile = async () => {
    if (!token) {
      setError("Phiên đăng nhập không hợp lệ.");
      return;
    }

    try {
      // download = true → link attachment, trình duyệt tải luôn thay vì mở ảnh
      const downloadUrl = await chatService.getDownloadUrl(
        token,
        roomId,
        file.id,
        true
      );
      // Tải qua iframe ẩn, KHÔNG điều hướng tab. <a download> tới URL S3 (khác origin) vẫn là điều hướng:
      // Chrome bắn beforeunload → LiveKit tự ngắt (disconnectOnPageLeave) → văng khỏi cuộc họp (đo 2026-12-23).
      // URL ký "attachment" nên iframe chỉ tải file về; gỡ iframe sau 1 phút
      const frame = document.createElement("iframe");
      frame.hidden = true;
      frame.src = downloadUrl;
      document.body.appendChild(frame);
      window.setTimeout(() => frame.remove(), 60_000);
      setError("");
    } catch (downloadError: unknown) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Không thể tải file."
      );
    }
  };

  const navigatePreview = (direction: -1 | 1) => {
    const nextImage = galleryImages[previewIndex + direction];
    if (nextImage) setPreviewFile(nextImage);
  };

  const navigation =
    previewIndex >= 0
      ? {
          current: previewIndex + 1,
          total: galleryImages.length,
          canPrevious: previewIndex > 0,
          canNext: previewIndex < galleryImages.length - 1,
          onPrevious: () => navigatePreview(-1),
          onNext: () => navigatePreview(1),
        }
      : undefined;

  return (
    <section className="chat-file-attachment">
      {isImage ? (
        <div className="chat-image-file">
          <button
            className="chat-image-preview"
            type="button"
            onClick={() => setPreviewFile(file)}
            aria-label={`Xem ảnh ${file.originalName}`}
          >
            {url ? (
              <Image
                src={url}
                alt={file.originalName}
                width={320}
                height={220}
                unoptimized
                onError={() => {
                  setUrl("");
                  setError("Không tải được ảnh xem trước. Bấm để mở lại.");
                }}
              />
            ) : (
              <span role={error ? "alert" : "status"}>
                <ImageIcon size={20} />
                {error || "Đang tải ảnh xem trước..."}
              </span>
            )}
          </button>
          <div className="chat-image-file-info">
            <div>
              <strong title={file.originalName}>{displayName}</strong>
              <span>{(file.sizeBytes / 1024 / 1024).toFixed(2)} MB</span>
            </div>
            <button
              type="button"
              onClick={downloadFile}
              aria-label={`Tải xuống ${file.originalName}`}
              title="Tải xuống"
            >
              <Download size={17} />
            </button>
          </div>
          <ChatImageViewer
            src={previewUrl}
            alt={previewFile?.originalName ?? file.originalName}
            open={previewFile !== null}
            onClose={() => setPreviewFile(null)}
            navigation={navigation}
            error={previewError}
            onImageError={() => {
              setPreviewUrl("");
              setPreviewError("Không tải được ảnh.");
            }}
          />
        </div>
      ) : (
        <div className="chat-file-card">
          <div className="chat-file-card-icon">
            <FileText size={22} />
          </div>
          <div className="chat-file-card-info">
            <strong title={file.originalName}>{displayName}</strong>
            <span>
              {(file.sizeBytes / 1024 / 1024).toFixed(2)} MB
            </span>
          </div>
          <div className="chat-file-card-actions">
            <button
              type="button"
              onClick={downloadFile}
              aria-label={`Tải xuống ${file.originalName}`}
              title="Tải xuống"
            >
              <Download size={17} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

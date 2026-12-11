"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export function ChatImageViewer({
  src,
  alt,
  open,
  onClose,
  navigation,
  error,
  onImageError,
}: {
  src: string;
  alt: string;
  open: boolean;
  onClose: () => void;
  navigation?: {
    current: number;
    total: number;
    canPrevious: boolean;
    canNext: boolean;
    onPrevious: () => void;
    onNext: () => void;
  };
  error?: string;
  onImageError?: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="chat-image-viewer"
      aria-label={`Xem ảnh ${alt}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" && navigation?.canPrevious) {
          event.preventDefault();
          navigation.onPrevious();
        }
        if (event.key === "ArrowRight" && navigation?.canNext) {
          event.preventDefault();
          navigation.onNext();
        }
      }}
    >
      <button
        className="chat-image-viewer-close"
        type="button"
        aria-label="Đóng ảnh"
        onClick={onClose}
      >
        <X size={20} />
      </button>
      {navigation && navigation.total > 1 && (
        <>
          <button
            className="chat-image-viewer-nav previous"
            type="button"
            aria-label="Ảnh trước"
            onClick={navigation.onPrevious}
            disabled={!navigation.canPrevious}
          >
            <ChevronLeft size={24} />
          </button>
          <span className="chat-image-viewer-count" aria-live="polite">
            {navigation.current} / {navigation.total}
          </span>
          <button
            className="chat-image-viewer-nav next"
            type="button"
            aria-label="Ảnh tiếp theo"
            onClick={navigation.onNext}
            disabled={!navigation.canNext}
          >
            <ChevronRight size={24} />
          </button>
        </>
      )}
      {src ? (
        <Image
          src={src}
          alt={alt}
          width={1600}
          height={1200}
          unoptimized
          onError={onImageError}
        />
      ) : (
        <span
          className="chat-image-viewer-status"
          role={error ? "alert" : "status"}
        >
          {error || "Đang tải ảnh..."}
        </span>
      )}
    </dialog>
  );
}

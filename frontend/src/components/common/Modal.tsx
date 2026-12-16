"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";

interface ModalProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  onClose: () => void;
}

export function Modal({ title, subtitle, children, onClose }: ModalProps) {
  return (
    <div className="common-modal-overlay fixed inset-0 z-[1100] grid place-items-center bg-slate-950/20 p-4">
      {/* Giới hạn chiều cao theo màn hình + cuộn bên trong: nội dung dài (vd preview camera khi bắt đầu cuộc họp) không bị cắt mất nút */}
      <div className="common-modal-panel max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-white/60 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="common-modal-title text-xl font-bold text-slate-900">{title}</h2>
            <p className="common-modal-subtitle mt-1 text-sm text-slate-500">{subtitle}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default Modal;

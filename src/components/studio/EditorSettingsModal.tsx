import React, { useEffect } from 'react';

interface EditorSettingsModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onReset: () => void;
  children: React.ReactNode;
}

export const EditorSettingsModal: React.FC<EditorSettingsModalProps> = ({
  open,
  title,
  subtitle,
  onClose,
  onReset,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[86vh] flex flex-col rounded-2xl bg-[#101222] border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-5 py-3.5 bg-slate-950 border-b border-white/10 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-amber-300 uppercase tracking-wide">
              {title}
            </h3>
            {subtitle && <p className="text-[11px] text-slate-400">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReset}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-slate-200 whitespace-nowrap"
            >
              Reset Defaults
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-lg bg-pink-500 hover:bg-pink-400 text-[11px] font-extrabold text-white whitespace-nowrap"
            >
              Done
            </button>
          </div>
        </header>
        <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-200">{children}</div>
      </div>
    </div>
  );
};

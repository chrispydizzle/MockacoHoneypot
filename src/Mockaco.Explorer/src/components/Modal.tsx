import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** A native dialog, so focus trapping, Escape and focus return come from the browser. */
export function Modal({ label, title, close, className = '', locked = false, children }: {
  label: string; title: ReactNode; close: () => void; className?: string; locked?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const tryClose = () => { if (!locked) close(); };
  return (
    <dialog
      ref={ref} aria-label={label} className={className}
      onCancel={(e) => { e.preventDefault(); tryClose(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) tryClose(); }}
    >
      <div className="dialog-body">
        <header className="dialog-head">
          <div>{title}</div>
          <button className="icon-button" onClick={tryClose} disabled={locked} aria-label="Close"><X size={18} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

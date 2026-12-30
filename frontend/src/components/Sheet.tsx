import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

type Props = { title: string; onClose: () => void; children: ReactNode; outside?: ReactNode };

export function Sheet({ title, onClose, children, outside }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    (dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.querySelector<HTMLElement>('.sheet'))?.focus();
    // iPhones draw the keyboard over the page without resizing it, so lift the sheet by the covered height.
    const viewport = window.visualViewport;
    const lift = () => dialog.style.setProperty('--keyboard', `${Math.max(0, window.innerHeight - (viewport?.height ?? window.innerHeight) - (viewport?.offsetTop ?? 0))}px`);
    lift();
    viewport?.addEventListener('resize', lift); viewport?.addEventListener('scroll', lift);
    return () => { viewport?.removeEventListener('resize', lift); viewport?.removeEventListener('scroll', lift); dialog.close(); };
  }, []);
  return <dialog ref={ref} className="sheet-layer" aria-labelledby="sheet-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="sheet" tabIndex={-1}><div className="sheet-heading"><h2 id="sheet-title">{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>{children}</section>
    {outside}
  </dialog>;
}

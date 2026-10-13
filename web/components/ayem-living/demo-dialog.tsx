'use client'
import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'

export function DemoDialog({ open, onClose, title, description, children, wide = false }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return <Dialog.Root open={open} onOpenChange={value => { if (!value) onClose() }}>
    <Dialog.Portal><Dialog.Backdrop className="dialog-backdrop" /><Dialog.Popup className={`demo-dialog ${wide ? 'dialog-wide' : ''}`}>
      <div className="dialog-heading"><div><span className="eyebrow">AYEM LIVING · SIMULATION</span><Dialog.Title className="dialog-title">{title}</Dialog.Title></div><Dialog.Close className="icon-button" aria-label="Fermer"><X size={19} /></Dialog.Close></div>
      <Dialog.Description className="dialog-description">{description ?? 'Aucune opération réelle. Vos données de démonstration restent dans cette session.'}</Dialog.Description>
      {children}
    </Dialog.Popup></Dialog.Portal>
  </Dialog.Root>
}

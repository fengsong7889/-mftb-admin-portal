/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

interface MerchantBottomSheetProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  closeOnMaskClick?: boolean
  closeDisabled?: boolean
  className?: string
}

/** 壳内底部面板：mask 必须是 .ap-screen--dialog-host 的直接子节点 */
export default function MerchantBottomSheet({
  open,
  title,
  onClose,
  children,
  footer,
  closeOnMaskClick = true,
  closeDisabled = false,
  className = '',
}: MerchantBottomSheetProps) {
  const { t } = useTranslation('common')
  if (!open) return null
  return (
    <div
      className="ap-sheet-mask"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        if (closeOnMaskClick && !closeDisabled) onClose()
      }}
    >
      <div
        className={`ap-sheet-panel ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ap-sheet-header">
          <span className="ap-sheet-title">{title}</span>
          <button
            type="button"
            className="ap-sheet-close"
            aria-label={t('close')}
            disabled={closeDisabled}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="ap-sheet-content">{children}</div>
        {footer ? <div className="ap-sheet-footer">{footer}</div> : null}
      </div>
    </div>
  )
}

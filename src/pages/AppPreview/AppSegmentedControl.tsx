/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import type { ReactNode } from 'react'

export interface AppSegmentedItem<T extends string | number> {
  value: T
  label: ReactNode
  disabled?: boolean
  id?: string
  controls?: string
}

interface AppSegmentedControlProps<T extends string | number> {
  items: AppSegmentedItem<T>[]
  value: T | null
  onChange: (value: T) => void
  ariaLabel: string
  className?: string
  size?: 'small' | 'medium'
}

/** APP 内固定分段切换的统一控件：选中丸滑动，选项等宽且状态明确。 */
export default function AppSegmentedControl<T extends string | number>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  size = 'medium',
}: AppSegmentedControlProps<T>) {
  const activeIndex = items.findIndex((item) => item.value === value)
  const inset = size === 'small' ? 2 : 3
  const count = Math.max(1, items.length)

  return (
    <div
      className={`ap-segmented${size === 'small' ? ' ap-segmented--small' : ''}${className ? ` ${className}` : ''}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {activeIndex >= 0 && (
        <span
          className="ap-segmented__thumb"
          style={{
            width: `calc((100% - ${inset * 2}px) / ${count})`,
            transform: `translateX(${activeIndex * 100}%)`,
          }}
          aria-hidden="true"
        />
      )}
      {items.map((item) => {
        const selected = item.value === value
        return (
          <button
            key={item.value}
            id={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={item.controls}
            disabled={item.disabled}
            className={`ap-segmented__item${selected ? ' is-active' : ''}${item.disabled ? ' is-disabled' : ''}`}
            onClick={() => {
              if (!item.disabled) onChange(item.value)
            }}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

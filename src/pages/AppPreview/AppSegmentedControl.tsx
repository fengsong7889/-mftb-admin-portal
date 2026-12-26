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
  /** 视觉形态：pill=填充滑块（默认，品牌/时段等切换）；underline=下划线页签（订单详情等信息分区切换）。 */
  variant?: 'pill' | 'underline'
  /**
   * 传入后禁用项改为可点击（保留禁用视觉），点击时回调；
   * 用于「点击未开通项给出提示」。不传则维持原生 disabled（点击无任何反应）的既有行为。
   */
  onDisabledClick?: (value: T) => void
}

/** APP 内固定分段切换的统一控件：选中丸滑动，选项等宽且状态明确。 */
export default function AppSegmentedControl<T extends string | number>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  size = 'medium',
  variant = 'pill',
  onDisabledClick,
}: AppSegmentedControlProps<T>) {
  const activeIndex = items.findIndex((item) => item.value === value)
  const inset = size === 'small' ? 2 : 3
  const count = Math.max(1, items.length)
  // 只有显式提供 onDisabledClick 时，禁用项才改为可点击以触发提示；否则维持原生 disabled。
  const disabledClickable = !!onDisabledClick
  const underline = variant === 'underline'

  return (
    <div
      className={`ap-segmented${size === 'small' ? ' ap-segmented--small' : ''}${underline ? ' ap-segmented--underline' : ''}${className ? ` ${className}` : ''}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {!underline && activeIndex >= 0 && (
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
            disabled={item.disabled && !disabledClickable}
            aria-disabled={item.disabled ? true : undefined}
            className={`ap-segmented__item${selected ? ' is-active' : ''}${item.disabled ? ' is-disabled' : ''}`}
            onClick={() => {
              if (item.disabled) {
                if (disabledClickable) onDisabledClick?.(item.value)
                return
              }
              onChange(item.value)
            }}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

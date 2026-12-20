/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import { useEffect, useMemo, useRef } from 'react'
import { MerchantAdPreview, type MerchantAdPreviewProps } from './AdExampleBanner'
import { adIdSuffix } from './adCatalog'

export interface MerchantPricingOption {
  id: number
  name: string
  pricingNo?: string | null
}

interface MerchantPricingSwitcherProps {
  options: MerchantPricingOption[]
  selectedId: number | null
  onSelect: (id: number) => void
  onDefaultSelect?: (id: number) => void
  onOpenAll: () => void
  memoryKey: string
  preview?: Omit<MerchantAdPreviewProps, 'name' | 'pricingNo' | 'onOpenPlans'>
}

function readRememberedId(memoryKey: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(memoryKey))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

/** 多定价购买页共用方案切换器：默认选中、顶部横滑与全部方案入口 */
export default function MerchantPricingSwitcher({
  options,
  selectedId,
  onSelect,
  onDefaultSelect,
  onOpenAll,
  memoryKey,
  preview,
}: MerchantPricingSwitcherProps) {
  const selectedOption = useMemo(
    () => options.find((option) => option.id === selectedId) ?? null,
    [options, selectedId],
  )
  const selectedIndex = selectedOption
    ? options.findIndex((option) => option.id === selectedOption.id)
    : -1
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (options.length <= 1 || selectedId == null) return
    const container = scrollRef.current
    const activeChip = container?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!container || !activeChip || typeof container.scrollTo !== 'function') return
    container.scrollTo({
      left: activeChip.offsetLeft - (container.clientWidth - activeChip.clientWidth) / 2,
      behavior: 'smooth',
    })
  }, [options.length, selectedId])

  useEffect(() => {
    if (options.length === 0) return
    if (selectedId != null && options.some((option) => option.id === selectedId)) return
    const rememberedId = readRememberedId(memoryKey)
    const nextOption = options.find((option) => option.id === rememberedId) ?? options[0]
    if (nextOption) (onDefaultSelect ?? onSelect)(nextOption.id)
  }, [memoryKey, onDefaultSelect, onSelect, options, selectedId])

  useEffect(() => {
    if (selectedId == null) return
    try {
      window.localStorage.setItem(memoryKey, String(selectedId))
    } catch {
      // 隐私模式下 localStorage 不可用时仍允许正常购买
    }
  }, [memoryKey, selectedId])

  if (options.length === 0) return null

  if (preview) {
    return (
      <MerchantAdPreview
        {...preview}
        name={selectedOption?.name ?? options[0].name}
        pricingNo={selectedOption?.pricingNo}
        onOpenPlans={options.length > 1 ? onOpenAll : undefined}
      />
    )
  }

  return (
    <section className="ap-pricing-switcher" aria-label="廣告方案">
      <div className="ap-pricing-switcher-head">
        <span className="ap-pricing-switcher-label">廣告名稱</span>
        {options.length > 1 && (
          <button type="button" className="ap-pricing-switcher-all" onClick={onOpenAll}>
            {Math.max(1, selectedIndex + 1)}/{options.length} · 全部方案 ›
          </button>
        )}
      </div>

      {options.length > 1 ? (
        <div ref={scrollRef} className="ap-pricing-switcher-scroll" role="group" aria-label="可切換的廣告方案">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`ap-pricing-switcher-chip${option.id === selectedId ? ' is-active' : ''}`}
              aria-pressed={option.id === selectedId}
              onClick={() => onSelect(option.id)}
            >
              {option.name}
            </button>
          ))}
        </div>
      ) : (
        <div className="ap-pricing-switcher-single">{options[0]?.name}</div>
      )}

      <div className="ap-pricing-switcher-id">定價ID：{adIdSuffix({ pricingNo: selectedOption?.pricingNo })}</div>
    </section>
  )
}

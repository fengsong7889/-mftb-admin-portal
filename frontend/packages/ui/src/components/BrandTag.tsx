import React from 'react'
import { isShanfeng, BRAND_SHANFENG_LABEL, BRAND_MFOOD_LABEL } from '@/constants/brand'
import { useCompanyBrand } from '@/contexts/CompanyBrandContext'

/**
 * 資產品牌統一標籤組件
 * 全局統一品牌展示樣式，標籤從後端動態加載
 *
 * 兼容多種數據表示：
 *  - 數字（公司品牌 ID，從 sys_company_brand 表查詢）
 *  - 字符串：'flashBee' / 'mFood'（推廣模塊兼容）
 *  - 中文文本：'閃蜂' / 'mFood'
 */

export type BrandValue = number | string | null | undefined

interface BrandTagProps {
  value: BrandValue
  style?: React.CSSProperties
}

/**
 * 閃蜂 - 黄底黑字；mFood - 橙底白字（2026-12-22 用户定版，对照品牌视觉图 1）。
 *
 * 平面实色胶囊（不再渐变 + 投影）：閃蜂 #FEE712 配 --on-brand-pill 黑字（约 15:1）；
 * mFood #F96C18 配白字——白字对比约 **2.92**，低于 AA 4.5，是**用户定版的品牌视觉例外**，
 * 仅限本胶囊 13px/600 短标签场景，不得推广到正文/长文本；若后续要求达 AA，
 * 把 mFood 底色调深一档（如 #E65100，白字约 3.78）即可。
 * 旧版「一律深字」的结论（方案 §33.2，实测白字 1.79/2.59 不达标）对 mFood 不再适用，
 * 但仍是其它浅底标签的选色依据。
 */
const BRAND_STYLE: Record<'shanfeng' | 'mfood', React.CSSProperties> = {
  shanfeng: {
    background: '#FEE712',
    color: 'var(--on-brand-pill)',
    border: 'none',
  },
  mfood: {
    background: '#F96C18',
    color: '#FFFFFF',
    border: 'none',
  },
}

export default function BrandTag({ value, style }: BrandTagProps) {
  const { labelMap } = useCompanyBrand()
  const shanfeng = isShanfeng(value)
  const brandStyle = shanfeng ? BRAND_STYLE.shanfeng : BRAND_STYLE.mfood

  // 數字 ID → 從 context 動態取標籤；字符串 → 回退靜態常量
  let label: string
  if (typeof value === 'number' && labelMap[value]) {
    label = labelMap[value]
  } else {
    label = shanfeng ? BRAND_SHANFENG_LABEL : BRAND_MFOOD_LABEL
  }

  return (
    <span
      style={{
        display: 'inline-block',
        margin: 0,
        padding: '2px 12px',
        minWidth: 64,
        textAlign: 'center',
        boxSizing: 'border-box',
        borderRadius: 6,
        fontSize: 13,
        fontWeight: 600,
        lineHeight: '20px',
        whiteSpace: 'nowrap',
        ...brandStyle,
        ...style,
      }}
    >
      {label}
    </span>
  )
}

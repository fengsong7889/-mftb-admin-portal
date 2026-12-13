/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購到店統計卡片（§B.7 数据指标卡 + §E.8 位置约束）
 * <p>与会议域同款三段式（图标 / 数值 / 标签），但配色只取主题令牌（--brand/--success/...），
 * 不再散落淡色 hex：这一批页面多，写死色值会直接把主题棘轮顶上去。
 * <p>口径：数字必须由服务端按当前筛选条件算出，容器 key 传条件快照让整组卡片重挂载重放动画。
 */
import type { ReactNode } from 'react'
import AnimatedNumber from '@/components/AnimatedNumber'

export type StatTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'purple'

export interface GroupbuyStatItem {
  icon: ReactNode
  tone: StatTone
  /** 计数字段传 number（走计数动画）；金额/均分等非计数字段传已格式化字符串直接展示 */
  value: number | string | ReactNode
  label: string
  /** 悬浮说明这个数字的口径，减少「看着不对」的反复答疑 */
  hint?: string
}

const TONE_VAR: Record<StatTone, string> = {
  brand: 'brand',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  purple: 'purple',
}

function StatCard({ icon, tone, value, label, hint, loading }: GroupbuyStatItem & { loading?: boolean }) {
  const name = TONE_VAR[tone]
  return (
    <div
      title={hint}
      style={{
        borderRadius: 12,
        padding: 16,
        background: `var(--${name}-soft)`,
        border: `1px solid var(--${name}-border)`,
        textAlign: 'center',
        position: 'relative',
        overflow: 'hidden',
        cursor: 'default',
        transition: 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
      }}
      onMouseEnter={event => {
        event.currentTarget.style.transform = 'translateY(-4px)'
        event.currentTarget.style.boxShadow = 'var(--shadow-2)'
      }}
      onMouseLeave={event => {
        event.currentTarget.style.transform = 'translateY(0)'
        event.currentTarget.style.boxShadow = 'none'
      }}
    >
      <div style={{ fontSize: 20, color: `var(--${name}-deep, var(--${name}))`, lineHeight: 1 }}>{icon}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: `var(--${name}-deep, var(--${name}))`, marginTop: 6, lineHeight: 1.2 }}>
        {/* 取数中显示占位符而不是 0：没数据与还在加载必须是两种长相 */}
        {loading ? '—' : (typeof value === 'number' ? <AnimatedNumber value={value} /> : value)}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{label}</div>
    </div>
  )
}

export default function StatCards({ items, loading, animKey }: {
  items: GroupbuyStatItem[]
  loading?: boolean
  /** 筛选条件快照：变化时整组重挂载，重新触发计数动画 */
  animKey?: string
}) {
  return (
    <div
      key={animKey}
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.max(items.length, 1)}, 1fr)`,
        gap: 16,
        marginBottom: 16,
      }}
    >
      {items.map(item => (
        <StatCard key={item.label} loading={loading} {...item} />
      ))}
    </div>
  )
}

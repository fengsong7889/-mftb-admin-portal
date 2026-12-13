/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 外賣到家系統页面级共享组件 —— 表单页头部 / 模块卡片 / 只读字段行 / 底部操作条
 * <p>纯函数（列宽求和）另放 sumColumnWidths.ts：本文件混导出非组件会触发 Fast Refresh 告警。
 * <p>与 MerchantGroup 的同名工具各自成一份：三个业务垂直系统按门户是彼此独立的入口，
 * 页面层互相引用会把「独立系统」又耦回一处维护，宁可留少量重复。
 */
import type { ReactNode } from 'react'
import { Button } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

/** 表单/详情页头部：橙色渐变动画条 + 返回按钮 + 标题（form-page-style §A） */
export function FormPageHeader({ title, extra }: { title: ReactNode, extra?: ReactNode }) {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  return (
    <div style={{
      position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
      borderRadius: 12, boxShadow: 'var(--shadow-card-soft)', overflow: 'hidden',
      border: '1px solid var(--card-outline)',
    }}>
      <div style={{
        height: 3,
        background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
        backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
      }} />
      <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}
            style={{
              backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
              borderRadius: 8, height: 36, padding: '0 16px',
              display: 'flex', alignItems: 'center', gap: 6,
              boxShadow: 'var(--shadow-btn-hover)',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            }}>{t('common:back')}</Button>
          <div style={{ width: 1, height: 20, background: 'var(--border-3)' }} />
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{title}</h2>
        </div>
        {extra}
      </div>
    </div>
  )
}

/** 详情页模块卡片（白色 div，禁用 antd Card 彩色标题头） */
export function FormCard({ icon, title, hint, children }: { icon: ReactNode, title: ReactNode, hint?: string, children: ReactNode }) {
  return (
    <div style={{
      border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
      padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <div style={{
          width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>{icon}</div>
        <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
        <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
        {hint && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{hint}</span>}
      </div>
      {children}
    </div>
  )
}

/** 只读字段行 */
export function FieldRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-3)' }}>
      <span style={{ fontSize: 13, color: 'var(--text-3)', textAlign: 'right' }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{value ?? '-'}</span>
    </div>
  )
}

/** 底部操作条 */
export function FormFooter({ children }: { children: ReactNode }) {
  return <div className="form-footer">{children}</div>
}

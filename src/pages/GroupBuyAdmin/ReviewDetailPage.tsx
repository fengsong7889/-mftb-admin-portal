/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 訂單評價詳情 — 只读（商家中台批次 3C）
 * <p>评价正文必须整段展示（列表是 ellipsis 摘要）：违规判定、客诉取证都要看全文与图片数量。
 */
import { useCallback, useEffect, useState } from 'react'
import { Rate, Space, Spin, Tag, Typography, message } from 'antd'
import { FileTextOutlined, StarOutlined, TagsOutlined } from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FieldRow, FormCard, FormPageHeader } from './components/shared'
import { GB_REVIEW_SOURCE, GB_YES_NO, fetchGroupbuyReview } from '@/api/groupbuyOrder'
import type { GroupbuyReviewRecord } from '@/api/groupbuyOrder'

export default function GroupbuyReviewDetailPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const [searchParams] = useSearchParams()
  const id = Number(searchParams.get('id'))
  const [loading, setLoading] = useState(true)
  const [record, setRecord] = useState<GroupbuyReviewRecord | null>(null)

  const loadData = useCallback(async () => {
    if (!id) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      setRecord(await fetchGroupbuyReview(id))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [id, t])

  useEffect(() => { void loadData() }, [loadData])

  if (loading) {
    return <div className="content-area" style={{ padding: 60, textAlign: 'center' }}><Spin /></div>
  }
  if (!record) {
    return <div className="content-area"><Typography.Text type="danger">{t('detailMissing')}</Typography.Text></div>
  }

  const source = GB_REVIEW_SOURCE.find(item => item.value === record.reviewSource)
  const yesNo = (val?: number) => (val === GB_YES_NO.YES ? t('yes') : t('no'))
  /** 分项评分：五分制星星 + 数值，比只给一个数字好判读 */
  const scoreRow = (label: string, value?: number) => (
    <FieldRow
      label={label}
      value={(
        <Space size={8}>
          <Rate disabled allowHalf={false} value={value ?? 0} style={{ fontSize: 14 }} />
          <span style={{ color: 'var(--text-3)' }}>{value ?? '-'}</span>
        </Space>
      )}
    />
  )

  return (
    <div className="content-area">
      <FormPageHeader
        title={
          <Space size={8}>
            <span>{t('reviewDetailTitle')}</span>
            <Tag color="blue">{record.orderNo}</Tag>
            <Tag color={record.scoreTotal && record.scoreTotal >= 4 ? 'green' : 'red'}>
              {t('colScoreTotal')}: {record.scoreTotal ?? '-'}
            </Tag>
          </Space>
        }
        extra={<span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('readonlyHint')}</span>}
      />

      <FormCard icon={<FileTextOutlined />} title={t('cardReviewBase')} hint={t('snapshotHint')}>
        <FieldRow label={t('colOrderNo')} value={record.orderNo || '-'} />
        <FieldRow label={t('colStoreName')} value={record.storeName || '-'} />
        <FieldRow label={t('colGroups')} value={record.groupName || '-'} />
        <FieldRow label={t('colUserNickname')} value={record.userNickname || '-'} />
        <FieldRow label={t('colUserPhone')} value={record.userPhone || '-'} />
        <FieldRow label={t('colReviewSource')} value={source ? t(source.labelKey) : '-'} />
        <FieldRow label={t('colReviewedAt')} value={record.reviewedAt || '-'} />
        <FieldRow label={t('colImageCount')} value={record.imageCount ?? 0} />
      </FormCard>

      <FormCard icon={<StarOutlined />} title={t('cardReviewScore')}>
        {scoreRow(t('colScoreTotal'), record.scoreTotal)}
        {scoreRow(t('colScoreTaste'), record.scoreTaste)}
        {scoreRow(t('colScoreService'), record.scoreService)}
        {scoreRow(t('colScoreEnv'), record.scoreEnv)}
        {scoreRow(t('colScorePrice'), record.scorePrice)}
        <FieldRow label={t('colQuality')} value={record.quality ?? '-'} />
      </FormCard>

      <FormCard icon={<FileTextOutlined />} title={t('cardReviewContent')}>
        {record.content
          ? (
            <div style={{
              padding: 12, borderRadius: 8, background: 'var(--surface-3)',
              border: '1px solid var(--border-3)', fontSize: 13, lineHeight: 1.7, color: 'var(--text-1)',
              whiteSpace: 'pre-wrap',
            }}
            >
              {record.content}
            </div>
          )
          : <Typography.Text type="secondary">{t('noContent')}</Typography.Text>}
        <div style={{ marginTop: 12 }}>
          <FieldRow label={t('colViolation')} value={record.violation === GB_YES_NO.YES ? <Tag color="red">{t('yes')}</Tag> : t('no')} />
          <FieldRow label={t('colMerchantReplied')} value={yesNo(record.merchantReplied)} />
          <FieldRow label={t('colTop')} value={yesNo(record.isTop)} />
          <FieldRow label={t('colVisible')} value={yesNo(record.visible)} />
        </div>
      </FormCard>

      <FormCard
        icon={<TagsOutlined />}
        title={t('cardReviewHitWords')}
        hint={t('codeCountHint', { count: record.hitKeywords?.length ?? 0 })}
      >
        {record.hitKeywords?.length
          ? (
            <Space size={[8, 8]} wrap>
              {record.hitKeywords.map(word => <Tag color="purple" key={word}>{word}</Tag>)}
            </Space>
          )
          : <Typography.Text type="secondary">{t('noHitKeywords')}</Typography.Text>}
      </FormCard>
    </div>
  )
}

/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Form, InputNumber, Modal, Spin, Tag, message } from 'antd'
import { EditOutlined, SaveOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import {
  fetchProductTagPolicy, updateProductTagPolicy, validProductTagScoringValues,
  PRODUCT_TAG_POLICY_LIMITS, type ProductTagPolicy, type ProductTagScoringValues,
} from '@/api/productTagPolicy'

type FieldName = keyof ProductTagScoringValues
const FIELD_META: Array<{ name: FieldName; label: string; unit: string }> = [
  { name: 'productOrderItemPoints', label: '商品售出加分', unit: '分' },
  { name: 'productDecayDays', label: '商品标签衰减周期', unit: '天' },
  { name: 'productDecayPoints', label: '商品标签每次减分', unit: '分' },
  { name: 'productTagIdleClearDays', label: '商品标签无新增清理', unit: '天' },
  { name: 'productScoreWindowDays', label: '商品计分窗口', unit: '天' },
  { name: 'productSaturationCap', label: '商品单标签有效分上限', unit: '分' },
]

/** 独立商品标签策略面板：只管理配置，不宣称订单累计或推荐执行已接入。 */
export default function ProductTagPolicyPanel() {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('promotion-algorithm:edit')
  const [policy, setPolicy] = useState<ProductTagPolicy | null>(null)
  const [draft, setDraft] = useState<ProductTagScoringValues | null>(null)
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const next = await fetchProductTagPolicy()
      if (!mounted.current) return
      setPolicy(next)
      setDraft({ productScoreWindowDays: null, ...next.values })
    } catch (cause) {
      if (!mounted.current) return
      setError(cause instanceof Error ? cause.message : '商品标签计分策略加载失败')
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void load()
    return () => { mounted.current = false }
  }, [load])

  const changedFields = useMemo(() => {
    if (!policy || !draft) return []
    // 窗口键缺席归一为 null，与草稿同口径比较，避免未编辑即误报变更。
    const saved = { productScoreWindowDays: null, ...policy.values }
    return FIELD_META.filter(field => !Object.is(saved[field.name], draft[field.name]))
  }, [draft, policy])

  const handleSave = () => {
    if (!policy || !draft || saving || changedFields.length === 0) return
    if (!validProductTagScoringValues(draft)) {
      message.warning(t('recommend.productTagPolicy.invalidFields', { defaultValue: '请按区间填写商品标签计分参数' }))
      return
    }
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.productTagPolicy.saveConfirmTitle', { defaultValue: '保存商品标签计分策略？' }),
      content: <div className="confirm-info-card">
        <div className="confirm-info-row"><span>影响范围</span><b>仅商品投流；不影响门店投流与外卖投流</b></div>
        <div className="confirm-info-row"><span>变更项</span><b>{changedFields.length} 项</b></div>
        <div className="tag-decay-confirm__changes">{changedFields.map(field => <div className="tag-decay-change" key={field.name}>
          <span>{t(`recommend.productTagPolicy.field.${field.name}`, { defaultValue: field.label })}</span>
          <span>{policy.values[field.name] ?? '关闭'} → <b>{draft[field.name] ?? '关闭'}</b></span>
        </div>)}</div>
        <p>{t('recommend.productTagPolicy.saveConfirmBody', { defaultValue: '当前仅保存策略配置，不会立即触发商品标签分重算；订单累计与推荐执行在后续批次接入。' })}</p>
      </div>,
      okText: t('recommend.productTagPolicy.saveConfirmOk', { defaultValue: '确认保存' }),
      cancelText: t('common:cancel'),
      onOk: async () => {
        if (!mounted.current || !canEdit) return
        setSaving(true)
        try {
          // 写入规则：窗口 null＝键缺席，存储文档形状可回退。
          const payload: ProductTagScoringValues = { ...draft }
          if (payload.productScoreWindowDays == null) delete payload.productScoreWindowDays
          const next = await updateProductTagPolicy({ expectedRevision: policy.revision, values: payload })
          if (!mounted.current) return
          setPolicy(next)
          setDraft({ productScoreWindowDays: null, ...next.values })
          setEditing(false)
          message.success(t('recommend.productTagPolicy.saved', { defaultValue: '商品标签计分策略已保存' }))
        } catch (cause) {
          if (mounted.current) {
            message.error(cause instanceof Error ? cause.message : t('recommend.productTagPolicy.saveFailed', { defaultValue: '保存失败，请重试' }))
            await load()
          }
        } finally {
          if (mounted.current) setSaving(false)
        }
      },
    })
  }

  if (loading && !policy) return <AlgorithmSection title={t('recommend.productTagPolicy.title', { defaultValue: '商品标签计分策略' })} tone="strategy">
    <Spin /><span>{t('recommend.productTagPolicy.loading', { defaultValue: '加载商品标签计分策略…' })}</span>
  </AlgorithmSection>

  return <AlgorithmSection
    title={<span className="tag-decay-title-with-help">{t('recommend.productTagPolicy.title', { defaultValue: '商品标签计分策略' })}
      <HelpPopover title={t('recommend.productTagPolicy.helpTitle', { defaultValue: '商品标签计分策略说明' })} ariaLabel={t('recommend.productTagPolicy.helpAria', { defaultValue: '商品标签计分策略说明' })} width={520} maxHeight={360} content={[
        { label: t('recommend.productTagPolicy.helpIndependent', { defaultValue: '独立策略' }), body: t('recommend.productTagPolicy.helpIndependentBody', { defaultValue: '商品标签分独立于门店聚合标签分；商品投流不得回退读取门店分。' }), tone: 'info' },
        { label: t('recommend.productTagPolicy.helpBoundary', { defaultValue: '接入边界' }), body: t('recommend.productTagPolicy.helpBoundaryBody', { defaultValue: '当前仅保存配置契约；订单完成计分、退款回退、衰减与推荐查询在后续批次接入。' }), tone: 'warn' },
        { label: t('recommend.productTagPolicy.helpWindow', { defaultValue: '计分窗口' }), body: t('recommend.productTagPolicy.helpWindowBody', { defaultValue: '商品计分窗口开启后，有效分只算近 W 天已完成订单加分之和（按单标签上限截断），线性衰减与无新增清理被旁路；留空＝不启用。商品投流仍不回退门店分。' }), tone: 'info' },
      ]} />
    </span>}
    tone="strategy"
    extra={<div className="tag-decay-module-actions">
      <Tag color={editing && changedFields.length ? 'orange' : 'blue'}>{editing && changedFields.length
        ? t('recommend.productTagPolicy.unsaved', { defaultValue: '未保存' })
        : t('recommend.productTagPolicy.savedConfig', { defaultValue: '已保存' })}</Tag>
      {!editing && canEdit && <Button icon={<EditOutlined />} disabled={loading || !!error} onClick={() => setEditing(true)}>{t('recommend.productTagPolicy.edit', { defaultValue: '编辑商品策略' })}</Button>}
      {editing && canEdit && <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={changedFields.length === 0} onClick={handleSave}>{t('recommend.productTagPolicy.save', { defaultValue: '保存商品策略' })}</Button>}
      {editing && canEdit && <Button disabled={saving} onClick={() => { setDraft(policy ? { productScoreWindowDays: null, ...policy.values } : null); setEditing(false) }}>{t('common:cancel')}</Button>}
    </div>}>
    {error && <Alert type="error" showIcon message={error} action={<Button onClick={() => void load()}>{t('recommend.productTagPolicy.retry', { defaultValue: '重试' })}</Button>} />}
    {policy && draft && <Form key={`${policy.revision}:${editing}`} layout="vertical" disabled={!editing || saving} initialValues={draft} onValuesChange={(_, next: ProductTagScoringValues) => setDraft(next)}>
      <div className="tag-decay-fields">
        {FIELD_META.map(field => {
          const { min, max } = PRODUCT_TAG_POLICY_LIMITS[field.name]
          return <div className="tag-decay-param" key={field.name}>
            <div className="tag-decay-param__input">
              <Form.Item name={field.name} label={t(`recommend.productTagPolicy.field.${field.name}`, { defaultValue: field.label })} layout="horizontal"
                rules={[{ validator: (_, value: unknown) => validProductTagScoringValues({ ...draft, [field.name]: value })
                  ? Promise.resolve() : Promise.reject(new Error(t('recommend.productTagPolicy.fieldRange', { defaultValue: '请填写区间内整数；闲置清理可留空关闭' }))) }]}>
                <InputNumber min={min} max={max} precision={0} placeholder={field.name === 'productTagIdleClearDays' ? t('recommend.productTagPolicy.noCleanup', { defaultValue: '留空关闭' }) : field.name === 'productScoreWindowDays' ? t('recommend.productTagPolicy.windowPlaceholder', { defaultValue: '留空＝不启用' }) : undefined}
                  suffix={<span className="tag-decay-unit">{t(`recommend.productTagPolicy.unit.${field.unit}`, { defaultValue: field.unit })}</span>} />
              </Form.Item>
            </div>
          </div>
        })}
      </div>
    </Form>}
    {policy && <div className="similar-prototype__footer">
      <span>{t('recommend.productTagPolicy.lastUpdatedBy', { defaultValue: '最后更新人' })}：{policy.updatedBy}</span>
      <span>{t('recommend.productTagPolicy.lastUpdatedAt', { defaultValue: '最后更新时间' })}：{new Date(policy.updatedAt).toLocaleString()}</span>
    </div>}
  </AlgorithmSection>
}

/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 評價高頻詞 新增/编辑 — 團購到店系統（商家中台批次 3C）
 * <p>命中数不在表单里：它是从评价正文统计出来的结果，让人手填就等于让分析口径可造假。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, Radio, Typography, message } from 'antd'
import { SaveOutlined, FireOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_KEYWORD_STATUS, createGroupbuyKeyword, fetchGroupbuyKeywords, updateGroupbuyKeyword } from '@/api/groupbuyOrder'
import type { GroupbuyKeywordRecord } from '@/api/groupbuyOrder'

interface KeywordFormValues {
  keyword?: string
  status?: number
}

export default function GroupbuyReviewKeywordFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const id = Number(searchParams.get('id'))
  const isEdit = Boolean(id)
  const [form] = Form.useForm<KeywordFormValues>()
  const [saving, setSaving] = useState(false)
  const [current, setCurrent] = useState<GroupbuyKeywordRecord | null>(null)

  useEffect(() => {
    if (!isEdit) {
      form.setFieldsValue({ status: GB_KEYWORD_STATUS.ENABLED })
      return
    }
    let alive = true
    // 词表不分页（后端一次返回全部），编辑回显直接从列表结果里取，不为一个字段再开一个详情接口
    void fetchGroupbuyKeywords().then(list => {
      if (!alive) return
      const hit = list.find(item => item.id === id) || null
      setCurrent(hit)
      if (!hit) {
        message.error(t('common:queryFailed'))
        return
      }
      form.setFieldsValue({ keyword: hit.keyword, status: hit.status ?? GB_KEYWORD_STATUS.ENABLED })
    }).catch(() => {
      if (alive) message.error(t('common:queryFailed'))
    })
    return () => { alive = false }
  }, [id, isEdit, form, t])

  const handleSubmit = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const payload = { keyword: values.keyword!.trim(), status: values.status }
      if (isEdit) {
        await updateGroupbuyKeyword(id, payload)
        message.success(t('keywordUpdated'))
      } else {
        await createGroupbuyKeyword(payload)
        message.success(t('keywordCreated'))
      }
      navigate('/groupbuy-review-keyword')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editKeyword') : t('addKeyword')} />

      <Form form={form} layout="vertical" initialValues={{ status: GB_KEYWORD_STATUS.ENABLED }}>
        <FormCard
          icon={<FireOutlined />}
          title={t('cardKeywordInfo')}
          hint={t('cardKeywordHint')}
        >
          <Form.Item
            label={t('colKeyword')}
            name="keyword"
            rules={[
              { required: true, message: t('keywordRequired') },
              { max: 50, message: t('keywordMax') },
            ]}
            extra={t('keywordExtra')}
          >
            <Input placeholder={t('keywordPlaceholder')} allowClear maxLength={50} showCount />
          </Form.Item>

          <Form.Item label={t('colStatus')} name="status" rules={[{ required: true, message: t('statusRequired') }]}>
            <Radio.Group
              options={[
                { value: GB_KEYWORD_STATUS.ENABLED, label: t('statusEnabled') },
                { value: GB_KEYWORD_STATUS.DISABLED, label: t('statusDisabled') },
              ]}
            />
          </Form.Item>

          {isEdit && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('currentHitCount', { count: current?.hitCount ?? 0 })}
            </Typography.Text>
          )}
        </FormCard>

        <FormFooter>
          <Button onClick={() => navigate('/groupbuy-review-keyword')}>{t('common:cancel')}</Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSubmit}>{t('common:save')}</Button>
        </FormFooter>
      </Form>
    </div>
  )
}

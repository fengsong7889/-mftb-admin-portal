/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Drawer, Form, Input, InputNumber, Spin, Switch, Tag, Upload, message } from 'antd'
import type { UploadProps } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import {
  fetchAdDisplayAsset,
  fetchAdDisplayConfig,
  saveAdDisplayConfig,
  uploadAdDisplayImage,
  type AdDisplayConfig,
} from '@/api/adPromotion'
import { getAdPromotionDescriptionKey } from './AdPromotionDescription'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'

/**
 * 廣告設置抽屜（銷售定價 · 卡片級）。
 *
 * 面板管三件事：
 * - 廣告銷售總開關：關閉後該廣告不對外銷售，商家 APP 與 PC 後台都看不到；
 * - APP 展示素材：廣告封面圖 / 廣告介紹圖 + 廣告宣傳語；新店廣告額外維護廣告示例圖；
 * - 排序：可直接輸入序號，與該位置的廣告互換（與卡片列表拖動等價，順序存服務端）。
 *
 * 面板默認只讀；點底部「編輯」才進入修改模式（無編輯權限的人只有「關閉」）。
 * 配置真源是後端 biz_ad_display_config：開關、封面/介紹圖 object_key、宣傳語、最後修改人/時間都落庫；
 * 停售裁決由服務端在取定價與下單接口執行，前端狀態只是體驗層。
 */

/** 配置目標：type + channel 就是 biz_ad_display_config 的唯一鍵，name 只用於標題展示 */
export interface AdDisplayTarget {
  /** 廣告類型（AlgorithmType） */
  type: number
  /** 展示名（銷售定價的類型標籤，隨界面語言變化） */
  name: string
  /** 業務頻道：1=外賣到家 2=團購到店，與銷售定價 Tab、APP channel 同口徑 */
  channel: number
}

interface Props {
  /** 當前配置的卡片；為 null 時不渲染 */
  target: AdDisplayTarget | null
  onClose: () => void
  /** 當前卡片在本 Tab 卡片列表中的序位（1 起）；未傳時不渲染排序控件 */
  orderIndex?: number
  /** 本 Tab 的卡片總數（排序序號上限） */
  orderTotal?: number
  /** 是否有編輯權限；面板默認只讀，true 時底部才出現「編輯」入口 */
  editable?: boolean
  /** 保存成功回調：父頁面刷新卡片停售態用 */
  onSaved?: (config: AdDisplayConfig) => void
  /** 排序序號改動（1 起）；父頁面負責與目標位置的卡片互換 */
  onOrderChange?: (rank: number) => void
}

/** 圖片槽位：順序與圖序一致（圖1 / 圖2 / 圖5） */
const IMAGE_SLOTS = [
  { key: 'coverImg', labelKey: 'recommend.adDisplay.coverImgLabel', hintKey: 'recommend.adDisplay.coverImgHint' },
  { key: 'introImg', labelKey: 'recommend.adDisplay.introImgLabel', hintKey: 'recommend.adDisplay.introImgHint' },
  { key: 'exampleImg', labelKey: 'recommend.adDisplay.exampleImgLabel', hintKey: 'recommend.adDisplay.exampleImgHint' },
] as const

type ImageKey = (typeof IMAGE_SLOTS)[number]['key']

interface ImageState {
  /** 後端 object_key；空表示未配置 */
  objectKey?: string
  /** 本地預覽地址（blob 或 object URL） */
  previewUrl?: string
}

const EMPTY_IMAGES: Record<ImageKey, ImageState> = { coverImg: {}, introImg: {}, exampleImg: {} }

export default function AdDisplayConfigDrawer({
  target,
  onClose,
  orderIndex,
  orderTotal,
  editable = true,
  onSaved,
  onOrderChange,
}: Props) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [enabled, setEnabled] = useState(true)
  const [slogan, setSlogan] = useState('')
  const [images, setImages] = useState<Record<ImageKey, ImageState>>(EMPTY_IMAGES)
  const [rank, setRank] = useState(orderIndex ?? 1)
  const [updatedBy, setUpdatedBy] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  /** 已落库的基线值：取消编辑时回滚到这一份 */
  const [baseSlogan, setBaseSlogan] = useState('')
  const baseImagesRef = useRef<Record<ImageKey, ImageState>>(EMPTY_IMAGES)
  /** 本次會話產生的 object URL，切換卡片/卸載時回收，避免內存洩漏 */
  const objectUrlsRef = useRef<string[]>([])

  const revokeObjectUrls = () => {
    objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url))
    objectUrlsRef.current = []
  }

  // 切換卡片時重新拉配置；組件卸載時回收預覽地址
  useEffect(() => {
    let cancelled = false
    revokeObjectUrls()
    setImages(EMPTY_IMAGES)
    setSlogan('')
    setEnabled(true)
    setRank(orderIndex ?? 1)
    setEditing(false)
    setUpdatedBy(null)
    setUpdatedAt(null)
    if (!target) return () => { cancelled = true }
    setLoading(true)
    fetchAdDisplayConfig(target.type, target.channel)
      .then(async config => {
        if (cancelled) return
        setEnabled(config.salesEnabled !== false)
        const text = config.slogan ?? cardText(target.type)
        setSlogan(text)
        setBaseSlogan(text)
        setUpdatedBy(config.updatedBy ?? null)
        setUpdatedAt(config.updatedAt ?? null)
        // 圖片走受控接口取字節（接口需鑒權，不能直接塞 <img src>）
        const entries = await Promise.all(IMAGE_SLOTS.map(async slot => {
          const objectKey = config[slot.key]
          if (!objectKey) return [slot.key, {}] as const
          try {
            const blob = await fetchAdDisplayAsset(objectKey)
            const url = URL.createObjectURL(blob)
            objectUrlsRef.current.push(url)
            return [slot.key, { objectKey, previewUrl: url }] as const
          } catch {
            return [slot.key, { objectKey }] as const
          }
        }))
        if (cancelled) return
        const next = Object.fromEntries(entries) as Record<ImageKey, ImageState>
        baseImagesRef.current = next
        setImages(next)
      })
      .catch(() => { /* 靜默請求：錯誤由統一攔截器提示，面板保持默認值 */ })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.type, target?.channel])

  useEffect(() => () => revokeObjectUrls(), [])

  const canSort = (orderTotal ?? 0) > 0

  /**
   * 卡片现有的两行文案（廣告宣傳語就是卡片上的文字）：
   * 未单独配置宣传语时预填它，运营在此基础上改完保存即可。
   */
  const cardText = (type: number) => {
    const key = getAdPromotionDescriptionKey(type)
    if (!key) return ''
    const text = t(key)
    return text === key ? '' : text
  }

  /** 上傳：先落對象存儲拿 object_key，再用本地文件做即時預覽 */
  const handleUpload = (slotKey: ImageKey): UploadProps['customRequest'] => async options => {
    const file = options.file as File
    try {
      const { objectKey } = await uploadAdDisplayImage(file)
      const previewUrl = URL.createObjectURL(file)
      objectUrlsRef.current.push(previewUrl)
      setImages(prev => ({ ...prev, [slotKey]: { objectKey, previewUrl } }))
      options.onSuccess?.({})
    } catch (error) {
      options.onError?.(error as Error)
    }
  }

  /** 取消編輯：丟棄本次改動，回到只讀（以已落庫的基線為準） */
  const handleCancelEdit = () => {
    setEditing(false)
    setRank(orderIndex ?? 1)
    setSlogan(baseSlogan)
    setImages(baseImagesRef.current)
  }

  const handleSave = async () => {
    if (!target) return
    setSaving(true)
    try {
      const saved = await saveAdDisplayConfig(target.type, target.channel, {
        salesEnabled: enabled,
        coverImg: images.coverImg.objectKey ?? null,
        introImg: images.introImg.objectKey ?? null,
        exampleImg: images.exampleImg.objectKey ?? null,
        slogan: slogan.trim() || null,
      })
      setEnabled(saved.salesEnabled !== false)
      const savedText = saved.slogan ?? cardText(target.type)
      setSlogan(savedText)
      setBaseSlogan(savedText)
      baseImagesRef.current = images
      setUpdatedBy(saved.updatedBy ?? null)
      setUpdatedAt(saved.updatedAt ?? null)
      setEditing(false)
      message.success(t('recommend.adDisplay.saved'))
      onSaved?.(saved)
      if (canSort && rank !== (orderIndex ?? rank)) onOrderChange?.(rank)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={!!target}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {target
            ? `${t('recommend.adDisplay.title')} · ${target.name}（${target.channel === 2 ? t('recommend.adDisplay.channelGroupBuy') : t('recommend.adDisplay.channelDelivery')}）`
            : t('recommend.adDisplay.title')}
          {editing
            ? <Tag color="blue">{t('recommend.adDisplay.editingTag')}</Tag>
            : <Tag color="default">{t('recommend.adDisplay.readOnlyTag')}</Tag>}
        </span>
      }
      width={520}
      onClose={onClose}
      destroyOnClose
      footer={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
            {!editable
              ? t('recommend.adDisplay.noPermissionHint')
              : editing
                ? t('recommend.adDisplay.editingHint')
                : t('recommend.adDisplay.readOnlyHint')}
          </span>
          <div style={{ display: 'flex', gap: 12 }}>
            {editing ? (
              <>
                <Button onClick={handleCancelEdit} disabled={saving}>{t('common.cancel')}</Button>
                <Button type="primary" loading={saving} onClick={handleSave}>{t('common.save')}</Button>
              </>
            ) : (
              <>
                {editable && (
                  <Button type="primary" onClick={() => setEditing(true)}>{t('common.edit')}</Button>
                )}
                <Button onClick={onClose}>{t('common.close')}</Button>
              </>
            )}
          </div>
        </div>
      }
    >
      <Spin spinning={loading}>
        <Form layout="vertical">
          {/* 1. 銷售總開關：卡片級最高優先級，關掉即整個廣告不對外銷售 */}
          <div
            style={{
              padding: '14px 16px',
              marginBottom: 20,
              borderRadius: 10,
              background: enabled ? 'var(--surface-1)' : 'var(--brand-soft)',
              border: `1px solid ${enabled ? 'var(--border-2)' : 'var(--brand)'}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>
                  {t('recommend.adDisplay.salesSwitchTitle')}
                </div>
                <div style={{ marginTop: 4, fontSize: 12, lineHeight: 1.6, color: 'var(--text-3)' }}>
                  {t('recommend.adDisplay.salesSwitchDesc')}
                </div>
              </div>
              <Switch
                checked={enabled}
                checkedChildren={t('recommend.adDisplay.switchOn')}
                unCheckedChildren={t('recommend.adDisplay.switchOff')}
                disabled={!editing}
                onChange={setEnabled}
                style={{ flex: 'none' }}
              />
            </div>
            {!enabled && (
              <Alert
                style={{ marginTop: 12 }}
                type="warning"
                showIcon
                message={t('recommend.adDisplay.offAlert')}
              />
            )}
          </div>

          {IMAGE_SLOTS.filter(slot => slot.key !== 'exampleImg' || target?.type === AlgorithmType.NEW_STORE_AD).map(slot => {
            const current = images[slot.key]
            return (
              <Form.Item key={slot.key} label={t(slot.labelKey)} extra={t(slot.hintKey)}>
                <Upload
                  listType="picture-card"
                  maxCount={1}
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={!editing}
                  customRequest={handleUpload(slot.key)}
                  fileList={current.objectKey
                    ? [{ uid: slot.key, name: t(slot.labelKey), status: 'done', url: current.previewUrl }]
                    : []}
                  onRemove={() => {
                    setImages(prev => ({ ...prev, [slot.key]: {} }))
                    return true
                  }}
                >
                  {!current.objectKey && (
                    <div>
                      <PlusOutlined />
                      <div style={{ marginTop: 8 }}>{t('recommend.adDisplay.upload')}</div>
                    </div>
                  )}
                </Upload>
              </Form.Item>
            )
          })}

          <Form.Item label={t('recommend.adDisplay.sloganLabel')} extra={t('recommend.adDisplay.sloganExtra')}>
            <Input.TextArea
              rows={2}
              maxLength={20}
              showCount
              disabled={!editing}
              value={slogan}
              onChange={e => setSlogan(e.target.value)}
              placeholder={t('recommend.adDisplay.sloganPlaceholder')}
            />
          </Form.Item>

          {canSort && (
            <Form.Item label={t('recommend.adDisplay.sortLabel')} extra={t('recommend.adDisplay.sortExtra')}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <InputNumber
                  min={1}
                  max={orderTotal}
                  value={rank}
                  disabled={!editing}
                  onChange={value => setRank(typeof value === 'number' ? value : rank)}
                  style={{ width: 96 }}
                />
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {t('recommend.adDisplay.sortRank', { rank, total: orderTotal })}
                </span>
              </div>
            </Form.Item>
          )}

          {/* 最後修改記錄：只讀與編輯模式都看得到 */}
          <div
            style={{
              marginTop: 4,
              paddingTop: 12,
              borderTop: '1px solid var(--border-2)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '4px 24px',
              fontSize: 12,
              color: 'var(--text-3)',
            }}
          >
            <span>{t('recommend.adDisplay.lastModifiedBy', { name: updatedBy || '—' })}</span>
            <span>{t('recommend.adDisplay.lastModifiedAt', { time: updatedAt || '—' })}</span>
          </div>
        </Form>
      </Spin>
    </Drawer>
  )
}

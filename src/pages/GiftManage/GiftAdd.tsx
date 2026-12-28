import { useState, useEffect, useMemo } from 'react'
import { Button, Form, Input, Select, InputNumber, Upload, message, Modal, Radio, Tag } from 'antd'
import { ArrowLeftOutlined, SendOutlined, PlusOutlined, ShopOutlined, GiftOutlined, ClockCircleOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import type { StoreItem } from '@/api/store'
import { fetchStoresByGroup } from '@/api/store'
import { applyGiftRecord } from '@/api/gift'
import { getSystemRuleValue } from '@/hooks/useSystemRules'
import { getBrandLabel } from '@/constants/brand'
import BrandTag from '@/components/BrandTag'
import {
  createGiftAdTypeOptionsByBusiness, GIFT_BUSINESS_VALUE, parseGiftBusinessTab,
} from './components/shared'

const { TextArea } = Input

/** 資產品牌只讀展示（受 Form 控制）：選擇門店後直接展示品牌標籤，無需單選 */
function BrandDisplay({ value, placeholder }: { value?: string; placeholder?: string }) {
  if (!value) {
    return <span style={{ color: '#8C8C8C', fontSize: 13 }}>{placeholder}</span>
  }
  return <BrandTag value={value} />
}

export default function GiftAdd() {
  const { t } = useTranslation('giftAdd')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [form] = Form.useForm()

  /** 廣告類型候选由下方「業務分類」联动，见 adTypeOptions */
  const [successVisible, setSuccessVisible] = useState(false)
  const [countdown, setCountdown] = useState(5)
  const [submitting, setSubmitting] = useState(false)
  const [submittedFlowNo, setSubmittedFlowNo] = useState('')
  /** 當前門店是否有多品牌需要用戶手動選擇 */
  const [needsBrandSelection, setNeedsBrandSelection] = useState(false)
  /** 門店支持的品牌列表（多品牌時供 Radio 單選） */
  const [storeBrandOptions, setStoreBrandOptions] = useState<{ label: string; value: string }[]>([])

  // 集团/门店数据
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  const [stores, setStores] = useState<StoreItem[]>([])
  const [selectedGroupId, setSelectedGroupId] = useState<number | undefined>()

  // 监控广告类型选择，动态读取规则配置
  const selectedAdType = Form.useWatch('adType', form) as string | undefined

  /**
   * 业务分类（外賣到家 / 團購到店）：唯一来源是列表页的业务 Tab（URL `?biz=`），
   * 表单不再提供选择控件——两处都能选必然出现「Tab 在团购、表单填外卖」的分裂口径。
   * <p>赠送天数与投流曝光次数按业务分别入账，商家端「到家商户通」只读外卖额度、
   * 「到店商户通」只读团购额度，因此发放侧的业务必须跟随入口。
   */
  const bizTab = parseGiftBusinessTab(searchParams.get('biz'))
  const businessType = GIFT_BUSINESS_VALUE[bizTab]
  const bizLabel = bizTab === 'groupBuy' ? t('waterfall:bizGroupBuy') : t('waterfall:bizDelivery')
  const bizFieldLabel = t('bizType')
  const adTypeOptions = createGiftAdTypeOptionsByBusiness(t, bizTab)

  /** 投流廣告賣的是曝光次數：贈送名額口徑為「贈送曝光次數」，其餘廣告類型仍為「贈送天數」 */
  const isTrafficAd = selectedAdType === 'traffic_ad'

  /** 当前广告类型是否需要审批 */
  const needApproval = useMemo(() => {
    if (!selectedAdType) return true
    const key = `gift_approval_${selectedAdType}`
    return getSystemRuleValue<boolean>(key) ?? true
  }, [selectedAdType])

  /** 当前广告类型的赠送限制天数（0=不限，默认365） */
  const giftMaxDays = useMemo(() => {
    if (!selectedAdType) return 365
    const key = `gift_limit_${selectedAdType}`
    return getSystemRuleValue<number>(key) || 365
  }, [selectedAdType])

  // 從 URL 參數判斷是否為贈送模式
  const isGiftMode = searchParams.get('mode') === 'gift'
  const presetGroupId = searchParams.get('group')
  const presetStoreId = searchParams.get('store')

  // 加载集团下拉
  useEffect(() => {
    fetchAllMerchantGroups()
      .then(setGroups)
      .catch(() => message.error(t('loadGroupFailed')))
  }, [])

  // 贈送模式：预选集团和门店
  useEffect(() => {
    if (isGiftMode && presetGroupId) {
      const gid = Number(presetGroupId)
      setSelectedGroupId(gid)
      form.setFieldsValue({ groupId: gid })

      // 加载该集团下的门店
      fetchStoresByGroup(gid)
        .then((storeList) => {
          setStores(storeList)
          if (presetStoreId) {
            form.setFieldsValue({ storeId: Number(presetStoreId) })
          }
        })
        .catch(() => setStores([]))

      // 设置品牌和广告类型
      const brandParam = searchParams.get('brand')
      const adTypeParam = searchParams.get('adType')
      if (brandParam) form.setFieldsValue({ brand: brandParam })
      if (adTypeParam) form.setFieldsValue({ adType: adTypeParam })
    }
  }, [isGiftMode, presetGroupId, presetStoreId, searchParams, form])

  // 集团选择变化时加载门店（品牌随门店自动带出，切换集团后同步清空）
  useEffect(() => {
    if (selectedGroupId && !isGiftMode) {
      fetchStoresByGroup(selectedGroupId)
        .then(setStores)
        .catch(() => setStores([]))
      form.setFieldsValue({ storeId: undefined, brand: undefined })
    }
  }, [selectedGroupId, isGiftMode, form])

  /** 選擇門店後自動帶出資產品牌（多品牌時需用戶手動選擇） */
  const handleStoreChange = (storeId?: number) => {
    const store = stores.find(s => s.id === storeId)
    const brandStr = store?.brand || ''
    const brands = brandStr.split(',').map(b => b.trim()).filter(Boolean)
    if (brands.length > 1) {
      // 門店同時屬於多個品牌，讓用戶單選
      setNeedsBrandSelection(true)
      setStoreBrandOptions(brands.map(b => ({
        label: getBrandLabel(b) || b,
        value: b,
      })))
      form.setFieldsValue({ brand: undefined })
    } else {
      setNeedsBrandSelection(false)
      setStoreBrandOptions([])
      form.setFieldsValue({ brand: brands[0] })
    }
  }

  // 倒計時邏輯
  useEffect(() => {
    if (!successVisible) return
    if (countdown <= 0) {
      setSuccessVisible(false)
      navigate('/gift-detail')
      return
    }
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [successVisible, countdown, navigate])

  const handleBack = () => {
    navigate(-1)
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      setSubmitting(true)

      // 校验逻辑已迁移至规则配置「限制天數」，由表單 max 校驗控制

      // 处理凭证文件（目前仅前端占位，实际上传需要文件上传服务）
      const certificateFiles = form.getFieldValue('certificate') || []
      const credentials = certificateFiles.map((f: { name?: string }) => f.name || '').filter(Boolean)

      const group = groups.find(g => g.id === values.groupId)
      const store = stores.find(s => s.id === values.storeId)
      const adLabel = adTypeOptions.find(o => o.value === values.adType)?.label || values.adType

      // ====== 二次確認彈窗 ======
      Modal.confirm({
        title: t('confirmSubmit'),
        icon: (
          <span className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></span>
        ),
        centered: true,
        className: 'custom-confirm-modal',
        width: 520,
        okText: t('common:confirmSubmit'),
        cancelText: t('common:cancel'),
        content: (
          <div>
            <div className="confirm-info-card">
              <div className="confirm-info-row">
                <span className="confirm-info-label">{t('common:colGroupName')}</span>
                <span className="confirm-info-value">{group?.groupName || '-'}</span>
              </div>
              <div className="confirm-info-row">
                <span className="confirm-info-label">{t('common:colStoreName')}</span>
                <span className="confirm-info-value">{store?.storeName || '-'}</span>
              </div>
              <div className="confirm-info-row">
                <span className="confirm-info-label">{t('adType')}</span>
                <span className="confirm-info-value">{adLabel}</span>
              </div>
              {/* 業務分類：额度分业务入账，审批人必须看到发往哪一侧才能判断合理性 */}
              <div className="confirm-info-row">
                <span className="confirm-info-label">{bizFieldLabel}</span>
                <span className="confirm-info-value">{bizLabel}</span>
              </div>
              <div className="confirm-info-row">
                <span className="confirm-info-label">{isTrafficAd ? '贈送曝光次數' : t('giftDays')}</span>
                <span className="confirm-info-value highlight">{values.giftDays} {isTrafficAd ? '次' : t('dayUnit')}</span>
              </div>
              <div className="confirm-info-row">
                <span className="confirm-info-label">{t('validDays')}</span>
                <span className="confirm-info-value">{values.validDays} {t('dayUnit')}</span>
              </div>
            </div>
            {!needApproval && (
              <div style={{
                marginTop: 12, padding: '10px 14px', borderRadius: 8,
                background: 'linear-gradient(135deg, #FFF1F0, #FFFAF0)',
                border: '1.5px solid #FF7A45',
                fontSize: 13, color: '#CF1322', lineHeight: 1.6, fontWeight: 500,
              }}>
                ⚡ 當前贈送審批流程已停用，確認後將直接贈送到賬，無需審批。
              </div>
            )}
          </div>
        ),
        onOk: async () => {
          try {
            // 统一提交到后端：是否需审批、额度何时入账均由服务端裁决。
            // 不再写 localStorage：那只会在提交人自己浏览器里生成一个生产库根本不存在的流程号，
            // 被指定的节点审批人在审批中心永远看不到（生产事件 ZS202612250000）。
            const result = await applyGiftRecord({
              groupId: values.groupId,
              storeId: values.storeId,
              brand: values.brand,
              adType: values.adType,
              businessType,
              giftDays: values.giftDays,
              validDays: values.validDays,
              reason: values.reason,
              credentials,
            })
            // 后端判定无需审批时没有流程号，成功弹窗自动切到「直接入賬」文案
            setSubmittedFlowNo(result.needApproval ? result.flowNo || '' : '')
            setCountdown(5)
            // 等待確認彈窗完全關閉後再顯示成功彈窗
            setTimeout(() => setSuccessVisible(true), 350)
          } catch (err: unknown) {
            message.error(err instanceof Error && err.message ? err.message : t('submitFailed'))
          }
        },
      })
    } catch (_err: unknown) {
      if (_err && typeof _err === 'object' && 'errorFields' in _err) return
      message.error(t('submitFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="content-area">
      {/* ====== 頁面頭部 ====== */}
      <div style={{
        position: 'relative', background: '#fff', marginBottom: 16,
        borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
        overflow: 'hidden',
      }}>
        <div style={{
          height: 3,
          background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
          backgroundSize: '200% 100%',
          animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{
          padding: '16px 24px', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack}
              style={{
                backgroundColor: '#E8720C', borderColor: '#E8720C',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}>{t('common:back')}</Button>
            <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#1890ff' }}>
                {isGiftMode ? t('giftAdDays') : t('addGift')}
              </h2>
              <Tag style={{ fontSize: 11, color: '#722ED1', borderColor: '#722ED1' }}>{t('approvalCenter:typeGift')}</Tag>
              {/* 業務分類只读展示：口径来自列表 Tab，本页不再给第二处入口，仅告知额度发往哪一侧 */}
              <Tag style={{ fontSize: 11, color: bizTab === 'groupBuy' ? '#CF1322' : '#E8720C', borderColor: bizTab === 'groupBuy' ? '#CF1322' : '#E8720C' }}>
                {bizFieldLabel}：{bizLabel}
              </Tag>
              {isGiftMode && (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '3px 12px', background: '#FFF7E6',
                  border: '1px solid #FFD591', borderRadius: 4,
                  fontSize: 13, color: '#E8720C', fontWeight: 500,
                }}>
                  <GiftOutlined />
                  {t('giftMode')}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical">
      {/* ====== 集團與門店選擇 ====== */}
      <div style={{ border: '1px solid #e8eaed', borderRadius: 8, background: '#fff', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
          <div style={{ width: 28, height: 28, borderRadius: 6, background: '#e6f7ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ShopOutlined style={{ fontSize: 14, color: '#1890ff' }} />
          </div>
          <span style={{ fontSize: 15, fontWeight: 600, color: '#262626' }}>{t('groupStoreSelection')}</span>
          <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0 24px' }}>
          <Form.Item
            label={t('groupIdName')}
            name="groupId"
            rules={[{ required: true, message: t('selectGroup') }]}
          >
            {isGiftMode ? (
              <Select
                disabled
                showSearch
                optionFilterProp="label"
                options={groups.map(g => ({
                  label: `${g.groupCode} - ${g.groupName}`,
                  value: g.id,
                }))}
              />
            ) : (
              <Select
                showSearch
                allowClear
                placeholder={t('searchGroupIdName')}
                optionFilterProp="label"
                onChange={(v) => setSelectedGroupId(v)}
                options={groups.map(g => ({
                  label: `${g.groupCode} - ${g.groupName}`,
                  value: g.id,
                }))}
              />
            )}
          </Form.Item>

          <Form.Item
            label={t('storeIdName')}
            name="storeId"
            rules={[{ required: true, message: t('selectStore') }]}
          >
            {isGiftMode ? (
              <Select
                disabled
                showSearch
                optionFilterProp="label"
                options={stores.map(s => ({
                  label: `${s.storeCode} - ${s.storeName}`,
                  value: s.id,
                }))}
              />
            ) : (
              <Select
                showSearch
                allowClear
                placeholder={t('selectGroupFirst')}
                optionFilterProp="label"
                disabled={!selectedGroupId}
                onChange={handleStoreChange}
                options={stores.map(s => ({
                  label: `${s.storeCode} - ${s.storeName}`,
                  value: s.id,
                }))}
              />
            )}
          </Form.Item>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.storeId !== cur.storeId}
          >
            {() => (
              <Form.Item
                label={t('common:brand')}
                name="brand"
                rules={[{ required: true, message: needsBrandSelection ? t('selectBrand') : t('selectStoreFirst') }]}
              >
                {needsBrandSelection ? (
                  <Radio.Group optionType="button" buttonStyle="solid">
                    {storeBrandOptions.map(opt => (
                      <Radio.Button key={opt.value} value={opt.value}>{opt.label}</Radio.Button>
                    ))}
                  </Radio.Group>
                ) : (
                  <BrandDisplay placeholder={t('selectStoreFirst')} />
                )}
              </Form.Item>
            )}
          </Form.Item>
        </div>
      </div>

      {/* ====== 贈送配置 ====== */}
      <div style={{ border: '1px solid #e8eaed', borderRadius: 8, background: '#fff', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
          <div style={{ width: 28, height: 28, borderRadius: 6, background: '#fff7e6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ClockCircleOutlined style={{ fontSize: 14, color: '#fa8c16' }} />
          </div>
          <span style={{ fontSize: 15, fontWeight: 600, color: '#262626' }}>{t('giftConfig')}</span>
          <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
          <span style={{ fontSize: 12, color: '#8C6D1F' }}>
            {isTrafficAd
              ? '📋 提交後將進入審批中心，審核通過後系統自動為商戶增加對應廣告曝光次數。'
              : t('approvalTip')}
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0 24px' }}>
          <Form.Item
            label={t('adType')}
            name="adType"
            rules={[{ required: true, message: t('selectAdType') }]}
          >
            <Select
              placeholder={t('selectAdType')}
              options={adTypeOptions}
              disabled={isGiftMode}
            />
          </Form.Item>

          <Form.Item
            label={isTrafficAd ? '贈送曝光次數' : t('giftDays')}
            name="giftDays"
            rules={[{ required: true, message: isTrafficAd ? '請輸入贈送曝光次數' : t('inputGiftDays') }]}
          >
            <InputNumber
              placeholder={isTrafficAd ? '請輸入贈送曝光次數' : t('inputGiftDays')}
              min={1}
              max={isTrafficAd ? Math.max(giftMaxDays, 100000) : giftMaxDays}
              style={{ width: '100%' }}
              addonAfter={isTrafficAd ? '次' : t('dayUnit')}
            />
          </Form.Item>

          <Form.Item
            label={t('validDays')}
            name="validDays"
            rules={[{ required: true, message: t('inputValidDays') }]}
          >
            <InputNumber
              placeholder={t('inputValidDays')}
              min={1}
              max={730}
              style={{ width: '100%' }}
              addonAfter={t('dayUnit')}
            />
          </Form.Item>
        </div>

        <Form.Item
          label={t('giftReason')}
          name="reason"
          rules={[{ required: true, message: t('inputGiftReason') }]}
        >
          <TextArea
            placeholder={t('reasonPlaceholder')}
            rows={5}
            maxLength={500}
            showCount
          />
        </Form.Item>

        <Form.Item
          label={t('certificate')}
          name="certificate"
          required
          rules={[{
            validator: (_, _value) => {
              const fileList = form.getFieldValue('certificate')
              if (!fileList || (Array.isArray(fileList) && fileList.length === 0)) {
                return Promise.reject(new Error(t('uploadCert')))
              }
              return Promise.resolve()
            }
          }]}
        >
          <Upload
            beforeUpload={() => false}
            maxCount={5}
            accept=".png,.jpg,.webp,.jpeg,.pdf"
            listType="picture-card"
            onChange={({ fileList }) => {
              form.setFieldsValue({ certificate: fileList })
              form.validateFields(['certificate'])
            }}
          >
            <div>
              <PlusOutlined style={{ fontSize: 20, color: '#8C8C8C' }} />
              <div style={{ marginTop: 8, fontSize: 12, color: '#8C8C8C' }}>{t('uploadCertBtn')}</div>
            </div>
          </Upload>
        </Form.Item>
        <div style={{ fontSize: 12, color: '#8C8C8C', marginTop: -16 }}>
          {t('certFormatTip')}
        </div>
      </div>
      </Form>

      {/* 底部操作按鈕（取消/提交申請） */}
      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button
          type="primary"
          icon={<SendOutlined />}
          onClick={handleSubmit}
          loading={submitting}
        >
          {t('submitApply')}
        </Button>
      </div>

      {/* ====== 提交成功彈窗 ====== */}
      {successVisible && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000,
        }}>
          <div style={{
            background: '#fff', borderRadius: 12, padding: '32px 28px',
            width: 400, textAlign: 'center',
            boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
          }}>
            <div style={{
              width: 64, height: 64, margin: '0 auto 20px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #52C41A, #73D13D)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(82,196,26,0.3)',
            }}>
              <span style={{ fontSize: 32, color: '#fff' }}>✓</span>
            </div>
            <h3 style={{ fontSize: 18, fontWeight: 600, color: '#262626', marginBottom: 12 }}>
              {t('submitSuccess')}
            </h3>
            <p style={{ fontSize: 14, color: '#595959', lineHeight: 1.8, marginBottom: 24 }}>
              {submittedFlowNo ? (
                <>
                  {t('flowNo')}：<span style={{ color: '#E8720C', fontWeight: 600 }}>{submittedFlowNo}</span><br />
                  {t('approvalProgressTip')}
                </>
              ) : (
                t('directSuccessTip')
              )}
            </p>
            <Button
              type="primary"
              size="large"
              onClick={() => navigate('/gift-detail')}
              style={{ minWidth: 120, height: 40, borderRadius: 8 }}
            >
              {t('backToList')}{countdown > 0 && ` (${countdown}s)`}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

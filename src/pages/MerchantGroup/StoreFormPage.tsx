/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 门店新增 / 编辑独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 模块卡片（基礎信息/門店信息/經營配置/證照信息）+ .form-footer。
 * 字段语义对齐源系统：主業務類型单选（到家/到店/未入駐商家）+ 業務開通多选（美食外送/超市百貨/團購到店）、
 * 所屬品牌多选（含「其他」）、門店分組 A~F、門店貨幣、老闆聯繫電話/經緯度、证照信息。
 * 第一阶段：既有字段走现有门店接口保存；门店分组/币种/电话/经纬度/证照为界面字段，第二阶段随迁移入库。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Select, Checkbox, Radio, TreeSelect, Upload, message } from 'antd'
import type { TreeSelectProps } from 'antd'
import type { UploadFile } from 'antd'
import {
  ArrowLeftOutlined, SaveOutlined, ShopOutlined, IdcardOutlined,
  PictureOutlined, ToolOutlined,
} from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { StoreItem, StorePayload } from '@/api/store'
import { createStore, updateStore } from '@/api/store'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import { SETTLE_STATUS } from '@/api/merchantSettlement'
import { STORE_CATEGORY_OPTIONS } from '@/constants/storeCategory'
import { groupbuyCategoryApi, groupbuyDistrictApi, groupbuyFacilityApi } from '@/api/groupbuyStore'
import type { GroupbuyCategoryItem, GroupbuyDistrictItem, GroupbuyFacilityItem } from '@/api/groupbuyStore'
import { REGION_TREE_DATA } from '@mftb/contracts/recommendConstants'
import { useTranslation } from 'react-i18next'

/** 品牌选项（源系统：mFood / 閃蜂 / 其他；品牌名不翻译） */
const BRAND_OPTIONS = [
  { labelKey: 'brandFlashBee', value: 'flashBee' },
  { labelKey: 'brandMFood', value: 'mFood' },
  { labelKey: 'brandOther', value: 'other' },
]
/** 品牌选项里已知的码值；其余品牌值在编辑态归入「其他」并回填名称 */
const KNOWN_BRAND_VALUES = ['flashBee', 'mFood']

/** 業務開通頻道碼值：1＝美食外送、2＝超市百貨（互斥）、3＝團購到店 */
const CHANNEL_OPTIONS = [
  { labelKey: 'bizFoodDelivery', value: '1' },
  { labelKey: 'bizSupermarket', value: '2' },
  { labelKey: 'bizGroupBuy', value: '3' },
]
/** 时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜 */
const STORE_PERIOD_VALUES = [1, 2, 3, 4, 5] as const

const parseChannels = (value?: string | null) => (value ?? '').split(',').map(item => item.trim()).filter(Boolean)

/** 經緯度输入为字符串：空串不提交（null）；非数字返回 null，由提交前校验拦截。 */
const toCoordinate = (value?: string): number | null => {
  if (!value || !value.trim()) return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/** 门店分组选项（源系统 A~F 六档） */
const STORE_GROUP_OPTIONS = ['A', 'B', 'C', 'D', 'E', 'F'].map(v => ({ label: v, value: v }))

/**
 * 门店等级（单选）：大KA / 充值大户 / A~E 级，与算法配置的门店等级同一口径。
 * 沿用后端整型列：1=大KA 2=充值大户 3=A级 4=B级 5=C级 6=D级 7=E级
 * （原 Lv.1~Lv.5 的语义已作废，存量值在第二阶段随迁移清理）。
 */
const STORE_LEVEL_OPTIONS = [
  { value: 1, labelKey: 'storeLevelKa' },
  { value: 2, labelKey: 'storeLevelRecharge' },
  { value: 3, labelKey: 'storeLevelA' },
  { value: 4, labelKey: 'storeLevelB' },
  { value: 5, labelKey: 'storeLevelC' },
  { value: 6, labelKey: 'storeLevelD' },
  { value: 7, labelKey: 'storeLevelE' },
]

/** 门店币种（多币种决策：澳門幣/港幣/人民幣） */
const CURRENCY_OPTIONS = [
  { labelKey: 'currencyMOP', value: 'MOP' },
  { labelKey: 'currencyHKD', value: 'HKD' },
  { labelKey: 'currencyCNY', value: 'CNY' },
]

/** 证照信息：图片类（源系统多为图片粘贴上传） */
const LICENSE_IMAGE_FIELDS = [
  { name: 'licenseBusiness', labelKey: 'licenseBusiness' },
  { name: 'licenseM1M8', labelKey: 'licenseM1M8' },
  { name: 'licenseQualification', labelKey: 'licenseQualification' },
  { name: 'licenseActivity', labelKey: 'licenseActivity' },
] as const

/** 证照信息：編號类（文本） */
const LICENSE_TEXT_FIELDS = [
  { name: 'hygieneNo', labelKey: 'licenseHygiene' },
  { name: 'regCertNo', labelKey: 'licenseRegCert' },
  { name: 'taxpayerNo', labelKey: 'licenseTaxpayer' },
] as const

/** 表单值：channels／mainBizType／时段为界面字段，提交时折算成后端 bizChannel 字符串；經緯度按字符串输入、提交时转数字。 */
interface StoreFormValues extends Omit<StorePayload, 'bizChannel' | 'brand' | 'storeGroup' | 'currency' | 'longitude' | 'latitude'> {
  /** 主業務類型（单选）：home 到家業務 / store 到店業務 / unsettled 未入駐商家 */
  mainBizType?: 'home' | 'store' | 'unsettled'
  /** 業務開通（多选频道码值） */
  channels?: string[]
  mainPeriod?: number
  secondaryPeriods?: number[]
  brand?: string[]
  /** 「其他」品牌名称 */
  brandOther?: string
  storeGroup?: string
  currency?: string
  bossPhone?: string
  settleContact?: string
  /** 门店状态：1=正常 2=已关闭 */
  storeStatus?: number
  /** 营业状态：1=营业中 2=休息中 */
  businessStatus?: number
  longitude?: string
  latitude?: string
}

export default function StoreFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<StoreFormValues>()
  const [loading, setLoading] = useState(false)
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  // 團購到店侧字典（商圈/門店分類/設施）：与门店主数据同页维护，避免开两个入口写同一行
  const [gbCategories, setGbCategories] = useState<GroupbuyCategoryItem[]>([])
  const [gbDistricts, setGbDistricts] = useState<GroupbuyDistrictItem[]>([])
  const [gbFacilities, setGbFacilities] = useState<GroupbuyFacilityItem[]>([])
  const [legacyConflict, setLegacyConflict] = useState(false)
  const [fileLists, setFileLists] = useState<Record<string, UploadFile[]>>({})
  /** 编辑前的入驻状态：申請中的门店在本页保存时不得被派生值覆盖（见 handleSubmit） */
  const [originSettleStatus, setOriginSettleStatus] = useState<number | undefined>(undefined)

  const mainBizType = Form.useWatch('mainBizType', form)
  const channels = Form.useWatch('channels', form) ?? []
  const brandValue = Form.useWatch('brand', form) ?? []
  /** 主／辅营时段仅在「開通美食外送」时出现 */
  const showPeriods = channels.includes('1')
  /** 未入駐商家不開通業務頻道 */
  const showChannels = mainBizType !== 'unsettled'

  const storePeriodOptions = [
    { label: t('periodBreakfast'), value: STORE_PERIOD_VALUES[0] },
    { label: t('periodLunch'), value: STORE_PERIOD_VALUES[1] },
    { label: t('periodAfternoonTea'), value: STORE_PERIOD_VALUES[2] },
    { label: t('periodDinner'), value: STORE_PERIOD_VALUES[3] },
    { label: t('periodLateNight'), value: STORE_PERIOD_VALUES[4] },
  ]
  const STORE_REGION_TREE = REGION_TREE_DATA.map(node => ({
    ...node,
    title: node.titleKey,
    selectable: false,
    children: (node.children ?? []).map((c: { titleKey: string } & Record<string, unknown>) => ({ ...c, title: c.titleKey })),
  }))

  // 加载集团下拉
  useEffect(() => {
    fetchAllMerchantGroups().then(setGroups).catch(() => message.error(t('loadGroupsFailed')))
  }, [])

  // 加载團購到店侧字典：失败不拦门店表单（一家门店仍可只改基础信息），只提示
  useEffect(() => {
    void (async () => {
      try {
        const [categories, districts, facilities] = await Promise.all([
          groupbuyCategoryApi.list(),
          groupbuyDistrictApi.list({ status: 1 }),
          groupbuyFacilityApi.list(),
        ])
        setGbCategories(categories)
        setGbDistricts(districts)
        setGbFacilities(facilities.filter(facility => facility.status === 1))
      } catch {
        message.warning(t('loadGroupbuyDictFailed'))
      }
    })()
  }, [t])

  // 编辑模式：列表页跳转时通过 navigate state 带入记录（第一阶段不新增详情查询接口）
  useEffect(() => {
    const record = (window.history.state?.usr?.record ?? null) as StoreItem | null
    if (isEdit && record) {
      const recordChannels = parseChannels(record.bizChannel)
      const recordBrands = record.brand ? record.brand.split(',').map(s => s.trim()).filter(Boolean) : []
      const unknownBrands = recordBrands.filter(b => !KNOWN_BRAND_VALUES.includes(b))
      setOriginSettleStatus(record.settleStatus)
      form.setFieldsValue({
        groupId: record.groupId,
        storeName: record.storeName,
        loginAccount: record.loginAccount,
        region: record.region ?? undefined,
        category: record.category ?? undefined,
        address: record.address ?? undefined,
        mainPeriod: record.mainPeriod ?? undefined,
        secondaryPeriods: record.secondaryPeriods ?? [],
        storeGroup: record.storeGroup ?? undefined,
        currency: record.currency ?? undefined,
        bossPhone: record.bossPhone ?? undefined,
        settleContact: record.settleContact ?? undefined,
        storeStatus: record.storeStatus ?? 1,
        businessStatus: record.businessStatus ?? 1,
        customDistrictId: record.customDistrictId ?? undefined,
        groupbuyCategoryId: record.groupbuyCategoryId ?? undefined,
        storeLevel: record.storeLevel ?? undefined,
        facilityIds: record.facilityIds ?? [],
        packageExpireDays: record.packageExpireDays ?? undefined,
        longitude: record.longitude != null ? String(record.longitude) : undefined,
        latitude: record.latitude != null ? String(record.latitude) : undefined,
        hygieneNo: record.hygieneNo ?? undefined,
        regCertNo: record.regCertNo ?? undefined,
        taxpayerNo: record.taxpayerNo ?? undefined,
        channels: recordChannels,
        mainBizType: recordChannels.includes('1') || recordChannels.includes('2')
          ? 'home'
          : recordChannels.includes('3') ? 'store' : 'unsettled',
        brand: [
          ...recordBrands.filter(b => KNOWN_BRAND_VALUES.includes(b)),
          ...(unknownBrands.length ? ['other'] : []),
        ],
        brandOther: unknownBrands.join(','),
      })
      setLegacyConflict(recordChannels.includes('1') && recordChannels.includes('2'))
    } else {
      form.resetFields()
      setLegacyConflict(false)
      setOriginSettleStatus(undefined)
    }
  }, [isEdit, form])

  const handleBack = () => navigate('/store-info-list')

  const handleSubmit = async () => {
    const values = await form.validateFields()
    setLoading(true)
    try {
      const {
        mainBizType: _mainBizType,
        channels: selectedChannels = [],
        mainPeriod,
        secondaryPeriods,
        brand,
        brandOther,
        longitude,
        latitude,
        ...rest
      } = values
      // 經緯度非数字不静默丢弃：直接报错让用户修正
      const lng = toCoordinate(longitude)
      const lat = toCoordinate(latitude)
      if ((longitude?.trim() && lng === null) || (latitude?.trim() && lat === null)) {
        message.error(t('coordinatesNumeric'))
        return
      }
      // 美食外送与超市百货互斥：存量违规组合按口径收敛为美食外送
      const normalized = selectedChannels.filter(c => c !== '2' || !selectedChannels.includes('1'))
      const brandList = (brand ?? []).map(b => (b === 'other' ? (brandOther?.trim() || 'other') : b))
      // 门店分组/币种/老闆電話/經緯度/证照編號已随 374 迁移入库，随接口一并提交
      // 入驻状态由「主業務類型」派生：选未入駐商家 → settle_status=2，否则 1（376 迁移）
      // 例外：申請中的门店（免登申请落库）在本页一律不传状态——否则保存基础信息会把
      // 「申請中」静默改成「已入驻/未入驻」，还顺手覆盖掉跟进人与跟进时间。改状态只能走商家入驻菜单。
      const payload: StorePayload = {
        ...rest,
        brand: brandList.join(','),
        bizChannel: normalized.join(','),
        mainPeriod: showPeriods ? mainPeriod : null,
        secondaryPeriods: showPeriods ? (secondaryPeriods ?? []) : [],
        longitude: lng,
        latitude: lat,
        settleStatus: originSettleStatus === SETTLE_STATUS.APPLYING
          ? undefined
          : (_mainBizType === 'unsettled' ? 2 : 1),
      }
      if (isEdit && editId) {
        await updateStore(Number(editId), payload)
        message.success(t('editSuccess'))
      } else {
        await createStore(payload)
        message.success(t('addSuccess'))
      }
      if (Object.values(fileLists).some(list => list.length > 0)) {
        message.info(t('licenseImageNotSaved'))
      }
      navigate('/store-info-list')
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  /** 模块卡片标题行（form-page-style §3） */
  const cardTitle = (icon: React.ReactNode, iconBg: string, iconColor: string, title: string, extra?: string, tag?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
      <div style={{
        width: 28, height: 28, borderRadius: 6, background: iconBg,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 14, color: iconColor, display: 'flex' }}>{icon}</span>
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
      {tag}
      <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
      {extra && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{extra}</span>}
    </div>
  )

  const cardStyle = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
  }

  /** 到店字典下拉选项：分类只允末级，非末级置为不可选（服务端也会拒） */
  const gbCategoryTreeData = (nodes: GroupbuyCategoryItem[]): NonNullable<TreeSelectProps['treeData']> =>
    nodes.map(node => ({
      title: node.nameZh,
      value: node.id,
      // 有子级即不可选：挂到中间层会让列表显示的分类路径不是商户真正的分类
      selectable: !node.children?.length,
      children: node.children?.length ? gbCategoryTreeData(node.children) : undefined,
    }))

  return (
    <div className="content-area">
      {/* 頁面頭部 */}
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
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: 'var(--shadow-btn-hover)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}>{t('common:back')}</Button>
            <div style={{ width: 1, height: 20, background: 'var(--border-3)' }} />
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
              {isEdit ? t('editStoreTitle') : t('addStoreTitle')}
            </h2>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical">
        {/* 基礎信息 */}
        <div style={cardStyle}>
          {cardTitle(<ShopOutlined />, 'var(--info-soft)', 'var(--info)', '基礎信息', '門店ID 由系統自動生成')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="groupId"
              label={t('searchGroupName')}
              rules={[{ required: true, message: t('groupSelectPlaceholder') }]}
            >
              <Select
                placeholder={t('groupSelectPlaceholder')}
                disabled={isEdit}
                showSearch
                optionFilterProp="label"
                options={groups.map(g => ({ label: `${g.groupCode} - ${g.groupName}`, value: g.id }))}
              />
            </Form.Item>
            <Form.Item name="brand" label={t('colBelongBrand')} rules={[{ required: true, message: t('brandPlaceholder') }]}>
              <Checkbox.Group options={BRAND_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
            </Form.Item>
            <Form.Item name="currency" label={t('storeCurrency')} tooltip={t('currencyTooltip')}>
              <Select placeholder={t('storeCurrencyPlaceholder')} options={CURRENCY_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
            </Form.Item>
          </div>
          {brandValue.includes('other') && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
              <Form.Item
                name="brandOther"
                label={t('brandOtherName')}
                rules={[{ required: true, message: t('brandOtherRequired') }]}
              >
                <Input placeholder={t('brandOtherPlaceholder')} />
              </Form.Item>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="mainBizType"
              label={t('mainBizType')}
              tooltip={t('mainBizTypeTooltip')}
              rules={[{ required: true, message: t('mainBizTypeRequired') }]}
            >
              <Radio.Group options={[
                { label: t('bizHome'), value: 'home' },
                { label: t('bizStore'), value: 'store' },
                { label: t('unsettledTitle'), value: 'unsettled' },
              ]} />
            </Form.Item>
            {showChannels && (
              <Form.Item
                name="channels"
                label={t('bizChannels')}
                extra={t('bizChannelExtra')}
                rules={[{ required: true, message: t('bizChannelRequired') }]}
              >
                <Checkbox.Group options={CHANNEL_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
              </Form.Item>
            )}
          </div>
          {legacyConflict && (
            <p style={{ fontSize: 12, color: 'var(--danger)' }}>{t('legacyChannelConflict')}</p>
          )}
        </div>

        {/* 門店信息 */}
        <div style={cardStyle}>
          {cardTitle(<IdcardOutlined />, 'var(--success-soft)', 'var(--success)', t('cardStoreInfo'))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="storeName"
              label={t('storeNameZh')}
              rules={[
                { required: true, message: t('storeNameRequired') },
                { max: 128, message: t('storeNameMax') },
              ]}
            >
              <Input placeholder={t('storeNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="storeNameEn" label={t('storeNameEn')}>
              <Input placeholder={t('nameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="storeGroup" label={t('colStoreGroup')} tooltip={t('storeGroupTooltip')}>
              <Select placeholder={t('storeGroupPlaceholder')} allowClear options={STORE_GROUP_OPTIONS} />
            </Form.Item>
            <Form.Item name="storeLevel" label={t('colStoreLevel')} tooltip={t('storeLevelTooltip')}>
              <Select
                placeholder={t('storeLevelPlaceholder')}
                allowClear
                options={STORE_LEVEL_OPTIONS.map(opt => ({ value: opt.value, label: t(opt.labelKey) }))}
              />
            </Form.Item>
            <Form.Item name="bossPhone" label={t('bossPhone')}>
              <Input placeholder={t('bossPhonePlaceholder')} />
            </Form.Item>
            <Form.Item name="settleContact" label={t('colContact')} tooltip={t('settleContactTooltip')}>
              <Input placeholder={t('contactPlaceholder')} maxLength={64} />
            </Form.Item>
            <Form.Item
              name="address"
              label={t('address')}
              rules={[{ max: 256, message: t('addressMax') }]}
            >
              <Input placeholder={t('addressPlaceholder')} />
            </Form.Item>
            <Form.Item label={t('coordinates')} style={{ marginBottom: 0 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Form.Item name="longitude" noStyle>
                  <Input placeholder={t('longitude')} />
                </Form.Item>
                <Form.Item name="latitude" noStyle>
                  <Input placeholder={t('latitude')} />
                </Form.Item>
              </div>
            </Form.Item>
          </div>
        </div>

        {/* 經營配置 */}
        <div style={cardStyle}>
          {cardTitle(<ToolOutlined />, 'var(--brand-soft)', 'var(--brand)', t('cardOperationConfig'), t('periodNote'))}
          {showPeriods && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16, marginBottom: 8 }}>
              <Form.Item name="mainPeriod" label={t('mainPeriod')} rules={[{ required: true, message: t('mainPeriodRequired') }]}>
                <Radio.Group options={storePeriodOptions} />
              </Form.Item>
              <Form.Item
                name="secondaryPeriods"
                label={t('secondaryPeriods')}
                dependencies={['mainPeriod']}
                extra={t('secondaryPeriodExtra')}
                rules={[({ getFieldValue }) => ({
                  validator: (_, value: number[] | undefined) => {
                    const list = value ?? []
                    if (list.length < 1) return Promise.reject(new Error(t('secondaryPeriodMin')))
                    if (list.length > 2) return Promise.reject(new Error(t('secondaryPeriodMax')))
                    if (list.includes(getFieldValue('mainPeriod'))) return Promise.reject(new Error(t('mainPeriodNoOverlap')))
                    return Promise.resolve()
                  },
                })]}
              >
                <Checkbox.Group options={storePeriodOptions} />
              </Form.Item>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item name="region" label={t('region')} tooltip={t('regionTooltip')}>
              <TreeSelect
                placeholder={t('regionPlaceholder')}
                allowClear
                showSearch
                treeNodeFilterProp="title"
                treeDefaultExpandAll
                treeData={STORE_REGION_TREE}
              />
            </Form.Item>
            <Form.Item name="category" label={t('storeCategory')} tooltip={t('storeCategoryTooltip')}>
              <Select
                placeholder={t('storeCategoryPlaceholder')}
                allowClear
                showSearch
                optionFilterProp="label"
                options={STORE_CATEGORY_OPTIONS}
              />
            </Form.Item>
            <Form.Item name="loginAccount" label={t('colLoginAccount')} rules={[{ max: 64, message: t('loginAccountMaxMsg') }]}>
              <Input placeholder={t('loginAccountPlaceholder')} />
            </Form.Item>
            <Form.Item name="storeStatus" label={t('colStoreStatus')} tooltip={t('storeStatusTooltip')}>
              <Radio.Group options={[
                { label: t('storeStatusNormal'), value: 1 },
                { label: t('storeStatusClosed'), value: 2 },
              ]} />
            </Form.Item>
            <Form.Item name="businessStatus" label={t('colBusinessStatus')} tooltip={t('businessStatusTooltip')}>
              <Radio.Group options={[
                { label: t('businessStatusOpen'), value: 1 },
                { label: t('businessStatusResting'), value: 2 },
              ]} />
            </Form.Item>
            <Form.Item name="customDistrictId" label={t('colCustomDistrict')} tooltip={t('customDistrictTooltip')}>
              <Select
                placeholder={t('customDistrictPlaceholder')}
                allowClear
                showSearch
                optionFilterProp="label"
                options={gbDistricts.map(district => ({
                  value: district.id,
                  label: `${district.city} · ${district.nameZh}`,
                }))}
              />
            </Form.Item>
            <Form.Item name="groupbuyCategoryId" label={t('colStoreCategoryGb')} tooltip={t('groupbuyCategoryTooltip')}>
              <TreeSelect
                placeholder={t('groupbuyCategoryPlaceholder')}
                allowClear
                treeDefaultExpandAll
                treeData={gbCategoryTreeData(gbCategories)}
              />
            </Form.Item>
            <Form.Item name="packageExpireDays" label={t('colPackageExpireDays')} tooltip={t('packageExpireTooltip')}>
              <InputNumber min={1} max={3650} style={{ width: '100%' }} placeholder={t('packageExpirePlaceholder')} addonAfter={t('dayUnit')} />
            </Form.Item>
            <Form.Item name="facilityIds" label={t('colFacilities')} tooltip={t('facilityTooltip')} style={{ gridColumn: 'span 2' }}>
              <Select
                mode="multiple"
                placeholder={t('facilityPlaceholder')}
                allowClear
                optionFilterProp="label"
                options={gbFacilities.map(facility => ({ value: facility.id, label: facility.nameZh }))}
              />
            </Form.Item>
          </div>
        </div>

        {/* 證照信息 */}
        <div style={cardStyle}>
          {cardTitle(<PictureOutlined />, 'var(--purple-soft)', 'var(--purple)', t('cardLicenseInfo'), t('licenseImageNote'))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
            {LICENSE_IMAGE_FIELDS.map(field => (
              <Form.Item key={field.name} label={t(field.labelKey)}>
                <Upload
                  listType="picture-card"
                  maxCount={1}
                  accept="image/*"
                  fileList={fileLists[field.name] ?? []}
                  beforeUpload={() => false}
                  onChange={({ fileList }) => setFileLists(prev => ({ ...prev, [field.name]: fileList }))}
                >
                  {(fileLists[field.name] ?? []).length === 0 && '+ 上傳'}
                </Upload>
              </Form.Item>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            {LICENSE_TEXT_FIELDS.map(field => (
              <Form.Item key={field.name} name={field.name} label={t(field.labelKey)}>
                <Input placeholder={t('licenseNoPlaceholder', { label: t(field.labelKey) })} />
              </Form.Item>
            ))}
          </div>
        </div>
      </Form>

      {/* 底部操作 */}
      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </div>
    </div>
  )
}

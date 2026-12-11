import { useEffect, useState } from 'react'
import { Modal, Form, Input, Select, message, TreeSelect, Checkbox, Radio } from 'antd'
import { useTranslation } from 'react-i18next'
import type { StoreItem, StorePayload } from '@/api/store'
import { createStore, updateStore } from '@/api/store'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import { STORE_CATEGORY_OPTIONS } from '@/constants/storeCategory'
import { REGION_TREE_DATA } from '@mftb/contracts/recommendConstants'

/** 所在区域树：在组件内翻译 titleKey */

/** 品牌选项（品牌名不翻译，由 BrandTag 组件处理） */
const BRAND_OPTIONS = [
  { label: '闪蜂', value: 'flashBee' },
  { label: 'mFood', value: 'mFood' },
]


/** 到家业务频道码值：1＝美食外卖、2＝超市百货（互斥，保存后不可修改）；到店业务固定为团购到店（3）。 */
const HOME_CHANNEL_VALUES = ['1', '2'] as const
const STORE_CHANNEL = '3'
/** 时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜（与后端 biz_store.main_period 一致） */
const STORE_PERIOD_VALUES = [1, 2, 3, 4, 5] as const
const parseChannels = (value?: string | null) => (value ?? '').split(',').map(item => item.trim()).filter(Boolean)

/** 表单值：bizTypes／homeChannel／时段为界面字段，提交时折算成后端现有的 bizChannel 字符串。 */
interface StoreFormValues extends Omit<StorePayload, 'bizChannel'> {
  bizTypes?: string[]
  homeChannel?: string
  mainPeriod?: number
  secondaryPeriods?: number[]
}

interface StoreEditModalProps {
  open: boolean
  editingRecord: StoreItem | null
  /** 从集团管理跳过来时预选的集团ID */
  presetGroupId?: number | null
  onClose: () => void
  onSuccess: () => void
}

export default function StoreEditModal({
  open, editingRecord, presetGroupId, onClose, onSuccess,
}: StoreEditModalProps) {
  const { t } = useTranslation('store')

  /** 选项文案走语言包；键一律写字面量（动态拼接的 key 不在 check:i18n 的引用解析射程内）。 */
  const homeChannelOptions = [
    { label: t('foodDeliveryChannel', { defaultValue: '美食外卖' }), value: HOME_CHANNEL_VALUES[0] },
    { label: t('supermarketChannel', { defaultValue: '超市百货' }), value: HOME_CHANNEL_VALUES[1] },
  ]
  const storePeriodOptions = [
    { label: t('periodBreakfast', { defaultValue: '早餐' }), value: STORE_PERIOD_VALUES[0] },
    { label: t('periodLunch', { defaultValue: '午餐' }), value: STORE_PERIOD_VALUES[1] },
    { label: t('periodTea', { defaultValue: '下午茶' }), value: STORE_PERIOD_VALUES[2] },
    { label: t('periodDinner', { defaultValue: '晚餐' }), value: STORE_PERIOD_VALUES[3] },
    { label: t('periodSupper', { defaultValue: '宵夜' }), value: STORE_PERIOD_VALUES[4] },
  ]

  /** 翻譯後的區域樹 */
  const STORE_REGION_TREE = REGION_TREE_DATA.map(node => ({
    ...node,
    title: t(`translation:${node.titleKey}`),
    selectable: false,
    children: (node.children ?? []).map((c: any) => ({ ...c, title: t(`translation:${c.titleKey}`) })),
  }))
  const [form] = Form.useForm<StoreFormValues>()
  const bizTypes = Form.useWatch('bizTypes', form) ?? []
  const homeChannel = Form.useWatch('homeChannel', form)
  const recordChannels = parseChannels(editingRecord?.bizChannel)
  const hasHome = recordChannels.includes('1') || recordChannels.includes('2')
  /** 主／辅营时段仅在「到家业务＝美食外卖」时出现；超市百货与纯到店门店不配置时段。 */
  const showPeriods = bizTypes.includes('home') && homeChannel === '1'
  const [legacyConflict, setLegacyConflict] = useState(false)
  const isEdit = !!editingRecord
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  const [groupsLoading, setGroupsLoading] = useState(false)

  // 加载集团列表
  useEffect(() => {
    if (open) {
      setGroupsLoading(true)
      fetchAllMerchantGroups()
        .then(setGroups)
        .catch(() => message.error(t('loadGroupFailed')))
        .finally(() => setGroupsLoading(false))
    }
  }, [open])

  useEffect(() => {
    if (open) {
      if (editingRecord) {
        form.setFieldsValue({
          groupId: editingRecord.groupId,
          storeName: editingRecord.storeName,
          loginAccount: editingRecord.loginAccount,
          region: editingRecord.region ?? undefined,
          category: editingRecord.category ?? undefined,
          address: editingRecord.address ?? undefined,
        })
        // 品牌改為多選（Checkbox），值為逗號分隔字符串
        form.setFieldValue('brand', editingRecord.brand ? editingRecord.brand.split(',').map(s => s.trim()).filter(Boolean) : [])
        // 业务频道拆成「主营业务类型（到家／到店）」＋「到家业务单选」；到店固定团购到店。
        const channels = parseChannels(editingRecord.bizChannel)
        form.setFieldValue('bizTypes', [channels.includes('1') || channels.includes('2') ? 'home' : undefined, channels.includes('3') ? 'store' : undefined].filter(Boolean) as string[])
        // 存量同时含 1 与 2 属违规组合：按口径收敛为美食外卖，并在界面提示。
        form.setFieldValue('homeChannel', channels.includes('1') ? '1' : channels.includes('2') ? '2' : undefined)
        setLegacyConflict(channels.includes('1') && channels.includes('2'))
        form.setFieldValue('mainPeriod', editingRecord.mainPeriod ?? undefined)
        form.setFieldValue('secondaryPeriods', editingRecord.secondaryPeriods ?? [])
      } else {
        form.resetFields()
        setLegacyConflict(false)
        if (presetGroupId) {
          form.setFieldValue('groupId', presetGroupId)
        }
      }
    }
  }, [open, editingRecord, presetGroupId, form])

  const handleOk = async () => {
    try {
      const values = await form.validateFields()
      const { bizTypes: types = [], homeChannel: home, mainPeriod, secondaryPeriods, ...rest } = values
      // 业务频道按「到家单选 + 到店固定」重组：互斥规则在此收口，不会再写回 1、2 同时存在的组合。
      const channels = [types.includes('home') ? home : undefined, types.includes('store') ? STORE_CHANNEL : undefined]
        .filter((item): item is string => Boolean(item))
      const payload: StorePayload = {
        ...rest,
        brand: Array.isArray(rest.brand) ? rest.brand.join(',') : rest.brand,
        bizChannel: channels.join(','),
        // 仅美食外卖门店带时段；其余门店后端会拒绝非空时段，这里显式清空。
        mainPeriod: showPeriods ? mainPeriod : null,
        secondaryPeriods: showPeriods ? (secondaryPeriods ?? []) : [],
      }
      if (isEdit && editingRecord) {
        await updateStore(editingRecord.id, payload)
        message.success(t('common:editSuccess'))
      } else {
        await createStore(payload)
        message.success(t('common:addSuccess'))
      }
      onSuccess()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
    }
  }

  return (
    <Modal
      title={isEdit ? t('editStoreTitle') : t('addStoreTitle')}
      open={open}
      onOk={handleOk}
      onCancel={onClose}
      okText={t('common:save')}
      cancelText={t('common:cancel')}
      width={560}
      destroyOnClose
    >
      <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
        <Form.Item
          name="groupId"
          label={t('groupLabel')}
          rules={[{ required: true, message: t('groupRequired') }]}
        >
          <Select
            placeholder={t('groupPlaceholder')}
            loading={groupsLoading}
            disabled={isEdit}
            showSearch
            optionFilterProp="label"
            options={groups.map(g => ({
              label: `${g.groupCode} - ${g.groupName}`,
              value: g.id,
            }))}
          />
        </Form.Item>
        {/* 門店ID 由系統自增生成，不可自主命名 */}
        <Form.Item label={t('storeIdLabel')}>
          <Input value={editingRecord?.storeCode} placeholder={t('storeIdAutoGen')} disabled />
        </Form.Item>
        <Form.Item
          name="storeName"
          label={t('storeNameLabel')}
          rules={[
            { required: true, message: t('storeNameRequired') },
            { max: 128, message: t('storeNameMax') },
          ]}
        >
          <Input placeholder={t('storeNamePlaceholder')} />
        </Form.Item>
        <Form.Item name="brand" label={t('common:brand')} rules={[{ required: true, message: t('brandRequired') }]}>
          <Checkbox.Group options={BRAND_OPTIONS} />
        </Form.Item>
        <Form.Item name="bizTypes" label={t('bizTypesLabel', { defaultValue: '主营业务类型' })} rules={[{ required: true, message: t('bizTypesRequired', { defaultValue: '请至少选择一个主营业务类型' }) }]}>
          <Checkbox.Group options={[
            // 到家业务一经保存不可修改；到店业务可后续追加。
            { label: t('homeBusinessLabel', { defaultValue: '到家业务' }), value: 'home', disabled: isEdit && hasHome },
            { label: t('storeBusinessLabel', { defaultValue: '到店业务' }), value: 'store' },
          ]} />
        </Form.Item>
        {bizTypes.includes('home') && (
          <Form.Item
            name="homeChannel"
            label={t('homeBusinessLabel', { defaultValue: '到家业务' })}
            rules={[{ required: true, message: t('homeBusinessRequired', { defaultValue: '请选择到家业务频道' }) }]}
            extra={isEdit
              ? t('homeBusinessLockedExtra', { defaultValue: '到家业务频道保存后不可修改；如需纠正请联系管理员走数据修正。' })
              : t('homeBusinessExclusiveExtra', { defaultValue: '美食外卖与超市百货互斥，二选一。' })}
          >
            <Radio.Group disabled={isEdit} options={homeChannelOptions} />
          </Form.Item>
        )}
        {bizTypes.includes('store') && (
          <Form.Item label={t('storeBusinessLabel', { defaultValue: '到店业务' })}>
            <Radio.Group value={STORE_CHANNEL} disabled options={[{ label: t('groupBuyChannel', { defaultValue: '团购到店' }), value: STORE_CHANNEL }]} />
          </Form.Item>
        )}
        {legacyConflict && (
          <p className="ant-form-item-explain">{t('legacyConflictHint', { defaultValue: '该门店存量业务频道同时包含美食外卖与超市百货（违规组合），保存时将按口径收敛为美食外卖。' })}</p>
        )}
        {showPeriods && (
          <>
            <Form.Item name="mainPeriod" label={t('mainPeriodLabel', { defaultValue: '主营时段' })} rules={[{ required: true, message: t('mainPeriodRequired', { defaultValue: '请选择主营时段' }) }]}>
              <Radio.Group options={storePeriodOptions} />
            </Form.Item>
            <Form.Item
              name="secondaryPeriods"
              label={t('secondaryPeriodsLabel', { defaultValue: '辅营时段' })}
              dependencies={['mainPeriod']}
              extra={t('secondaryPeriodsExtra', { defaultValue: '至少选择 1 个，最多选择 2 个；主营时段不可与辅营时段重复。' })}
              rules={[({ getFieldValue }) => ({
                validator: (_, value: number[] | undefined) => {
                  const list = value ?? []
                  if (list.length < 1) return Promise.reject(new Error(t('secondaryPeriodsMin', { defaultValue: '请至少选择 1 个辅营时段' })))
                  if (list.length > 2) return Promise.reject(new Error(t('secondaryPeriodsMax', { defaultValue: '辅营时段最多选择 2 个' })))
                  if (list.includes(getFieldValue('mainPeriod'))) return Promise.reject(new Error(t('secondaryPeriodsDup', { defaultValue: '主营时段不可与辅营时段重复' })))
                  return Promise.resolve()
                },
              })]}
            >
              <Checkbox.Group options={storePeriodOptions} />
            </Form.Item>
          </>
        )}
        {/* 所在區域=商圈：按澳門區域/氹仔區域树形分组展示，購買按商圈定價的廣告時跟隨門店 */}
        <Form.Item name="region" label={t('regionLabel')} tooltip={t('regionTooltip')}>
          <TreeSelect
            placeholder={t('regionPlaceholder')}
            allowClear
            showSearch
            treeNodeFilterProp="title"
            treeDefaultExpandAll
            treeData={STORE_REGION_TREE}
          />
        </Form.Item>
        {/* 門店品類：金字招牌「{品類}」標籤文案取此值（如 hotpot → 全澳火鍋熱門店鋪），不選則文案不帶品類 */}
        <Form.Item name="category" label={t('categoryLabel')} extra={t('categoryHint')}>
          <Select
            placeholder={t('categoryPlaceholder')}
            allowClear
            showSearch
            optionFilterProp="label"
            options={STORE_CATEGORY_OPTIONS}
          />
        </Form.Item>
        <Form.Item
          name="address"
          label={t('addressLabel')}
          rules={[{ max: 256, message: t('addressMax') }]}
        >
          <Input placeholder={t('addressPlaceholder')} />
        </Form.Item>
        <Form.Item
          name="loginAccount"
          label={t('loginAccountLabel')}
          rules={[{ max: 64, message: t('loginAccountMax') }]}
        >
          <Input placeholder={t('loginAccountPlaceholder')} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

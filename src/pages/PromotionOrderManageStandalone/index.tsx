import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import type { UIEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Table, Tag, Space, Select, Input, Button, Form, DatePicker, message, Popover, TreeSelect, Modal } from 'antd'
const { RangePicker } = DatePicker
import { SearchOutlined, ExportOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import BrandTag from '@/components/BrandTag'
import HelpPopover from '@/components/HelpPopover'
import TruncatedText from '../AdSales/TruncatedText'
import {
  summarizeStoreGroups,
} from '../AdSales/productStoreGroups'
import {
  promotionTargetCode,
  productCellOf,
  scopeCellOf,
  scopePanelProductsOf,
  seedColumnPrefsIfAbsent,
  storeDisplayLabel,
  type OrderRowModel,
  type ProductCellItem,
  type ScopeCellState,
  type ScopePanelProduct,
  type ScopePanelStore,
} from './orderListModel'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { AppType, RecommendChannel, Region } from '@mftb/contracts/recommendConstants'
import { fetchAdOrders, fetchAdOrderProductOptions, type AdOrder } from '@/api/adPromotion'
import { fetchStores } from '@/api/store'
import { SIGNBOARD_SCENARIOS, signboardScenarioMeta } from '../Recommend/signboardLabels'
import {
  OrderStatus,
  RecommendType,
  RECOMMEND_TYPE_ICON,
  SIGNBOARD_LABEL_CN,
  formatSignboardLabel,
  SKIN_TIER_CN,
  type BaseOrderItem,
  toBaseOrderItem,
  usePromotionOrderLabels,
  PromotionOrderPageHeader,
  createPurchaseContentRenderer,
} from '../_shared/promotion-order'

// 後端狀態 → 前端枚舉映射（Standalone 版本使用 6 狀態枚舉，後端僅返回 1-5）
const BACKEND_STATUS_MAP: Record<number, OrderStatus> = {
  1: OrderStatus.PENDING_PROMOTION,
  2: OrderStatus.PROMOTING,
  3: OrderStatus.PROMOTED,
  4: OrderStatus.REFUNDED,
  5: OrderStatus.CANCELLED,
}

/** 候选商品每页条数（与后端默认一致；后端上限 50） */
const PRODUCT_OPTION_PAGE_SIZE = 30

/** 金字招牌订单的展示场景集合；旧统计类无场景时不伪造场景。 */
function signboardScenariosOf(record: OrderRowModel): string[] {
  if (record.recommendType !== RecommendType.GOLDEN_SIGNBOARD) return []
  return [...new Set((record.labelDates ?? [])
    .map(item => item.scenario)
    .filter((scenario): scenario is string => !!scenario))]
}

function signboardScenarioText(record: OrderRowModel): string {
  return signboardScenariosOf(record)
    .map(scenario => signboardScenarioMeta(scenario)?.label ?? scenario)
    .join('、')
}

function signboardContentText(record: OrderRowModel): string {
  return (record.labelDates ?? [])
    .map(item => `${formatSignboardLabel(item.label, item.scenario)}：${item.dates.join('、')}`)
    .join(' | ')
}

function purchaseContentText(record: OrderRowModel): string {
  if (record.recommendType === RecommendType.GOLDEN_SIGNBOARD) return signboardContentText(record)
  if (record.purchaseDays?.length) return `${record.purchaseDays.length} 天：${record.purchaseDays.join('、')}`
  if (record.dateSlots?.length) {
    return record.dateSlots
      .map(group => `${group.date} ${group.region ?? ''} ${group.slots.join('、')}`.trim())
      .join(' | ')
  }
  if (record.mealSlots?.length) return record.mealSlots.join('、')
  if (record.trafficPackageName || record.trafficImpressions) {
    return record.trafficMode === 'custom'
      ? `自定義 · ${record.trafficImpressions ?? 0} 次曝光`
      : `${record.trafficPackageName ?? '-'} · ${record.trafficImpressions ?? 0} 次曝光`
  }
  return ''
}

function csvText(value: unknown): string {
  const text = value == null ? '' : String(value)
  const guarded = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text) ? `'${text}` : text
  return `"${guarded.replace(/"/g, '""')}"`
}

/** 下拉滚动续页合并：同编码只保留一份，避免服务端翻页边界处出现重复选项 */
function mergeProductOptions(
  prev: { label: string; value: string }[],
  next: { label: string; value: string }[],
) {
  const merged = [...prev]
  next.forEach(item => {
    if (!merged.some(option => option.value === item.value)) merged.push(item)
  })
  return merged
}

/** 後端訂單 → 列表行（复用共享轉換邏輯，保留团购展示需要的原始字段，覆蓋狀態映射） */
function toOrderItem(vo: AdOrder): OrderRowModel {
  const base = toBaseOrderItem(vo)
  return {
    ...base,
    // 多商品订单主表商品列为空，列表靠 productCount 区分「真的没商品」与「商品清单尚未下发」
    productCount: vo.productCount,
    // 逐商品摘要（含当前适用门店）：推廣商品与推廣範圍两列都依赖它，缺了只能标资料不全
    productSummaries: vo.productSummaries,
    status: BACKEND_STATUS_MAP[vo.status] ?? OrderStatus.PENDING_PROMOTION,
  }
}

/**
 * 商品列区块：商品ID 与商品名稱各占一行。
 * <p>团购的商品ID 与名称都长，拼在一行时名称被截成几个字、还会跟 ID 抢行宽；
 * ID 用次要色小字号，名称复用购买链路同一个 TruncatedText（真放不下才出省略号与全名）。
 */
function ProductLineCell({ item }: { item: ProductCellItem }) {
  const { t } = useTranslation('promotionOrderManage')
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
        <span className="num" style={{ color: 'var(--text-3)', fontSize: 12, flexShrink: 0 }}>{item.pid}</span>
        {/* 命中标记：一单多商品时不标就看不出筛中的是哪个 */}
        {item.hit && (
          <Tag color="orange" style={{ margin: 0, flexShrink: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>
            {t('hitTag')}
          </Tag>
        )}
      </div>
      <TruncatedText text={item.name || item.pid} style={{ fontSize: 13 }} />
    </div>
  )
}

/**
 * 範圍弹窗的展示预算：单元格预览 2 家，弹窗里门店列表每页 10 家。
 * <p>门店是唯一的分页对象；商品与集团不再各自折叠，否则用户要先理解三种 +N 才知道往下看哪一层。
 */
const SCOPE_CELL_PREVIEW_COUNT = 2
const SCOPE_STORE_PAGE_SIZE = 10

/**
 * 推廣範圍弹窗：一行一个商品，点「查看門店」只在该行下方按需展开门店列表，同时只展开一个商品。
 * <p>层级从三层降到两层（商品 → 门店），集团退成门店列表里的一列：信息还在，但用户不需要
 * 再理解「商品分页 / 集团分页 / 门店分页」三种 +N 各是什么。门店列表仍分页，百级门店不会一次铺满。
 */
function ScopeStoreModal({ record, onClose, selectedProductId, selectedStoreCode }: {
  record: OrderRowModel
  onClose: () => void
  selectedProductId?: string
  selectedStoreCode?: string
}) {
  const { t } = useTranslation(['promotionOrderManage', 'adSales'])
  const products = useMemo(
    () => scopePanelProductsOf(record, selectedProductId, selectedStoreCode),
    [record, selectedProductId, selectedStoreCode],
  )
  const union = useMemo(() => scopeCellOf(record, selectedStoreCode), [record, selectedStoreCode])
  const unionStores = union.kind === 'products' ? union.stores : []
  const { crossGroup, groupLabels } = summarizeStoreGroups(unionStores)
  /** 同时只展开一个商品的门店：展开状态由弹窗持有，关闭即随组件卸载重置 */
  const [expandedPid, setExpandedPid] = useState<string | null>(null)
  // partial 下标题只能写「已知 N 家」：把已知部分当成完整范围会误导核销
  const title = union.kind === 'products' && union.partial
    ? `${t('promotionOrderManage:knownStoreCount', { count: unionStores.length })} · ${t('promotionOrderManage:scopePartial')}`
    : crossGroup
      ? t('adSales:allApplicableStoresCrossTitle', { count: unionStores.length, groups: groupLabels.length })
      : t('adSales:allApplicableStoresTitle', { count: unionStores.length })
  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      width={760}
      destroyOnHidden
      title={title}
      styles={{ body: { maxHeight: 'calc(100vh - 240px)', overflowY: 'auto' } }}
    >
      <Table<ScopePanelProduct>
        rowKey="pid"
        size="small"
        pagination={false}
        dataSource={products}
        expandable={{
          expandedRowKeys: expandedPid ? [expandedPid] : [],
          showExpandColumn: false,
          expandedRowRender: product => (
            <Table<ScopePanelStore>
              rowKey="id"
              size="small"
              dataSource={product.stores}
              pagination={{
                pageSize: SCOPE_STORE_PAGE_SIZE,
                size: 'small',
                hideOnSinglePage: true,
                showSizeChanger: false,
              }}
              columns={[
                {
                  title: t('adSales:store'),
                  key: 'store',
                  render: (_, store) => (
                    <Space size={4}>
                      <TruncatedText text={storeDisplayLabel(store)} style={{ fontSize: 12, maxWidth: 360 }} />
                      {/* 只标本页自己命中，不把整集团或整商品标成命中 */}
                      {store.hit && (
                        <Tag color="orange" style={{ margin: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>
                          {t('promotionOrderManage:hitTag')}
                        </Tag>
                      )}
                    </Space>
                  ),
                },
                {
                  title: t('promotionOrderManage:colScopeGroup'),
                  key: 'group',
                  width: 220,
                  render: (_, store) => (
                    <TruncatedText
                      text={store.groupName || store.groupCode || t('adSales:unaffiliatedGroup')}
                      style={{ fontSize: 12 }}
                    />
                  ),
                },
              ]}
            />
          ),
        }}
        columns={[
          { title: t('promotionOrderManage:colProductId'), dataIndex: 'pid', key: 'pid', width: 130 },
          {
            title: t('promotionOrderManage:colProductName'),
            key: 'name',
            render: (_, product) => (
              <Space size={4}>
                <TruncatedText text={product.name || product.pid} style={{ fontSize: 13, maxWidth: 260 }} />
                {product.hit && (
                  <Tag color="orange" style={{ margin: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>
                    {t('promotionOrderManage:hitTag')}
                  </Tag>
                )}
                {!product.hit && product.hasHitStore && (
                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{t('promotionOrderManage:hitStoreNote')}</span>
                )}
              </Space>
            ),
          },
          {
            title: t('adSales:applyStoresLabel'),
            key: 'scope',
            width: 150,
            render: (_, product) => {
              // 未配置（空集合）与查不到（无摘要）必须继续分开，不能因折叠退化成空态
              if (product.scope.kind === 'unavailable') {
                return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('promotionOrderManage:scopeUnavailable')}</span>
              }
              if (product.scope.kind === 'unconfigured') {
                return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('promotionOrderManage:scopeUnconfigured')}</span>
              }
              return (
                <Space size={4}>
                  {t('promotionOrderManage:storeCountUnit', { count: product.scope.storeCount })}
                  {product.scope.groupCount > 1 && (
                    <Tag color="orange" style={{ margin: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>
                      {t('adSales:crossGroupTag')}
                    </Tag>
                  )}
                </Space>
              )
            },
          },
          {
            title: t('common:colAction'),
            key: 'action',
            width: 100,
            render: (_, product) => product.scope.kind !== 'stores' ? (
              <span style={{ color: 'var(--text-3)' }}>—</span>
            ) : (
              <Button
                type="link"
                size="small"
                style={{ paddingInline: 4 }}
                onClick={() => setExpandedPid(expandedPid === product.pid ? null : product.pid)}
              >
                {expandedPid === product.pid ? t('common:collapse') : t('promotionOrderManage:viewScopeStores')}
              </Button>
            ),
          },
        ]}
      />
    </Modal>
  )
}

/**
 * 推廣範圍单元格（商品推广）：默认只铺本单并集的前两家门店，整块区域就是弹窗入口。
 * <p>触发方式、+N 语义与弹层容器与「推廣商品」列一致，两列只是内容结构不同；
 * 即使并集门店没超出预览，也要能点开看「哪家店属于哪个商品」，所以不只靠 +N 当入口。
 */
function ScopeStoreCell({ record, scope, open, onOpenChange, selectedProductId, selectedStoreCode }: {
  record: OrderRowModel
  scope: Extract<ScopeCellState, { kind: 'products' }>
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedProductId?: string
  selectedStoreCode?: string
}) {
  const { t } = useTranslation(['promotionOrderManage', 'adSales'])
  const { crossGroup } = summarizeStoreGroups(scope.stores)
  const preview = scope.stores.slice(0, SCOPE_CELL_PREVIEW_COUNT)
  const hidden = scope.stores.length - preview.length
  const openModal = () => onOpenChange(true)
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openModal}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openModal()
          }
        }}
        style={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2,
          color: 'var(--text-3)', lineHeight: 1.5, fontSize: 12, minWidth: 0, width: '100%', cursor: 'pointer',
        }}
      >
        {crossGroup && (
          <Tag color="orange" style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>
            {/* 本组件同时用两个 ns，裸键会先查第一个；跨集团标签在 adSales，必须写死前缀 */}
            {t('adSales:crossGroupTag')}
          </Tag>
        )}
        {preview.map(store => (
          <TruncatedText key={store.id} text={storeDisplayLabel(store)} style={{ fontSize: 12 }} />
        ))}
        {hidden > 0 && (
          // 整块区域本身就是入口，这里只是可点外观；点击冒泡到外层也只会打开一次
          <Button type="link" size="small" tabIndex={-1} style={{ paddingInline: 4, height: 'auto', fontSize: 12 }}>
            {t('promotionOrderManage:moreStoreCount', { count: hidden })}
          </Button>
        )}
      </div>
      {/* 弹窗只在打开时挂载：关闭中的行不参与逐商品分组计算，也不留隐藏 DOM */}
      {open && (
        <ScopeStoreModal
          record={record}
          onClose={() => onOpenChange(false)}
          selectedProductId={selectedProductId}
          selectedStoreCode={selectedStoreCode}
        />
      )}
    </>
  )
}

/**
 * 列偏好存储 key：团购多了「推廣對象/推廣商品」两列且「門店」改为「推廣範圍」，
 * 与外卖共用一份偏好会互相污染，因此按入口拆分；旧 key 保留给外卖与店鋪推廣。
 */
const LEGACY_COLUMN_KEY = 'promotion-order-manage-standalone-v2'
const GROUP_BUY_COLUMN_KEY = 'promotion-order-manage-standalone-groupbuy-v1'

/**
 * 列配置 + 表格。
 * <p>useColumnConfig 在挂载时就按 storageKey 读 localStorage，切入口时若只换 key 不重挂载，
 * 团购的列顺序会残留到外卖列表（反之亦然）；因此把 hook 封进由父层用 key 重建的子组件。
 */
function ScopeAwareOrderTable({ columnKey, columnMeta, columns, dataSource, loading, scrollX, t, onExport, onTableChange }: {
  columnKey: string
  columnMeta: { key: string; title: string }[]
  columns: ColumnsType<OrderRowModel>
  dataSource: OrderRowModel[]
  loading: boolean
  scrollX: number
  t: (key: string, opts?: Record<string, unknown>) => string
  onExport: () => void
  onTableChange: () => void
}) {
  // 团购首次使用时拿旧入口偏好做种子：不能因为加了列就把用户已调的顺序/显隐重置回默认
  seedColumnPrefsIfAbsent(LEGACY_COLUMN_KEY, columnKey)
  const { configComponent, applyConfig } = useColumnConfig(columnKey, columnMeta, [
    { key: 'orderNo', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  return (
    <>
      {/* 操作区域 */}
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Space>
          <Button className="btn-export" icon={<ExportOutlined />} onClick={onExport}>
            {t('common.export')}
          </Button>
        </Space>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {configComponent}
        </div>
      </div>

      {/* 订单列表 */}
      <Table
          columns={applyConfig(columns)}
          dataSource={dataSource}
          loading={loading}
          rowKey="id"
          rowSelection={{
            type: 'checkbox',
            onChange: (_selectedRowKeys, _selectedRows) => {
            },
          }}
          scroll={{ x: scrollX }}
          pagination={{
            total: dataSource.length,
            pageSize: 10,
            showTotal: (total) => t('common.total', { count: total }),
            showSizeChanger: true,
            showQuickJumper: true,
            pageSizeOptions: ['10', '20', '50'],
            // 换页/改页大小后旧行已不在眼前，面板必须跟着关闭，不能留着带旧数据的隐藏弹层
            onChange: () => onTableChange(),
          }}
          locale={{ emptyText: t('promotionOrderManage.emptyText') }}
        />
    </>
  )
}

export default function PromotionOrderManage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const orderType = searchParams.get('type') || ''
  /** 字段名已統一為「廣告名稱」的訂單類型（與購買頁、銷售定價同口徑） */
  const isAdNameScope = orderType === '人氣商家' || orderType === '時段推薦'
  // 来源标识：从「廣告銷售」(ad-sales) 进入则返回广告销售，否则返回「店鋪推廣」
  const fromSource = searchParams.get('from') || ''
  const salesBase = fromSource === 'ad-sales' ? '/ad-sales' : '/promotion-sales-config'
  /** 入口 Tab 标识：返回与「購買廣告」都要带上，否则跳回广告销售会掉到默认的美食外賣 Tab */
  const entryTab = searchParams.get('tab')
  const backPath = salesBase + (entryTab ? `?tab=${encodeURIComponent(entryTab)}` : '')
  /**
   * 入口 Tab 的業務頻道範圍（广告销售两个 Tab 跳转时带上）：空=不限，店鋪推廣入口保持全量。
   * 列表不分流就会让团购到店入口看到全量外卖单（2026-12-04 用户口径）。
   */
  const channelScope = useMemo(() => {
    const raw = searchParams.get('channels') || ''
    return raw.split(',').map(value => Number(value.trim())).filter(value => Number.isFinite(value))
  }, [searchParams])
  /** 團購到店 Tab：频道唯一，「業務頻道」筛选没有意义要收起来；外卖 Tab 仍需在美食外賣/超市百貨间切换 */
  const isGroupBuyScope = channelScope.length > 0 && channelScope.every(c => c === RecommendChannel.GROUP_BUY)
  /** 列偏好按入口隔离：团购新 key 首次以旧 key 做种子（见 ScopeAwareOrderTable） */
  const columnScopeKey = isGroupBuyScope ? GROUP_BUY_COLUMN_KEY : LEGACY_COLUMN_KEY
  /** 进详情要透传的入口参数（频道范围 + Tab）：丢一个就会丢分流或丢 Tab */
  const entryQuery = `${channelScope.length ? `&channels=${encodeURIComponent(channelScope.join(','))}` : ''}${entryTab ? `&tab=${encodeURIComponent(entryTab)}` : ''}`

  // 使用共享 Hook 獲取標籤函數和商圈樹
  const {
    statusLabel: baseStatusLabel,
    appLabel,
    channelLabel,
    regionLabel,
    recommendTypeLabel,
    regionTreeData,
    orderTypeKey,
  } = usePromotionOrderLabels(orderType)

  // Standalone 版本覆蓋 statusLabel，使用 6 狀態枚舉
  const statusLabel = (v: OrderStatus) => {
    const map: Partial<Record<OrderStatus, { label: string; color: string }>> = {
      [OrderStatus.PENDING_PROMOTION]: { label: t('promotionOrderManage.statusPending'), color: 'blue' },
      [OrderStatus.PROMOTING]: { label: t('promotionOrderManage.statusPromoting'), color: 'green' },
      [OrderStatus.PROMOTED]: { label: t('promotionOrderManage.statusCompleted'), color: 'purple' },
      [OrderStatus.CANCELLED]: { label: t('promotionOrderManage.statusCancelled'), color: 'red' },
      [OrderStatus.ABORTED]: { label: t('promotionOrderManage.statusAborted'), color: 'orange' },
      [OrderStatus.REFUNDED]: { label: t('promotionOrderManage.statusRefunded'), color: 'red' },
    }
    return map[v] || { label: String(v), color: 'default' }
  }

  // 訂單數據：直接調用後端 API（已移除投流廣告樣式調試用 mock 假單）
  const [orders, setOrders] = useState<OrderRowModel[]>([])
  /**
   * 当前打开的推廣範圍弹窗行（全页只允许一个）：弹窗内部有展开/门店分页状态，
   * 多行同时开着会累积隐藏节点，数据刷新后还会看到旧范围。
   */
  const [scopeModalRowId, setScopeModalRowId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const [filters, setFilters] = useState({
    orderNo: '',
    app: undefined as AppType | undefined,
    channel: undefined as RecommendChannel | undefined,
    groupInfo: undefined as string | undefined,
    storeInfo: undefined as string | undefined,
    algorithmKeyword: '',  // 算法ID/名称搜索关键字
    adIdKeyword: '',       // 广告ID/名称搜索关键字（成交定价编号 + 广告名称快照；新店无定价不提供）
    region: undefined as Region | undefined,
    status: undefined as OrderStatus | undefined,
    orderTimeRange: undefined as [string, string] | undefined,
    promoTimeRange: undefined as [string, string] | undefined,
    refundTimeRange: undefined as [string, string] | undefined,
    operatorKeyword: '',   // 下单人搜索关键字
    refundOperatorKeyword: '', // 退款人搜索关键字
    cancelOperatorKeyword: '', // 取消人搜索关键字
    labelFilter: undefined as string | undefined, // 金字招牌：購買內容標籤篩選
    scenarioFilter: undefined as string | undefined, // 金字招牌：展示場景篩選
    skinTierFilter: undefined as string | undefined, // 人氣商家：皮膚等級篩選
    trafficPackageFilter: undefined as string | undefined, // 投流廣告：流量包篩選（'custom' = 自定義，其餘為流量包名稱）
    productId: undefined as string | undefined, // 團購到店：按商品下拉選定（商品編號精確匹配）
    targetType: undefined as number | undefined, // 團購到店：推廣對象（1=門店推廣 2=商品推廣）
  })

  useEffect(() => {
    setLoading(true)
    // 頻道範圍/門店/商品都在後端收窄：多商品訂單主表商品列為空、商品適用門店也不在訂單行上，
    // 只靠前端對已拉取的 200 行过滤会漏单（前端过滤仍保留作第二道一致性兜底）
    fetchAdOrders({
      page: 1,
      size: 200,
      channels: channelScope.length ? channelScope.join(',') : undefined,
      storeCode: filters.storeInfo || undefined,
      productId: filters.productId || undefined,
      // 推廣對象同样下沉服务端：targetType=1 后端会一并放行 target_type 为 NULL 的存量单
      targetType: isGroupBuyScope ? filters.targetType : undefined,
    })
      .then(res => {
        setOrders((res.records ?? []).map(toOrderItem))
      })
      .catch(() => {
        // API 失敗時展示空列表（不再掺入 mock 假單，避免把調試用下單人當成真實數據）
        setOrders([])
      })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelScope.join(','), filters.storeInfo, filters.productId, filters.targetType])

  /* ── 門店筛选项：真实门店主数据 ──
   * 不能再拿写死的候选项糊：团购到店商品订单不选门店，能筛到商品的只有后端
   * 「訂單門店 OR 商品適用門店」口径，候选项必须来自真实门店编码。
   * /stores 对 store-list 权限不足时回退 ad-sales（OR 语义），订单页可用。 */
  const [storeOptions, setStoreOptions] = useState<{ label: string; value: string }[]>([])
  const storeRequestRef = useRef(0)
  const loadStoreOptions = useCallback((keyword?: string) => {
    const request = ++storeRequestRef.current
    fetchStores({ page: 1, size: 50, keyword: keyword || undefined })
      .then(res => {
        if (request !== storeRequestRef.current) return
        setStoreOptions((res.records ?? []).map(store => ({
          label: `${store.storeCode} - ${store.storeName}`,
          value: store.storeCode,
        })))
      })
      .catch(() => { if (request === storeRequestRef.current) setStoreOptions([]) })
  }, [])
  useEffect(() => { loadStoreOptions() }, [loadStoreOptions])

  /* ── 商品筛选项：可见订单的商品快照候选（服务端搜索 + 滚动分页）──
   * 用下拉而不是文本框：文本框只能按名称模糊匹配，同名/改名商品会误命中，
   * 选定后按商品編號精确过滤（后端同时命中多商品订单的明细行归属）。
   * 候选不能拿团购目录充：目录里已下架/删除的商品仍在历史订单里，按目录搜索会根本选不到。
   * 不传 brand/groupCode：列表要能按权限内任意商品筛单。 */
  const [productOptions, setProductOptions] = useState<{ label: string; value: string }[]>([])
  const [productLoading, setProductLoading] = useState(false)
  const [productHasMore, setProductHasMore] = useState(false)
  /** 已选商品的名称快照：换词/翻页后选中项可能不在当前候选里，只剩编号等于看不出自己在筛什么 */
  const [selectedProduct, setSelectedProduct] = useState<{ label: string; value: string } | null>(null)
  const productRequestRef = useRef(0)
  const productPageRef = useRef(1)
  const productKeywordRef = useRef('')
  const productDebounceRef = useRef<number>()
  const channelsParam = channelScope.length ? channelScope.join(',') : undefined

  const loadProductOptions = useCallback((keyword?: string, mode: 'reset' | 'more' = 'reset') => {
    const kw = (keyword ?? productKeywordRef.current).trim()
    const nextPage = mode === 'more' ? productPageRef.current + 1 : 1
    const request = ++productRequestRef.current
    setProductLoading(true)
    fetchAdOrderProductOptions({
      keyword: kw || undefined,
      page: nextPage,
      size: PRODUCT_OPTION_PAGE_SIZE,
      channels: channelsParam,
    })
      .then(res => {
        // 防抖 + 滚动续页必然并发：乱序返回的旧响应不得覆盖新结果
        if (request !== productRequestRef.current) return
        const rows = (res.records ?? []).map(option => ({
          value: option.productId,
          label: option.productName ? `${option.productId} - ${option.productName}` : option.productId,
        }))
        productKeywordRef.current = kw
        productPageRef.current = nextPage
        setProductOptions(prev => mode === 'more' ? mergeProductOptions(prev, rows) : rows)
        setProductHasMore(nextPage * PRODUCT_OPTION_PAGE_SIZE < (res.total ?? 0))
      })
      .catch(() => {
        if (request !== productRequestRef.current) return
        if (mode !== 'more') setProductOptions([])
        setProductHasMore(false)
      })
      .finally(() => { if (request === productRequestRef.current) setProductLoading(false) })
  }, [channelsParam])

  /** 输入防抖 300ms：候选是服务端搜索，每敲一字符就打一次接口会把订单明细表压满 */
  const searchProductOptions = useCallback((keyword: string) => {
    if (productDebounceRef.current) window.clearTimeout(productDebounceRef.current)
    productDebounceRef.current = window.setTimeout(() => loadProductOptions(keyword), 300)
  }, [loadProductOptions])
  useEffect(() => () => {
    if (productDebounceRef.current) window.clearTimeout(productDebounceRef.current)
  }, [])
  /** 滚到底续页：候选超过一页时必须能接着找，不能让用户误以为「搜不到」 */
  const handleProductPopupScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    if (productLoading || !productHasMore) return
    const el = event.target as HTMLDivElement
    if (el.scrollTop + el.offsetHeight >= el.scrollHeight - 24) loadProductOptions(undefined, 'more')
  }, [loadProductOptions, productHasMore, productLoading])
  // 候选 + 已选项：翻页把选中项顶掉时仍能显示当初的名称而不是裸编号
  const productSelectOptions = useMemo(() => {
    if (!selectedProduct) return productOptions
    return productOptions.some(option => option.value === selectedProduct.value)
      ? productOptions
      : [selectedProduct, ...productOptions]
  }, [productOptions, selectedProduct])
  // 候选只在团购到店入口加载：外卖 Tab 保持现状，不多打一次候选请求
  useEffect(() => { if (isGroupBuyScope) loadProductOptions('') }, [isGroupBuyScope, loadProductOptions])

  // 根据 orderType 过滤对应类型的订单
  const filteredOrders = useMemo(() => {
    return orders.filter(order => {
      // 按URL参数中的订单类型过滤
      if (orderTypeKey !== undefined && order.recommendType !== orderTypeKey) {
        return false
      }
      if (filters.orderNo && !order.orderNo.includes(filters.orderNo)) {
        return false
      }
      if (filters.app !== undefined && order.app !== filters.app) {
        return false
      }
      if (filters.channel !== undefined && order.channel !== filters.channel) {
        return false
      }
      if (filters.groupInfo) {
        if (order.groupId !== filters.groupInfo) {
          return false
        }
      }
      // 入口 Tab 的頻道守门（服務端已按同口徑收窄，這裡作前端二次一致性兜底）：
      // 存量无频道单已在 toBaseOrderItem 里归为美食外賣(2)，与后端口径一致
      if (channelScope.length && !channelScope.includes(order.channel as number)) {
        return false
      }
      // 推廣對象筛选（团购入口专属）：第一阶段先本地过滤，第二阶段随核心筛选一起移到服务端分页前
      if (isGroupBuyScope && filters.targetType !== undefined
        && promotionTargetCode(order) !== filters.targetType) {
        return false
      }
      if (filters.algorithmKeyword) {
        const kw = filters.algorithmKeyword.toLowerCase()
        const matchId = order.algorithmId.toLowerCase().includes(kw)
        const matchName = order.promotionName.toLowerCase().includes(kw)
        if (!matchId && !matchName) return false
      }
      // 广告ID/名称：按成交定价编号与广告名称快照匹配（新店无定价，不提供该维度）
      if (filters.adIdKeyword) {
        const kw = filters.adIdKeyword.toLowerCase()
        const matchId = (order.pricingNo || '').toLowerCase().includes(kw)
        const matchName = (order.adName || '').toLowerCase().includes(kw)
        if (!matchId && !matchName) return false
      }
      if (filters.region !== undefined) {
        const orderRegions = Array.isArray(order.region) ? order.region : [order.region]
        if (!orderRegions.includes(filters.region)) return false
      }
      if (filters.status !== undefined && order.status !== filters.status) {
        return false
      }
      if (filters.operatorKeyword) {
        const kw = filters.operatorKeyword.toLowerCase()
        const matchId = (order.operatorId || '').toLowerCase().includes(kw)
        const matchName = (order.operatorName || '').toLowerCase().includes(kw)
        if (!matchId && !matchName) return false
      }
      if (filters.refundOperatorKeyword) {
        const kw = filters.refundOperatorKeyword.toLowerCase()
        const matchId = (order.refundOperatorId || '').toLowerCase().includes(kw)
        const matchName = (order.refundOperatorName || '').toLowerCase().includes(kw)
        if (!matchId && !matchName) return false
      }
      if (filters.cancelOperatorKeyword) {
        const kw = filters.cancelOperatorKeyword.toLowerCase()
        const matchId = (order.cancelOperatorId || '').toLowerCase().includes(kw)
        const matchName = (order.cancelOperatorName || '').toLowerCase().includes(kw)
        if (!matchId && !matchName) return false
      }
      if (filters.labelFilter) {
        const hasLabel = order.labelDates?.some(ld => ld.label === filters.labelFilter)
        if (!hasLabel) return false
      }
      if (filters.scenarioFilter) {
        const hasScenario = order.labelDates?.some(ld => ld.scenario === filters.scenarioFilter)
        if (!hasScenario) return false
      }
      if (filters.skinTierFilter) {
        const hasTier = order.skinTiers?.includes(filters.skinTierFilter)
        if (!hasTier) return false
      }
      if (filters.trafficPackageFilter) {
        if (filters.trafficPackageFilter === 'custom') {
          if (order.trafficMode !== 'custom') return false
        } else if (order.trafficMode !== 'tier' || order.trafficPackageName !== filters.trafficPackageFilter) {
          return false
        }
      }
      return true
    })
  }, [filters, orderType, orders, channelScope, isGroupBuyScope])

  /**
   * 推廣範圍单元格内容按当前可见行缓存：并集去重要遍历整行商品的全部门店，
   * 放在 render 里会让每次重渲染都重算一遍（表格重排、hover 状态、分页都会触发）。
   * <p>门店命中排序依赖当前筛选，所以筛选值也在依赖里；这不减少响应体大小，只避免重复计算。
   */
  const scopeCells = useMemo(() => new Map(
    filteredOrders.map(row => [row.id, scopeCellOf(row, filters.storeInfo)] as const),
  ), [filteredOrders, filters.storeInfo])

  // 筛选变化、换页、重新取数都会重建 filteredOrders：弹窗必须跟着关闭，不能继续展示旧范围
  useEffect(() => { setScopeModalRowId(null) }, [filteredOrders])

  // 列配置元数据
  const columnMeta = useMemo(() => [
    { key: 'orderNo', title: t('promotionOrderManage.colOrderNo') },
    // 团购到店同时有门店推广与商品推广，两类订单的门店/商品语义完全不同，不单独标出来就只能靠猜
    ...(isGroupBuyScope ? [{ key: 'targetType', title: t('promotionOrderManage.colTargetType') }] : []),
    { key: 'groupInfo', title: t('promotionOrderManage.colGroupInfo') },
    ...(isGroupBuyScope ? [{ key: 'productInfo', title: t('promotionOrderManage.colProduct') }] : []),
    { key: 'storeInfo', title: isGroupBuyScope ? t('promotionOrderManage.colPromoScope') : t('promotionOrderManage.colStoreInfo') },
    { key: 'algorithmInfo', title: isAdNameScope ? '廣告ID/名稱' : t('promotionOrderManage.colAlgorithmInfo') },
    // 其它广告类型：算法列保留，额外新增广告ID/名称列；新店无定价不提供
    ...(!isAdNameScope && orderType !== '新店廣告' ? [{ key: 'adInfo', title: '廣告ID/名稱' }] : []),
    { key: 'app', title: t('common.colBrand') },
    { key: 'channel', title: t('common.colChannel') },
    ...(orderType !== '人氣商家' && orderType !== '金字招牌' && orderType !== '投流廣告' ? [{ key: 'region', title: t('promotionOrderManage.colRegion') }] : []),
    ...(orderType === '人氣商家' ? [
      { key: 'skinTier', title: t('promotionOrderManage.colSkinTier') },
      { key: 'skinName', title: t('promotionOrderManage.colSkinName') },
    ] : []),
    ...(orderType === '金字招牌' ? [{ key: 'signboardScenario', title: '展示場景' }] : []),
    { key: 'purchaseContent', title: orderType === '無敵星星' ? t('promotionOrderManage.purchaseSlots') : (orderType === '盤活復蘇' || orderType === '新店廣告') ? t('promotionOrderManage.colPromoDays') : orderType === '人氣商家' ? t('promotionOrderManage.colPromoDays') : t('promotionOrderManage.purchaseContent') },
    ...(orderType !== '新店廣告' ? [
      { key: 'originalPrice', title: t('promotionOrderManage.colOrderAmount') },
      { key: 'discount', title: t('promotionOrderManage.colDiscount') },
      { key: 'payMode', title: t('promotionOrderManage.colPayMode') },
      { key: 'giftDays', title: t('promotionOrderManage.colGiftDays') },
      { key: 'actualPrice', title: t('promotionOrderManage.colActualPay') },
    ] : []),
    { key: 'status', title: t('promotionOrderManage.colOrderStatus') },
    ...(orderType === '新店廣告' ? [
      { key: 'cancelOperator', title: t('promotionOrderManage.colCancelOperator') },
      { key: 'cancelTime', title: t('promotionOrderManage.colCancelTime') },
    ] : orderType === '人氣商家' ? [
      { key: 'refundOperator', title: t('promotionOrderManage.colRefundOperator') },
      { key: 'refundTime', title: t('promotionOrderManage.colRefundTime') },
    ] : [
      { key: 'refundAmount', title: t('promotionOrderManage.colRefundAmount') },
      { key: 'refundGiftDays', title: t('promotionOrderManage.colRefundGiftDays') },
      { key: 'refundOperator', title: t('promotionOrderManage.colRefundOperator') },
      { key: 'refundTime', title: t('promotionOrderManage.colRefundTime') },
    ]),
    { key: 'operator', title: t('promotionOrderManage.colOperator') },
    { key: 'orderTime', title: t('promotionOrderManage.colOrderTime') },
    { key: 'action', title: t('common.colAction') },
  ], [orderType, t, isGroupBuyScope])

  // 表格列定义
  const columns: ColumnsType<OrderRowModel> = [
    {
      title: t('promotionOrderManage.colOrderNo'),
      dataIndex: 'orderNo',
      key: 'orderNo',
      width: 180,
      fixed: 'left',
    },
    ...(isGroupBuyScope ? [{
      title: t('promotionOrderManage.colTargetType'),
      key: 'targetType',
      width: 112,
      render: (_: unknown, record: OrderRowModel) => {
        const isProduct = promotionTargetCode(record) === 2
        return (
          <Tag color={isProduct ? 'purple' : 'blue'} style={{ margin: 0 }}>
            {isProduct ? t('algorithm:targetProduct') : t('algorithm:targetStore')}
          </Tag>
        )
      },
    }] : []),
    {
      title: t('promotionOrderManage.colGroupInfo'),
      key: 'groupInfo',
      width: 180,
      render: (_, record) => (
        <Space direction="vertical" size={0}>
          <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.groupId}</span>
          <span>{record.groupName}</span>
        </Space>
      ),
    },
    ...(isGroupBuyScope ? [{
      title: t('promotionOrderManage.colProduct'),
      key: 'productInfo',
      width: 300,
      render: (_: unknown, record: OrderRowModel) => {
        const cell = productCellOf(record, filters.productId)
        if (cell.kind === 'empty') return <span style={{ color: 'var(--text-3)' }}>—</span>
        // 多商品订单的逐商品清单要后端列表接口下发；没下发时只能标资料不完整，
        // 把「拿不到」画成「没推商品」会直接误导对账
        if (cell.kind === 'incomplete') {
          return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('promotionOrderManage.productIncomplete')}</span>
        }
        const total = cell.items.length + cell.hidden.length
        return (
          <Space direction="vertical" size={6} style={{ width: '100%' }}>
            {cell.items.map(item => <ProductLineCell key={item.pid} item={item} />)}
            {cell.hidden.length > 0 && (
              <Popover
                trigger="click"
                placement="bottomLeft"
                destroyOnHidden
                title={t('promotionOrderManage.allProductsTitle', { count: total })}
                content={
                  <div style={{ minWidth: 260, maxWidth: 360, maxHeight: 360, overflowY: 'auto' }}>
                    {[...cell.items, ...cell.hidden].map(item => (
                      <div key={item.pid} style={{ paddingBottom: 6, marginBottom: 6, borderBottom: '1px solid var(--border-2)' }}>
                        <ProductLineCell item={item} />
                      </div>
                    ))}
                  </div>
                }
              >
                <Button type="link" size="small" style={{ paddingInline: 4, height: 'auto', fontSize: 12 }}>
                  {t('promotionOrderManage.moreProductCount', { count: cell.hidden.length })}
                </Button>
              </Popover>
            )}
          </Space>
        )
      },
    }] : []),
    {
      // 团购入口把「門店」改成「推廣範圍」：商品单没有订单门店，这一列装的是商品适用门店并集，
      // 继续叫「門店」会让人以为本单只在这几家店投放
      title: isGroupBuyScope ? (
        <Space size={4}>
          {t('promotionOrderManage.colPromoScope')}
          <HelpPopover
            title={t('promotionOrderManage.colPromoScope')}
            content={t('promotionOrderManage.promoScopeHelp')}
            ariaLabel={t('promotionOrderManage.colPromoScope')}
            placement="top"
            width={340}
          />
        </Space>
      ) : t('promotionOrderManage.colStoreInfo'),
      key: 'storeInfo',
      width: isGroupBuyScope ? 240 : 180,
      render: (_, record) => isGroupBuyScope ? (
        // 门店推广看订单自身门店；商品推广合并本单全部商品的当前适用门店（同店只计一次）
        (() => {
          const scope = scopeCells.get(record.id) ?? scopeCellOf(record, filters.storeInfo)
          if (scope.kind === 'pending') {
            return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('promotionOrderManage.scopePending')}</span>
          }
          if (scope.kind === 'unavailable') {
            return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('promotionOrderManage.scopeUnavailable')}</span>
          }
          if (scope.kind === 'unconfigured') {
            // 未配置与查不到是两回事，但两者都成立时（部分商品查不到）必须同时标出来
            return (
              <Space size={4} wrap>
                <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('promotionOrderManage.scopeUnconfigured')}</span>
                {scope.partial && <Tag color="orange" style={{ margin: 0 }}>{t('promotionOrderManage.scopePartial')}</Tag>}
              </Space>
            )
          }
          if (scope.kind === 'products') {
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                {scope.partial && (
                  <Tag color="orange" style={{ marginInlineEnd: 0, alignSelf: 'flex-start', fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>
                    {t('promotionOrderManage.scopePartial')}
                  </Tag>
                )}
                {/* 弹窗按商品分行：只罗列并集门店会让人看不出哪家店属于哪个商品 */}
                <ScopeStoreCell
                  record={record}
                  scope={scope}
                  open={scopeModalRowId === record.id}
                  onOpenChange={next => setScopeModalRowId(next ? record.id : null)}
                  selectedProductId={filters.productId}
                  selectedStoreCode={filters.storeInfo}
                />
              </div>
            )
          }
          return (
            <Space direction="vertical" size={0}>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{scope.code ?? '—'}</span>
              <span>{scope.name ?? '—'}</span>
            </Space>
          )
        })()
      ) : record.targetType === 2 ? (
        // 商品訂單不選門店：本列改顯歸屬商品（適用門店由團購業務系統預配置）
        <Space direction="vertical" size={0}>
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{record.productId ?? '-'}</span>
          <span>{record.productName ?? '-'}</span>
        </Space>
      ) : (
        <Space direction="vertical" size={0}>
          <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.storeId}</span>
          <span>{record.storeName}</span>
        </Space>
      ),
    },
    {
      title: t('promotionOrderManage.colAdName'),
      key: 'adName',
      width: 160,
      render: (_, record) => (
        <Space direction="vertical" size={0}>
          <span>{record.adName || '—'}</span>
          {record.pricingNo && (
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{record.pricingNo}</span>
          )}
        </Space>
      ),
    },
    {
      title: isAdNameScope ? '廣告ID/名稱' : t('promotionOrderManage.colAlgorithmInfo'),
      key: 'algorithmInfo',
      width: 180,
      render: (_, record) => (
        <Space direction="vertical" size={0}>
          <span style={{ fontSize: 12, color: '#8C8C8C' }}>{isAdNameScope ? (record.pricingNo || '—') : record.algorithmId}</span>
          <span>{isAdNameScope ? (record.adName || '—') : record.promotionName}</span>
        </Space>
      ),
    },
    // 其它广告类型新增广告ID/名称列（新店无定价，不提供）
    ...(!isAdNameScope && orderType !== '新店廣告' ? [{
      title: '廣告ID/名稱',
      key: 'adInfo',
      width: 180,
      render: (_: unknown, record: OrderRowModel) => (
        <Space direction="vertical" size={0}>
          <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.pricingNo || '—'}</span>
          <span>{record.adName || '—'}</span>
        </Space>
      ),
    }] : []),
    {
      title: t('common.colBrand'),
      dataIndex: 'app',
      key: 'app',
      width: 100,
      render: (app: AppType) => (
        <BrandTag value={app} />
      ),
    },
    {
      title: t('common.colChannel'),
      dataIndex: 'channel',
      key: 'channel',
      width: 120,
      render: (channel: RecommendChannel) => channelLabel(channel),
    },
    ...(orderType !== '人氣商家' && orderType !== '金字招牌' && orderType !== '投流廣告' ? [{
      title: t('promotionOrderManage.colRegion'),
      dataIndex: 'region',
      key: 'region',
      width: 140,
      render: (region: Region | Region[]) => {
        const regions = Array.isArray(region) ? region : [region]
        const maxShow = 2
        const visibleRegions = regions.slice(0, maxShow)
        const hiddenRegions = regions.slice(maxShow)
        const hasMore = hiddenRegions.length > 0

        const allContent = (
          <Space direction="vertical" size={4}>
            {regions.map((r, index) => (
              <Tag key={index} color="blue" style={{ margin: 0 }}>
                {regionLabel(r)}
              </Tag>
            ))}
          </Space>
        )

        return (
          <Space direction="vertical" size={2}>
            {visibleRegions.map((r, index) => (
              <Tag key={index} color="blue" style={{ margin: 0 }}>
                {regionLabel(r)}
              </Tag>
            ))}
            {hasMore && (
              <Popover
                content={allContent}
                title={t('promotionOrderManage.allRegions')}
                trigger="click"
                placement="bottomLeft"
              >
                <Button type="link" size="small" style={{ padding: 0, height: 'auto', fontSize: 12 }}>
                  {t('promotionOrderManage.moreLabel', { count: hiddenRegions.length })}
                </Button>
              </Popover>
            )}
          </Space>
        )
      },
    }] : []),
    // 人氣商家：皮膚等級列
    ...(orderType === '人氣商家' ? [{
      title: t('promotionOrderManage.colSkinTier'),
      key: 'skinTier',
      width: 120,
      render: (_: unknown, record: BaseOrderItem) => {
        if (!record.skinTiers || record.skinTiers.length === 0) return <span style={{ color: '#8C8C8C' }}>—</span>
        return (
          <Space direction="vertical" size={2}>
            {record.skinTiers.map((tier: string, i: number) => {
              const cfg = SKIN_TIER_CN[tier]
              return <Tag key={i} color={cfg?.color || 'default'} style={{ margin: 0 }}>{cfg?.label || tier}</Tag>
            })}
          </Space>
        )
      },
    }] : []),
    // 人氣商家：皮膚名稱列
    ...(orderType === '人氣商家' ? [{
      title: t('promotionOrderManage.colSkinName'),
      key: 'skinName',
      width: 150,
      render: (_: unknown, record: BaseOrderItem) => {
        if (!record.skinName) return <span style={{ color: '#8C8C8C' }}>—</span>
        return <Tag color="geekblue" style={{ margin: 0 }}>{record.skinName}</Tag>
      },
    }] : []),
    ...(orderType === '金字招牌' ? [{
      title: '展示場景',
      key: 'signboardScenario',
      width: 180,
      sorter: (a: OrderRowModel, b: OrderRowModel) => signboardScenarioText(a).localeCompare(signboardScenarioText(b)),
      render: (_: unknown, record: OrderRowModel) => {
        const scenarios = signboardScenariosOf(record)
        if (scenarios.length === 0) return <span style={{ color: 'var(--text-4)' }}>—</span>
        return (
          <Space size={4} wrap>
            {scenarios.map(scenario => {
              const meta = signboardScenarioMeta(scenario)
              return <Tag key={scenario} color="orange" style={{ margin: 0 }}>{meta?.icon} {meta?.label ?? scenario}</Tag>
            })}
          </Space>
        )
      },
    }] : []),
    {
      title: orderType === '無敵星星' ? t('promotionOrderManage.purchaseSlots') : (orderType === '盤活復蘇' || orderType === '新店廣告') ? t('promotionOrderManage.colPromoDays') : orderType === '人氣商家' ? t('promotionOrderManage.colPromoDays') : orderType === '金字招牌' ? t('promotionOrderManage.purchaseContent') : t('promotionOrderManage.purchaseContent'),
      key: 'purchaseContent',
      width: orderType === '金字招牌' ? 320 : orderType === '時段推薦' ? 210 : 140,
      render: (_, record) => {
        // 投流廣告：展示流量包名稱 + 曝光次數（自定義購買展示「自定義」）
        if (orderType === '投流廣告' || record.recommendType === RecommendType.TRAFFIC_AD) {
          if (!record.trafficImpressions) return <span style={{ color: '#bfbfbf' }}>-</span>
          const isCustom = record.trafficMode === 'custom'
          return (
            <Space direction="vertical" size={2}>
              <Tag color={isCustom ? 'purple' : 'orange'} style={{ margin: 0 }}>
                {isCustom ? '自定義' : (record.trafficPackageName || '-')}
              </Tag>
              <span style={{ fontSize: 12, color: '#595959' }}>
                {record.trafficImpressions.toLocaleString()} 次曝光
              </span>
            </Space>
          )
        }
        // 金字招牌：展示標籤 + 日期（最多3個標籤，超出 +X 弹窗）
        if (orderType === '金字招牌' || record.recommendType === RecommendType.GOLDEN_SIGNBOARD) {
          if (record.labelDates && record.labelDates.length > 0) {
            const MAX_LABELS = 3
            const visibleLabels = record.labelDates.slice(0, MAX_LABELS)
            const hiddenLabels = record.labelDates.slice(MAX_LABELS)
            const hiddenCount = hiddenLabels.length
            // 弹窗：展示所有標籤的完整日期
            const allLabelsContent = (
              <Space direction="vertical" size={8}>
                {record.labelDates.map((lg, li) => {
                  const cfg = SIGNBOARD_LABEL_CN[lg.label]
                  return (
                    <div key={li}>
                      <div style={{ marginBottom: 4 }}>
                        <Tag color={cfg?.color || 'default'} style={{ margin: 0 }}>{cfg?.icon} {formatSignboardLabel(lg.label, lg.scenario)}</Tag>
                      </div>
                      <Space wrap size={4}>
                        {lg.dates.map((d, di) => (
                          <Tag key={di} color="green" style={{ margin: 0 }}>{d}</Tag>
                        ))}
                      </Space>
                    </div>
                  )
                })}
              </Space>
            )
            return (
              <Space direction="vertical" size={2}>
                {visibleLabels.map((lg, li) => {
                  const cfg = SIGNBOARD_LABEL_CN[lg.label]
                  const firstDate = lg.dates[0]
                  const moreCount = lg.dates.length - 1
                  // 弹窗展示所有日期
                  const allDatesContent = (
                    <Space direction="vertical" size={4}>
                      {lg.dates.map((d, di) => (
                        <Tag key={di} color="green" style={{ margin: 0 }}>{d}</Tag>
                      ))}
                    </Space>
                  )
                  return (
                    <div key={li} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Tag color={cfg?.color || 'default'} style={{ margin: 0 }}>{cfg?.icon} {formatSignboardLabel(lg.label, lg.scenario)}</Tag>
                      {firstDate && (
                        <span style={{ fontSize: 12, color: '#595959' }}>{firstDate}</span>
                      )}
                      {moreCount > 0 && (
                        <Popover
                          content={allDatesContent}
                          title={`${formatSignboardLabel(lg.label, lg.scenario)} 全部日期`}
                          trigger="click"
                          placement="bottomLeft"
                        >
                          <span style={{ fontSize: 11, color: '#1890ff', cursor: 'pointer' }}>+{moreCount}</span>
                        </Popover>
                      )}
                    </div>
                  )
                })}
                {hiddenCount > 0 && (
                  <Popover content={allLabelsContent} title="全部標籤日期" trigger="click" placement="bottomLeft">
                    <span style={{ fontSize: 11, color: '#1890ff', cursor: 'pointer' }}>+{hiddenCount}</span>
                  </Popover>
                )}
              </Space>
            )
          }
          return <span style={{ color: '#bfbfbf' }}>-</span>
        }
        if (orderType === '盤活復蘇' || orderType === '新店廣告' || orderType === '人氣商家' || record.recommendType === RecommendType.HOT_REVIVE_AD || record.recommendType === RecommendType.NEW_STORE_AD || record.recommendType === RecommendType.POPULAR_MERCHANT_KA) {
          // 盤活復蘇/人氣商家/新店廣告：展示天數，點擊弹窗查看具體日期
          if (record.purchaseDays && record.purchaseDays.length > 0) {
            const days = record.purchaseDays.length

            const dateContent = (
              <Space direction="vertical" size={4}>
                {record.purchaseDays.some(d => !!d) ? record.purchaseDays.map((date, index) => (
                  <Tag key={index} color="green" style={{ margin: 0 }}>
                    {date}
                  </Tag>
                )) : <span style={{ fontSize: 12, color: '#8c8c8c' }}>{t('promotionOrderManage.viewDatesTip')}</span>}
              </Space>
            )

            return (
              <Popover
                content={dateContent}
                title={t('promotionOrderManage.dateDetailTitle')}
                trigger="click"
                placement="bottomLeft"
              >
                <Space size={4} style={{ cursor: 'pointer' }}>
                  {/* 人氣商家：皮膚名稱已拆分到獨立列，不再在此展示 */}
                  {record.skinName && orderType !== '人氣商家' && <Tag color="geekblue" style={{ margin: 0 }}>{record.skinName}</Tag>}
                  <Tag color="green" style={{ margin: 0 }}>{t('promotionOrderManage.daysUnit', { count: days })}</Tag>
                  <Button type="link" size="small" style={{ padding: 0, height: 'auto', fontSize: 12, color: '#1890ff' }}>
                    {t('promotionOrderManage.view')}
                  </Button>
                </Space>
              </Popover>
            )
          }
          return <span style={{ color: '#bfbfbf' }}>-</span>
        }
        // 無敵星星：去重時段展示（最多3行），面板按商圈→日期→時段層級展示
        if (record.dateSlots && record.dateSlots.length > 0) {
          // 收集所有不重複時段，並記錄每個時段出現的日期
          const slotDateMap = new Map<string, string[]>()
          record.dateSlots.forEach(g => {
            g.slots.forEach(slot => {
              if (!slotDateMap.has(slot)) slotDateMap.set(slot, [])
              if (!slotDateMap.get(slot)!.includes(g.date)) {
                slotDateMap.get(slot)!.push(g.date)
              }
            })
          })
          const allSlots = Array.from(slotDateMap.entries()) // [[slot, [dates]]]
          const MAX_SHOW = 3
          const visibleSlots = allSlots.slice(0, MAX_SHOW)
          const hiddenSlots = allSlots.slice(MAX_SHOW)
          const hiddenCount = hiddenSlots.length

          // 面板內容：按商圈→日期→時段層級展示
          const regionGroupMap = new Map<number, { dates: Map<string, string[]> }>()
          record.dateSlots.forEach(g => {
            const r = g.region ?? 0
            if (!regionGroupMap.has(r)) {
              regionGroupMap.set(r, { dates: new Map() })
            }
            const group = regionGroupMap.get(r)!
            if (!group.dates.has(g.date)) {
              group.dates.set(g.date, [])
            }
            g.slots.forEach(slot => {
              if (!group.dates.get(g.date)!.includes(slot)) {
                group.dates.get(g.date)!.push(slot)
              }
            })
          })
          const panelContent = (
            <Space direction="vertical" size={12}>
              {Array.from(regionGroupMap.entries()).map(([regionVal, group]) => {
                const regionName = regionVal > 0
                  ? regionLabel(regionVal as Region)
                  : (Array.isArray(record.region)
                      ? record.region.map(r => regionLabel(r)).join('、')
                      : regionLabel(record.region as Region))
                return (
                  <div key={regionVal}>
                    <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8, color: '#262626' }}>
                      {regionName}
                    </div>
                    {Array.from(group.dates.entries()).map(([date, slots]) => (
                      <div key={date} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
                        <span style={{ fontSize: 13, color: '#595959', minWidth: 90 }}>{date}</span>
                        <Space size={4}>
                          {slots.map((slot, si) => (
                            <Tag key={si} color="blue" style={{ margin: 0 }}>{slot}</Tag>
                          ))}
                        </Space>
                      </div>
                    ))}
                  </div>
                )
              })}
            </Space>
          )

          return (
            <Space direction="vertical" size={2}>
              {visibleSlots.map(([slot, dates], i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Tag color="blue" style={{ margin: 0 }}>{slot}</Tag>
                  <Popover content={panelContent} title={t('promotionOrderManage.allSlots')} trigger="click" placement="bottomLeft">
                    <span style={{ fontSize: 11, color: '#1890ff', cursor: 'pointer' }}>{dates[0]}</span>
                  </Popover>
                  {dates.length > 1 && (
                    <span style={{ fontSize: 11, color: '#1890ff', cursor: 'pointer' }}>+{dates.length - 1}</span>
                  )}
                </div>
              ))}
              {hiddenCount > 0 && (
                <Popover content={panelContent} title={t('promotionOrderManage.allSlots')} trigger="click" placement="bottomLeft">
                  <span style={{ fontSize: 11, color: '#1890ff', cursor: 'pointer' }}>+{hiddenCount}</span>
                </Popover>
              )}
            </Space>
          )
        }
        // 時段推薦：最多展示 2 個時段標籤，超出收進 +N 面板（全部時段 + 購買日期）；
        // +N 入口按列表可點元素規範：Button type=link 继承品牌橙，頁面只補描邊/形態屬性
        if (orderType === '時段推薦' || record.recommendType === RecommendType.TIME_SLOT_AD) {
          const slots = record.mealSlots ?? []
          if (slots.length === 0) return <span style={{ color: 'var(--text-4)' }}>-</span>
          const MAX_SHOW = 2
          const visibleSlots = slots.slice(0, MAX_SHOW)
          const hiddenCount = slots.length - MAX_SHOW
          const days = record.purchaseDays ?? []
          const panelContent = (
            <div style={{ maxWidth: 360, maxHeight: 300, overflowY: 'auto' }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>{`全部時段（${slots.length}）`}</div>
              <Space wrap size={6}>
                {slots.map((slot, si) => <Tag key={si} color="blue" style={{ margin: 0 }}>{slot}</Tag>)}
              </Space>
              {days.length > 0 && (
                <>
                  <div style={{ fontWeight: 600, fontSize: 13, margin: '12px 0 8px' }}>{`購買日期（${days.length} 天）`}</div>
                  <Space wrap size={6}>
                    {days.map((d, di) => <Tag key={di} color="green" style={{ margin: 0 }}>{d}</Tag>)}
                  </Space>
                </>
              )}
            </div>
          )
          return (
            <Space size={6} align="center">
              {visibleSlots.map((slot, si) => <Tag key={si} color="blue" style={{ margin: 0 }}>{slot}</Tag>)}
              {hiddenCount > 0 && (
                <Popover content={panelContent} trigger="click" placement="bottomLeft">
                  <Button type="link" size="small"
                    style={{ border: '1px solid rgba(232,114,12,0.35)', borderRadius: 12, padding: '0 10px', height: 22, fontSize: 12, fontWeight: 600, lineHeight: '20px', flexShrink: 0, whiteSpace: 'nowrap' }}>
                    {`+${hiddenCount} ▾`}
                  </Button>
                </Popover>
              )}
            </Space>
          )
        }
        // 降級：無 dateSlots 時展示 mealSlots
        if (record.mealSlots && record.mealSlots.length > 0) {
          return (
            <Space direction="vertical" size={2}>
              {record.mealSlots.map((slot, index) => (
                <Tag key={index} color="blue" style={{ margin: 0 }}>
                  {slot}
                </Tag>
              ))}
            </Space>
          )
        }
        return <span style={{ color: '#bfbfbf' }}>-</span>
      },
    },
    // 新店廣告：無金額字段，跳過
    ...(orderType !== '新店廣告' ? [{
      title: t('promotionOrderManage.colOrderAmount'),
      dataIndex: 'originalPrice',
      key: 'originalPrice',
      width: 120,
      align: 'right' as const,
      render: (price: number) => `MOP ${price}`,
    },
    {
      title: t('promotionOrderManage.colDiscount'),
      key: 'discount',
      width: 120,
      align: 'right' as const,
      render: (_: unknown, record: BaseOrderItem) => {
        const disc = record.discountAmount ?? (record.originalPrice - record.actualPrice)
        return disc > 0 ? <span style={{ color: '#fa8c16' }}>-MOP {disc}</span> : <span style={{ color: '#bfbfbf' }}>-</span>
      },
    },
    {
      title: t('promotionOrderManage.colPayMode'),
      key: 'payMode',
      width: 110,
      render: (_: unknown, record: BaseOrderItem) => {
        const gd = record.giftDays ?? 0
        const isGift = gd > 0 && record.actualPrice === 0
        const isMixed = gd > 0 && record.actualPrice > 0
        if (isGift) return <Tag color="orange">{t('promotionOrderManage.payModeGift')}</Tag>
        if (isMixed) return <Tag color="green">{t('promotionOrderManage.payModeMixed')}</Tag>
        return <Tag color="gold">{t('promotionOrderManage.payModePromo')}</Tag>
      },
    },
    {
      title: t('promotionOrderManage.colGiftDays'),
      key: 'giftDays',
      width: 90,
      render: (_: unknown, record: BaseOrderItem) => {
        const gd = record.giftDays ?? 0
        return gd > 0
          ? <span style={{ color: '#E8720C', fontWeight: 600 }}>{gd} {t('promotionOrderManage.dayUnit')}</span>
          : <span style={{ color: '#bfbfbf' }}>-</span>
      },
    },
    {
      title: t('promotionOrderManage.colActualPay'),
      dataIndex: 'actualPrice',
      key: 'actualPrice',
      width: 120,
      align: 'right' as const,
      render: (price: number) => (
        <span style={{ color: '#ff4d4f', fontWeight: 600 }}>MOP {price}</span>
      ),
    }
    ] : []),
    {
      title: t('promotionOrderManage.colOrderStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: OrderStatus, record: BaseOrderItem) => {
        // 盤活復蘇/無敵星星/人氣商家：已取消/已中止 顯示為已退款；新店廣告保留已取消
        const keepCancelDisplay = record.recommendType === RecommendType.NEW_STORE_AD
        let displayStatus = status
        if (!keepCancelDisplay && (status === OrderStatus.CANCELLED || status === OrderStatus.ABORTED)) {
          displayStatus = OrderStatus.REFUNDED
        }
        const { label, color } = statusLabel(displayStatus)
        return <Tag color={color}>{label}</Tag>
      },
    },
    // 退款推廣金額 - 僅無敵星星和盤活復蘇顯示，放在訂單狀態後面
    ...(orderType !== '新店廣告' && orderType !== '人氣商家' ? [{
      title: t('promotionOrderManage.colRefundAmount'),
      dataIndex: 'refundAmount',
      key: 'refundAmount',
      width: 120,
      render: (amount: number | undefined) => {
        if (amount === undefined || amount === null) return <span style={{ color: '#bfbfbf' }}>-</span>
        return <span style={{ color: '#ff4d4f', fontWeight: 600 }}>MOP {amount}</span>
      },
    },
    {
      title: t('promotionOrderManage.colRefundGiftDays'),
      key: 'refundGiftDays',
      width: 100,
      render: (_: unknown, record: BaseOrderItem) => {
        const days = record.refundGiftDays
        if (days === undefined || days === null) return <span style={{ color: '#bfbfbf' }}>-</span>
        return <span style={{ color: '#E8720C', fontWeight: 600 }}>{days} {t('promotionOrderManage.dayUnit')}</span>
      },
    }] : []),
    // 退款人 - 無敵星星/盤活復蘇/人氣商家顯示
    ...(orderType !== '新店廣告' ? [{
      title: t('promotionOrderManage.colRefundOperator'),
      key: 'refundOperator',
      width: 160,
      render: (_: unknown, record: BaseOrderItem) => {
        if (!record.refundOperatorId) return <span style={{ color: '#bfbfbf' }}>-</span>
        return (
          <Space direction="vertical" size={0}>
            <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.refundOperatorId}</span>
            <span>{record.refundOperatorName}</span>
          </Space>
        )
      },
    }] : []),
    // 退款時間 - 無敵星星/盤活復蘇/人氣商家顯示
    ...(orderType !== '新店廣告' ? [{
      title: t('promotionOrderManage.colRefundTime'),
      dataIndex: 'refundTime',
      key: 'refundTime',
      width: 175,
      render: (time: string | undefined) => time ? <span style={{ whiteSpace: 'nowrap' }}>{time}</span> : <span style={{ color: '#bfbfbf' }}>-</span>,
    }] : []),
    // 取消人 - 僅新店廣告顯示
    ...(orderType === '新店廣告' ? [{
      title: t('promotionOrderManage.colCancelOperator'),
      key: 'cancelOperator',
      width: 160,
      render: (_: unknown, record: BaseOrderItem) => {
        if (!record.cancelOperatorId) return <span style={{ color: '#bfbfbf' }}>-</span>
        return (
          <Space direction="vertical" size={0}>
            <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.cancelOperatorId}</span>
            <span>{record.cancelOperatorName}</span>
          </Space>
        )
      },
    },
    {
      title: t('promotionOrderManage.colCancelTime'),
      dataIndex: 'cancelTime',
      key: 'cancelTime',
      width: 175,
      render: (time: string | undefined) => time ? <span style={{ whiteSpace: 'nowrap' }}>{time}</span> : <span style={{ color: '#bfbfbf' }}>-</span>,
    }] : []),
    {
      title: t('promotionOrderManage.colOperator'),
      key: 'operator',
      width: 160,
      render: (_: unknown, record: BaseOrderItem) => {
        if (!record.operatorType || !record.operatorId) return <span style={{ color: '#bfbfbf' }}>-</span>
        return (
          <Space direction="vertical" size={0}>
            <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.operatorId}</span>
            <span>{record.operatorName}</span>
          </Space>
        )
      },
    },
    {
      title: t('promotionOrderManage.colOrderTime'),
      dataIndex: 'orderTime',
      key: 'orderTime',
      width: 175,
      render: (time: string) => time ? <span style={{ whiteSpace: 'nowrap' }}>{time}</span> : '-',
    },
    {
      title: t('common.colAction'),
      key: 'action',
      width: 100,
      fixed: 'right',
      render: (_, record) => (
        <Button 
          type="link" 
          size="small"
          onClick={() => navigate(`/order-detail?id=${record.id}&type=${encodeURIComponent(orderType)}${fromSource ? `&from=${encodeURIComponent(fromSource)}` : ''}${entryQuery}`)}
        >
          {t('promotionOrderManage.detail')}
        </Button>
      ),
    },
  ]

  // 重置筛选
  const handleReset = () => {
    setFilters({
      orderNo: '',
      app: undefined,
      channel: undefined,
      groupInfo: undefined,
      storeInfo: undefined,
      algorithmKeyword: '',
      adIdKeyword: '',
      region: undefined,
      status: undefined,
      orderTimeRange: undefined,
      promoTimeRange: undefined,
      refundTimeRange: undefined,
      operatorKeyword: '',
      refundOperatorKeyword: '',
      cancelOperatorKeyword: '',
      labelFilter: undefined,
      scenarioFilter: undefined,
      skinTierFilter: undefined,
      trafficPackageFilter: undefined,
      productId: undefined,
      targetType: undefined,
    })
    // 商品候选的已选项名称快照跟着清空，否则重置后下拉仍挂着上一个商品的名字
    setSelectedProduct(null)
  }

  // 新增订单
  const _handleAdd = () => {
    message.info(t('common.underDev'))
    // TODO: 实现新增订单逻辑
  }

  // 导出订单
  const handleExport = () => {
    const headers = [
      '訂單號', '集團ID', '集團名稱', '門店ID', '門店名稱', '算法ID', '算法名稱', '廣告ID', '廣告名稱',
      '品牌', '業務頻道', '展示場景', '購買內容', '原價', '優惠金額', '實付金額', '退款金額',
      '贈送天數', '贈送抵扣', '訂單狀態', '下單人', '下單時間', '支付時間',
    ]
    const rows = filteredOrders.map(record => [
      record.orderNo,
      record.groupId,
      record.groupName,
      record.storeId,
      record.storeName,
      record.algorithmId,
      record.promotionName,
      record.pricingNo ?? '',
      record.adName ?? '',
      appLabel(record.app),
      channelLabel(record.channel),
      signboardScenarioText(record),
      purchaseContentText(record),
      record.originalPrice,
      record.discountPrice,
      record.actualPrice,
      record.refundAmount ?? 0,
      record.giftDays ?? 0,
      record.giftAmount ?? 0,
      statusLabel(record.status).label,
      record.operatorName || record.operatorId || '',
      record.orderTime,
      record.payTime ?? '',
    ])
    const csv = [headers, ...rows].map(row => row.map(csvText).join(',')).join('\r\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
    link.href = url
    link.download = `推廣訂單_${stamp}.csv`
    link.click()
    URL.revokeObjectURL(url)
    message.success(t('common.exportSuccess'))
  }

  return (
    <div className="content-area">
      {/* 页面标题 */}
      <PromotionOrderPageHeader
        t={t}
        orderType={orderType}
        orderTypeKey={orderTypeKey}
        recommendTypeLabel={recommendTypeLabel}
        onBack={() => navigate(backPath)}
        onBuyAd={() => navigate(`${salesBase}?type=${encodeURIComponent(orderType)}${entryTab ? `&tab=${encodeURIComponent(entryTab)}` : ''}`)}
      />

      {/* 搜索区域 */}
      <div className="search-section">
        <Form layout="inline">
            <Form.Item label={t('promotionOrderManage.colOrderNo')}>
              <Input
                placeholder={t('promotionOrderManage.orderNoPlaceholder')}
                allowClear
                value={filters.orderNo}
                onChange={e => setFilters({ ...filters, orderNo: e.target.value })}
              />
            </Form.Item>
            <Form.Item label={t('common.colBrand')}>
              <Select
                placeholder={t('common.all')}
                allowClear
                value={filters.app}
                onChange={value => setFilters({ ...filters, app: value })}
                options={Object.values(AppType)
                  .filter(v => typeof v === 'number')
                  .map(app => ({
                    label: appLabel(app),
                    value: app,
                  }))}
              />
            </Form.Item>
            {!isGroupBuyScope && (
              <Form.Item label={t('common.colChannel')}>
                <Select
                  placeholder={t('common.all')}
                  allowClear
                  value={filters.channel}
                  onChange={value => setFilters({ ...filters, channel: value })}
                  options={Object.values(RecommendChannel)
                    .filter(v => typeof v === 'number')
                    // 候选不能超出入口 Tab 的频道范围，否则选了另一个场景的频道就永远空列表
                    .filter(channel => !channelScope.length || channelScope.includes(channel))
                    .map(channel => ({
                      label: channelLabel(channel),
                      value: channel,
                    }))}
                />
              </Form.Item>
            )}
            {/* 團購到店频道唯一，入口已把订单收窄到团购到店，再挂一个「業務頻道」筛选只能选自己；
                换成真正有区分度的「推廣對象 + 門店 + 商品」三项 */}
            {isGroupBuyScope && (
              <Form.Item label={t('promotionOrderManage.colTargetType')}>
                <Select
                  placeholder={t('common.all')}
                  allowClear
                  value={filters.targetType}
                  onChange={value => {
                    setFilters({
                      ...filters,
                      targetType: value,
                      // 门店推广不可能命中商品；切回全部也要清掉隐藏的商品约束，否则结果看起来“筛不动”
                      productId: value === 2 ? filters.productId : undefined,
                    })
                    if (value !== 2) setSelectedProduct(null)
                  }}
                  options={[
                    { label: t('algorithm:targetStore'), value: 1 },
                    { label: t('algorithm:targetProduct'), value: 2 },
                  ]}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            {isGroupBuyScope && (
              <Form.Item label={t('promotionOrderManage.colProduct')}>
                <Select
                  showSearch
                  allowClear
                  disabled={filters.targetType === 1}
                  placeholder={t('promotionOrderManage.placeholderIdName')}
                  filterOption={false}
                  loading={productLoading}
                  notFoundContent={productLoading ? t('common.loading') : undefined}
                  onSearch={searchProductOptions}
                  onClear={() => loadProductOptions('')}
                  onPopupScroll={handleProductPopupScroll}
                  value={filters.productId}
                  onChange={(val, option) => {
                    setFilters({
                      ...filters,
                      productId: val,
                      // 选中商品就必然是商品推广；单独清空商品仍停在商品推广，方便连续换商品
                      targetType: val ? 2 : filters.targetType,
                    })
                    const chosen = option as { label?: unknown } | undefined
                    setSelectedProduct(val
                      ? { value: val, label: String(chosen?.label ?? val) }
                      : null)
                  }}
                  options={productSelectOptions}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            <Form.Item label={t('promotionOrderManage.colGroupSearch')}>
              <Select
                showSearch
                allowClear
                placeholder={t('promotionOrderManage.placeholderIdName')}
                optionFilterProp="label"
                value={filters.groupInfo}
                onChange={val => setFilters({ ...filters, groupInfo: val })}
                options={[
                  { label: 'G10001 - 澳門美食集團', value: 'G10001' },
                  { label: 'G10002 - 閃蜂餐飲連鎖', value: 'G10002' },
                  { label: 'G10003 - 大灣區餐飲集團', value: 'G10003' },
                ]}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item label={t('promotionOrderManage.colStoreSearch')}>
              <Select
                showSearch
                allowClear
                placeholder={t('promotionOrderManage.placeholderIdName')}
                filterOption={false}
                onSearch={loadStoreOptions}
                onClear={() => loadStoreOptions()}
                value={filters.storeInfo}
                onChange={val => setFilters({ ...filters, storeInfo: val })}
                options={storeOptions}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item label={t('promotionOrderManage.colAlgoName')}>
              <Select
                showSearch
                allowClear
                placeholder={t('promotionOrderManage.placeholderIdName')}
                value={filters.algorithmKeyword || undefined}
                onChange={value => setFilters({ ...filters, algorithmKeyword: value || '' })}
                filterOption={(input, option) => {
                  const keyword = input.toLowerCase()
                  const label = (option?.label ?? '').toString().toLowerCase()
                  const value = (option?.value ?? '').toString().toLowerCase()
                  return label.includes(keyword) || value.includes(keyword)
                }}
                options={orders
                  .filter(o => !orderType || recommendTypeLabel(o.recommendType) === orderType)
                  .reduce((acc, o) => {
                    if (!acc.find(item => item.value === o.algorithmId)) {
                      acc.push({ label: `${o.algorithmId} - ${o.promotionName}`, value: o.algorithmId })
                    }
                    return acc
                  }, [] as { label: string; value: string }[])
                }
              />
            </Form.Item>
            {/* 广告ID/名称：按成交定价编号与广告名称快照；新店无定价，不提供 */}
            {orderType !== '新店廣告' && (
              <Form.Item label="廣告ID/名稱">
                <Select
                  showSearch
                  allowClear
                  placeholder={t('promotionOrderManage.placeholderIdName')}
                  value={filters.adIdKeyword || undefined}
                  onChange={value => setFilters({ ...filters, adIdKeyword: value || '' })}
                  filterOption={(input, option) => {
                    const keyword = input.toLowerCase()
                    const label = (option?.label ?? '').toString().toLowerCase()
                    const value = (option?.value ?? '').toString().toLowerCase()
                    return label.includes(keyword) || value.includes(keyword)
                  }}
                  options={orders
                    .filter(o => !orderType || recommendTypeLabel(o.recommendType) === orderType)
                    .reduce((acc, o) => {
                      const key = o.pricingNo || ''
                      if (key && !acc.find(item => item.value === key)) {
                        acc.push({ label: `${o.pricingNo} - ${o.adName || '—'}`, value: key })
                      }
                      return acc
                    }, [] as { label: string; value: string }[])
                  }
                />
              </Form.Item>
            )}
            {orderType !== '人氣商家' && orderType !== '金字招牌' && orderType !== '投流廣告' && (
              <Form.Item label={t('promotionOrderManage.colPromoRegion')}>
                <TreeSelect
                  placeholder={t('common.all')}
                  allowClear
                  showSearch
                  treeDefaultExpandAll
                  treeNodeFilterProp="title"
                  value={filters.region}
                  onChange={value => setFilters({ ...filters, region: value })}
                  treeData={regionTreeData}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            {orderType === '投流廣告' && (
              <Form.Item label={'流量包'}>
                <Select
                  placeholder={t('common.all')}
                  allowClear
                  value={filters.trafficPackageFilter}
                  onChange={value => setFilters({ ...filters, trafficPackageFilter: value })}
                  options={[
                    // 從當前類型訂單中收集不重複的流量包名稱，另附「自定義」選項
                    ...Array.from(new Set(
                      orders
                        .filter(o => o.recommendType === RecommendType.TRAFFIC_AD && o.trafficMode === 'tier' && o.trafficPackageName)
                        .map(o => o.trafficPackageName as string),
                    )).map(name => ({ label: name, value: name })),
                    ...(orders.some(o => o.recommendType === RecommendType.TRAFFIC_AD && o.trafficMode === 'custom')
                      ? [{ label: '自定義', value: 'custom' }]
                      : []),
                  ]}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            {orderType === '金字招牌' && (
              <Form.Item label={'購買內容'}>
                <Select
                  placeholder={t('common.all')}
                  allowClear
                  value={filters.labelFilter}
                  onChange={value => setFilters({ ...filters, labelFilter: value })}
                  options={Object.entries(SIGNBOARD_LABEL_CN).map(([key, cfg]) => ({
                    label: `${cfg.icon} ${cfg.label}`,
                    value: key,
                  }))}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            {orderType === '金字招牌' && (
              <Form.Item label={'展示場景'}>
                <Select
                  placeholder={t('common.all')}
                  allowClear
                  value={filters.scenarioFilter}
                  onChange={value => setFilters({ ...filters, scenarioFilter: value })}
                  options={SIGNBOARD_SCENARIOS.map(scenario => ({
                    label: `${scenario.icon} ${scenario.label}`,
                    value: scenario.apiValue,
                  }))}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            {orderType === '人氣商家' && (
              <Form.Item label={t('promotionOrderManage.colSkinTier')}>
                <Select
                  placeholder={t('common.all')}
                  allowClear
                  value={filters.skinTierFilter}
                  onChange={value => setFilters({ ...filters, skinTierFilter: value })}
                  options={Object.entries(SKIN_TIER_CN).map(([key, cfg]) => ({
                    label: cfg.label,
                    value: key,
                  }))}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )}
            <Form.Item label={t('promotionOrderManage.colOrderStatus')}>
              <Select
                placeholder={t('common.all')}
                allowClear
                value={filters.status}
                onChange={value => setFilters({ ...filters, status: value })}
                options={Object.values(OrderStatus)
                  .filter(v => typeof v === 'number')
                  .filter(status => {
                    // 新店廣告：不顯示已退款
                    if (orderType === '新店廣告') {
                      return status !== OrderStatus.REFUNDED
                    }
                    // 人氣商家：不顯示已取消/已中止（付費購買顯示已退款）
                    if (orderType === '人氣商家') {
                      return status !== OrderStatus.CANCELLED && status !== OrderStatus.ABORTED
                    }
                    // 盤活復蘇/無敵星星：不顯示已取消/已中止
                    return status !== OrderStatus.CANCELLED && status !== OrderStatus.ABORTED
                  })
                  .map(status => ({
                    label: statusLabel(status as OrderStatus).label,
                    value: status,
                  }))}
              />
            </Form.Item>
            <Form.Item label={t('promotionOrderManage.colOrderTime')}>
              <RangePicker style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label={t('promotionOrderManage.colPromoTime')}>
              <RangePicker style={{ width: '100%' }} />
            </Form.Item>
            {orderType !== '新店廣告' && (
              <>
                <Form.Item label={t('promotionOrderManage.colRefundOperator')}>
                  <Input
                    placeholder={t('promotionOrderManage.operatorIdNamePlaceholder')}
                    allowClear
                    value={filters.refundOperatorKeyword}
                    onChange={e => setFilters({ ...filters, refundOperatorKeyword: e.target.value })}
                  />
                </Form.Item>
                <Form.Item label={t('promotionOrderManage.colRefundTime')}>
                  <RangePicker style={{ width: '100%' }} />
                </Form.Item>
              </>
            )}
            {orderType === '人氣商家' && (
              <>
                <Form.Item label={t('promotionOrderManage.colRefundOperator')}>
                  <Input
                    placeholder={t('promotionOrderManage.operatorNamePlaceholder')}
                    allowClear
                    value={filters.refundOperatorKeyword}
                    onChange={e => setFilters({ ...filters, refundOperatorKeyword: e.target.value })}
                  />
                </Form.Item>
                <Form.Item label={t('promotionOrderManage.colRefundTime')}>
                  <RangePicker style={{ width: '100%' }} />
                </Form.Item>
              </>
            )}
            {orderType === '新店廣告' && (
              <>
                <Form.Item label={t('promotionOrderManage.colCancelOperator')}>
                  <Input
                    placeholder={t('promotionOrderManage.operatorNamePlaceholder')}
                    allowClear
                    value={filters.cancelOperatorKeyword}
                    onChange={e => setFilters({ ...filters, cancelOperatorKeyword: e.target.value })}
                  />
                </Form.Item>
                <Form.Item label={t('promotionOrderManage.colCancelTime')}>
                  <RangePicker style={{ width: '100%' }} />
                </Form.Item>
              </>
            )}
            <Form.Item label={t('promotionOrderManage.colOperator')}>
              <Input
                placeholder={t('promotionOrderManage.operatorIdNamePlaceholder')}
                allowClear
                value={filters.operatorKeyword}
                onChange={e => setFilters({ ...filters, operatorKeyword: e.target.value })}
              />
            </Form.Item>
            <Form.Item>
              <div className="search-actions">
                <Button type="primary" icon={<SearchOutlined />}>
                  {t('common.search')}
                </Button>
                <Button onClick={handleReset}>{t('common.reset')}</Button>
              </div>
            </Form.Item>
          </Form>
      </div>

      {/* 列配置与表格：key 随入口重建，避免团购与外卖两份列偏好互相污染 */}
      <ScopeAwareOrderTable
        key={columnScopeKey}
        columnKey={columnScopeKey}
        columnMeta={columnMeta}
        columns={columns}
        dataSource={filteredOrders}
        loading={loading}
        // 团购多了推廣對象(112)+推廣商品(300)，門店列 180→240，滚动宽度同步上调，否则列被挤到换行
        scrollX={(isGroupBuyScope ? 3272 : 2800) + (orderType === '金字招牌' ? 180 : 0)}
        t={t}
        onExport={handleExport}
        onTableChange={() => setScopeModalRowId(null)}
      />
    </div>
  )
}

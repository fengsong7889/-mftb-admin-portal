/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端界面交付 · 总览画廊
 *
 * 把「到家 / 到店商户通」需要交付给 UI 的每个界面 × 每种状态，用缩小的手机壳平铺出来，
 * 每张下方配「路径 / 触发 / 状态」速览，点「查看完整說明」放大到全尺寸手机 + 七维度说明。
 * 数据真源在 `merchantSpec.ts`；界面样子由 `preview` 受控注入（`merchantPreviewFixtures.ts`），
 * 因此不依赖实时后端，任何账号 / 网络下都稳定可核对。
 */
import { useEffect, useMemo, useState } from 'react'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { adTypeName } from './adCatalog'
import PhoneFrame from './PhoneFrame'
import { MerchantProvider } from './merchantContext'
import MerchantHome from './MerchantHome'
import MerchantAdCard from './MerchantAdCard'
import MerchantWeightScore from './MerchantWeightScore'
import MerchantBalanceDetail from './MerchantBalanceDetail'
import MerchantGiftDetail from './MerchantGiftDetail'
import { OrdersScreen, OrderDetailScreen } from './MerchantOrders'
import { StoreStep } from './MerchantPurchase'
import { MerchantPromotionPaths } from './MerchantPromoData'
import MerchantIntro from './MerchantIntro'
import { PREVIEW_STORE, PREVIEW_ALGO, previewCatalog, resolvePreviewStore } from './merchantPreviewFixtures'
import MerchantPurchaseAtlas, { MerchantPurchaseSuccessAtlas } from './MerchantPurchaseAtlas'
import { PreviewScreenShell, createPreviewNav } from './merchantPreview'
import {
  MERCHANT_DOC_GROUPS,
  STATE_LABEL,
  loadDocs,
  saveDocs,
  stateBadgeTone,
  type MerchantDeliveryGroup,
  type MerchantScreenDoc,
} from './merchantSpec'
import { MerchantDocCard } from './MerchantSpecPanel'

/** 原子卡瓦片用哪个广告类型呈现：与真实首页同源（配色 / 名称走后台常量） */
const ATOM_TYPE: Record<NonNullable<MerchantScreenDoc['atom']>, number> = {
  normal: AlgorithmType.INVINCIBLE_STAR,
  soldOut: AlgorithmType.POPULAR_MERCHANT_KA,
  pending: AlgorithmType.TRAFFIC_AD,
  compact: AlgorithmType.GOLDEN_SIGNBOARD,
}

/** 各界面导航栏标题（沿用 MerchantShell 的 NAV_TITLE 口径） */
const SHELL_TITLE: Record<string, string> = {
  weightScore: '權重分詳情', balance: '虛擬推廣金賬戶', gift: '可用贈送',
  orders: '推廣記錄', orderDetail: '訂單詳情', orderRefund: '訂單詳情', promoPaths: '曝光路徑',
  store: '選擇門店', cells: '選購時段', cart: '確認訂單', success: '購買成功', intro: '活動介紹',
  buyFlow: '購買廣告', purchaseSuccess: '購買成功',
}

/** 渲染某个交付界面（不含手机外壳）：整屏走业务组件 + preview，原子件直出单卡 */
export function MerchantDeliveryScreenView({ doc }: { doc: MerchantScreenDoc }) {
  const nav = useMemo(() => createPreviewNav({ key: 'home' }), [])
  const { renderer, preview } = doc

  if (renderer === 'adCard') {
    const atom = doc.atom ?? 'normal'
    return (
      <MerchantProvider>
        <div className="ap-screen">
          <div className="ap-body">
            <MerchantAdCard
              type={preview.adType ?? ATOM_TYPE[atom]}
              variant={atom === 'compact' ? 'compact' : 'normal'}
              soldOut={atom === 'soldOut'}
              pending={atom === 'pending'}
              onPurchase={() => {}}
            />
          </div>
        </div>
      </MerchantProvider>
    )
  }

  // 购买动线各屏需要 context 预置门店 / 方案 / 库存 / 购物车才能静态出图
  const seed = renderer === 'buyFlow' || renderer === 'purchaseSuccess'
      ? { store: PREVIEW_STORE, brand: 'shanfeng' as const, algo: PREVIEW_ALGO, channel: preview.channel, adCatalog: previewCatalog(preview.channel, preview.variant === 'product' ? 'product' : 'store'), adTarget: preview.variant === 'productTarget' || preview.variant === 'product' ? 'product' as const : 'store' as const }
      : renderer === 'home'
        ? { store: resolvePreviewStore(preview.store), brand: 'shanfeng' as const, channel: preview.channel, adTarget: preview.variant === 'productTarget' ? 'product' as const : 'store' as const }
        : undefined

  const body = renderer === 'home' ? <MerchantHome nav={nav} preview={preview} />
    : renderer === 'weightScore' ? <MerchantWeightScore preview={preview} />
    : renderer === 'balance' ? <MerchantBalanceDetail groupCode="G001" preview={preview} />
    : renderer === 'gift' ? <MerchantGiftDetail storeId={PREVIEW_STORE.id} businessType={preview.channel} preview={preview} />
    : renderer === 'orders' ? <OrdersScreen nav={nav} preview={preview} />
    : renderer === 'orderDetail' ? <OrderDetailScreen nav={nav} orderNo="SF2026122100001" preview={preview} initialSection={preview.state?.startsWith('promotion') ? 'promotion' : 'order'} initialPromotionView={preview.state === 'promotionList' ? 'list' : 'chart'} />
    : renderer === 'orderRefund' ? <OrderDetailScreen nav={nav} orderNo="SF2026122100001" preview={preview} initialSection={preview.state?.startsWith('promotion') ? 'promotion' : 'order'} initialPromotionView={preview.state === 'promotionList' ? 'list' : 'chart'} />
    : renderer === 'promoPaths' ? <MerchantPromotionPaths orderNo="SF2026122100001" preview={preview} />
    : renderer === 'store' ? <StoreStep nav={nav} preview={preview} />
    : renderer === 'buyFlow' ? <MerchantPurchaseAtlas nav={nav} preview={preview} />
    : renderer === 'purchaseSuccess' ? <MerchantPurchaseSuccessAtlas nav={nav} preview={preview} />
    : renderer === 'intro' ? <MerchantIntro nav={nav} algoType={AlgorithmType.INVINCIBLE_STAR} algoId={9001} algoName="無敵星星" channel={preview.channel} preview={preview} />
    : null

  const title = renderer === 'home' ? (preview.channel === 2 ? '到店商戶通' : '到家商戶通') : (SHELL_TITLE[renderer] ?? '')
  const isPurchaseScreen = ['buyFlow', 'purchaseSuccess'].includes(renderer)
  const viewOrdersAction = isPurchaseScreen ? (
    <button type="button" className="ap-navbar-action" onClick={() => nav.push({ key: 'orders', algoType: preview.adType ?? AlgorithmType.INVINCIBLE_STAR })}>查看訂單</button>
  ) : undefined
  return (
    <MerchantProvider seed={seed}>
      <PreviewScreenShell title={title} borderless={renderer === 'home'} navbarAction={viewOrdersAction} navbarClassName={isPurchaseScreen ? 'ap-atlas-navbar' : undefined}>
        {body}
      </PreviewScreenShell>
    </MerchantProvider>
  )
}

/** 单张画廊瓦片：缩小手机壳 + 速览 caption */
function GalleryTile({ doc, onOpen }: { doc: MerchantScreenDoc; onOpen: () => void }) {
  return (
    <figure className="ap-gallery-tile">
      {/* 手机壳内本身带按钮，外层用 div（role=button）包裹避免 <button> 嵌套，失焦/回车仍可点开大图 */}
      <div
        className="ap-gallery-phone"
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
        title="點擊查看大圖與完整說明"
      >
        <PhoneFrame>
          <MerchantDeliveryScreenView doc={doc} />
        </PhoneFrame>
      </div>
      <figcaption className="ap-gallery-caption">
        <span className={`ap-cap-badge ap-cap-badge--${stateBadgeTone(doc.preview.state)}`}>
          {STATE_LABEL[doc.preview.state ?? 'normal']}
        </span>
        {doc.preview.channel === 2 && <span className="ap-cap-portal ap-cap-portal--groupbuy">到店</span>}
        {doc.preview.channel === 1 && <span className="ap-cap-portal ap-cap-portal--delivery">到家</span>}
        <h4 className="ap-cap-name">{doc.name}</h4>
        <p className="ap-cap-line"><b>路徑</b>{doc.path}</p>
        <p className="ap-cap-line"><b>觸發</b>{doc.trigger}</p>
        <button type="button" className="ap-cap-more" onClick={onOpen}>查看完整說明 ›</button>
      </figcaption>
    </figure>
  )
}

export default function MerchantDeliveryGallery() {
  const [group, setGroup] = useState<MerchantDeliveryGroup>('购买动线')
  const [channelFilter, setChannelFilter] = useState<'all' | 1 | 2>('all')
  const [adTypeFilter, setAdTypeFilter] = useState<'all' | number>('all')
  const [docs, setDocs] = useState<MerchantScreenDoc[]>(() => loadDocs('购买动线'))
  const [active, setActive] = useState<MerchantScreenDoc | null>(null)

  // 切分组时重载该组文档（含各自 localStorage 覆盖）
  useEffect(() => {
    setDocs(loadDocs(group))
    setAdTypeFilter('all')
  }, [group])

  const adTypeOptions = useMemo(
    () => [...new Set(docs.map(doc => doc.preview.adType).filter((type): type is number => type != null))],
    [docs],
  )

  const visible = useMemo(
    () => docs.filter(doc => (channelFilter === 'all' || doc.preview.channel === channelFilter)
      && (group !== '购买动线' || adTypeFilter === 'all' || doc.preview.adType === adTypeFilter)),
    [docs, channelFilter, group, adTypeFilter],
  )

  function handleEdit(key: string, field: keyof MerchantScreenDoc, value: string) {
    const next = docs.map((doc) => (doc.key === key ? { ...doc, [field]: value } : doc))
    setDocs(next)
    saveDocs(group, next)
  }

  const isEmptyGroup = visible.length === 0

  return (
    <div className="ap-gallery">
      <div className="ap-gallery-toolbar">
        <div className="ap-gallery-tabs" role="tablist" aria-label="交付分組">
          {MERCHANT_DOC_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              className={`ap-gallery-tab${group === g ? ' is-on' : ''}`}
              onClick={() => setGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="ap-gallery-channel" role="group" aria-label="頻道過濾">
          {([['all', '全部'], [1, '到家'], [2, '到店']] as const).map(([value, label]) => (
            <button
              key={String(value)}
              type="button"
              className={`ap-gallery-channel-btn${channelFilter === value ? ' is-on' : ''}`}
              onClick={() => setChannelFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {group === '购买动线' && (
          <div className="ap-gallery-channel ap-gallery-adtypes" role="group" aria-label="廣告類型篩選">
            <button type="button" className={`ap-gallery-channel-btn${adTypeFilter === 'all' ? ' is-on' : ''}`} onClick={() => setAdTypeFilter('all')}>全部廣告</button>
            {adTypeOptions.map(type => (
              <button key={type} type="button" className={`ap-gallery-channel-btn${adTypeFilter === type ? ' is-on' : ''}`} onClick={() => setAdTypeFilter(type)}>{adTypeName(type)}</button>
            ))}
          </div>
        )}
      </div>

      {isEmptyGroup ? (
        <div className="ap-gallery-empty">
          「{group}」分組暂无可展示的界面。
        </div>
      ) : (
        <div className="ap-gallery-grid">
          {visible.map((doc) => (
            <GalleryTile key={doc.key} doc={doc} onOpen={() => setActive(doc)} />
          ))}
        </div>
      )}

      {active && (
        <div className="ap-lightbox-mask" onClick={() => setActive(null)} role="dialog" aria-modal="true" aria-label={active.name}>
          <div className="ap-lightbox-panel" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="ap-lightbox-close" onClick={() => setActive(null)}>×</button>
            <div className="ap-lightbox-phone">
              <PhoneFrame>
                <MerchantDeliveryScreenView doc={active} />
              </PhoneFrame>
            </div>
            <div className="ap-lightbox-doc">
              <MerchantDocCard
                doc={active}
                editable
                onChange={(field, value) => handleEdit(active.key, field, value)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

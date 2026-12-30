/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端预览 · 承载壳（/app-preview?app=merchant）
 *
 * 在原有「实时原型」单手机壳之上，扩出三态：
 * - 實時原型：完全沿用现状（`<MerchantApp/>` 真实下单闭环），零改动、零回归；
 * - 交付總覽：平铺到家 / 到店商户通每个界面 × 每种状态，供 UI 逐页核对；
 * - 界面說明：左侧单台手机跟随选中界面，右侧「七维度」说明面板（参考用户端右侧 spec 面板）。
 */
import { useState } from 'react'
import PhoneFrame from './PhoneFrame'
import MerchantApp from './MerchantApp'
import MerchantDeliveryGallery, { MerchantDeliveryScreenView } from './MerchantDeliveryGallery'
import MerchantSpecPanel from './MerchantSpecPanel'
import { MERCHANT_SCREEN_DOCS, type MerchantScreenDoc } from './merchantSpec'

type HubMode = 'live' | 'gallery' | 'docs'

const MODES: { value: HubMode; label: string; hint: string }[] = [
  { value: 'live', label: '實時原型', hint: '真實下單閉環，與現狀一致' },
  { value: 'gallery', label: '交付總覽', hint: '平鋪所有界面與狀態，逐頁核對' },
  { value: 'docs', label: '界面說明', hint: '左機右說，七維度交付說明' },
]

export default function MerchantDeliveryHub() {
  const [mode, setMode] = useState<HubMode>('live')
  const [activeDoc, setActiveDoc] = useState<MerchantScreenDoc>(MERCHANT_SCREEN_DOCS[0])

  return (
    <div className="ap-hub">
      <div className="ap-hub-modes" role="tablist" aria-label="商家端預覽模式">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="tab"
            aria-selected={mode === m.value}
            className={`ap-hub-mode${mode === m.value ? ' is-on' : ''}`}
            onClick={() => setMode(m.value)}
            title={m.hint}
          >
            {m.label}
          </button>
        ))}
      </div>

      {mode === 'live' && (
        <div className="ap-hub-live">
          <PhoneFrame><MerchantApp /></PhoneFrame>
        </div>
      )}

      {mode === 'gallery' && <MerchantDeliveryGallery />}

      {mode === 'docs' && (
        <div className="ap-hub-dual">
          <div className="ap-hub-phone">
            <PhoneFrame><MerchantDeliveryScreenView doc={activeDoc} /></PhoneFrame>
            <span className="ap-hub-phone-label">{activeDoc.name}</span>
          </div>
          <MerchantSpecPanel activeKey={activeDoc.key} onSelect={setActiveDoc} />
        </div>
      )}
    </div>
  )
}

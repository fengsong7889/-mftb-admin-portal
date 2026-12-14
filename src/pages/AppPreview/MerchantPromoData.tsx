/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 推廣數據（第 4 批）
 *
 * 现状（已核实，不是猜测）：仓库内不存在广告曝光/点击的回流 Controller、实体或 SQL，
 * 后台订单详情页的推广指标部分仍是前端随机数。因此本页**只搭结构、不给数字**：
 * 所有指标位显示 `--`，并明确说明数据尚未接入。
 *
 * 为什么不做演示数据：商家会拿推广数据判断投放效果并决定是否复购，
 * 伪造曝光/点击等于误导经营决策，风险高于"暂时没有数据"。
 * 待真实回流链路建成后，把本页的占位替换为接口返回即可，结构无需调整。
 */
import { adTypeName } from './adCatalog'

/** 指标位：接入真实数据后按同一顺序填充 */
const METRICS = [
  { key: 'exposure', label: '曝光量' },
  { key: 'click', label: '點擊量' },
  { key: 'ctr', label: '點擊率' },
  { key: 'order', label: '成交單數' },
]

export default function MerchantPromoData({ orderNo, algoType }: { orderNo: string; algoType: number }) {
  return (
    <div className="ap-body">
      <div className="ap-pd-head">
        <div className="ap-pd-type">{adTypeName(algoType)}</div>
        <div className="ap-pd-order">訂單號 {orderNo}</div>
      </div>

      {/* 指标位：统一显示 --，不填演示数字 */}
      <div className="ap-pd-metrics">
        {METRICS.map((m) => (
          <div key={m.key} className="ap-pd-metric">
            <div className="ap-pd-metric-value">--</div>
            <div className="ap-pd-metric-label">{m.label}</div>
          </div>
        ))}
      </div>

      <div className="ap-pd-notice">
        <div className="ap-pd-notice-title">推廣數據尚未接入</div>
        <div className="ap-pd-notice-text">
          曝光與點擊的採集、回流鏈路仍在建設中，接入後本頁將展示真實數據。
          在此之前不會顯示任何估算或演示數字，避免影響您的投放判斷。
        </div>
      </div>

      <div className="ap-card">
        <div className="ap-section-title" style={{ marginTop: 0 }}>接入後將展示</div>
        <div className="ap-pd-row"><span>投放日期</span><span>曝光量 / 點擊量</span></div>
        <div className="ap-pd-row"><span>投放時段</span><span>曝光量 / 點擊量</span></div>
        <div className="ap-pd-row"><span>投放商圈</span><span>曝光量 / 點擊量</span></div>
        <div className="ap-pd-row"><span>點擊率</span><span>點擊量 ÷ 曝光量</span></div>
      </div>
    </div>
  )
}

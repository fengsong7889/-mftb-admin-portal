/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 阅读版插图。左页原型图 / 流程图 / 封面全部为内联 SVG，
 * 颜色一律走 prdReader.css 的 f-* 类（主题令牌），深浅色阅读主题自动适配。
 */
import type { PrdFigureKind, PrdProduct } from './data'

/** 五角星多边形顶点 */
function starPoints(cx: number, cy: number, outer: number, inner: number): string {
  const pts: string[] = []
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (Math.PI / 5) * i - Math.PI / 2
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`)
  }
  return pts.join(' ')
}

/** 书架书籍封面（书脊 + 分类标签 + 大字书名 + PRODUCT 编号，效果图形态）；customColor 时书身/书脊跟随 */
export function PrdCover({ product, index = 1, label = '產品需求文檔' }: { product: PrdProduct; index?: number; label?: string }) {
  const name = product.name
  const splitAt = name.length <= 4 ? 2 : name.length === 5 ? 2 : 4
  const line1 = name.slice(0, splitAt)
  const line2 = name.slice(splitAt)
  const fontSize = Math.max(line1.length, line2.length) > 4 ? 24 : 30
  const hex = product.customColor
  return (
    <svg className="prdr-cover" data-accent={product.accent} viewBox="0 0 200 260" role="img" aria-label={`${product.name} 封面`}>
      {/* 书页侧边 */}
      <rect x="188" y="6" width="8" height="248" rx="3" className="f-cover-deco" opacity="0.28" />
      {/* 书身：自定义色优先，否则走语义色档位 */}
      <rect x="4" y="0" width="188" height="260" rx="6" className="cover-body" style={hex ? { fill: hex } : undefined} />
      {/* 书脊压痕：自定义色时用同色加深 */}
      <rect x="4" y="0" width="16" height="260" className="cover-spine"
        style={hex ? { fill: `color-mix(in srgb, ${hex} 78%, black)` } : undefined} />
      <line x1="22" y1="6" x2="22" y2="254" className="f-cover-ring" opacity="0.22" strokeWidth="1" />
      {/* 分类标签 */}
      <text x="36" y="34" className="f-cover-deco f-cover-label" opacity="0.9">{label}</text>
      {/* 书名（两行） */}
      <text x="36" y="96" className="f-cover-deco" style={{ fontSize, fontWeight: 700 }}>{line1}</text>
      {line2 && <text x="36" y="96" dy={fontSize + 8} className="f-cover-deco" style={{ fontSize, fontWeight: 700 }}>{line2}</text>}
      <rect x="36" y={line2 ? 96 + fontSize + 22 : 112} width="34" height="3" className="f-cover-deco" opacity="0.75" />
      {/* 装饰圆环 */}
      <circle cx="150" cy="176" r="40" fill="none" className="f-cover-ring" strokeWidth="1.5" />
      <circle cx="150" cy="176" r="26" fill="none" className="f-cover-ring" strokeWidth="1" opacity="0.5" />
      {/* 底部编号 */}
      <text x="36" y="238" className="f-cover-deco f-cover-band" opacity="0.85">PRODUCT · {String(index).padStart(2, '0')}</text>
    </svg>
  )
}

function ChartFigure() {
  const bars = [128, 156, 142, 188, 214, 246]
  const line = [300, 288, 296, 268, 244, 218]
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="基線曝光與點擊率圖">
      <text x="40" y="42" className="f-ink f-fig-title">店鋪維度基線 · 近 6 週</text>
      <text x="40" y="62" className="f-sub f-fig-note">曝光（柱）與點擊率（線）互相稀釋，單品帶不動</text>
      {[0, 1, 2, 3].map(i => (
        <line key={i} x1="40" y1={120 + i * 70} x2="400" y2={120 + i * 70} className="f-line-soft" strokeDasharray="3 5" />
      ))}
      {bars.map((h, i) => (
        <rect key={i} x={62 + i * 58} y={380 - h} width="34" height={h} rx="5" className="f-brand" opacity={0.55 + i * 0.09} />
      ))}
      <polyline points={line.map((y, i) => `${79 + i * 58},${y}`).join(' ')} fill="none" className="f-info-line" strokeWidth="2.5" strokeLinejoin="round" />
      {line.map((y, i) => <circle key={i} cx={79 + i * 58} cy={y} r="4" className="f-info" />)}
      {bars.map((_, i) => (
        <text key={i} x={79 + i * 58} y="402" textAnchor="middle" className="f-sub f-fig-tick">週{i + 1}</text>
      ))}
      <rect x="40" y="436" width="150" height="30" rx="15" className="f-brand-soft" />
      <rect x="56" y="446" width="10" height="10" rx="2" className="f-brand" />
      <text x="74" y="456" className="f-body f-fig-note">曝光量（萬次）</text>
      <rect x="206" y="436" width="150" height="30" rx="15" className="f-info-soft" />
      <line x1="222" y1="451" x2="238" y2="451" className="f-info-line" strokeWidth="2.5" />
      <text x="246" y="456" className="f-body f-fig-note">點擊率（%）</text>
      <rect x="286" y="84" width="114" height="30" rx="15" className="f-success-soft" />
      <text x="343" y="104" textAnchor="middle" className="f-success f-fig-note">目標 CTR +18%</text>
    </svg>
  )
}

function FlowFigure() {
  const nodes = [
    { title: '商家配置', sub: '預算 · 出價 · 時段' },
    { title: '星星評分', sub: 'T+1 五因子加權' },
    { title: '投放混排', sub: '廣告 × 自然同卡' },
    { title: '曝光計費', sub: '去重 · 預算校驗' },
    { title: '數據看板', sub: 'T+1 校準回流' },
  ]
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="主流程圖">
      <defs>
        <marker id="prdr-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="f-brand" />
        </marker>
      </defs>
      {nodes.map((n, i) => {
        const y = 26 + i * 98
        return (
          <g key={n.title}>
            {i > 0 && <line x1="220" y1={y - 40} x2="220" y2={y - 6} className="f-brand-line" strokeWidth="2" markerEnd="url(#prdr-arrow)" />}
            <rect x="100" y={y} width="240" height="58" rx="12" className="f-paper f-line" />
            <circle cx="130" cy={y + 29} r="15" className="f-brand-soft" />
            <text x="130" y={y + 34} textAnchor="middle" className="f-brand f-fig-num">{i + 1}</text>
            <text x="156" y={y + 26} className="f-ink f-fig-node">{n.title}</text>
            <text x="156" y={y + 44} className="f-sub f-fig-note">{n.sub}</text>
          </g>
        )
      })}
    </svg>
  )
}

function PhoneFigure() {
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="團購卡手機原型">
      <defs>
        <linearGradient id="prdr-phone-img" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="stop-a" />
          <stop offset="1" className="stop-b" />
        </linearGradient>
      </defs>
      <rect x="95" y="10" width="250" height="500" rx="34" className="f-paper f-line" strokeWidth="2" />
      <rect x="185" y="22" width="70" height="13" rx="6.5" className="f-sunken" />
      <text x="118" y="33" className="f-sub f-fig-tick">9:41</text>
      <rect x="113" y="48" width="214" height="26" rx="13" className="f-sunken" />
      <circle cx="128" cy="61" r="5" fill="none" className="f-sub-line" strokeWidth="1.6" />
      <line x1="132" y1="65" x2="136" y2="69" className="f-sub-line" strokeWidth="1.6" />
      <text x="142" y="65" className="f-sub f-fig-tick">搜索團購商品</text>
      {['美食', '休閑娛樂', '麗人'].map((c, i) => (
        <g key={c}>
          <rect x={113 + i * 74} y="84" width="66" height="22" rx="11" className={i === 0 ? 'f-brand-soft' : 'f-sunken'} />
          <text x={146 + i * 74} y="99" textAnchor="middle" className={`${i === 0 ? 'f-brand' : 'f-sub'} f-fig-tick`}>{c}</text>
        </g>
      ))}
      <rect x="113" y="118" width="214" height="306" rx="12" className="f-paper f-line-soft" />
      <rect x="113" y="118" width="214" height="118" rx="12" fill="url(#prdr-phone-img)" />
      <polygon points={starPoints(140, 148, 16, 6.5)} className="f-cover-deco" opacity="0.9" />
      <rect x="270" y="128" width="46" height="18" rx="9" className="f-cover-deco" opacity="0.25" />
      <text x="293" y="141" textAnchor="middle" className="f-cover-deco f-fig-tick">熱賣</text>
      <text x="125" y="258" className="f-ink f-fig-card-title">招牌雙人餐 · 無敵星星</text>
      <text x="125" y="276" className="f-ink f-fig-card-title">門店熱賣 TOP1 套餐</text>
      {[0, 1, 2, 3, 4].map(i => (
        <polygon key={i} points={starPoints(133 + i * 16, 296, 6.5, 2.6)} className="f-warning" opacity={i === 4 ? 0.45 : 1} />
      ))}
      <text x="216" y="300" className="f-body f-fig-tick">4.8（1,286）</text>
      <text x="125" y="322" className="f-sub f-fig-note">現烤現做 · 兩小時慢燉湯底</text>
      <text x="125" y="338" className="f-sub f-fig-note">含小食兩份 · 周末通用</text>
      <text x="125" y="368" className="f-brand f-fig-price">¥32.8</text>
      <text x="196" y="368" className="f-sub f-fig-tick">配送 ¥3 起</text>
      <rect x="125" y="382" width="120" height="28" rx="14" className="f-brand" />
      <text x="185" y="401" textAnchor="middle" className="f-on-brand f-fig-btn">立即搶購</text>
      <rect x="282" y="390" width="34" height="16" rx="8" className="f-sunken" />
      <text x="299" y="401" textAnchor="middle" className="f-sub f-fig-mini">推廣</text>
      <rect x="113" y="438" width="214" height="52" rx="12" className="f-sunken" opacity="0.6" />
      <text x="220" y="468" textAnchor="middle" className="f-sub f-fig-note">下一張團購卡…</text>
    </svg>
  )
}

function FormulaFigure() {
  const factors = [
    { name: '銷量熱度', w: '30%', x: 220, y: 66 },
    { name: '評價分', w: '25%', x: 352, y: 178 },
    { name: '價格力', w: '20%', x: 322, y: 392 },
    { name: '履約時長', w: '15%', x: 118, y: 392 },
    { name: '退款率', w: '10%', x: 88, y: 178 },
  ]
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="星級因子加權圖">
      {factors.map(f => (
        <line key={f.name} x1="220" y1="252" x2={f.x} y2={f.y + 22} className="f-line" strokeDasharray="4 4" />
      ))}
      <circle cx="220" cy="252" r="62" className="f-brand-soft f-brand-line" strokeWidth="1.5" />
      <polygon points={starPoints(220, 238, 26, 10.5)} className="f-brand" />
      <text x="220" y="292" textAnchor="middle" className="f-ink f-fig-score">4.8 星</text>
      {factors.map(f => (
        <g key={f.name}>
          <rect x={f.x - 60} y={f.y} width="120" height="44" rx="10" className="f-paper f-line" />
          <text x={f.x - 48} y={f.y + 27} className="f-ink f-fig-note">{f.name}</text>
          <rect x={f.x + 14} y={f.y + 10} width="38" height="24" rx="12" className="f-brand-soft" />
          <text x={f.x + 33} y={f.y + 27} textAnchor="middle" className="f-brand f-fig-note">{f.w}</text>
        </g>
      ))}
      <text x="220" y="486" textAnchor="middle" className="f-sub f-fig-note">T+1 離線計算 · 半星取整 · 退款率反向計分</text>
    </svg>
  )
}

function FormFigure() {
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="商家推廣配置原型">
      <rect x="40" y="16" width="360" height="488" rx="14" className="f-paper f-line" />
      <rect x="40" y="16" width="360" height="46" rx="14" className="f-sunken" />
      <text x="60" y="45" className="f-ink f-fig-node">無敵星星 · 推廣配置</text>
      <text x="382" y="45" textAnchor="end" className="f-sub f-fig-node">×</text>
      <text x="60" y="92" className="f-sub f-fig-note">推廣商品</text>
      <rect x="60" y="100" width="320" height="34" rx="8" className="f-paper f-line" />
      <text x="74" y="122" className="f-body f-fig-note">招牌雙人餐 · 星級 4.8</text>
      <text x="366" y="122" textAnchor="end" className="f-sub f-fig-note">▾</text>
      <text x="60" y="162" className="f-sub f-fig-note">日預算</text>
      <rect x="60" y="170" width="320" height="34" rx="8" className="f-paper f-line" />
      <text x="74" y="192" className="f-ink f-fig-note">¥ 5,000</text>
      <rect x="316" y="176" width="24" height="22" rx="6" className="f-sunken" />
      <text x="328" y="192" textAnchor="middle" className="f-body f-fig-note">−</text>
      <rect x="346" y="176" width="24" height="22" rx="6" className="f-sunken" />
      <text x="358" y="192" textAnchor="middle" className="f-body f-fig-note">＋</text>
      <text x="60" y="232" className="f-sub f-fig-note">千次曝光出價（CPM）</text>
      <rect x="60" y="248" width="250" height="6" rx="3" className="f-sunken" />
      <rect x="60" y="248" width="150" height="6" rx="3" className="f-brand" />
      <circle cx="210" cy="251" r="9" className="f-paper f-brand-line" strokeWidth="2.5" />
      <text x="330" y="256" className="f-brand f-fig-note">¥32 / 千次</text>
      <text x="60" y="296" className="f-sub f-fig-note">推廣時段</text>
      {['全天', '午高峰', '晚高峰'].map((c, i) => (
        <g key={c}>
          <rect x={60 + i * 110} y="304" width="100" height="30" rx="15" className={i === 0 ? 'f-brand-soft f-brand-border' : 'f-paper f-line'} />
          <text x={110 + i * 110} y="324" textAnchor="middle" className={`${i === 0 ? 'f-brand' : 'f-body'} f-fig-note`}>{c}</text>
        </g>
      ))}
      <text x="60" y="376" className="f-body f-fig-note">預算耗盡自動下線</text>
      <rect x="330" y="360" width="50" height="26" rx="13" className="f-brand" />
      <circle cx="367" cy="373" r="10" className="f-cover-deco" />
      <text x="60" y="412" className="f-sub f-fig-note">次日 00:00 自動恢復 · 自然流量不受影響</text>
      <rect x="60" y="444" width="150" height="38" rx="8" className="f-paper f-line" />
      <text x="135" y="468" textAnchor="middle" className="f-body f-fig-btn">取消</text>
      <rect x="226" y="444" width="154" height="38" rx="8" className="f-brand" />
      <text x="303" y="468" textAnchor="middle" className="f-on-brand f-fig-btn">保存並推廣</text>
    </svg>
  )
}

function BillingFigure() {
  const steps = ['曝光上報', '服務端去重', '預算校驗', '扣費落賬']
  const notes = ['可視面積 ≥ 50% · 停留 ≥ 500ms', '精確到分，不足 0.01 按 0.01 計', '扣費明細保留 180 天可導出']
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="CPM 計費公式與流程">
      <defs>
        <marker id="prdr-arrow-billing" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="f-brand" />
        </marker>
      </defs>
      <rect x="40" y="20" width="360" height="118" rx="14" className="f-brand-soft f-brand-border" />
      <text x="60" y="50" className="f-sub f-fig-note">單次曝光扣費（CPM v1.5）</text>
      <text x="60" y="88" className="f-ink f-fig-formula">CPM 出價 ÷ 1000</text>
      <text x="60" y="118" className="f-brand f-fig-note">示例：¥32.00 ÷ 1000 = ¥0.03 / 次</text>
      {steps.map((s, i) => (
        <g key={s}>
          {i > 0 && <line x1={40 + i * 94 - 8} y1="212" x2={40 + i * 94 - 2} y2="212" className="f-brand-line" strokeWidth="2" markerEnd="url(#prdr-arrow-billing)" />}
          <rect x={40 + i * 94} y="180" width="86" height="64" rx="10" className="f-paper f-line" />
          <circle cx={83 + i * 94} cy="200" r="9" className="f-brand-soft" />
          <text x={83 + i * 94} y="204" textAnchor="middle" className="f-brand f-fig-mini">{i + 1}</text>
          <text x={83 + i * 94} y="228" textAnchor="middle" className="f-ink f-fig-note">{s}</text>
        </g>
      ))}
      {notes.map((n, i) => (
        <g key={n}>
          <rect x="40" y={280 + i * 66} width="360" height="52" rx="10" className="f-paper f-line-soft" />
          <circle cx="66" cy={306 + i * 66} r="10" className="f-success-soft" />
          <path d={`M61 ${306 + i * 66} l4 4 l7 -8`} fill="none" className="f-success-line" strokeWidth="2" strokeLinecap="round" />
          <text x="86" y={311 + i * 66} className="f-body f-fig-note">{n}</text>
        </g>
      ))}
    </svg>
  )
}

function ColdstartFigure() {
  const phases = [
    { t: '0–24h', name: '保量探索', sub: '品類均價 · ≥2,000 曝光' },
    { t: '24–72h', name: '反饋收斂', sub: '按真實點擊調整權重' },
    { t: '72h 後', name: '正式投放', sub: '真實因子重算星級' },
  ]
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="冷啟動探索期時間線">
      <line x1="60" y1="120" x2="380" y2="120" className="f-line" strokeWidth="3" strokeLinecap="round" />
      <line x1="60" y1="120" x2="272" y2="120" className="f-brand-line" strokeWidth="3" strokeLinecap="round" />
      {phases.map((p, i) => (
        <g key={p.name}>
          <circle cx={60 + i * 160} cy="120" r="9" className={i < 2 ? 'f-brand' : 'f-paper f-brand-line'} strokeWidth="2.5" />
          <text x={60 + i * 160} y="96" textAnchor="middle" className="f-brand f-fig-note">{p.t}</text>
          <rect x={16 + i * 140} y="160" width="128" height="120" rx="12" className="f-paper f-line" />
          <text x={80 + i * 140} y="196" textAnchor="middle" className="f-ink f-fig-node">{p.name}</text>
          <text x={80 + i * 140} y="222" textAnchor="middle" className="f-sub f-fig-note">{p.sub.split(' · ')[0]}</text>
          <text x={80 + i * 140} y="242" textAnchor="middle" className="f-sub f-fig-note">{p.sub.split(' · ')[1] ?? ''}</text>
        </g>
      ))}
      <rect x="110" y="320" width="220" height="44" rx="22" className="f-warning-soft" />
      <text x="220" y="348" textAnchor="middle" className="f-warning f-fig-node">探索期扣費按出價 80% 計</text>
      <rect x="40" y="400" width="360" height="72" rx="12" className="f-sunken" />
      <text x="60" y="430" className="f-body f-fig-note">探索期內可隨時暫停；</text>
      <text x="60" y="452" className="f-body f-fig-note">暫停後重新開啟不重新計算探索期。</text>
    </svg>
  )
}

function DashboardFigure() {
  const stats = [
    { label: '曝光', value: '128.6萬', trend: '+12.4%' },
    { label: '點擊率', value: '4.2%', trend: '+0.6pt' },
    { label: '扣費', value: '¥4,128', trend: '82%' },
  ]
  const pts = [300, 288, 296, 272, 252, 258, 232, 210, 216, 190]
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="推廣數據看板原型">
      {stats.map((s, i) => (
        <g key={s.label}>
          <rect x={40 + i * 124} y="20" width="112" height="86" rx="12" className="f-paper f-line" />
          <text x={54 + i * 124} y="46" className="f-sub f-fig-note">{s.label}</text>
          <text x={54 + i * 124} y="74" className="f-ink f-fig-stat">{s.value}</text>
          <text x={54 + i * 124} y="94" className="f-success f-fig-mini">▲ {s.trend}</text>
        </g>
      ))}
      <rect x="40" y="126" width="360" height="220" rx="12" className="f-paper f-line" />
      <text x="56" y="154" className="f-ink f-fig-node">消耗曲線 · 近 10 日</text>
      {[0, 1, 2].map(i => (
        <line key={i} x1="56" y1={190 + i * 46} x2="384" y2={190 + i * 46} className="f-line-soft" strokeDasharray="3 5" />
      ))}
      <polygon points={`56,330 ${pts.map((y, i) => `${56 + i * 36},${y}`).join(' ')} 380,330`} className="f-info-soft" opacity="0.6" />
      <polyline points={pts.map((y, i) => `${56 + i * 36},${y}`).join(' ')} fill="none" className="f-info-line" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="380" cy="190" r="4.5" className="f-info" />
      <rect x="40" y="366" width="360" height="110" rx="12" className="f-paper f-line" />
      <text x="56" y="396" className="f-ink f-fig-node">今日預算消耗</text>
      <text x="384" y="396" textAnchor="end" className="f-warning f-fig-node">82%</text>
      <rect x="56" y="412" width="328" height="12" rx="6" className="f-sunken" />
      <rect x="56" y="412" width="269" height="12" rx="6" className="f-warning" />
      <line x1="318" y1="406" x2="318" y2="430" className="f-danger-line" strokeWidth="2" strokeDasharray="3 3" />
      <text x="56" y="452" className="f-sub f-fig-note">¥4,128 / ¥5,000 · 超 80% 黃色預警，超 95% 紅色預警</text>
    </svg>
  )
}

function ChecklistFigure() {
  const rows = [
    { text: '星級一致率 100%（抽樣 1,000 商品）', ok: true },
    { text: '曝光去重與計費筆數差異 ≤ 0.1%', ok: true },
    { text: '預算耗盡到下線延遲 ≤ 60 秒', ok: true },
    { text: '搜索態同一商品不出現雙卡', ok: true },
    { text: '補扣超過 24 小時的曝光免扣', ok: false },
  ]
  return (
    <svg viewBox="0 0 440 520" className="prdr-fig" role="img" aria-label="驗收清單">
      <text x="40" y="44" className="f-ink f-fig-title">上線驗收清單</text>
      <text x="40" y="66" className="f-sub f-fig-note">抽樣口徑由測試與數據共同確認</text>
      {rows.map((r, i) => (
        <g key={r.text}>
          <rect x="40" y={92 + i * 78} width="360" height="62" rx="12" className="f-paper f-line-soft" />
          <circle cx="68" cy={123 + i * 78} r="12" className={r.ok ? 'f-success-soft' : 'f-warning-soft'} />
          {r.ok ? (
            <path d={`M62 ${123 + i * 78} l4.5 4.5 l8 -9`} fill="none" className="f-success-line" strokeWidth="2.2" strokeLinecap="round" />
          ) : (
            <text x="68" y={128 + i * 78} textAnchor="middle" className="f-warning f-fig-note">!</text>
          )}
          <text x="92" y={128 + i * 78} className="f-body f-fig-note">{r.text}</text>
        </g>
      ))}
    </svg>
  )
}

function CoverFigure({ product }: { product: PrdProduct }) {
  return (
    <div className="prdr-fig-cover-wrap">
      <PrdCover product={product} />
    </div>
  )
}

/** 左页插图分发：一节一图 */
export default function PrdFigure({ kind, product }: { kind: PrdFigureKind; product: PrdProduct }) {
  switch (kind) {
    case 'cover': return <CoverFigure product={product} />
    case 'chart': return <ChartFigure />
    case 'flow': return <FlowFigure />
    case 'phone': return <PhoneFigure />
    case 'formula': return <FormulaFigure />
    case 'form': return <FormFigure />
    case 'billing': return <BillingFigure />
    case 'coldstart': return <ColdstartFigure />
    case 'dashboard': return <DashboardFigure />
    case 'checklist': return <ChecklistFigure />
    default: return null
  }
}
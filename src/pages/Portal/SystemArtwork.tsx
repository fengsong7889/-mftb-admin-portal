import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { geoEquirectangular, geoPath } from 'd3-geo'
import { feature, mesh } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import worldSource from 'world-atlas/countries-110m.json?raw'
import { useTranslation } from 'react-i18next'
import { getPortalSystemKey, type PortalSystemKey } from '@/constants/portalSystems'
import { RDM_STAGE, RDM_STAGE_LABEL, type RdmStage } from '@/constants/rdm'

/** 自绘业务场景，不依赖外链；状态文案随门户语言切换。 */
function Sheet({ x, y, width = 104, height = 112 }: { x: number; y: number; width?: number; height?: number }) {
  return (
    <g>
      <rect x={x + 5} y={y + 5} width={width} height={height} rx="8" fill="currentColor" opacity="0.1" />
      <rect x={x} y={y} width={width} height={height} rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <rect x={x + 14} y={y + 15} width={width * 0.4} height="5" rx="2.5" fill="currentColor" opacity="0.6" />
      <path d={`M${x + 14} ${y + 31}h${width - 28}`} stroke="currentColor" strokeOpacity="0.15" strokeWidth="2" />
    </g>
  )
}

function Person({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <circle cy="-12" r="13" fill="var(--art-surface)" />
      <circle cy="-12" r="9" fill="currentColor" opacity="0.65" />
      <path d="M-23 26v-7a23 23 0 0 1 46 0v7Z" fill="currentColor" />
      <path d="m-8-1 8 13 8-13" fill="var(--art-surface)" opacity="0.9" />
    </g>
  )
}

function AssetScene() {
  return <g className="portal-eam-scene">
    {/* 标签不用白底+描边的胶囊（S5）：它与卡片外真实按钮的视觉语言几乎一致，会被当成可点，改成主色 10% 色块 */}
    <rect x="64" y="9" width="192" height="26" rx="8" fill="currentColor" opacity="0.1" />
    <g className="portal-art-motion portal-eam-overview portal-art-static"><ArtworkText label="assetAndSupplies" x={160} y={27} width={176} /></g>
    <g className="portal-art-motion portal-eam-assigned-label" opacity="0"><ArtworkText label="assetAssigned" x={160} y={27} width={176} /></g>
    <g className="portal-art-motion portal-eam-issued-label" opacity="0"><ArtworkText label="suppliesIssued" x={160} y={27} width={176} /></g>

    <g className="portal-eam-laptop">
      <rect x="46" y="55" width="112" height="78" rx="8" fill="currentColor" opacity="0.12" />
      <rect x="41" y="50" width="112" height="78" rx="8" fill="currentColor" />
      <rect x="48" y="57" width="98" height="63" rx="4" fill="var(--art-surface)" />
      <path d="M58 70h35m-35 5h23" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <circle cx="97" cy="53.5" r="1.5" fill="var(--art-surface)" />
      <path d="M41 128h112l14 11q-2 5-10 5H37q-8 0-10-5Z" fill="currentColor" />
      <path d="M83 129h28l5 7H78Z" fill="var(--art-surface)" opacity="0.65" />
      <g className="portal-art-motion portal-eam-asset-tag">
        <path d="m59 89 9-8h61v28H68l-9-8Z" fill="#FFF7F0" stroke="currentColor" strokeOpacity="0.4" />
        <circle cx="69" cy="95" r="2.5" fill="currentColor" />
        <text x="78" y="99" fontFamily="monospace" fontSize="11" fontWeight="600" fill="currentColor">IT-024</text>
      </g>
      <g className="portal-art-motion portal-eam-registered" opacity="0">
        <circle cx="145" cy="55" r="10" fill="#52C41A" stroke="#fff" strokeWidth="2" />
        <path d="m140 55 3 3 6-7" fill="none" stroke="#fff" strokeWidth="2" />
      </g>
    </g>

    <path d="M155 92h18q9 0 9 9v2q0 9 9 9h15" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
    <path className="portal-art-motion portal-eam-assignment-path" pathLength="1" d="M155 92h18q9 0 9 9v2q0 9 9 9h15" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0" />

    <g className="portal-eam-custodian">
      <rect x="211" y="51" width="80" height="115" rx="9" fill="currentColor" opacity="0.1" />
      <rect x="206" y="46" width="80" height="115" rx="9" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
      <rect x="233" y="42" width="26" height="8" rx="4" fill="currentColor" />
      <g color="#1890FF"><Person x={227} y={72} scale={0.45} /></g>
      <path d="M244 64h29m-29 9h21" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <ArtworkText label="assetCustodian" x={246} y={95} width={66} />
      <rect x="213" y="102" width="66" height="23" rx="4" fill="currentColor" opacity="0.06" />
      <path d="M217 107h16v10h-16Zm-2 13h20" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M242 110h17m-17 7h12" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
      <circle cx="271" cy="113" r="5" fill="none" stroke="#D9D9D9" strokeWidth="1.5" />
      <g className="portal-art-motion portal-eam-asset-confirm" opacity="0">
        <circle cx="271" cy="113" r="6" fill="#52C41A" />
        <path d="m268 113 2 2 4-4" fill="none" stroke="#fff" strokeWidth="1.5" />
      </g>
      <rect x="213" y="130" width="66" height="24" rx="4" fill="currentColor" opacity="0.06" />
      <rect x="215" y="133" width="15" height="18" rx="2" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeDasharray="2 3" />
      <path d="M242 139h17m-17 7h12" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
      <circle cx="271" cy="142" r="5" fill="none" stroke="#D9D9D9" strokeWidth="1.5" />
      <g className="portal-art-motion portal-eam-supply-confirm" opacity="0">
        <circle cx="271" cy="142" r="6" fill="#52C41A" />
        <path d="m268 142 2 2 4-4" fill="none" stroke="#fff" strokeWidth="1.5" />
      </g>
    </g>

    <g className="portal-eam-stationery">
      <path d="m42 151-4-24m10 24 5-27m-7 25 1-19" stroke="#1890FF" strokeWidth="3" />
      <path d="M34 147h23l-3 23H37Z" fill="var(--art-surface)" stroke="#1890FF" strokeWidth="1.5" />
      <path d="M41 153v11m8-11v11" stroke="#1890FF" strokeOpacity="0.3" strokeWidth="2" />
      <rect x="70" y="145" width="29" height="30" rx="3" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <rect x="74" y="141" width="29" height="30" rx="3" fill="#FFF7F0" stroke="currentColor" strokeOpacity="0.4" />
      <g className="portal-eam-supply-balance">
        <rect x="119" y="151" width="63" height="24" rx="7" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
        <path d="M129 157h10v12h-10Zm3 4h4m-4 4h4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <text className="portal-art-motion portal-eam-count-full portal-art-static" x="160" y="169" textAnchor="middle" fontSize="16" fontWeight="700" fill="currentColor">12</text>
        <text className="portal-art-motion portal-eam-count-issued" x="160" y="169" textAnchor="middle" fontSize="16" fontWeight="700" fill="currentColor" opacity="0">11</text>
        <text className="portal-art-motion portal-eam-deduction" x="185" y="158" fontSize="12" fontWeight="700" fill="currentColor" opacity="0">−1</text>
      </g>
    </g>
    <g className="portal-art-motion portal-eam-supply">
      <rect x="78" y="138" width="28" height="32" rx="3" fill="currentColor" stroke="currentColor" />
      <path d="M84 139v30" stroke="#fff" strokeOpacity="0.65" strokeWidth="2" />
      <rect x="88" y="145" width="13" height="10" rx="2" fill="var(--art-surface)" />
      <path d="M91 150h7" stroke="currentColor" strokeWidth="1.5" />
    </g>
  </g>
}

/**
 * 流水线站点符号：每个阶段一个语义图形，让卡片一眼读出「需求从提交走到上线」。
 * 图形绘制在站点圆心局部坐标内（约 ±8 用户单位），描边继承 currentColor，
 * 未点亮时由场景提供橙色描边，点亮后外层把 color 覆盖为白色复用同一份图形。
 */
function StageGlyph({ stage }: { stage: RdmStage }) {
  switch (stage) {
    // 提交需求：把需求单从托盘推上去
    case RDM_STAGE.SUBMIT:
      return <path d="M-7 3v4h14V3M0 1V-7m-4 4 4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    // 需求審批：单据上的审批通过标记
    case RDM_STAGE.INTAKE:
      return (
        <g fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M-5-7h6l4 4v10H-5Zm6 0v4h4" />
          <path d="m-2 2 2 2 4-5" />
        </g>
      )
    // 分配受理：落到受理人身上
    case RDM_STAGE.DISPATCH:
      return (
        <g fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cy="-4" r="3" />
          <path d="M-6 6a6 6 0 0 1 12 0" />
        </g>
      )
    // PRD 設計：原型线框
    case RDM_STAGE.DESIGN:
      return (
        <g fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="-7" y="-6" width="14" height="12" rx="2" />
          <path d="M-7-1h14M-1-1v7" />
        </g>
      )
    // 開發：代码括号
    case RDM_STAGE.DEV:
      return <path d="M-3-5-8 0-3 5m6-10 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" />
    // 上線：火箭发布（本插画只画 6 站，其余阶段均不进入 default）
    default:
      return (
        <g fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M0-8c3 3 4 6 4 9H-4c0-3 1-6 4-9Zm0 10v5" />
          <circle cy="-2" r="1.3" />
        </g>
      )
  }
}

/**
 * 產研交付场景：需求交付看板，提供两种风格（门户面板可切换）。
 * A「看板流水線」：面板 + 泳道 + 需求池 + 交付速率图 + 底部产出节奏条；
 * B「甘特看板」：同一套流水线上移，顶部换为看板三列，底部换为甘特阶梯条。
 * 业务方提需求后最想知道「我的需求到哪一步了」，所以主体始终是一条逐站推进的波段轨道：
 * 需求池排队入池 → 光环逐站跳动、轨道逐段铺开 → 审批站点分出「驳回」回路退回需求池，
 * 分配受理站点分出「挂起」短支路（搁置不推进）→ 末站盖验收通过章并火箭上线。
 * 光环位移是相对量（每站 +42/-20），所以两版只改变整体上下偏移，共用 global.css 的 12 秒节拍。
 * 火箭、验收章、站点填充、光环属于动画层（未悬停不显示），因此静态层必须自己填满画布。
 * 阶段名直接取 constants/rdm.ts 的权威文案，保证与系统内的叫法完全一致。
 */
const RDM_STATION_X = [58, 100, 142, 184, 226, 268] as const
/**
 * 门户插画只画 6 站：站距 42/-20 与 global.css 的 12 秒光环节拍（portal-rdm-stage-0..5）绑定，
 * 直接按 9 段渲染会让 stations[index] 越界为 undefined 而抛 TypeError。
 * 这里取需求流的 6 个里程碑做概念示意，真实进度以详情页 RequirementStageBar 的 9 段为准。
 */
const RDM_ARTWORK_STAGES = [
  RDM_STAGE.SUBMIT,
  RDM_STAGE.INTAKE,
  RDM_STAGE.DISPATCH,
  RDM_STAGE.DESIGN,
  RDM_STAGE.DEV,
  RDM_STAGE.RELEASE,
] as const

/** 插画实际渲染的阶段子集：artwork 文案键必须与它一一对应，多一个键就会因未渲染而丢文案 */
type RdmArtworkStage = typeof RDM_ARTWORK_STAGES[number]
/** 波段站点：偶数站在下轨，奇数站在上轨；dx/dy 用于整组平移，站距 42/-20 不变所以节拍不变 */
function rdmStations(dy: number, dx = 0) {
  return RDM_STATION_X.map((x, index) => ({ x: x + dx, y: (index % 2 === 0 ? 112 : 92) + dy }))
}
/** 由站点生成平滑波段（每段水平切线入站），与原手写路径等价 */
function rdmTrack(stations: { x: number; y: number }[]) {
  const [first, second] = stations
  let path = `M${first.x} ${first.y}C${first.x + 14} ${first.y} ${second.x - 14} ${second.y} ${second.x} ${second.y}`
  for (let index = 2; index < stations.length; index += 1) {
    const point = stations[index]
    path += `S${point.x - 14} ${point.y} ${point.x} ${point.y}`
  }
  return path
}
/** 站点文案走门户 artwork 语言包；键集限定为实际渲染的 6 站，缺键时回落 RDM 权威繁中常量 */
const RDM_STAGE_ARTWORK_KEYS: Record<RdmArtworkStage, string> = {
  [RDM_STAGE.SUBMIT]: 'rdmSubmit',
  [RDM_STAGE.INTAKE]: 'rdmIntake',
  [RDM_STAGE.DISPATCH]: 'rdmDispatch',
  [RDM_STAGE.DESIGN]: 'rdmDesign',
  [RDM_STAGE.DEV]: 'rdmDev',
  [RDM_STAGE.RELEASE]: 'rdmRelease',
}

/** 看板面板外壳：窗口栏 + 标题胶囊 + 泳道，两版共用 */
function RdmBoardFrame({ laneBottom }: { laneBottom: number }) {
  const lane = `v${laneBottom - 38}`
  return (
    <g>
      <rect x="14" y="14" width="292" height="148" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.18" />
      <path d="M14 24a10 10 0 0 1 10-10h272a10 10 0 0 1 10 10v10H14Z" fill="currentColor" opacity="0.1" />
      <g fill="currentColor">
        <circle cx="26" cy="23" r="2.2" opacity="0.5" />
        <circle cx="34" cy="23" r="2.2" opacity="0.35" />
        <circle cx="42" cy="23" r="2.2" opacity="0.25" />
        <rect x="54" y="19.5" width="56" height="7" rx="3.5" opacity="0.2" />
        <rect x="268" y="19.5" width="28" height="7" rx="3.5" opacity="0.3" />
      </g>
      <path d="M14 34h292" stroke="currentColor" strokeOpacity="0.14" />
      <path
        d={`M86 38${lane}M128 38${lane}M170 38${lane}M212 38${lane}M254 38${lane}`}
        stroke="currentColor"
        strokeOpacity="0.07"
      />
    </g>
  )
}

/** 需求池：排队中的需求单，入池路径用流动虚线 */
function RdmRequestPool({ x, y, inflow }: { x: number; y: number; inflow: string }) {
  return (
    <g>
      <rect x={x} y={y} width="48" height="42" rx="6" fill="currentColor" opacity="0.08" />
      <rect x={x + 6} y={y + 6} width="36" height="9" rx="2.5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.38" />
      <rect x={x + 6} y={y + 19} width="36" height="9" rx="2.5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <rect x={x + 6} y={y + 32} width="22" height="6" rx="3" fill="currentColor" opacity="0.26" />
      <path
        className="portal-art-motion portal-art-flow"
        d={inflow}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.45"
        strokeWidth="1.6"
        strokeDasharray="3 5"
      />
    </g>
  )
}

/** 轨道 + 六个站点 + 阶段标签 + 当前站光环，两版共用 */
function RdmFlow({ dy, dx = 0 }: { dy: number; dx?: number }) {
  const { t } = useTranslation()
  const stations = rdmStations(dy, dx)
  const track = rdmTrack(stations)
  const [origin] = stations
  return (
    <g>
      {/* 轨道：底色是完整链路，橙色进度随推进逐段铺开 */}
      <path d={track} fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="4" />
      <path
        className="portal-art-motion portal-rdm-track"
        pathLength={1}
        d={track}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
      />
      {RDM_ARTWORK_STAGES.map((stage, index) => {
        const station = stations[index]
        return <g key={stage}>
          <circle cx={station.x} cy={station.y} r="13" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.35" />
          <g transform={`translate(${station.x} ${station.y})`} opacity="0.6"><StageGlyph stage={stage} /></g>
          <g className={`portal-art-motion portal-rdm-stage-${index}`} opacity="0">
            <circle cx={station.x} cy={station.y} r="13" fill="currentColor" />
            <g transform={`translate(${station.x} ${station.y})`} color="#fff"><StageGlyph stage={stage} /></g>
          </g>
          {/* 波段让相邻站点分居上下两行，同行标签间距 84，长词无需压缩即可容纳，多语言读数更自然 */}
          <text x={station.x} y={station.y + 26} textAnchor="middle" fontSize="10" fontWeight="600" fill="currentColor">
            {t(`portal.artwork.${RDM_STAGE_ARTWORK_KEYS[stage]}`, RDM_STAGE_LABEL[stage])}
          </text>
        </g>
      })}
      {/* 当前处理站点：光环沿波段逐站跳动 */}
      <g className="portal-art-motion portal-rdm-halo">
        <circle cx={origin.x} cy={origin.y} r="16" fill="none" stroke="currentColor" strokeWidth="2" strokeOpacity="0.55" />
        <circle className="portal-art-motion portal-rdm-pulse" cx={origin.x} cy={origin.y} r="19" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
      </g>
    </g>
  )
}

/** 上线段：尾迹与星点静态常驻（未悬停也要填满角落），火箭本体只在动画里点火升空 */
function RdmLaunch({ trail, sparks, rocket }: {
  trail: string
  sparks: readonly (readonly [number, number])[]
  rocket: { x: number; y: number }
}) {
  return (
    <g>
      <path d={trail} fill="none" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.4" strokeDasharray="3 4" />
      <g fill="currentColor" opacity="0.45">
        {sparks.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.8" />)}
      </g>
      <path d="M296 34l1.6 3.4 3.4 1.6-3.4 1.6-1.6 3.4-1.6-3.4-3.4-1.6 3.4-1.6Z" fill="currentColor" opacity="0.4" />
      <g className="portal-art-motion portal-rdm-launch" opacity="0">
        <g transform={`translate(${rocket.x} ${rocket.y})`}>
          <path d="M0-10c4.6 3.2 5.8 8.6 4.4 14l-3 2.4h-2.8l-3-2.4C-5.8-1.4-4.6-6.8 0-10Z" fill="#E8720C" />
          <circle cy="-2.4" r="2" fill="var(--art-surface)" />
          <path d="M-4.2 4-8 9l3.6-1.2M4.2 4 8 9l-3.6-1.2" fill="currentColor" />
          <path d="M-1.8 9h3.6L0 17Z" fill="#FA8C16" opacity="0.9" />
        </g>
      </g>
    </g>
  )
}

/** 验收通过章：只在流程走到末站时盖上，静态不占位，避免误读成「已完成」 */
function RdmDeliveredStamp({ x, y }: { x: number; y: number }) {
  return (
    <g className="portal-art-motion portal-rdm-delivered" opacity="0">
      <circle cx={x} cy={y} r="8.5" fill="#52C41A" stroke="#fff" strokeWidth="1.8" />
      <path d={`m${x - 4} ${y} 2.8 2.8 5.2-5.6`} fill="none" stroke="#fff" strokeWidth="1.8" />
    </g>
  )
}

/** 风格 A：看板流水线（顶部交付速率图 + 底部产出节奏条） */
function RdmPipelineScene() {
  return (
    <g className="portal-rdm-scene">
      <RdmBoardFrame laneBottom={142} />
      <RdmRequestPool x={20} y={42} inflow="M44 86q6 16 12 22" />

      {/* 驳回支路：審批不通过的需求退回需求池，不占用主线节拍 */}
      <path
        className="portal-art-motion portal-art-flow"
        d="M92 82C78 66 68 60 62 60"
        fill="none"
        stroke="#FF4D4F"
        strokeOpacity="0.8"
        strokeWidth="1.6"
        strokeDasharray="4 5"
      />
      <path d="m60 60 6.5-4v8Z" fill="#FF4D4F" opacity="0.8" />

      {/* 挂起支路：分配受理阶段可搁置（ON_HOLD），虚线通向死胡同的暂停牌 */}
      <path
        className="portal-art-motion portal-art-flow"
        d="M142 98c0-16 6-28 10-36"
        fill="none"
        stroke="#FA8C16"
        strokeOpacity="0.75"
        strokeWidth="1.6"
        strokeDasharray="3 5"
      />
      <circle cx="158" cy="52" r="11" fill="var(--art-surface)" stroke="#FA8C16" strokeOpacity="0.85" strokeWidth="1.6" />
      <path d="M154.5 47.5v9m7-9v9" fill="none" stroke="#FA8C16" strokeWidth="1.8" />

      {/* 交付速率图：填满顶部中右区，给右侧火箭轨迹让位 */}
      <rect x="196" y="36" width="62" height="32" rx="6" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <path d="M203 62h48" stroke="currentColor" strokeOpacity="0.18" />
      <g fill="currentColor" opacity="0.16">
        <rect x="205" y="53" width="6" height="9" rx="2" />
        <rect x="216" y="49" width="6" height="13" rx="2" />
        <rect x="227" y="55" width="6" height="7" rx="2" />
        <rect x="238" y="47" width="6" height="15" rx="2" />
      </g>
      <path d="M205 56 219 50 233 53 249 43" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="249" cy="43" r="2.2" fill="currentColor" />

      <RdmFlow dy={0} />
      <RdmDeliveredStamp x={246} y={80} />
      <RdmLaunch trail="M276 88q10-16 12-32" sparks={[[282, 74], [288, 60]]} rocket={{ x: 272, y: 96 }} />

      {/* 底部产出节奏条：压住下沿留白，读作交付进度 */}
      <rect x="20" y="146" width="164" height="7" rx="3.5" fill="currentColor" opacity="0.12" />
      <rect x="20" y="146" width="112" height="7" rx="3.5" fill="currentColor" opacity="0.55" />
      <path d="M132 146v7" stroke="#fff" strokeWidth="1.4" />
      <rect x="194" y="146" width="34" height="7" rx="3.5" fill="currentColor" opacity="0.28" />
      <rect x="234" y="146" width="34" height="7" rx="3.5" fill="currentColor" opacity="0.5" />
      <rect x="274" y="146" width="26" height="7" rx="3.5" fill="currentColor" opacity="0.72" />
    </g>
  )
}

/** 风格 B：甘特看板（流水线上移 14，顶部看板三列，底部甘特阶梯条） */
function RdmGanttScene() {
  return (
    <g className="portal-rdm-scene">
      <RdmBoardFrame laneBottom={124} />
      <RdmRequestPool x={20} y={34} inflow="M44 78q8 8 16 14" />

      {/* 驳回支路：审毕退回需求池 */}
      <path
        className="portal-art-motion portal-art-flow"
        d="M98 68C86 56 76 54 68 54"
        fill="none"
        stroke="#FF4D4F"
        strokeOpacity="0.8"
        strokeWidth="1.6"
        strokeDasharray="4 5"
      />
      <path d="m66 54 6.5-4v8Z" fill="#FF4D4F" opacity="0.8" />

      {/* 挂起支路 */}
      <path
        className="portal-art-motion portal-art-flow"
        d="M148 84c0-14 8-24 14-30"
        fill="none"
        stroke="#FA8C16"
        strokeOpacity="0.75"
        strokeWidth="1.6"
        strokeDasharray="3 5"
      />
      <circle cx="168" cy="46" r="11" fill="var(--art-surface)" stroke="#FA8C16" strokeOpacity="0.85" strokeWidth="1.6" />
      <path d="M164.5 41.5v9m7-9v9" fill="none" stroke="#FA8C16" strokeWidth="1.8" />

      {/* 看板三列：待办 → 進行中 → 已交付；整体左移避开末站圆 */}
      <g>
        <rect x="184" y="34" width="20" height="38" rx="5" fill="currentColor" opacity="0.07" />
        <rect x="208" y="34" width="20" height="38" rx="5" fill="currentColor" opacity="0.07" />
        <rect x="232" y="34" width="20" height="38" rx="5" fill="currentColor" opacity="0.07" />
        <g fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3">
          <rect x="187" y="38" width="14" height="6" rx="2" />
          <rect x="187" y="47" width="14" height="6" rx="2" />
          <rect x="187" y="56" width="14" height="6" rx="2" />
          <rect x="211" y="38" width="14" height="6" rx="2" />
          <rect x="211" y="47" width="14" height="6" rx="2" />
          <rect x="235" y="38" width="14" height="6" rx="2" />
        </g>
        <circle cx="242" cy="60" r="5.5" fill="#52C41A" opacity="0.9" />
        <path d="m239.4 60 1.9 1.9 3.4-3.8" fill="none" stroke="#fff" strokeWidth="1.4" />
      </g>

      <RdmFlow dy={-14} dx={6} />
      <RdmDeliveredStamp x={252} y={84} />
      <RdmLaunch trail="M284 74q10-14 12-26" sparks={[[290, 62], [295, 50]]} rocket={{ x: 280, y: 82 }} />

      {/* 甘特阶梯：需求从受理到上线的时间跨度 */}
      <path d="M20 158h280" stroke="currentColor" strokeOpacity="0.16" />
      <path d="M90 158v-4M160 158v-4M230 158v-4" stroke="currentColor" strokeOpacity="0.12" />
      <rect x="20" y="132" width="200" height="6" rx="3" fill="currentColor" opacity="0.5" />
      <rect x="44" y="141" width="168" height="6" rx="3" fill="currentColor" opacity="0.36" />
      <rect x="70" y="150" width="128" height="6" rx="3" fill="currentColor" opacity="0.24" />
      <rect x="228" y="132" width="30" height="6" rx="3" fill="currentColor" opacity="0.28" />
      <rect x="264" y="132" width="30" height="6" rx="3" fill="currentColor" opacity="0.18" />
      <rect x="228" y="141" width="66" height="6" rx="3" fill="currentColor" opacity="0.22" />
    </g>
  )
}

/**
 * 胶囊文案：先按自然宽度渲染并实测，超出胶囊宽度才压缩。
 * 压缩只用 lengthAdjust="spacing"（调字距），禁止 spacingAndGlyphs——
 * 后者会横向缩放字形，导致中文等宽字形被纵向压扁。
 */
function ArtworkText({ label, x, y, width = 120, fontSize = 12 }: { label: string; x: number; y: number; width?: number; fontSize?: number }) {
  const { t } = useTranslation()
  const text = t(`portal.artwork.${label}`)
  const textRef = useRef<SVGTextElement>(null)
  const [naturalWidth, setNaturalWidth] = useState(0)
  useEffect(() => {
    const node = textRef.current
    if (!node) return
    try {
      setNaturalWidth(node.getBBox().width)
    } catch {
      // getBBox 不可用时（jsdom 等），按字符数估算：中文/全角约 13px，ASCII 约 7px
      let estimated = 0
      for (const ch of text) {
        estimated += ch.codePointAt(0)! > 0x7f ? 13 : 7
      }
      setNaturalWidth(estimated)
    }
  }, [text])
  const compressed = naturalWidth > width
  return <text ref={textRef} x={x} y={y} textAnchor="middle" fontSize={fontSize} fontWeight="600" fill="currentColor" textLength={compressed ? width : undefined} lengthAdjust={compressed ? 'spacing' : undefined}>{text}</text>
}

/** 用裁切逐字揭示，避免定时器触发整张卡片重渲染；每个实例使用独立 SVG 标识。 */
function TypedReveal({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const id = useId()
  return <>
    <defs><clipPath id={`${id}-typing`}><rect className="portal-art-motion portal-art-typing" x={x} y={y} width={width} height="24" /></clipPath></defs>
    <g clipPath={`url(#${id}-typing)`}>{children}</g>
  </>
}

/**
 * 翻译管理场景：「平铺世界地图 + 随机切换的地标 + 当地问候」。
 *
 * 三次迭代的结论：
 * - 正射投影地球写实（d3-geo + natural-earth）：与其余 15 张扁平线稿不是一套语言（评审 S1）；
 * - 简化地球：球体在 224px 高的卡上只剩几条弧线，信息量为零；
 * - 现在：地图平铺铺满卡面，地标小点按时切换国家，左上气泡显示「该国的你好」。
 *   平铺投影没有球体的透视问题，天然贴合卡片形状，也最像真实的「多语言」工作场景。
 *
 * 铁律对齐：一卡一动作（切换地标）；元素预算 3 组（地图 1 + 地标 1 + 气泡 1）；
 * 文字 2 处（问候语 + 国家名，均随地标变化）；品牌橙只出现 1 次（地标点 + 扩散环）。
 */
type MapGreeting = { code: string; text: string; point: [number, number] }

const MAP_GREETINGS: readonly MapGreeting[] = [
  { code: 'CN', text: '你好', point: [104, 35] },
  { code: 'US', text: 'Hello', point: [-98, 38] },
  { code: 'JP', text: 'こんにちは', point: [138, 37] },
  { code: 'KR', text: '안녕하세요', point: [128, 36] },
  { code: 'FR', text: 'Bonjour', point: [2, 47] },
  { code: 'BR', text: 'Olá', point: [-52, -12] },
  { code: 'RU', text: 'Привет', point: [90, 60] },
  { code: 'AU', text: 'Hello', point: [134, -25] },
]
/** 地标切换节奏：1.9s 一跳，与 6s 主周期错开，避免落在整秒上看起来像卡顿 */
const GREETING_SWITCH_MS = 1900

// 随包提供的 Natural Earth 1:110m 数据（world-atlas / ISC），无外链请求
const WORLD_TOPOLOGY: Topology<{ countries: GeometryCollection; land: GeometryCollection }> = JSON.parse(worldSource)
const WORLD_LAND = feature(WORLD_TOPOLOGY, WORLD_TOPOLOGY.objects.land)
const WORLD_BORDERS = mesh(WORLD_TOPOLOGY, WORLD_TOPOLOGY.objects.countries, (a, b) => a !== b)
/** 等距圆柱投影：地图平铺不变形，上沿留 48px 给问候气泡 */
const MAP_PROJECTION = geoEquirectangular().fitExtent([[4, 48], [316, 184]], WORLD_LAND)
const MAP_PATH = geoPath(MAP_PROJECTION)
const MAP_LAND_D = MAP_PATH(WORLD_LAND) ?? ''
const MAP_BORDERS_D = MAP_PATH(WORLD_BORDERS) ?? ''

function TranslationScene({ playing }: { playing: boolean }) {
  const { i18n } = useTranslation()
  const clipId = useId()
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (!playing) { setIndex(0); return }
    const timer = window.setInterval(() => {
      setIndex(prev => {
        let next = prev
        // 随机但不能连续重复：否则看起来像没切换
        while (next === prev) next = Math.floor(Math.random() * MAP_GREETINGS.length)
        return next
      })
    }, GREETING_SWITCH_MS)
    return () => window.clearInterval(timer)
  }, [playing])

  const greeting = MAP_GREETINGS[index]
  const projected = MAP_PROJECTION(greeting.point) ?? [160, 100]
  const [pinX, pinY] = projected
  const countryName = new Intl.DisplayNames([i18n.resolvedLanguage || 'en'], { type: 'region' }).of(greeting.code)
  // 气泡 128×36，默认落在标点正上方 48px；四周留 6px 安全边，靠近地图边缘时向内收
  const bubbleX = Math.min(Math.max(pinX - 64, 6), 320 - 128 - 6)
  const bubbleY = Math.min(Math.max(pinY - 48, 8), 190 - 36 - 6)

  return <g className="portal-map-scene" data-country={greeting.code} data-country-total={MAP_GREETINGS.length}>
    {/* 裁剪：等距圆柱投影会把南极拉成卡片底部一长条，视觉上像那条"地面线"断了 */}
    <defs><clipPath id={`${clipId}-map`}><rect x="0" y="46" width="320" height="120" /></clipPath></defs>
    <g clipPath={`url(#${clipId}-map)`}>
      {/* 地图：陆地淡色块 + 国界线，平铺铺满 */}
      <path d={MAP_LAND_D} fill="currentColor" opacity="0.12" />
      <path d={MAP_BORDERS_D} fill="none" stroke="currentColor" strokeOpacity="0.26" strokeWidth="0.6" />
    </g>

    {/* 地标：扩散环 + 实心点，全卡唯一品牌橙 */}
    <g transform={`translate(${Math.round(pinX)} ${Math.round(pinY)})`}>
      <circle className="portal-art-motion portal-map-ripple" r="7" fill="none" stroke="#E8720C" strokeWidth="1.6" />
      <circle r="3.6" fill="#E8720C" />
    </g>

    {/*
      问候气泡跟着标点走：标点在哪，气泡就在它正上方；靠近边缘时向内钳制，
      再加一条短引线指向标点，视线不用在「左上角文字」和「地图上的点」之间来回跳。
    */}
    <g key={greeting.code} className="portal-art-motion portal-map-bubble">
      <path
        d={`M${bubbleX + 64} ${bubbleY + 36}L${Math.round(pinX)} ${Math.round(pinY)}`}
        stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" strokeDasharray="3 3"
      />
      <g transform={`translate(${Math.round(bubbleX)} ${Math.round(bubbleY)})`}>
        <rect width="128" height="36" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.22" />
        <text x="12" y="16" fontSize="12.5" fontWeight="700" fill="currentColor">{greeting.text}</text>
        <text x="12" y="29" fontSize="9" fill="currentColor" opacity="0.55">{countryName}</text>
      </g>
    </g>
  </g>
}

function Storefront({ x, y }: { x: number; y: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <rect x="-23" y="-3" width="46" height="31" rx="4" fill="var(--art-surface)" stroke="currentColor" strokeWidth="1.5" />
    <path d="m-26-3 6-15h40l6 15Z" fill="currentColor" />
    {/* 交替取「纸面色 / scene 主色」的条状零件。白色必须走 --art-surface：
        它藏在条件表达式里（fill={index % 2 ? ... }），grep 'fill="#fff"' 与 codemod 都扫不到，
        上一轮改完 97 处后 DOM 里仍残留 8 个白零件就是这个原因。 */}
    {[-26, -13, 0, 13].map((left, index) => <path key={left} d={`M${left}-3h13v5a6.5 6.5 0 0 1-13 0Z`} fill={index % 2 ? 'var(--art-surface)' : 'currentColor'} />)}
    <path d="M-13 28V11h12v17m8-15h9v7H7Z" fill="currentColor" opacity="0.45" />
  </g>
}

/** 排序面板里的候选商家角标：单檐店铺，尺寸只有 13×12，只描形状不带文字。 */
function MerchantGlyph({ x, y, opacity = 1 }: { x: number; y: number; opacity?: number }) {
  return <g transform={`translate(${x} ${y})`} opacity={opacity}>
    <path d="M0 12V3.4h13V12Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <path d="M-1.5 3.4 1.2 0h9.6l2.7 3.4Z" fill="currentColor" />
  </g>
}

/** 数学记号统一用衬线斜体，公式与变量跨语言中性，不走 i18n 也不会被多语言排版压扁。 */
function MathText({ x, y, children, size = 8, opacity = 0.85, anchor = 'start', className }: {
  x: number; y: number; children: string; size?: number; opacity?: number; anchor?: 'start' | 'middle' | 'end'; className?: string
}) {
  return <text className={className} x={x} y={y} textAnchor={anchor} fontSize={size} fontFamily="Georgia, 'Times New Roman', serif" fontStyle="italic" fill="currentColor" opacity={opacity}>{children}</text>
}

/**
 * 广告推荐场景一（业务链路版）：把算法投流画成可读懂的四拍——
 * ① 圈定精准人群（画像 + 偏好特征）② 引擎按 eCPM 公式竞价打分排序
 * ③ 胜出商家进入用户 APP 首屏坑位 ④ 曝光点击回流，按梯度公式更新权重。
 * 静态层必须自带完整可读构图，动画层只在悬停时按 8 秒节拍逐拍点亮。
 */
function AdsTrafficScene() {
  /** 排序行几何：y 为行顶，width 为该商家的竞价得分条长度。 */
  const rankRows = [
    { rank: 1, y: 56, width: 40 },
    { rank: 2, y: 80, width: 24 },
    { rank: 3, y: 104, width: 13 },
  ]
  /** 偏好标签：碗（口味）、杯（品类）、定位（距离），只画图形不带文字，避免多语言挤压。 */
  const interestTags = [
    { x: 10, y: 24, width: 30, glyph: <><path d="M16 34a7 7 0 0 1 14 0Z" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M23 28v-2" stroke="currentColor" strokeWidth="1.4" /></> },
    { x: 46, y: 14, width: 30, glyph: <path d="M55 25.5v-7h10l-1.6 7Z" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
    { x: 54, y: 122, width: 32, glyph: <path d="M65 133.5a5 5 0 1 1 10 0l-5-4Z" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
  ]
  return (
    <g className="portal-ads-scene">
      {/* ① 人群定向：虚线圈住目标客群，圈外灰点表示未被选中的人群 */}
      <ellipse cx="50" cy="86" rx="38" ry="30" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="5 5" strokeOpacity="0.4" />
      <ellipse className="portal-art-motion portal-ads-target" cx="50" cy="86" rx="38" ry="30" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="240" opacity="0" />
      <g fill="currentColor">
        <circle cx="24" cy="84" r="5.5" opacity="0.5" /><path d="M16 98v-3a8 8 0 0 1 16 0v3Z" opacity="0.5" />
        <circle cx="76" cy="86" r="5.5" opacity="0.4" /><path d="M68 99v-3a8 8 0 0 1 16 0v3Z" opacity="0.4" />
        <circle cx="33" cy="62" r="3" opacity="0.28" /><circle cx="68" cy="64" r="3" opacity="0.28" />
        <circle cx="50" cy="74" r="9" /><path d="M34 100v-5a16 16 0 0 1 32 0v5Z" />
      </g>
      {interestTags.map((tag, index) => <g key={index} className="portal-art-motion portal-ads-tag">
        <rect x={tag.x} y={tag.y} width={tag.width} height="15" rx="7.5" fill="var(--art-surface)" stroke="currentColor" strokeWidth="1.3" />
        {tag.glyph}
      </g>)}
      <path d="M25 39l5 15M61 29l-5 25M70 122l-4-8" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="3 3" />

      {/* ② 算法引擎：面板顶部直接写竞价公式，扫描线逐行评估，底部给出率曲线 */}
      <rect x="104" y="34" width="86" height="118" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.35" />
      <path d="M104 52h86" stroke="currentColor" strokeOpacity="0.15" />
      <g transform="translate(112 38)" fill="currentColor" stroke="currentColor" strokeWidth="1.3">
        <circle cx="2" cy="6" r="2" /><circle cx="12" cy="1" r="2" fill="none" /><circle cx="12" cy="11" r="2" fill="none" />
        <path d="M3.6 5 10.4 1.8M3.6 7l6.8 3.2" fill="none" />
      </g>
      <MathText x={130} y={47}>eCPM=bid×pCTR</MathText>
      {rankRows.map((row, index) => <g key={row.rank}>
        <rect x="110" y={row.y} width="74" height="22" rx="4" fill="currentColor" opacity={0.12 - index * 0.04} />
        <MerchantGlyph x={114} y={row.y + 5} opacity={1 - index * 0.55} />
        <rect x="132" y={row.y + 8} width={row.width} height="6" rx="3" fill="currentColor" opacity={1 - index * 0.55} />
        {index === 0
          ? <><circle cx="176" cy={row.y + 11} r="6.5" fill="#E8720C" /><text x="176" y={row.y + 14.2} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--art-surface)">1</text></>
          : <><circle cx="176" cy={row.y + 11} r="6.5" fill="none" stroke="currentColor" strokeOpacity={0.3 - index * 0.05} /><text x="176" y={row.y + 14.2} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="currentColor" opacity={0.45 - index * 0.15}>{row.rank}</text></>}
      </g>)}
      {/* 特征加权求和→过激活函数得到预估点击率 */}
      <MathText x={112} y={133} size={7.5} opacity={0.6}>score=Σwᵢfᵢ(x)</MathText>
      <path d="M112 149h24" stroke="currentColor" strokeOpacity="0.2" />
      <path d="M113 148q8 0 10-5t10-5h3" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.4" />
      <MathText x={141} y={146} size={7.5} opacity={0.7}>p=σ(z)</MathText>
      <rect className="portal-art-motion portal-ads-scan" x="110" y="54" width="74" height="2" rx="1" fill="currentColor" opacity="0" />
      <rect className="portal-art-motion portal-ads-lead" x="108" y="54" width="78" height="26" rx="6" fill="none" stroke="currentColor" strokeWidth="2" opacity="0" />

      {/* ③ 用户 APP 首屏：首坑为已匹配的商家美食，下方为待刷新的信息流 */}
      <rect x="208" y="20" width="92" height="144" rx="13" fill="currentColor" />
      <rect x="214" y="28" width="80" height="128" rx="7" fill="var(--art-surface)" />
      <path d="M244 24h20" stroke="#fff" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round" />
      <g className="portal-art-motion portal-ads-feed">
        <rect x="220" y="34" width="48" height="8" rx="4" fill="currentColor" opacity="0.16" />
        <circle cx="284" cy="38" r="3.4" fill="currentColor" opacity="0.3" />
        <rect x="220" y="48" width="68" height="34" rx="4" fill="#FFF7F0" stroke="currentColor" strokeOpacity="0.35" />
        <rect x="224" y="52" width="26" height="26" rx="3" fill="currentColor" opacity="0.16" />
        <path d="M229 66a8 8 0 0 1 16 0Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M254 56h28m-28 9h18" stroke="currentColor" strokeWidth="3.5" strokeOpacity="0.5" />
        <rect x="220" y="88" width="68" height="26" rx="4" fill="currentColor" opacity="0.07" />
        <rect x="224" y="92" width="18" height="18" rx="3" fill="currentColor" opacity="0.13" />
        <path d="M246 96h32m-32 8h20" stroke="currentColor" strokeWidth="3.5" strokeOpacity="0.2" />
        <rect x="220" y="120" width="68" height="26" rx="4" fill="currentColor" opacity="0.05" />
        <rect x="224" y="124" width="18" height="18" rx="3" fill="currentColor" opacity="0.1" />
        <path d="M246 128h32m-32 8h15" stroke="currentColor" strokeWidth="3.5" strokeOpacity="0.15" />
        <rect x="244" y="150" width="24" height="3" rx="1.5" fill="currentColor" opacity="0.25" />
      </g>
      <rect className="portal-art-motion portal-ads-slot" x="217" y="45" width="74" height="40" rx="7" fill="none" stroke="currentColor" strokeWidth="2.2" opacity="0" />
      <g className="portal-art-motion portal-ads-heart" opacity="0">
        <circle cx="286" cy="48" r="7.5" fill="currentColor" />
        <path d="M286 51.8c-2.9-2-4.2-3.3-4.2-4.8a2 2 0 0 1 4.2-1 2 2 0 0 1 4.2 1c0 1.5-1.3 2.8-4.2 4.8Z" fill="var(--art-surface)" />
      </g>

      {/* ④ 链路与回流：人群入模、Top1 出模入首坑、曝光数据回流调权 */}
      <path d="M88 80q8-6 16-5" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.6" strokeDasharray="4 4" />
      <path className="portal-art-motion portal-ads-intake" d="M88 80q8-6 16-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="4 4" opacity="0" />
      <path d="M190 66q9-4 18-3" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.6" strokeDasharray="4 4" />
      <path className="portal-art-motion portal-ads-intake" d="M190 66q9-4 18-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="4 4" opacity="0" />
      <g className="portal-art-motion portal-ads-promote" opacity="0">
        <rect x="186" y="60" width="18" height="12" rx="3" fill="currentColor" />
        <path d="M189 64h12m-12 4h7" stroke="#fff" strokeWidth="2" />
      </g>
      <path d="M224 158c-24 12-54 10-72-4" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" strokeDasharray="4 4" />
      <path className="portal-art-motion portal-ads-loop" d="M224 158c-24 12-54 10-72-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="4 4" opacity="0.2" />
      <path d="M152 154l-1-6m1 6 5-3" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
      {/* 回流不是装饰：弧线上标梯度下降公式，表示曝光点击样本回流后重算权重 */}
      <g className="portal-art-motion portal-ads-loop">
        <rect x="163" y="156" width="50" height="13" rx="3" fill="var(--art-surface)" opacity="0.92" />
        <MathText x={188} y={165.5} size={8} anchor="middle" opacity={0.9}>w←w−η∇L</MathText>
      </g>
      <g className="portal-art-motion portal-ads-result" opacity="0">
        <rect x="84" y="6" width="122" height="24" rx="8" fill="var(--art-surface)" />
        <ArtworkText label="recommendMatched" x={145} y={22} width={110} />
      </g>
    </g>
  )
}

/**
 * 广告推荐场景二（模型架构版）：按论文里的模型结构图画法，自下而上分层——
 * 特征 token → 向量化 → 双层交互网络（全连接交叉边）→ 多目标预估头 → 打分柱，
 * 右侧落到用户首屏坑位。左侧公式带逐层给出信息熵、embedding、线性打分、
 * softmax、sigmoid 与梯度更新，表达「精准推荐是一串可推导的数学」。
 */
function AdsModelScene() {
  /** 四个特征列：用户/商家/菜品/距离，每列 = 一个 token + 它自己的 embedding 向量。 */
  const columns = [98, 134, 170, 206]
  /** 交互网络下层与 embedding 对齐，上层错开位置，使全连接边形成交叉网。 */
  const upper = [116, 152, 188]
  /** 每个预估头上的特征重性柱（高度即权重，类比论文里的多属性分布图）。 */
  const barHeights = [8, 14, 20, 6]
  /** 层间全连接：把 from 层每个节点到 to 层每个节点合并成一条 path，整批一次描出。 */
  const links = (from: number[], to: number[], y1: number, y2: number) =>
    from.map(fx => to.map(tx => `M${fx} ${y1}L${tx} ${y2}`).join('')).join('')
  return (
    <g className="portal-ads-scene portal-ads-model">
      {/* 左侧公式带：从下到上对应五个层，数学记号跨语言中性 */}
      <MathText x={62} y={157} anchor="end" className="portal-art-motion portal-ads-formula">H=−Σp·log p</MathText>
      <MathText x={62} y={133} anchor="end" className="portal-art-motion portal-ads-formula">e=x·E</MathText>
      <MathText x={62} y={100} anchor="end" className="portal-art-motion portal-ads-formula portal-ads-formula-mid">z=W·h+b</MathText>
      <MathText x={62} y={66} anchor="end" className="portal-art-motion portal-ads-formula portal-ads-formula-high">α=softmax(z)</MathText>
      <MathText x={62} y={44} anchor="end" className="portal-art-motion portal-ads-formula portal-ads-formula-high">pCTR=σ(z)</MathText>

      {/* 层间交叉边：先画边再画节点，节点白底盖住线头，留出干净的层级感 */}
      <path className="portal-art-motion portal-ads-edge" pathLength={1} d={links(columns, columns, 142, 115)} fill="none" stroke="currentColor" strokeOpacity="0.5" />
      <path className="portal-art-motion portal-ads-edge portal-ads-edge-late" pathLength={1} d={links(columns, upper, 101, 91)} fill="none" stroke="currentColor" strokeOpacity="0.5" />
      <path className="portal-art-motion portal-ads-edge portal-ads-edge-late" pathLength={1} d={links(upper, upper, 77, 71)} fill="none" stroke="currentColor" strokeOpacity="0.5" />
      {/* 交互网络层虚线框：表示参数共享的多层结构 */}
      <rect x="80" y="74" width="142" height="44" rx="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="4 4" />

      {/* 一号层：特征输入 + 向量化 */}
      {columns.map((cx, index) => <g key={cx}>
        <g className="portal-art-motion portal-ads-cell">
          <rect x={cx - 10} y="124" width="20" height="5" rx="1.5" fill="currentColor" opacity="0.6" />
          <rect x={cx - 10} y="130.5" width="20" height="5" rx="1.5" fill="currentColor" opacity="0.4" />
          <rect x={cx - 10} y="137" width="20" height="5" rx="1.5" fill="currentColor" opacity="0.25" />
        </g>
        <g className="portal-art-motion portal-ads-token">
          <circle cx={cx} cy="154" r="11" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.6" />
          {index === 0 && <g fill="currentColor"><circle cx={cx} cy="151" r="3" /><path d={`M${cx - 5} 159a5 5 0 0 1 10 0Z`} /></g>}
          {index === 1 && <g fill="none" stroke="currentColor" strokeWidth="1.2"><path d={`M${cx - 5} 159v-6h10v6Z`} /><path d={`M${cx - 6} 153l2-3h8l2 3`} /></g>}
          {index === 2 && <g fill="none" stroke="currentColor" strokeWidth="1.2"><path d={`M${cx - 5} 156a5 5 0 0 1 10 0Z`} /><path d={`M${cx} 149v-2`} /></g>}
          {index === 3 && <g fill="none" stroke="currentColor" strokeWidth="1.2"><path d={`M${cx} 159l-4-5a4 4 0 1 1 8 0Z`} /><circle cx={cx} cy="153.5" r="1.4" /></g>}
        </g>
      </g>)}

      {/* 二号层：双层交互网络 */}
      {columns.map(cx => <g key={`l${cx}`} className="portal-art-motion portal-ads-node">
        <ellipse cx={cx} cy="108" rx="12" ry="7" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.6" />
        <ellipse cx={cx} cy="108" rx="6" ry="3.2" fill="currentColor" opacity="0.35" />
      </g>)}
      {upper.map(cx => <g key={`u${cx}`} className="portal-art-motion portal-ads-node portal-ads-node-late">
        <ellipse cx={cx} cy="84" rx="12" ry="7" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.6" />
        <ellipse cx={cx} cy="84" rx="6" ry="3.2" fill="currentColor" opacity="0.35" />
      </g>)}

      {/* 三号层：多目标预估头（三路并行）与对应的打分柱 */}
      {upper.map((cx, index) => <g key={`h${cx}`}>
        <g className="portal-art-motion portal-ads-head">
          <rect x={cx - 16} y="58" width="32" height="13" rx="6.5" fill="var(--art-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.75" />
          {[-8, 0, 8].map(offset => <circle key={offset} cx={cx + offset} cy="64.5" r="2.6" fill="currentColor" />)}
        </g>
        <g className="portal-art-motion portal-ads-bar">
          {barHeights.map((height, bar) => <rect
            key={height}
            x={cx - 15 + bar * 6.5}
            y={56 - height}
            width="5"
            height={height}
            rx="1.5"
            fill="currentColor"
            opacity={index === 1 && bar === 2 ? 0.95 : 0.5}
          />)}
        </g>
      </g>)}

      {/* 场景出口：胜出商家进入用户首屏，下方为待刷新坑位 */}
      <path className="portal-art-motion portal-ads-intake" d="M200 40q18-4 32 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="4 4" opacity="0" />
      <MathText x={238} y={30} size={8} opacity={0.9}>eCPM=bid×pCTR</MathText>
      <g className="portal-ads-cards">
        <rect x="238" y="36" width="74" height="32" rx="4" fill="#FFF7F0" stroke="currentColor" strokeOpacity="0.4" />
        <rect x="242" y="40" width="24" height="24" rx="3" fill="currentColor" opacity="0.18" />
        <path d="M247 54a7 7 0 0 1 14 0Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M272 42h30m-30 9h19" stroke="currentColor" strokeWidth="3.5" strokeOpacity="0.55" />
        <rect x="238" y="74" width="74" height="24" rx="4" fill="currentColor" opacity="0.08" />
        <rect x="242" y="78" width="16" height="16" rx="3" fill="currentColor" opacity="0.14" />
        <path d="M262 82h34m-34 7h22" stroke="currentColor" strokeWidth="3" strokeOpacity="0.22" />
        <rect x="238" y="104" width="74" height="24" rx="4" fill="currentColor" opacity="0.06" />
        <rect x="242" y="108" width="16" height="16" rx="3" fill="currentColor" opacity="0.11" />
        <path d="M262 112h34m-34 7h16" stroke="currentColor" strokeWidth="3" strokeOpacity="0.16" />
      </g>
      <rect className="portal-art-motion portal-ads-slot" x="235" y="33" width="80" height="38" rx="7" fill="none" stroke="currentColor" strokeWidth="2.2" opacity="0" />
      <g className="portal-art-motion portal-ads-heart" opacity="0">
        <circle cx="308" cy="38" r="7" fill="currentColor" />
        <path d="M308 41.5c-2.7-1.9-3.9-3-3.9-4.4a1.85 1.85 0 0 1 3.9-.9 1.85 1.85 0 0 1 3.9.9c0 1.4-1.2 2.5-3.9 4.4Z" fill="var(--art-surface)" />
      </g>

      {/* 在线学习：曝光点击回流后按梯度公式更新层间权重 */}
      <path d="M300 128v8q0 8-12 8h-22" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.4" strokeDasharray="4 4" />
      <g className="portal-art-motion portal-ads-learn" opacity="0.7">
        <circle cx="250" cy="148" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="10 6" />
        <path d="M250 137l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </g>
      <MathText x={263} y={151} size={8} opacity={0.85}>w←w−η∇L</MathText>

      {/* 结果胶囊：与链路版共用同一文案，保证两套构图都能独立收尾 */}
      <g className="portal-art-motion portal-ads-result" opacity="0">
        <rect x="100" y="6" width="122" height="24" rx="8" fill="var(--art-surface)" />
        <ArtworkText label="recommendMatched" x={161} y={22} width={110} />
      </g>
    </g>
  )
}

/**
 * 逐字揭示的标题文案：裁切框用 steps() 一档一档往右走，字是一个一个蹦出来的，
 * 而不是平滑擦除；调用方拿同一个节拍安排“蹦完才出现”的完成标记。
 * 裁切标识用 useId，同一页面渲染多张卡片时不会互相引用。
 */
function TypedArtworkLabel({ label, x, y, width }: { label: string; x: number; y: number; width: number }) {
  const id = useId()
  return <>
    <defs><clipPath id={`${id}-reveal`}><rect className="portal-art-motion portal-attendance-type" x={x - width / 2} y={y - 14} width={width} height="22" /></clipPath></defs>
    <g clipPath={`url(#${id}-reveal)`}><ArtworkText label={label} x={x} y={y} width={width} /></g>
  </>
}

/**
 * 考勤假勤场景一（今日出勤动线）：四拍可读叙事，而不是“一个时钟 + 一个表格”。
 * 悬停后的完整时序（一个 7.2 秒周期）：
 * ① 打卡机扫描 + 指纹确认，分针开始转
 * ② 标题逐字蹦完 → 绿勾才出现
 * ③ 连线从日历底部绕到右侧图表底部，逐段画出
 * ④ 线到位后柱状图才上升；随后线回退消失、柱子回落，进入下一轮
 * 静态层自身必须构图完整（[data-motion=idle] 会 animation:none），动画层只在悬停时逐拍点亮。
 */
function AttendancePunchScene() {
  return (
    <>
      {/* 地面线与顶部状态胶囊 */}
      <path d="M18 158h286" stroke="currentColor" strokeOpacity="0.12" strokeWidth="2" />
      <rect x="84" y="6" width="152" height="24" rx="12" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <g className="portal-art-motion portal-attendance-check">
        <circle cx="98" cy="18" r="8" fill="#52C41A" />
        <path d="m94.5 18 2.6 2.8 5-5.6" fill="none" stroke="#fff" strokeWidth="2" />
      </g>
      <TypedArtworkLabel label="attendancePunched" x={168} y={22} width={124} />

      {/* ① 打卡机：屏幕扫描 + 指纹波 */}
      <rect x="26" y="62" width="44" height="66" rx="7" fill="currentColor" opacity="0.12" />
      <rect x="26" y="62" width="44" height="66" rx="7" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.4" />
      <rect x="33" y="70" width="30" height="20" rx="3" fill="currentColor" opacity="0.1" />
      <path className="portal-art-motion portal-attendance-scan" d="M35 80h26" stroke="currentColor" strokeWidth="2" />
      <g stroke="currentColor" fill="none" strokeWidth="1.6" strokeOpacity="0.7">
        <path className="portal-art-motion portal-attendance-ripple" d="M40 112q8-6 16 0" />
        <path d="M43 117q5-4 10 0" />
      </g>
      <circle cx="48" cy="121" r="2.5" fill="currentColor" />

      {/* 时钟盘与指针（分针逐拍转动）；圆心右移到 96，避开打卡机右边缘 */}
      <circle cx="96" cy="50" r="21" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2" />
      {Array.from({ length: 12 }, (_, i) => {
        const angle = (i * 30 * Math.PI) / 180
        return (
          <line
            key={i}
            x1={96 + Math.sin(angle) * (i % 3 === 0 ? 15 : 17)}
            y1={50 - Math.cos(angle) * (i % 3 === 0 ? 15 : 17)}
            x2={96 + Math.sin(angle) * 19}
            y2={50 - Math.cos(angle) * 19}
            stroke="currentColor"
            strokeOpacity={i % 3 === 0 ? 0.8 : 0.3}
            strokeWidth={i % 3 === 0 ? 2 : 1}
          />
        )
      })}
      <path className="portal-art-motion portal-attendance-hand" d="M96 50V34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M96 50h10" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="96" cy="50" r="2.5" fill="currentColor" />

      {/* 员工踏步走向闸机 */}
      <g className="portal-art-motion portal-attendance-step"><Person x={52} y={142} scale={0.46} /></g>
      <path d="M74 146h30" stroke="currentColor" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="4 4" />

      {/* ② 周排班日历：七列两行，今日格打勾 + 迟到格警示 */}
      <rect x="118" y="56" width="104" height="76" rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <rect x="118" y="56" width="104" height="14" rx="7" fill="currentColor" opacity="0.14" />
      {Array.from({ length: 7 }, (_, col) => (
        <rect key={col} x={124 + col * 14} y={60} width="8" height="5" rx="2.5" fill="currentColor" opacity="0.4" />
      ))}
      {Array.from({ length: 14 }, (_, index) => {
        const col = index % 7
        const row = Math.floor(index / 7)
        const today = row === 0 && col === 2
        const late = row === 1 && col === 4
        return (
          <rect
            key={index}
            className={today ? 'portal-art-motion portal-attendance-today' : undefined}
            x={124 + col * 14}
            y={78 + row * 22}
            width="11"
            height="11"
            rx="2.5"
            fill={today ? '#FFF7F0' : 'currentColor'}
            fillOpacity={today ? 1 : 0.22}
            stroke={today || late ? '#E8720C' : 'none'}
            strokeWidth="1.6"
          />
        )
      })}
      {/* 今日格列2（x 152~163, y 78~89）落勾；迟到三角必须落在被橙色描边的 row1/col4 格上 */}
      <path className="portal-art-motion portal-art-draw" pathLength="1" d="m154 82 3 3 6-6" fill="none" stroke="currentColor" strokeWidth="2" />
      <g className="portal-art-motion portal-art-signal">
        <path d="M185.5 103.5l4.5 7h-9Z" fill="currentColor" />
        <path d="M185.5 106v2.5" stroke="#fff" strokeWidth="1.2" />
      </g>

      {/* ③ 工时报表：柱子必须等连线到位才上升，线回退后跟着回落 */}
      <rect x="232" y="62" width="64" height="82" rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <path d="M240 72h40" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      {[26, 40, 32, 52].map((height, index) => (
        <rect
          key={index}
          className="portal-art-motion portal-attendance-bars"
          style={{ animationDelay: `${index * 0.18}s` }}
          x={241 + index * 14}
          y={132 - height}
          width="9"
          height={height}
          rx="2.5"
          fill={index === 3 ? '#E8720C' : 'currentColor'}
          fillOpacity={index === 3 ? 0.9 : 0.35}
        />
      ))}
      <path d="M238 134h52" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />

      {/* 动线：打卡 → 排班（静态虚线），排班 → 工时（按节拍从日历底部绕到图表底部再回退） */}
      <path d="M72 100q22 4 44 -18" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
      <path className="portal-art-motion portal-attendance-connection" pathLength="1" d="M200 132v12h48v-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </>
  )
}

/**
 * 考勤假勤场景二（请假与额度）：把“假”画成一条完整的业务链路。
 * 悬停后的时序：① 假单核准盖章 → ② 标题逐字蹦完
 * → ③ 日历上那日被徽章“拍”下来标记为休假（落下弹一下再轻摆）
 * → ④ 额度环逐段绘制：紫=剩余、橙=已用，环上标记点绕行，沙漏漏沙，图例依次浮现。
 */
function AttendanceLeaveScene() {
  return (
    <>
      <path d="M18 158h286" stroke="currentColor" strokeOpacity="0.12" strokeWidth="2" />
      <rect x="80" y="6" width="160" height="24" rx="12" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <TypedArtworkLabel label="leaveApproved" x={160} y={22} width={132} />

      {/* ① 假单 + 审批人 + 核准章 */}
      <Sheet x={24} y={60} width={72} height={80} />
      <path d="M36 88h48m-48 12h38m-38 12h44" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <path d="M60 132h22l-6 8h-16Z" fill="currentColor" opacity="0.55" />
      <g className="portal-art-motion portal-attendance-step"><Person x={100} y={56} scale={0.36} /></g>
      {/* 核准章不能写 opacity="0"：静止态（[data-motion=idle]）会 animation:none，
          静态层必须自己把“已核准”说完整，出现/落下动作只由 keyframes 在悬停时叠加。 */}
      <g className="portal-art-motion portal-attendance-stamp">
        <circle cx="82" cy="122" r="12" fill="var(--art-surface)" stroke="#52C41A" strokeWidth="2" />
        <path d="m77 122 3.6 3.8 7-8" fill="none" stroke="#52C41A" strokeWidth="2.2" />
      </g>

      {/* ② 月历：被圈出的休假日 + 遮阳伞与太阳 */}
      <rect x="116" y="52" width="112" height="92" rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <rect x="116" y="52" width="112" height="15" rx="7" fill="currentColor" opacity="0.14" />
      <path d="M130 50v8m32-8v8m32-8v8m32-8v8" stroke="currentColor" strokeOpacity="0.5" strokeWidth="2" />
      {Array.from({ length: 21 }, (_, index) => {
        const col = index % 7
        const row = Math.floor(index / 7)
        const offDay = row === 1 && col === 3
        const restDay = col === 6 || col === 0
        return (
          <rect
            key={index}
            x={124 + col * 15}
            y={74 + row * 22}
            width="11"
            height="11"
            rx="2.5"
            fill="currentColor"
            fillOpacity={offDay ? 0 : restDay ? 0.12 : 0.26}
            stroke={offDay ? '#E8720C' : 'none'}
            strokeWidth="1.8"
          />
        )
      })}
      {/* 休假标记：徽章从上方拍下来把当日“标记一下”，落定后伞面轻摆；
          11×11 的格子里装不下完整的伞，所以做成压在当日格上的小徽章，太阳放到日历右上角空位 */}
      <g className="portal-art-motion portal-attendance-mark">
        <circle cx="174.5" cy="101.5" r="8.5" fill="#FFF7F0" stroke="currentColor" strokeWidth="1.8" />
        <g className="portal-art-motion portal-attendance-umbrella">
          <path d="M169.5 101a5.5 5.5 0 0 1 11 0Z" fill="currentColor" />
          <path d="M175 101v5" stroke="currentColor" strokeWidth="1.4" />
        </g>
      </g>
      <circle className="portal-art-motion portal-art-signal" cx="232" cy="46" r="6.5" fill="currentColor" />

      {/* ③ 额度环：底环呼吸→紫弧（剩余）绘制→橙弧（已用）扣减→标记点绕行→沙漏漏沙→图例浮现 */}
      <circle className="portal-art-motion portal-attendance-track" cx="268" cy="84" r="23" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="7" />
      <path
        className="portal-art-motion portal-attendance-ring"
        pathLength="1"
        d="M268 61a23 23 0 0 1 19 35"
        fill="none"
        stroke="#722ED1"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        className="portal-art-motion portal-attendance-used"
        pathLength="1"
        d="M249 95a23 23 0 0 0 19 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="7"
        strokeLinecap="round"
        opacity="0.9"
      />
      <circle className="portal-art-motion portal-attendance-orbit" cx="268" cy="61" r="3.2" fill="#722ED1" />
      <g className="portal-art-motion portal-attendance-hourglass">
        <path d="M262 76h12l-6 9 6 9h-12l6-9Z" fill="var(--art-surface)" stroke="currentColor" strokeWidth="1.8" />
        <path className="portal-art-motion portal-attendance-sand" d="M268 94l4 6h-8Z" fill="currentColor" />
      </g>
      <path className="portal-art-motion portal-attendance-legend" d="M248 122h40" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path className="portal-art-motion portal-attendance-legend" style={{ animationDelay: '0.4s' }} d="M248 130h26" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />

      {/* 动线：假单 → 日历 → 额度 */}
      <path d="M98 100h14" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
      <path className="portal-art-motion portal-attendance-connection" pathLength="1" d="M230 96q8 0 14 -4" fill="none" stroke="currentColor" strokeWidth="2" />
    </>
  )
}

/**
 * 組織編制（organization）：一张卡只讲一个动作「把组织定下来」。
 * 元素预算：节点树（主体）＋ 编制人数条（辅助）＋ 品牌橙对勾（结果）= 3 组。
 * 分镜：子节点入场（0-20%）→ 连线接上（20-55%）→ 编制条与对勾落地（55-80%）→ 静置呼吸。
 */
function OrganizationScene() {
  return <g className="portal-org-scene">
    <path className="portal-art-motion portal-org-link" pathLength="1"
      d="M160 86v10M96 96h128M96 96v12M224 96v12"
      fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
    <g className="portal-art-motion portal-org-parent">
      <rect x="112" y="44" width="96" height="42" rx="8" fill="currentColor" />
      <rect x="124" y="58" width="48" height="5" rx="2.5" fill="var(--art-surface)" opacity="0.85" />
      <rect x="124" y="69" width="30" height="4" rx="2" fill="var(--art-surface)" opacity="0.5" />
    </g>
    {[56, 184].map((x) => (
      <g key={x} className="portal-art-motion portal-org-child">
        <rect x={x} y={108} width={80} height={38} rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.35" />
        <rect x={x + 12} y={120} width={34} height={4} rx="2" fill="currentColor" opacity="0.55" />
        <rect x={x + 12} y={130} width={22} height={4} rx="2" fill="currentColor" opacity="0.3" />
      </g>
    ))}
    <g className="portal-art-motion portal-org-headcount">
      <rect x="112" y="152" width="96" height="18" rx="9" fill="currentColor" opacity="0.12" />
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={132 + i * 16} cy="161" r="4" fill="currentColor" opacity={i === 2 ? 0.22 : 0.6} />
      ))}
    </g>
    <g className="portal-art-motion portal-org-check">
      <circle cx="214" cy="52" r="12" fill="#E8720C" />
      <path d="m208 52 4.2 4.4 7.4-8.2" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </g>
}

function PayrollScene() {
  return <g className="portal-payroll-scene">
    {/* 工资单：三行明细逐行落数，合计条压底 */}
    <g className="portal-art-motion portal-payroll-rows">
      <rect x="72" y="40" width="112" height="128" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2" />
      {[0, 1, 2].map((row) => (
        <g key={row}>
          <rect x="88" y={62 + row * 20} width={row === 2 ? 40 : 62} height="5" rx="2.5" fill="currentColor" opacity={row === 2 ? 0.42 : 0.28} />
          <rect x="150" y={62 + row * 20} width="18" height="5" rx="2.5" fill="currentColor" opacity="0.28" />
        </g>
      ))}
      <rect x="88" y="128" width="80" height="12" rx="6" fill="currentColor" opacity="0.16" />
      <rect x="88" y="128" width="52" height="12" rx="6" fill="currentColor" opacity="0.62" />
    </g>
    {/* 算薪齿轮：只在一条时间线里转一档，不抢工资单的叙事 */}
    <g className="portal-art-motion portal-payroll-gear">
      <circle cx="216" cy="100" r="24" fill="currentColor" opacity="0.12" />
      <circle cx="216" cy="100" r="9" fill="currentColor" opacity="0.5" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <rect key={deg} x="213" y="66" width="6" height="12" rx="3" fill="currentColor"
          opacity="0.45" transform={`rotate(${deg} 216 100)`} />
      ))}
    </g>
    {/* 结果对勾：品牌橙全场景只出现一次 */}
    <g className="portal-art-motion portal-payroll-check">
      <circle cx="212" cy="48" r="12" fill="#E8720C" />
      <path d="m206 48 4.2 4.4 7.4-8.2" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </g>
}

/**
 * 商家中台 ·「集团开设门店、门店配齐员工」。
 * <p>系统的职责已经收敛为三件事：管集团、管门店、管门店对应的员工。
 * 旧构图画的是「BD 拓店 + 门店数据汇总」（地图、三枚图钉、指标柱），
 * 那是拓店业务的叙事，与现在的职责不符。
 * <p>三段式：左=集团总部（输入）→ 中=连线开出两家门店（处理）→ 右=戴工牌的员工与橙色对勾（结果）。
 * 总部楼常驻为「根」，门店逐家弹出，员工最后落位——顺序本身就是「集团 → 门店 → 员工」的从属关系。
 */
function MerchantScene() {
  // 亮窗错落分布，避免整面窗格像复制粘贴
  const panes = [62, 78, 94, 110, 126].flatMap((y, row) =>
    [50, 66, 82].map((x, col) => ({ x, y, lit: (row + col) % 2 === 1 && row !== 2 && row !== 4 })))
  return <g className="portal-merchant-scene">
    <g className="portal-art-motion portal-merchant-hq">
      <path d="M68 44V26" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M68 26h18v10H68Z" fill="currentColor" opacity="0.85" />
      <rect x="40" y="44" width="56" height="122" rx="4" fill="currentColor" opacity="0.14" />
      <rect x="40" y="44" width="56" height="122" rx="4" fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="2" />
      <rect x="36" y="44" width="64" height="8" rx="2" fill="currentColor" />
      {panes.map(pane => (
        <rect key={`${pane.x}-${pane.y}`} x={pane.x} y={pane.y} width="8" height="9" fill="currentColor" opacity={pane.lit ? 0.9 : 0.55} />
      ))}
      <path d="M60 166v-16a8 8 0 0 1 16 0v16Z" fill="currentColor" opacity="0.75" />
    </g>
    <path className="portal-art-motion portal-merchant-link" pathLength="1"
      d="M96 98h26V80h20M122 98v46h74"
      fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2" />
    <circle cx="122" cy="98" r="3" fill="currentColor" />
    <g className="portal-art-motion portal-merchant-store-0"><Storefront x={168} y={94} /></g>
    <g className="portal-art-motion portal-merchant-store-1"><Storefront x={222} y={140} /></g>
    <g className="portal-art-motion portal-merchant-staff">
      <circle cx="277" cy="124" r="8" fill="currentColor" />
      <path d="M260 168v-20a17 17 0 0 1 34 0v20Z" fill="currentColor" />
      {/* 工牌与挂绳：说明这是「门店的员工」而不是普通路人 */}
      <path d="M270 137l5 6" fill="none" stroke="var(--art-surface)" strokeWidth="1.5" opacity="0.7" />
      <rect x="272" y="146" width="9" height="6" rx="1" fill="var(--art-surface)" opacity="0.9" />
    </g>
    {/* 结果对勾：品牌橙全场景只出现一次 */}
    <g className="portal-art-motion portal-merchant-check">
      <circle cx="282" cy="96" r="12" fill="#E8720C" />
      <path d="m276 96 4.2 4.4 7.4-8.2" fill="none" stroke="#fff" strokeWidth="2.4" />
    </g>
  </g>
}

/**
 * 美食外賣 ·「骑手送達」。
 * <p>三段式：左=打包餐袋（输入）→ 中=骑手沿配送路线（处理）→ 右=门口与橙色对勾（结果）。
 * 只讲「送达」这一个动作：不画接单、不画催单，否则一张卡里出现两个叙事。
 * <p>外卖箱是识别关键——没有它，骑手只是一辆普通电动车。
 */
function DeliveryScene() {
  return <g className="portal-delivery-scene">
    {/* 接触阴影常驻：物体落地才有重量感，阴影不参与动效 */}
    <ellipse cx="66" cy="167" rx="36" ry="4" fill="currentColor" opacity="0.12" />
    <ellipse cx="194" cy="167" rx="48" ry="4" fill="currentColor" opacity="0.12" />
    <g className="portal-art-motion portal-delivery-bag">
      <rect x="40" y="106" width="52" height="64" rx="8" fill="currentColor" opacity="0.14" />
      <rect x="40" y="106" width="52" height="64" rx="8" fill="none" stroke="currentColor" strokeOpacity="0.5" strokeWidth="2" />
      <path d="M52 106V96a14 14 0 0 1 28 0v10" fill="none" stroke="currentColor" strokeWidth="3.5" />
      {/* 翻盖与背带：保温外卖袋区别于普通购物袋的识别特征 */}
      <path d="M40 114v-8a8 8 0 0 1 8-8h36a8 8 0 0 1 8 8v8Z" fill="currentColor" />
      <rect x="50" y="114" width="5" height="52" fill="currentColor" opacity="0.45" />
      <rect x="77" y="114" width="5" height="52" fill="currentColor" opacity="0.45" />
      <path d="M59 138h14a7 7 0 0 1-14 0Z" fill="var(--art-surface)" opacity="0.9" />
      <path d="M63 132c0-2.5 2.5-2.5 2.5-5M68 132c0-2.5 2.5-2.5 2.5-5" fill="none" stroke="var(--art-surface)" strokeWidth="1.6" opacity="0.75" />
    </g>
    <g className="portal-art-motion portal-delivery-rider">
      {/* 速度线跟随骑手：留在原地会像「路在动、人没动」 */}
      <path d="M116 106h14M110 119h16M118 132h10" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.3" />
      <path d="M218 120l26 6-26 6Z" fill="currentColor" opacity="0.12" />
      <circle cx="166" cy="156" r="10" fill="var(--art-surface)" stroke="currentColor" strokeWidth="3" />
      <circle cx="166" cy="156" r="2.5" fill="currentColor" />
      <circle cx="224" cy="156" r="10" fill="var(--art-surface)" stroke="currentColor" strokeWidth="3" />
      <circle cx="224" cy="156" r="2.5" fill="currentColor" />
      <path d="M153.8 151.6a13 13 0 0 1 24.4 0M211.8 151.6a13 13 0 0 1 24.4 0" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M172 143L152 128h-20" fill="none" stroke="currentColor" strokeWidth="3" />
      {/* 外卖箱：盖缝、搭扣与反光条让它一眼是「外卖」而不是普通尾箱 */}
      <rect x="132" y="104" width="26" height="24" rx="5" fill="currentColor" />
      <path d="M132 113h26" fill="none" stroke="var(--art-surface)" strokeWidth="1.5" opacity="0.6" />
      <rect x="142" y="110" width="6" height="5" rx="1" fill="var(--art-surface)" opacity="0.85" />
      <rect x="137" y="120" width="16" height="3" rx="1.5" fill="var(--art-surface)" opacity="0.5" />
      <path d="M176 143v-8a6 6 0 0 1 6-6h12a8 8 0 0 1 8 8v6Z" fill="currentColor" opacity="0.6" />
      <path d="M172 143h32M206 132l8-18M206 112h16" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M218 112l3-10" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="222" cy="100" r="2.5" fill="currentColor" />
      <circle cx="212" cy="122" r="3" fill="currentColor" />
      <path d="M194 130l8-26" fill="none" stroke="currentColor" strokeWidth="7" />
      <path d="M201 106l19 7" fill="none" stroke="currentColor" strokeWidth="4.5" />
      <path d="M194 130l18 2M212 132l-8 11" fill="none" stroke="currentColor" strokeWidth="4.5" />
      {/* 头盔与面罩：骑手身份的关键识别，去掉就只是「一个人骑车」 */}
      <circle cx="205" cy="90" r="8.5" fill="currentColor" opacity="0.8" />
      <path d="M196.5 90a8.5 8.5 0 0 1 17 0Z" fill="currentColor" />
      <path d="M206 86h8a1.5 1.5 0 0 1 0 5h-8Z" fill="var(--art-surface)" opacity="0.7" />
    </g>
    {/* 目的地常驻：门檐与门牌说明「送到门口」，它是参照物，不参与动效 */}
    <path d="M244 84l7-11h36l7 11Z" fill="currentColor" opacity="0.55" />
    <rect x="248" y="84" width="42" height="82" rx="5" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2" />
    <rect x="254" y="90" width="30" height="76" fill="currentColor" opacity="0.12" />
    <rect x="260" y="97" width="18" height="7" rx="1.5" fill="currentColor" opacity="0.5" />
    <circle cx="279" cy="128" r="2.5" fill="currentColor" opacity="0.8" />
    <rect x="242" y="164" width="54" height="4" rx="2" fill="currentColor" opacity="0.25" />
    {/* 结果对勾：品牌橙全场景只出现一次 */}
    <g className="portal-art-motion portal-delivery-check">
      <circle cx="284" cy="58" r="12" fill="#E8720C" />
      <path d="m278 58 4.2 4.4 7.4-8.2" fill="none" stroke="#fff" strokeWidth="2.4" />
    </g>
  </g>
}

/**
 * 團購到店 ·「到店核銷」。
 * <p>三段式：左=团购券（输入）→ 中=手机出示二维码并扫描（处理）→ 右=门店与橙色对勾（结果）。
 * 券身带缺口与虚线撕票线，是「团购券」区别于普通卡片的识别特征。
 */
function GroupbuyScene() {
  return <g className="portal-groupbuy-scene">
    <g className="portal-art-motion portal-groupbuy-ticket">
      <path d="M40 96h68a4 4 0 0 1 4 4v11a6 6 0 0 0 0 12v11a4 4 0 0 1-4 4H40a4 4 0 0 1-4-4v-11a6 6 0 0 0 0-12v-11a4 4 0 0 1 4-4Z"
        fill="currentColor" opacity="0.14" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2" />
      <path d="M56 116h22a11 11 0 0 1-22 0Z" fill="currentColor" />
      <path d="M62 109c0-3 3-3 3-6M71 109c0-3 3-3 3-6" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.7" />
      <path d="M92 104v26" stroke="currentColor" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="2 4" />
      <rect x="98" y="112" width="9" height="4" rx="2" fill="currentColor" opacity="0.7" />
      <rect x="98" y="121" width="9" height="4" rx="2" fill="currentColor" opacity="0.4" />
    </g>
    {/* 手机与二维码常驻，只有扫描线在动：主体不动，视线才跟得住那条线 */}
    <rect x="142" y="66" width="52" height="98" rx="10" fill="currentColor" />
    <rect x="148" y="78" width="40" height="70" rx="4" fill="var(--art-surface)" />
    <path d="M160 72h16M160 152h16" stroke="var(--art-surface)" strokeWidth="2" opacity="0.6" />
    <g fill="currentColor">
      <rect x="153" y="84" width="10" height="10" />
      <rect x="173" y="84" width="10" height="10" />
      <rect x="153" y="104" width="10" height="10" />
      <rect x="169" y="104" width="3" height="3" />
      <rect x="175" y="104" width="3" height="3" />
      <rect x="180" y="99" width="3" height="3" />
      <rect x="169" y="110" width="3" height="3" />
      <rect x="175" y="116" width="8" height="3" />
      <rect x="153" y="119" width="3" height="3" />
    </g>
    <g fill="var(--art-surface)">
      <rect x="156" y="87" width="4" height="4" />
      <rect x="176" y="87" width="4" height="4" />
      <rect x="156" y="107" width="4" height="4" />
    </g>
    <rect className="portal-art-motion portal-groupbuy-scan" x="148" y="84" width="40" height="3" fill="currentColor" opacity="0.55" />
    <Storefront x={262} y={138} />
    <g className="portal-art-motion portal-groupbuy-check">
      <circle cx="282" cy="100" r="12" fill="#E8720C" />
      <path d="m276 100 4.2 4.4 7.4-8.2" fill="none" stroke="#fff" strokeWidth="2.4" />
    </g>
  </g>
}

/**
 * 超市百貨 ·「拣货出库」。
 * <p>三段式：左=货架商品（输入）→ 中=购物车装货前行（处理）→ 右=封箱纸箱与橙色对勾（结果）。
 * 与外卖卡的区别在「货」：外卖是一份餐，商超是一车货，所以这里用多件商品与纸箱。
 */
function SupermarketScene() {
  return <g className="portal-supermarket-scene">
    {/* 货架常驻，商品分批上齐 */}
    <rect x="38" y="58" width="4" height="108" fill="currentColor" opacity="0.5" />
    <rect x="108" y="58" width="4" height="108" fill="currentColor" opacity="0.5" />
    <rect x="34" y="100" width="82" height="4" rx="2" fill="currentColor" opacity="0.7" />
    <rect x="34" y="138" width="82" height="4" rx="2" fill="currentColor" opacity="0.7" />
    <rect x="34" y="162" width="82" height="4" rx="2" fill="currentColor" opacity="0.4" />
    <g className="portal-art-motion portal-supermarket-goods" fill="currentColor">
      <rect x="46" y="80" width="14" height="20" rx="2" />
      <rect x="63" y="86" width="12" height="14" rx="2" opacity="0.7" />
      <rect x="78" y="78" width="16" height="22" rx="2" opacity="0.9" />
      <rect x="97" y="88" width="10" height="12" rx="2" opacity="0.55" />
      <rect x="46" y="116" width="16" height="22" rx="2" opacity="0.75" />
      <path d="M68 138v-13a6 6 0 0 1 12 0v13Z" />
      <rect x="86" y="120" width="20" height="18" rx="2" opacity="0.6" />
    </g>
    <g className="portal-art-motion portal-supermarket-cart">
      <g fill="currentColor">
        <rect x="154" y="88" width="14" height="16" rx="2" />
        <rect x="171" y="84" width="12" height="20" rx="2" opacity="0.75" />
        <circle cx="193" cy="95" r="6" opacity="0.6" />
      </g>
      <path d="M146 100h60l-8 36h-44Z" fill="currentColor" opacity="0.14" stroke="currentColor" strokeWidth="2" />
      <path d="M160 104l3 28M174 104v28M188 104l-3 28" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
      <path d="M206 100l10-20h10" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M156 136l-4 14M198 136l6 14" stroke="currentColor" strokeWidth="3" />
      <circle cx="152" cy="157" r="7" fill="var(--art-surface)" stroke="currentColor" strokeWidth="3" />
      <circle cx="204" cy="157" r="7" fill="var(--art-surface)" stroke="currentColor" strokeWidth="3" />
    </g>
    {/* 封箱纸箱常驻：胶带线与箱盖缝是「已打包」的识别特征 */}
    <rect x="240" y="112" width="48" height="52" rx="4" fill="currentColor" opacity="0.14" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2" />
    <path d="M240 126h48" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
    <rect x="262" y="112" width="4" height="52" fill="currentColor" opacity="0.55" />
    <rect x="248" y="138" width="12" height="8" rx="1" fill="currentColor" opacity="0.55" />
    <g className="portal-art-motion portal-supermarket-check">
      <circle cx="282" cy="84" r="12" fill="#E8720C" />
      <path d="m276 84 4.2 4.4 7.4-8.2" fill="none" stroke="#fff" strokeWidth="2.4" />
    </g>
  </g>
}

// 场景表只登记已设插画的系统；尚未设计插画的新系统先落到 generic 场景，
// 避免「加一个系统必须先画一张插画」成为上线阻塞，也不会因漏一项而渲染空白。
const scenes: Partial<Record<PortalSystemKey | 'generic', ReactNode>> = {
  finance: (
    <>
      <g transform="rotate(-8 137 96)">
        <Sheet x={73} y={28} width={125} height={126} />
        {/*
          对账单语义替代原三行公式（FV / ΣCF / 12×8）：公式组与右侧计算器、下方硬币同区叠放，
          上标「ⁿ」与「12 ×」被直接压住，且是全站唯一衬线体（评审 P0-1）。
          改为「明细行 + 金额条 + 绿对勾」，只讲一件事：账对得上。
        */}
        {[0, 1, 2].map(row => (
          <g key={row}>
            <rect x={87} y={70 + row * 18} width={row === 2 ? 44 : 62} height="5" rx="2.5" fill="currentColor" opacity={row === 2 ? 0.45 : 0.28} />
            <rect x={166} y={70 + row * 18} width="18" height="5" rx="2.5" fill="currentColor" opacity="0.28" />
          </g>
        ))}
        <rect x={87} y={128} width="97" height="12" rx="6" fill="currentColor" opacity="0.14" />
        <rect x={87} y={128} width="56" height="12" rx="6" fill="currentColor" opacity="0.6" />
        <g className="portal-finance-check">
          <circle cx="176" cy="52" r="11" fill="#52C41A" />
          <path d="m170.5 52 3.8 4 6.6-7.4" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
      <g transform="rotate(8 235 108)">
        <rect x="194" y="49" width="82" height="113" rx="10" fill="currentColor" />
        <rect x="202" y="59" width="66" height="30" rx="4" fill="var(--art-surface)" />
        <TypedReveal x={208} y={63} width={54}>
          <text className="portal-finance-display" x="208" y="80" fontSize="18" fontFamily="monospace" fill="currentColor" textLength="54" lengthAdjust="spacingAndGlyphs">ROI=F/PV</text>
        </TypedReveal>
        {[0, 1, 2, 3].map(row => [0, 1, 2].map(col => <rect key={`${row}-${col}`} className={col === 2 ? 'portal-art-motion portal-finance-key' : undefined} x={204 + col * 21} y={99 + row * 14} width="15" height="9" rx="2" fill="var(--art-surface)" opacity={col === 2 ? 0.9 : 0.45} />))}
      </g>
    </>
  ),
  merchant: <MerchantScene />,
  search: (
    <>
      <Sheet x={57} y={48} width={179} height={115} />
      <rect x="72" y="88" width="145" height="24" rx="12" fill="currentColor" opacity="0.08" />
      <rect className="portal-art-motion portal-search-result" x="72" y="88" width="145" height="24" rx="12" fill="#52C41A" fillOpacity="0.15" stroke="#52C41A" strokeWidth="2" opacity="0" />
      <path d="M86 100h73M75 125h73m-73 13h105m-105 12h84" stroke="currentColor" strokeOpacity="0.3" strokeWidth="4" />
      <g className="portal-art-motion portal-search-lens">
        <circle cx="212" cy="105" r="32" fill="var(--art-surface)" fillOpacity="0.85" stroke="currentColor" strokeWidth="8" />
        <path d="m236 130 24 25" stroke="currentColor" strokeWidth="13" />
        <path className="portal-art-motion portal-search-query portal-art-static" d="M195 98h31m-31 10h23m-23 10h16" stroke="currentColor" strokeWidth="3" />
        <g className="portal-art-motion portal-search-success-mark" opacity="0">
          <circle cx="212" cy="105" r="19" fill="#52C41A" />
          <path className="portal-art-motion portal-search-check" pathLength="1" d="m202 105 7 7 14-16" fill="none" stroke="#fff" strokeWidth="4" />
          <path d="M172 80l-5-5m-1 30h-7m91-25 5-5m2 29h7" stroke="#52C41A" strokeWidth="2" />
        </g>
        <rect x="126" y="29" width="158" height="28" rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
        <path d="m200 57 7 7 7-7" fill="var(--art-surface)" />
        <g className="portal-art-motion portal-search-query portal-art-static"><TypedReveal x={134} y={33} width={142}><ArtworkText label="searching" x={205} y={48} width={142} /></TypedReveal></g>
        <g className="portal-art-motion portal-search-success-label" opacity="0"><ArtworkText label="searchMatched" x={205} y={48} width={142} /></g>
      </g>
    </>
  ),
  ads: <AdsTrafficScene />,
  ai: (
    <>
      <path d="M89 76H61V45h37m133 30h30V43h-28M85 129H56v25h41m133-26h31v25h-29" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" fill="none" />
      {[ [98, 45], [233, 43], [97, 154], [232, 153] ].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="6" fill="currentColor" opacity="0.5" />)}
      <rect x="89" y="52" width="139" height="99" rx="28" fill="currentColor" opacity="0.16" />
      <rect x="82" y="45" width="139" height="99" rx="28" fill="var(--art-figure)" stroke="currentColor" strokeOpacity="0.3" />
      <path d="M152 45V30" stroke="currentColor" strokeWidth="4" />
      <circle className="portal-art-motion portal-robot-signal" cx="152" cy="27" r="7" fill="currentColor" />
      <path className="portal-art-motion portal-robot-signal" d="M139 21q13-12 26 0m-32-6q19-17 38 0" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.5" />
      <rect x="102" y="68" width="99" height="44" rx="17" fill="currentColor" />
      {[125, 178].map(x => <g key={x} className="portal-art-motion portal-robot-eye">
        {/* 脸板与眼白/高光走 --art-figure（角色表面）而不是 --art-surface（纸面）：
            后者深色下是 #2E2E2E，会把白机器人翻成灰脸——脸与卡片对比只剩 1.2138，
            紫色瞳孔 on 灰脸只剩 1.9574（非文本需 3:1），这就是图3 报的“有点恐怖”。 */}
        <ellipse cx={x} cy="89" rx="10" ry="12" fill="var(--art-figure)" />
        <g className="portal-art-motion portal-robot-pupil">
          <circle cx={x} cy="90" r="5" fill="currentColor" />
          <circle cx={x + 1.5} cy="88" r="1.5" fill="var(--art-figure)" />
        </g>
      </g>)}
      <path className="portal-art-motion portal-robot-smile" d="M140 124q12 12 24 0" stroke="currentColor" strokeWidth="3" fill="none" />
      <rect x="73" y="81" width="9" height="30" rx="4" fill="currentColor" />
      <rect x="221" y="81" width="9" height="30" rx="4" fill="currentColor" />
      <path d="m245 100 6 15 15 6-15 6-6 15-6-15-15-6 15-6Z" fill="currentColor" />
    </>
  ),
  hr: (
    <>
      <rect x="159" y="43" width="127" height="119" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
      <path d="M176 53h35m-35 5h22" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M222 89v14h-31v19m31-19h29v19" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <path className="portal-art-motion portal-hr-connection" pathLength="1" d="M222 89v14h29v19" fill="none" stroke="currentColor" strokeWidth="3" />
      <rect x="204" y="64" width="36" height="27" rx="5" fill="currentColor" opacity="0.1" />
      <Person x={222} y={76} scale={0.4} />
      <rect x="173" y="121" width="36" height="29" rx="5" fill="currentColor" opacity="0.1" />
      <Person x={191} y={134} scale={0.4} />
      <rect className="portal-art-motion portal-hr-department" x="233" y="121" width="36" height="29" rx="5" fill="#FFF7F0" stroke="currentColor" strokeDasharray="3 3" />
      <path className="portal-art-motion portal-hr-vacancy portal-art-static" d="M245 135h12m-6-6v12" stroke="currentColor" strokeWidth="2" />
      <g className="portal-art-motion portal-hr-member" opacity="0"><Person x={251} y={134} scale={0.4} /></g>
      <path className="portal-art-motion portal-hr-match-path" pathLength="1" d="M137 97h19q12 0 12 12v20h3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="1" />
      <g className="portal-art-motion portal-hr-profile">
        <rect x="43" y="45" width="94" height="112" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
        <rect x="72" y="40" width="35" height="10" rx="5" fill="currentColor" />
        <circle cx="90" cy="78" r="21" fill="currentColor" opacity="0.08" />
        <Person x={90} y={80} scale={0.65} />
        <path d="M60 112h60m-60 11h48m-48 11h55" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path className="portal-art-motion portal-hr-scan" d="M54 58h71" stroke="currentColor" strokeWidth="2.5" opacity="0" />
        <circle className="portal-art-motion portal-hr-profile-check" cx="123" cy="54" r="10" fill="#52C41A" opacity="0" />
        <path className="portal-art-motion portal-hr-profile-check" d="m118 54 3 3 6-7" fill="none" stroke="#fff" strokeWidth="2" opacity="0" />
      </g>
      <g className="portal-art-motion portal-hr-welcome" opacity="0"><circle cx="272" cy="148" r="10" fill="#52C41A" /><path d="m267 148 3 3 6-7" fill="none" stroke="#fff" strokeWidth="2" /></g>
      <rect x="68" y="7" width="184" height="25" rx="8" fill="var(--art-surface)" />
      <g className="portal-art-motion portal-hr-matching portal-art-static"><ArtworkText label="hrMatching" x={160} y={24} width={170} /></g>
      <g className="portal-art-motion portal-hr-assigned" opacity="0"><ArtworkText label="hrAssigned" x={160} y={24} width={170} /></g>
    </>
  ),
  eam: <AssetScene />,
  rdm: <RdmPipelineScene />,
  oa: (
    <>
      <path d="M72 40h176" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path className="portal-art-motion portal-office-progress" pathLength="1" d="M72 40h176" stroke="currentColor" strokeWidth="3" />
      {['start', 'review', 'approved'].map((label, index) => <g key={label}>
        <circle cx={72 + index * 88} cy="40" r="8" fill="var(--art-surface)" stroke="currentColor" strokeWidth="2" />
        <circle className={`portal-art-motion portal-workflow-stage-${index}`} cx={72 + index * 88} cy="40" r="5" fill="currentColor" opacity="0" />
        <ArtworkText label={label} x={72 + index * 88} y={163} width={80} />
      </g>)}
      <path className="portal-art-motion portal-art-flow" d="M94 119q20 15 42 0m45 0q19 15 41 0" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 6" />
      <rect x="38" y="72" width="67" height="47" rx="6" fill="currentColor" />
      <rect x="43" y="78" width="57" height="33" rx="3" fill="var(--art-surface)" />
      <path d="M31 122h81l-9 9H40Z" fill="currentColor" opacity="0.4" />
      <rect x="129" y="73" width="63" height="59" rx="7" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
      <path d="M137 123h47" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M224 89v-9h20l7 9h27v48h-54Z" fill="#FFF7F0" stroke="currentColor" strokeWidth="2" />
      <g className="portal-art-motion portal-workflow-paper">
        <path d="M53 76h25l10 10v39H53Z" fill="var(--art-surface)" stroke="currentColor" strokeWidth="1.5" />
        <path d="M78 76v10h10M60 92h20m-20 7h15" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
        <path className="portal-art-motion portal-office-signature" pathLength="1" d="m59 111 5-7-1 9 6-5 3 3 8-4" fill="none" stroke="#1890FF" strokeWidth="2" opacity="0" />
        <g className="portal-art-motion portal-office-seal" opacity="0"><circle cx="77" cy="115" r="8" fill="var(--art-surface)" stroke="#52C41A" strokeWidth="1.5" /><path d="m73 115 3 3 5-6" fill="none" stroke="#52C41A" strokeWidth="2" /></g>
      </g>
      <g className="portal-art-motion portal-office-stamp">
        <rect x="156" y="56" width="13" height="17" rx="5" fill="#722ED1" />
        <path d="M159 72v8h-8v6h23v-6h-8v-8" fill="#722ED1" />
        <rect x="146" y="85" width="33" height="8" rx="3" fill="#722ED1" />
      </g>
      <path d="M220 102h63l-5 36h-54Z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" />
      <path d="M235 111h31" stroke="#fff" strokeOpacity="0.7" strokeWidth="3" />
      <g className="portal-art-motion portal-office-archived" opacity="0"><circle cx="269" cy="132" r="12" fill="#52C41A" /><path d="m263 132 4 4 8-9" fill="none" stroke="#fff" strokeWidth="3" /></g>
      <g className="portal-art-motion portal-office-archived" opacity="0"><rect x="67" y="6" width="186" height="23" rx="8" fill="var(--art-surface)" /><ArtworkText label="workflowArchived" x={160} y={22} width={174} /></g>
    </>
  ),
  iam: (
    <>
      <rect x="34" y="22" width="252" height="123" rx="12" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <path d="M35 39h250" stroke="currentColor" strokeOpacity="0.15" />
      {[46, 55, 64].map(x => <circle key={x} cx={x} cy="31" r="2" fill="currentColor" opacity="0.4" />)}

      {/*
        身份证卡 + 竖向扫描线。
        试过指纹盘（四道同心弧），实测在 224px 高的卡面上读不出「指纹」，
        反而像几个同心圆。身份证卡的轮廓（人像 + 三条信息行）一眼就能认出是证件，
        配一条竖线随钥匙插入横扫证件，验证语义最直白。
      */}
      <rect x="46" y="47" width="67" height="44" rx="6" fill="currentColor" opacity="0.08" />
      <Person x={63} y={71} scale={0.43} />
      <path d="M79 59h24m-24 9h19m-19 9h23" stroke="currentColor" strokeOpacity="0.4" strokeWidth="3" />
      <path className="portal-art-motion portal-identity-scan" d="M49 51v35" stroke="currentColor" strokeWidth="3" opacity="0" strokeLinecap="round" />

      {/* 钥匙：拒绝 / 放行两种形态叠放，由动画切换；起手色保持中性的 #8C8C8C */}
      <g className="portal-art-motion portal-key-denied" opacity="0" stroke="#8C8C8C" strokeWidth="5" fill="none" strokeLinecap="round">
        <circle cx="62" cy="126" r="10" />
        <path d="M72 126h40m-12 0v8m8-8v6" />
        <path className="portal-art-motion portal-lock-denied" d="m58 122 8 8m0-8-8 8" strokeWidth="2" opacity="0" />
      </g>
      <g className="portal-art-motion portal-key-granted portal-art-static" opacity="0" stroke="#8C8C8C" strokeWidth="5" fill="none" strokeLinecap="round">
        <circle cx="62" cy="126" r="10" />
        <path d="M72 126h40m-16 0v8h7v-8m9 0v6" />
        <path className="portal-art-motion portal-lock-granted" d="m57 126 4 4 8-9" strokeWidth="2" opacity="0" />
      </g>

      {/* 门洞：淡色底表示门内空间，不再是近黑实心块（评审 S2 硬约束②） */}
      <rect x="160" y="47" width="85" height="89" rx="7" fill="currentColor" opacity="0.22" />
      {/* 门开后从门缝透出的一道橙光：全卡唯一的品牌橙 */}
      <g className="portal-art-motion portal-access-light" opacity="0">
        {/* 外柔光 + 内亮芯：4px 单条在白色门板间几乎看不出，加一层淡橙才像「一道光」 */}
        <path d="M188 47h24v89h-24Z" fill="#E8720C" opacity="0.22" />
        <path d="M196 47h10v89h-10Z" fill="#E8720C" />
      </g>
      <g className="portal-art-motion portal-access-door-left">
        <rect x="160" y="47" width="42" height="89" rx="5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.38" strokeWidth="2" />
        <path d="M168 55v71" stroke="currentColor" strokeOpacity="0.15" />
      </g>
      <g className="portal-art-motion portal-access-door-right">
        <rect x="202" y="47" width="43" height="89" rx="5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.38" strokeWidth="2" />
        <path d="M237 55v71" stroke="currentColor" strokeOpacity="0.15" />
      </g>

      {/* 双开门的锁挂在两扇门中间（跨门缝）：开门前先解锁淡出，光柱才透得出来 */}
      <g className="portal-art-motion portal-lock-body">
        <path className="portal-art-motion portal-lock-shackle" d="M189 87V71a13 13 0 0 1 26 0v16" stroke="currentColor" strokeWidth="6" fill="none" />
        <rect x="182" y="85" width="40" height="35" rx="8" fill="currentColor" />
        <circle cx="202" cy="99" r="5" fill="var(--art-surface)" />
        <path d="M202 101v8" stroke="#fff" strokeWidth="3.4" />
      </g>

      {/* 锁体：抖动表示拒绝；门开时淡出，把门缝让给光柱 */}
      <g className="portal-art-motion portal-lock-alarm" opacity="0" stroke="#FF4D4F" strokeWidth="3" fill="none">
        <path d="M168 57l-9-8m8 23h-12m83-15 9-8m-8 23h12" />
        <circle cx="264" cy="106" r="14" fill="var(--art-surface)" />
        <path d="M264 98v10m0 6v1" />
      </g>

      <rect x="42" y="151" width="236" height="27" rx="8" fill="currentColor" opacity="0.1" />
      <g className="portal-art-motion portal-access-pending portal-art-static" opacity="0"><ArtworkText label="verifyingIdentity" x={160} y={169} width={222} /></g>
      <g className="portal-art-motion portal-lock-denied" opacity="0"><ArtworkText label="accessDenied" x={160} y={169} width={222} /></g>
      <g className="portal-art-motion portal-lock-granted" opacity="0"><ArtworkText label="accessGranted" x={160} y={169} width={222} /></g>
    </>
  ),
  platform: (
    <>
      <path d="M80 145v15h161v-18" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <rect x="48" y="31" width="115" height="116" rx="10" fill="currentColor" opacity="0.12" />
      {[40, 74, 108].map((y, index) => (
        <g key={y}>
          <rect x="56" y={y} width="99" height="29" rx="5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
          <path d={`M68 ${y + 10}h34m-34 8h23`} stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" />
          <circle className={`portal-art-motion portal-config-node-${index}`} cx="139" cy={y + 15} r="4" fill="currentColor" opacity="0.55" />
        </g>
      ))}
      <rect x="174" y="49" width="95" height="99" rx="9" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
      <rect x="185" y="61" width="32" height="5" rx="2.5" fill="currentColor" opacity="0.6" />
      {[86, 108, 130].map((y, index) => (
        <g key={y}>
          <path d={`M187 ${y}h67`} stroke="currentColor" strokeWidth="3" strokeOpacity="0.2" />
          <circle className={`portal-art-motion portal-config-slider-${index}`} cx={203 + index * 15} cy={y} r="6" fill="var(--art-surface)" stroke="currentColor" strokeWidth="3" />
        </g>
      ))}
      <circle className="portal-art-motion portal-config-packet" cx="241" cy="153" r="5" fill="currentColor" opacity="0" />
      <g className="portal-art-motion portal-config-published" opacity="0"><rect x="82" y="6" width="156" height="25" rx="8" fill="var(--art-surface)" /><ArtworkText label="configPublished" x={160} y={23} width={144} /></g>
      {/* 发布动作：配置改完要「推出去」，画面才有一个事件（评审 S6 点名平台卡只有静态零件） */}
      <g transform="translate(252 40)">
        <g className="portal-art-motion portal-config-publish">
          <circle r="15" fill="currentColor" opacity="0.12" />
          <path d="M0 8V-8m-6 6 6-6 6 6" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
    </>
  ),
  merchantWorkbench: (
    <>
      <rect x="47" y="43" width="172" height="108" rx="8" fill="currentColor" />
      <rect x="54" y="50" width="158" height="90" rx="4" fill="var(--art-surface)" />
      <path d="M35 153h196l-11 12H47Z" fill="currentColor" opacity="0.3" />
      <rect x="69" y="86" width="65" height="42" rx="3" fill="currentColor" opacity="0.1" />
      {/* 店铺雨棚跟系统身份色走，不写死品牌橙；否则金色卡里夹一块橙色，与广告推荐卡又读成同族 */}
      <path d="m66 84 8-20h55l8 20Z" fill="currentColor" />
      {[0, 1, 2, 3].map(index => <path key={index} d={`M${66 + index * 18} 84h18v5a9 9 0 0 1-18 0Z`} fill={index % 2 ? '#fff' : 'currentColor'} />)}
      <rect x="81" y="103" width="18" height="25" rx="2" fill="currentColor" opacity="0.4" />
      <rect x="107" y="103" width="18" height="14" rx="2" fill="var(--art-surface)" />
      <path d="M153 72h41m-41 10h25" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <rect x="155" y="111" width="8" height="17" rx="2" fill="currentColor" opacity="0.35" />
      <rect x="168" y="102" width="8" height="26" rx="2" fill="currentColor" opacity="0.6" />
      <rect className="portal-art-motion portal-order-growth" x="181" y="94" width="8" height="34" rx="2" fill="currentColor" />
      <g className="portal-art-motion portal-order-receipt">
        <path d="M231 30h54v111l-7-4-7 4-7-4-7 4-7-4-7 4-12-5Z" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
        <path d="M242 45h29m-29 8h19m-19 17h29m-29 10h29m-29 10h20" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
        <g className="portal-art-motion portal-order-stamp" opacity="0"><circle cx="258" cy="115" r="11" fill="#52C41A" /><path d="m252 114 4 4 8-8" fill="none" stroke="#fff" strokeWidth="2" /></g>
      </g>
      <path className="portal-art-motion portal-order-cursor" d="m180 90 1 22 6-7 7 9 5-4-7-8 9-4Z" fill="#595959" stroke="#fff" strokeWidth="1.5" />
      <g className="portal-art-motion portal-order-arrival" opacity="0"><rect x="63" y="8" width="142" height="25" rx="8" fill="var(--art-surface)" /><ArtworkText label="newOrder" x={134} y={25} width={130} /></g>
      <g className="portal-art-motion portal-order-done" opacity="0"><rect x="63" y="8" width="142" height="25" rx="8" fill="var(--art-surface)" /><ArtworkText label="orderCompleted" x={134} y={25} width={130} /></g>
    </>
  ),
  translation: null,
  organization: <OrganizationScene />,
  /* 薪酬福利：工资单落数 → 算薪齿轮转一档 → 发放对勾，一条时间线讲完 */
  payroll: <PayrollScene />,
  /*
   * 考勤假勤：两套构图——「今日出勤动线」与「请假与额度」，进门户时逐档轮换。
   * 共用同一个 data-scene 场景色，不新增系统卡片也不会多出一个色。
   */
  attendance: <AttendancePunchScene />,
  /*
   * 会议管理：两套构图分别是「选房与忙闲」和「邀约与签到」——
   * 前者讲资源与时间，后者讲人与送达，合起来才是这套系统真正在做的事。
   * 只给一个时钟或一张日历会被读成考勤系统，所以俯视会议桌必须常驻。
   */
  meeting: <MeetingRoomScene />,
  doc: <DocKnowledgeScene />,
  cpm: <CpmPerformanceScene />,
  // 到家与到店三张卡同属「營銷與商家增長」组并排展示：各自只讲一个动作（送达 / 核销 / 出库），
  // 不能共用一张 generic——三张同图时用户无法凭封面分辨该进哪个系统。
  delivery: <DeliveryScene />,
  groupbuy: <GroupbuyScene />,
  supermarket: <SupermarketScene />,
  generic: (
    <>
      <path d="M95 65h130v67H95Z" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      {[[66, 39], [198, 39], [66, 113], [198, 113]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="54" height="39" rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />)}
      <path d="m160 57 36 21v41l-36 21-36-21V78Z" fill="currentColor" />
      <path d="m144 95 12 12 21-24" className="portal-art-motion portal-art-draw" pathLength="1" fill="none" stroke="#fff" strokeWidth="4" />
    </>
  ),
}

/** 会议插画共用的逐字揭示（与考勤同款裁切动画，单独命名以免"会议场景依赖考勤类名"这种隐性耦合） */
function MeetingLabel({ label, x, y, width }: { label: string; x: number; y: number; width: number }) {
  const id = useId()
  return <>
    <defs><clipPath id={`${id}-reveal`}><rect className="portal-art-motion portal-meeting-type" x={x - width / 2} y={y - 14} width={width} height="22" /></clipPath></defs>
    <g clipPath={`url(#${id}-reveal)`}><ArtworkText label={label} x={x} y={y} width={width} /></g>
  </>
}

/** 俯视会议桌 + 环绕座椅：会议插画最不会认错的一组符号（对标 shutterstock/flaticon 的 room booking 图形语言） */
function MeetingTable({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width="56" height="34" rx="17" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
      {/* 六把椅子：桌子四角 + 上下各一，俯视视角下椅子比人更容易读成"座位数=容量" */}
      {[[x - 7, y + 8], [x - 7, y + 26], [x + 63, y + 8], [x + 63, y + 26], [x + 21, y - 8], [x + 35, y + 42]].map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.8" />
      ))}
      {/* 桌面中线：读作"桌子"而不是"胶囊按钮"的关键一笔 */}
      <path d={`M${x + 12} ${y + 17}h32`} stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
    </g>
  )
}

/**
 * 会议管理场景一（選房與忙閒）：房间 + 时间轴 + 时钟，三件东西一起才读得出"预约会议室"。
 *
 * 悬停后的时序（一个 7.6 秒周期）：
 * ① 大屏时间轴游标从左扫到右，扫过空闲段时该段亮起绿框（"这段能订"）
 * ② 顶部标题逐字蹦完 → 绿勾出现
 * ③ 门口的人沿虚线走向会议桌（步进动画），房间门牌亮起
 * ④ 时钟分针持续转动，暗示"窗口是按时间占用的"
 * 静态层自身构图完整：只画一个日历或一个时钟都会读成考勤系统，
 * 所以俯视会议桌与忙闲时间轴必须同时在场。
 */
function MeetingRoomScene() {
  return (
    <>
      <path d="M18 158h286" stroke="currentColor" strokeOpacity="0.12" strokeWidth="2" />
      {/* 顶部状态胶囊：预订成功 */}
      <rect x="84" y="6" width="152" height="24" rx="12" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <g className="portal-art-motion portal-meeting-badge">
        <circle cx="98" cy="18" r="8" fill="#52C41A" />
        <path d="m94.5 18 2.6 2.8 5-5.6" fill="none" stroke="#fff" strokeWidth="2" />
      </g>
      {/* 图标右界 106，文案左界收到 112：补上全站唯一缺失的 6px 图文间距（P0-4） */}
      <MeetingLabel label="meetingBooked" x={170} y={22} width={116} />

      {/* ① 房间：门牌 + 墙体（右下留门洞）+ 俯视会议桌 */}
      <rect x="22" y="46" width="100" height="96" rx="9" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
      <path d="M122 118v24" stroke="#fff" strokeWidth="5" />
      <path className="portal-art-motion portal-meeting-door" d="M118 118h8v24h-8" fill="none" stroke="currentColor" strokeWidth="2" />
      <g className="portal-art-motion portal-meeting-plate">
        <rect x="34" y="54" width="42" height="14" rx="4" fill="currentColor" fillOpacity="0.14" />
        <path d="M40 61h30" stroke="currentColor" strokeOpacity="0.5" strokeWidth="2" />
      </g>
      <MeetingTable x={44} y={80} />
      {/* 走向会议桌的人：从门口步进到桌边 */}
      <g className="portal-art-motion portal-meeting-step"><Person x={104} y={146} scale={0.42} /></g>
      <path d="M112 150q-14 2-26-8" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" strokeDasharray="4 4" />

      {/* ② 忙闲大屏：时间轴 + 占用块 + 游标 + 选中空闲段 */}
      <rect x="136" y="42" width="160" height="82" rx="9" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
      <rect x="136" y="42" width="160" height="14" rx="7" fill="currentColor" fillOpacity="0.12" />
      {[143, 149, 155].map(cx => <circle key={cx} cx={cx} cy="49" r="2" fill="currentColor" fillOpacity="0.4" />)}
      <path d="M146 106h140" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} d={`M${146 + i * 20} 106v4`} stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.6" />
      ))}
      {/* 占用段（橙）与空闲段（浅）：左闭右开，相邻不重叠——与后端预约口径一致 */}
      <rect x="150" y="90" width="36" height="16" rx="3" fill="currentColor" fillOpacity="0.85" />
      <rect x="190" y="90" width="28" height="16" rx="3" fill="currentColor" fillOpacity="0.14" />
      <rect x="222" y="90" width="44" height="16" rx="3" fill="currentColor" fillOpacity="0.85" />
      <rect className="portal-art-motion portal-meeting-pick" x="188" y="88" width="32" height="20" rx="4"
        fill="none" stroke="#52C41A" strokeWidth="2.4" />
      {/* 游标：从左扫到右，代表"正在看这一天的忙闲" */}
      <g className="portal-art-motion portal-meeting-cursor">
        <path d="M150 66v44" stroke="currentColor" strokeWidth="2" />
        <path d="m146 64 4-5 4 5Z" fill="currentColor" />
      </g>
      {/* 屏幕右上角：容量与设备提示点 */}
      <path d="M256 66h30m-30 8h20" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />

      {/* ③ 时钟：分针线性转动（会议是按时间占用的资源） */}
      <circle cx="272" cy="140" r="17" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2" />
      {Array.from({ length: 12 }, (_, i) => {
        const angle = (i * 30 * Math.PI) / 180
        return (
          <line key={i}
            x1={272 + Math.sin(angle) * (i % 3 === 0 ? 12 : 14)} y1={140 - Math.cos(angle) * (i % 3 === 0 ? 12 : 14)}
            x2={272 + Math.sin(angle) * 15.5} y2={140 - Math.cos(angle) * 15.5}
            stroke="currentColor" strokeOpacity={i % 3 === 0 ? 0.75 : 0.28} strokeWidth={i % 3 === 0 ? 1.8 : 1} />
        )
      })}
      <path className="portal-art-motion portal-meeting-hand" d="M272 140v-12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M272 140h8" stroke="currentColor" strokeOpacity="0.55" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="272" cy="140" r="2.2" fill="currentColor" />

      {/* 动线：房间 → 大屏（先画后擦，与考勤场景同一套视觉语言） */}
      <path className="portal-art-motion portal-meeting-link" pathLength="1" d="M124 74h10v-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </>
  )
}

/**
 * 会议管理场景二（邀約與簽到）：一张邀约卡发给三个人 + 扫码签到。
 *
 * 悬停时序：① 卡片沿三条虚线飞向三个人，落点依次弹出绿勾（错峰 0.18s）
 * ② 顶部标题逐字蹦完 ③ 二维码扫描线上下走一遍 → 右下角"已簽到"绿章落下
 * ④ 全部回退，进入下一轮。
 * 与场景一共用 data-scene，卡片色调不新增。
 */
function MeetingInviteScene() {
  const receivers = [[168, 62], [168, 104], [214, 83]] as const
  return (
    <>
      <path d="M18 158h286" stroke="currentColor" strokeOpacity="0.12" strokeWidth="2" />
      <rect x="80" y="6" width="160" height="24" rx="12" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.2" />
      <g className="portal-art-motion portal-meeting-badge">
        <circle cx="94" cy="18" r="8" fill="#52C41A" />
        <path d="m90.5 18 2.6 2.8 5-5.6" fill="none" stroke="#fff" strokeWidth="2" />
      </g>
      <MeetingLabel label="meetingInviteSent" x={168} y={22} width={130} />

      {/* ① 邀约卡片：主题条 + 时间片 + 房间/组织者三行，一眼是"一张会议邀约"而不是普通文档 */}
      <g className="portal-art-motion portal-meeting-card">
        <rect x="24" y="52" width="92" height="86" rx="9" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
        <rect x="24" y="52" width="92" height="16" rx="8" fill="currentColor" fillOpacity="0.14" />
        <circle cx="36" cy="60" r="4" fill="currentColor" />
        <path d="M46 60h58" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2.4" />
        {/* 时间片：左时刻右时长，读作"10:00–11:00 · 60 分钟" */}
        <rect x="34" y="76" width="42" height="16" rx="4" fill="currentColor" fillOpacity="0.16" />
        <path d="M40 84h30" stroke="currentColor" strokeOpacity="0.8" strokeWidth="2.4" />
        <rect x="82" y="76" width="24" height="16" rx="4" fill="currentColor" fillOpacity="0.12" />
        <path d="M87 84h14" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
        <path d="M34 102h64m-64 10h48m-48 10h56" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.6" />
        {/* 卡片右下角的小会议桌：把"这张卡是关于会议的"再钉一次 */}
        <rect x="86" y="112" width="20" height="12" rx="6" fill="currentColor" fillOpacity="0.2" />
      </g>

      {/* ② 三位接收人：虚线飞行 + 落点绿勾（错峰） */}
      {receivers.map(([px, py], i) => (
        <g key={i}>
          <path className="portal-art-motion portal-meeting-invite" pathLength="1"
            style={{ animationDelay: `${i * 0.18}s` }}
            d={`M118 ${70 + i * 16}q${(px - 118) / 2} ${py - 96} ${px - 130} ${py - 84}`}
            fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="4 4" />
          <Person x={px} y={py + 16} scale={0.4} />
          <g className="portal-art-motion portal-meeting-tick" style={{ animationDelay: `${0.3 + i * 0.18}s` }}>
            <circle cx={px + 12} cy={py - 2} r="7" fill="#52C41A" />
            <path d={`m${px + 9} ${py - 2} 2.2 2.4 4.2-4.8`} fill="none" stroke="#fff" strokeWidth="1.8" />
          </g>
        </g>
      ))}

      {/* ③ 签到二维码 + 扫描线 + 已签到绿章 */}
      <g>
        <rect x="248" y="52" width="50" height="50" rx="6" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2" />
        {/* 三个定位角 + 数据点：这是二维码能被认出来的最小要素 */}
        {[[254, 58], [280, 58], [254, 84]].map(([qx, qy]) => (
          <g key={`${qx}-${qy}`}>
            <rect x={qx} y={qy} width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x={qx + 3.5} y={qy + 3.5} width="5" height="5" fill="currentColor" />
          </g>
        ))}
        {[[272, 74], [280, 82], [288, 74], [272, 90], [288, 90]].map(([dx, dy]) => (
          <rect key={`${dx}-${dy}`} x={dx} y={dy} width="4" height="4" fill="currentColor" fillOpacity="0.75" />
        ))}
        <path className="portal-art-motion portal-meeting-qr" d="M252 60h42" stroke="currentColor" strokeWidth="2.4" />
      </g>
      <g className="portal-art-motion portal-meeting-signed">
        <rect x="210" y="112" width="105" height="26" rx="13" fill="#52C41A" />
        <ArtworkText label="meetingCheckedIn" x={262} y={129} width={95} fontSize={10} />
      </g>
      <g className="portal-art-motion portal-meeting-step"><Person x={232} y={150} scale={0.4} /></g>
    </>
  )
}

/**
 * 文檔中心主構成：「知識沉澱 → 統一索引 → 雲側閱讀」。
 * 左側四張小卡代表需求/人事/行政/制度四個知識域，依次浮入疊成一摞；
 * 中間索引卡的放大鏡與命中行講「搜得到、看得見口徑」；
 * 右側雲 + 文檔窗口講「正文沉澱在騰訊文檔側」——只畫文件會讀成本地網盤，
 * 只畫雲會讀成備份，兩者必須同時在場。
 */
function DocKnowledgeScene() {
  return <g className="portal-doc-scene">
    {/* 标签不用白底胶囊（S5）：不可点的东西不要长成按钮 */}
    <rect x="64" y="9" width="192" height="26" rx="8" fill="currentColor" opacity="0.1" />
    <g className="portal-art-motion portal-art-static"><ArtworkText label="docKnowledgeBase" x={160} y={27} width={176} /></g>

    {/* 左側：知識域文檔疊放（由后至前依次浮入，色條區分四個知識域） */}
    {/* 色条只用本卡主色深绿与令牌色；原 #722ED1 属「高级/特殊」语义，在暖色卡上跳色（P0-2） */}
    {[[38, 100, '#1890FF'], [46, 90, '#52C41A'], [54, 80, '#E8720C'], [62, 70, '#B381E9']].map(([x, y, tone], i) => (
      <g key={i} className="portal-art-motion portal-doc-stack" style={{ animationDelay: `${i * 0.5}s` }}>
        <rect x={x as number} y={y as number} width="62" height="44" rx="6" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
        <rect x={(x as number) + 8} y={(y as number) + 8} width="18" height="4" rx="2" fill={tone as string} />
        <path d={`M${(x as number) + 8} ${(y as number) + 21}h46M${(x as number) + 8} ${(y as number) + 29}h30`} stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
      </g>
    ))}

    {/* 动线：文档堆 → 索引卡 */}
    <path d="M124 104h16" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
    <path className="portal-art-motion portal-art-draw" pathLength="1" d="M124 104h16" fill="none" stroke="currentColor" strokeWidth="2" />

    {/* 中间：统一索引卡 */}
    <rect x="142" y="56" width="78" height="94" rx="9" fill="currentColor" opacity="0.08" transform="translate(4 4)" />
    <rect x="142" y="56" width="78" height="94" rx="9" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
    <circle cx="160" cy="76" r="7" fill="none" stroke="#1890FF" strokeWidth="2.5" />
    <path d="m165 81 5 5" stroke="#1890FF" strokeWidth="2.5" strokeLinecap="round" />
    {/*
      「統一索引」文字已整条删除（评审 P0-2 的第二方案）：索引卡只有 78 宽，
      镜片占 153~170，剩下给四个中文字的可用宽度只有 36px，无论如何都会被压到叠字或溢出右边界。
      改为只留「镜片 + 命中高亮」叙事，索引这个词承载的信息已在卡片正文里说清楚。
    */}
    {[100, 116, 132].map((y, i) => (
      <g key={y} className="portal-art-motion portal-doc-hit" style={{ animationDelay: `${0.8 + i * 0.6}s` }} opacity="0">
        <rect x="152" y={y - 7} width="6" height="6" rx="1.5" fill="#52C41A" />
        <path d={`M164 ${y - 4}h46M164 ${y + 2}h28`} stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
      </g>
    ))}

    {/* 动线：索引卡 → 云端 */}
    <path d="M224 100h16" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
    <path className="portal-art-motion portal-art-draw" pathLength="1" d="M224 100h16" fill="none" stroke="currentColor" strokeWidth="2" />

    {/* 右侧：腾讯文档云 + 文档窗口 */}
    <g className="portal-art-motion portal-doc-cloud">
      <path d="M252 46a16 16 0 0 1 31 6 11 11 0 0 1 3 22h-38a10 10 0 0 1 4-28Z" fill="currentColor" opacity="0.8" />
    </g>
    <g className="portal-art-motion portal-doc-window">
      <rect x="242" y="88" width="58" height="46" rx="6" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <path d="M242 98h58" stroke="currentColor" strokeOpacity="0.55" strokeWidth="6" strokeLinecap="round" />
      <path d="M250 112h42M250 122h26" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
    </g>
    <g className="portal-art-motion portal-art-static"><ArtworkText label="docCloudDocs" x={271} y={150} width={62} /></g>
  </g>;
}

/**
 * 文檔中心副構成：「企業知識庫」。
 * 主體是三層檔案櫃：需求/制度/培訓/合同等分類資料夾依次入櫃，色標籤區分知識域；
 * 一頁資料夾被抽出櫃體並標注「檔案資料」——講的是「公司文檔、檔案、內部資料有共同金庫」，
 * 培訓只是使用場景之一，不畫成主角，避免被讀成培訓系統。
 */
function DocKnowledgeVaultScene() {
  return <g className="portal-doc-alt-scene">
    {/* 与主构图保持同一套标签语言（S5） */}
    <rect x="64" y="9" width="192" height="26" rx="8" fill="currentColor" opacity="0.1" />
    <g className="portal-art-motion portal-art-static"><ArtworkText label="docKnowledgeVault" x={160} y={27} width={176} /></g>

    {/* 左側：新資料入庫 */}
    <g className="portal-art-motion portal-doc-window">
      <rect x="26" y="86" width="40" height="34" rx="5" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
      <path d="M33 96h26M33 104h16" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
    </g>
    <path d="M70 103h18" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
    <path className="portal-art-motion portal-art-draw" pathLength="1" d="M70 103h18" fill="none" stroke="currentColor" strokeWidth="2" />

    {/* 主體：三層檔案櫃，分類資料夾依次入櫃（色標籤區分知識域） */}
    <rect x="92" y="44" width="150" height="112" rx="10" fill="currentColor" opacity="0.07" transform="translate(4 4)" />
    <rect x="92" y="44" width="150" height="112" rx="10" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
    <path d="M92 82h150M92 118h150" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
    {[[102, 56], [132, 56], [162, 56], [192, 56], [222, 56],
      [102, 92], [132, 92], [162, 92], [192, 92], [222, 92],
      [102, 128], [132, 128], [222, 128]].map(([x, y], i) => (
      <g key={i} className="portal-art-motion portal-doc-stack" style={{ animationDelay: `${(i % 5) * 0.4}s` }}>
        <rect x={x as number} y={y as number} width="22" height="22" rx="3" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.25" />
        <rect x={(x as number) + 4} y={y as number} width="10" height="4" rx="2" fill={(['#1890FF', '#52C41A', '#E8720C', '#722ED1', '#20B5B5'] as const)[i % 5]} />
      </g>
    ))}

    {/* 被抽出的檔案資料夾：企業知識的可視化錨點 */}
    <g className="portal-art-motion portal-doc-window" style={{ animationDelay: '2.2s' }}>
      <rect x="150" y="124" width="66" height="32" rx="5" fill="#FFF7E6" stroke="currentColor" strokeOpacity="0.6" />
      <rect x="158" y="124" width="20" height="5" rx="2.5" fill="currentColor" opacity="0.8" />
      <path d="M158 138h50M158 146h30" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
    </g>
    <g className="portal-art-motion portal-art-static"><ArtworkText label="docArchiveFiles" x={183} y={172} width={64} /></g>
  </g>;
}

/**
 * 持續績效（cpm）主構成：「一天沉澱成一份績效證據」。
 * 左（三張速記條依次滑入=低門檻記錄）→ 中（週日曆彙聚 + 進度條填充=周期聚合）→
 * 右（成長曲線畫出 + 品牌橙對勾落頂=成果認定）。
 * 只講一個動詞「記錄並成長」；對勾是全卡唯一一次品牌橙（S3/S4）；無其它釘死色。
 */
function CpmPerformanceScene() {
  return <g className="portal-cpm-scene">
    {/* 頂部標籤條：與其它場景同一套語言（S5：淡色塊而非白底膠囊） */}
    <rect x="64" y="9" width="192" height="26" rx="8" fill="currentColor" opacity="0.1" />
    <g className="portal-art-motion portal-art-static"><ArtworkText label="cpmLogStrip" x={160} y={27} width={176} /></g>

    {/* 左側：三張速記條依次滑入（記錄動作的視覺重量放在「來得容易」） */}
    {[84, 104, 124].map((y, i) => (
      <g key={y} className="portal-art-motion portal-cpm-log" style={{ animationDelay: `${i * 0.5}s` }}>
        <rect x="26" y={y} width="70" height="14" rx="4" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.3" />
        <circle cx="34" cy={y + 7} r="2.6" fill="currentColor" opacity="0.85" />
        <path d={`M42 ${y + 7}h44`} stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
      </g>
    ))}

    {/* 動線：速記條 → 週日曆 */}
    <path d="M100 112h18" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
    <path className="portal-art-motion portal-art-draw" pathLength="1" d="M100 112h18" fill="none" stroke="currentColor" strokeWidth="2" />

    {/* 中間：週日曆格（2×4）+ 進度填充條——「每天的一行字聚合成一周」 */}
    <rect x="122" y="64" width="82" height="76" rx="8" fill="currentColor" opacity="0.07" transform="translate(3 3)" />
    <rect x="122" y="64" width="82" height="76" rx="8" fill="var(--art-surface)" stroke="currentColor" strokeOpacity="0.28" />
    {[[130, 74], [148, 74], [166, 74], [184, 74], [130, 92], [148, 92], [166, 92], [184, 92]].map(([x, y], i) => (
      <rect key={i} className="portal-art-motion portal-cpm-cell" style={{ animationDelay: `${0.9 + i * 0.22}s` }}
        x={x as number} y={y as number} width="12" height="12" rx="3" fill="currentColor" opacity="0.5" />
    ))}
    <g className="portal-art-motion portal-cpm-bar">
      <rect x="130" y="114" width="66" height="7" rx="3.5" fill="currentColor" opacity="0.15" />
      <rect x="130" y="114" width="44" height="7" rx="3.5" fill="currentColor" opacity="0.85" />
    </g>

    {/* 動線：日曆 → 曲線 */}
    <path d="M208 102h16" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 5" />
    <path className="portal-art-motion portal-art-draw" pathLength="1" d="M208 102h16" fill="none" stroke="currentColor" strokeWidth="2" />

    {/* 右側：成長曲線畫出，末端品牌橙對勾落在最高點（結果標記，全卡唯一橙色） */}
    <path className="portal-art-motion portal-art-draw" pathLength="1"
      d="M226 128c14-6 20-30 34-36 12-5 18-22 26-26" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" style={{ animationDelay: '1.9s' }} />
    <g className="portal-art-motion portal-cpm-check">
      {/* 令牌而非钉死色值：新插画不得给裸色棘轮加颗粒（--on-brand 即品牌底前景） */}
      <circle cx="288" cy="64" r="11" style={{ fill: 'var(--brand)' }} />
      <path d="m282.6 64 3.9 4 6.8-7.4" fill="none" style={{ stroke: 'var(--on-brand)' }} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </g>
    <g className="portal-art-motion portal-art-static"><ArtworkText label="cpmOutcome" x={256} y={150} width={68} /></g>
  </g>;
}

/** 门户插画构图风格：同一系统可提供两套构图，进门户时随机抽一套；用不区分主次的语义名，方便更多系统接入。 */
export type PortalArtworkStyle = 'primary' | 'alternate'

/**
 * 拥有两套构图的系统：风格参数只对这里登记的场景生效，其余场景一律走 scenes。
 * 新增变体只换内部构图，data-scene 不变，场景识别与样式选择器保持稳定。
 */
const variantScenes: Partial<Record<PortalSystemKey | 'generic', (style: PortalArtworkStyle) => ReactNode>> = {
  rdm: style => (style === 'alternate' ? <RdmGanttScene /> : <RdmPipelineScene />),
  ads: style => (style === 'alternate' ? <AdsModelScene /> : <AdsTrafficScene />),
  // 考勤与假期是同一系统的两个日常场景，分两套构图轮换，避免“只看得到打卡”
  attendance: style => (style === 'alternate' ? <AttendanceLeaveScene /> : <AttendancePunchScene />),
  meeting: style => (style === 'alternate' ? <MeetingInviteScene /> : <MeetingRoomScene />),
  // 文檔中心：主構成講「沉澱與檢索」，副構成講「企業知識庫與檔案資料」，兩面合起來才是這個系統的全部承諾
  doc: style => (style === 'alternate' ? <DocKnowledgeVaultScene /> : <DocKnowledgeScene />),
}

/**
 * 播放模式（评审 M3 两级策略）：
 * - `once`：入场自动播的那一次，用完整 6s 分镜播一遍就停，让用户知道「这里能动」；
 * - `loop`：悬停触发的微循环，压成 2.4s 重复，不逼用户等 5~12 秒看完整个分镜。
 */
export type PortalArtworkMode = 'once' | 'loop'

export default function SystemArtwork({ code, name = '', active = false, style = 'primary', mode = 'loop' }: {
  code: string
  name?: string
  active?: boolean
  style?: PortalArtworkStyle
  mode?: PortalArtworkMode
}) {
  const id = useId()
  const imageRef = useRef<SVGSVGElement>(null)
  const [motion, setMotion] = useState({ playing: false, reduced: false })
  const scene = getPortalSystemKey(code, name) ?? 'generic'
  const playback = !active || motion.reduced ? 'idle' : motion.playing ? 'running' : 'paused'

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let inView = typeof IntersectionObserver === 'undefined'
    // 悬停只是播放意图；离屏、后台及减少动态效果仍会关闭动画计算。
    const updateMotion = () => setMotion({ playing: inView && !document.hidden, reduced: reduced.matches })
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      updateMotion()
    }, { threshold: 0.1 })
    if (imageRef.current) observer?.observe(imageRef.current)
    updateMotion()
    reduced.addEventListener('change', updateMotion)
    document.addEventListener('visibilitychange', updateMotion)
    return () => {
      observer?.disconnect()
      reduced.removeEventListener('change', updateMotion)
      document.removeEventListener('visibilitychange', updateMotion)
    }
  }, [])

  return (
    <svg
      ref={imageRef}
      className="portal-card-artwork"
      viewBox="0 0 320 190"
      aria-hidden="true"
      focusable="false"
      data-scene={scene}
      data-motion={playback}
      data-mode={mode}
      data-reduced-motion={motion.reduced}
    >
      <defs>
        <linearGradient id={`${id}-light`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="320" height="190" fill="currentColor" opacity="0.07" />
      <circle cx="254" cy="42" r="97" fill="currentColor" opacity="0.05" />
      <circle cx="33" cy="171" r="54" fill="currentColor" opacity="0.04" />
      <rect width="320" height="190" fill={`url(#${id}-light)`} />
      <path d="M30 169h260" stroke="currentColor" strokeOpacity="0.12" />
      <ellipse cx="162" cy="168" rx="102" ry="7" fill="currentColor" opacity="0.06" />
      <g strokeLinecap="round" strokeLinejoin="round">
        {scene === 'translation'
          ? <TranslationScene playing={playback === 'running'} />
          /* 有两套构图的系统按随机风格切换，其余场景直接取静态构图 */
          : variantScenes[scene]?.(style) ?? scenes[scene] ?? scenes.generic}
      </g>
      <circle cx="286" cy="91" r="3" fill="currentColor" opacity="0.2" />
      <path d="M34 100h8m-4-4v8" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
    </svg>
  )
}

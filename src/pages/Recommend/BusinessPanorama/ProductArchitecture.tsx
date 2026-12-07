/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

import {
  ARCH_FOOT,
  ARCH_HEADER,
  ARCH_HISTORY,
  ARCH_LEGEND,
  ARCH_MAINLINE,
  ARCH_NAV,
  SECTION_COMMERCE,
  SECTION_ENGINE,
  SECTION_FULFILL,
  SECTION_GOVERN,
  SECTION_SCENE,
  SECTION_SUPPORT,
  STATUS_TEXT,
  type ArchCard,
  type BizTag,
  type DepCard,
  type ProductAttr,
  type RichSegment,
  type SectionHead,
  type StatusKind,
} from './architecture'
import './architecture.css'

function Rich({ segments }: { segments: RichSegment[] }) {
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === 'bold') return <b key={index}>{segment.value}</b>
        if (segment.kind === 'code') return <code key={index}>{segment.value}</code>
        return <span key={index}>{segment.value}</span>
      })}
    </>
  )
}

/** 状态角标：文案取自 STATUS_TEXT，保证任何角标都非空。 */
function Status({ kind }: { kind: StatusKind }) {
  return <span className={`label ${kind}`}>{STATUS_TEXT[kind]}</span>
}

/** 分区标题头（左侧色带序号 + 中英文 + 标题 + 右侧说明）。 */
function SectionHeader({ head }: { head: SectionHead }) {
  return (
    <div className="sec-head">
      <div className="sec-index">
        <b>{head.index}</b>
        <strong>{head.name}</strong>
        <small>{head.english}</small>
      </div>
      <div className="sec-title">
        <h2>{head.heading}</h2>
        {head.headingNote && <p>{head.headingNote}</p>}
      </div>
    </div>
  )
}

function Card({ card }: { card: ArchCard }) {
  return (
    <div className="card">
      <h3>{card.title}{card.status && <> <Status kind={card.status} /></>}</h3>
      {card.chips && <div className="chips">{card.chips.map(chip => <span key={chip}>{chip}</span>)}</div>}
      {card.text && <p>{card.text}</p>}
      {card.lines && <p className="lines">{card.lines.map((line, index) => <span key={line}>{index > 0 && <br />}{line}</span>)}</p>}
      {card.planChips && <div className="plan-chips">{card.planChips.map(chip => <span key={chip}>{chip}</span>)}</div>}
      {card.mini && <p className="mini">{card.mini}</p>}
    </div>
  )
}

const ATTR_LABEL: Record<ProductAttr, string> = {
  sale: '商业产品',
  exclusive: '扶持权益',
  strategy: '推荐策略',
}

const BIZ_LABEL: Record<BizTag, string> = { home: '到家', store: '到店' }

function ProductCard({ card }: { card: ArchCard }) {
  const planned = card.status === 'plan'
  return (
    <div className={`product${card.attr ? ` attr-${card.attr}` : ''}${planned ? ' is-plan' : ''}`}>
      <b>{card.title}{card.status && <> <Status kind={card.status} /></>}</b>
      <small>{card.text}</small>
      {card.planChips && <div className="plan-chips">{card.planChips.map(chip => <span key={chip}>{chip}</span>)}</div>}
      {(card.attr || card.bizTags?.length) && (
        <div className="product-tags">
          {card.attr && <span className={`attr-tag attr-${card.attr}`}>{ATTR_LABEL[card.attr]}</span>}
          {card.bizTags?.map(tag => <span className={tag === 'home' ? 'tag-home' : 'tag-store'} key={tag}>{BIZ_LABEL[tag]}</span>)}
        </div>
      )}
    </div>
  )
}

/** 支撑系统 / 数据卡：ID + 职责 + 数据流 + 关联分区锚点。 */
function DepNode({ dep }: { dep: DepCard }) {
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className={`dep${dep.tbd ? ' tbd' : ''}`}>
      <h3><span className="dep-id">{dep.id}</span>{dep.title}</h3>
      <p>{dep.text}</p>
      <span className="flow">{dep.flow}</span>
      <div className="dep-links">
        <em>关联：</em>
        {dep.links.map(link => (
          <button type="button" key={link.id + link.label} onClick={() => jump(link.id)}>{link.label}</button>
        ))}
      </div>
    </div>
  )
}

/* ============================ 分区一：触点、场景与产品矩阵 ============================ */
function SceneSection() {
  const s = SECTION_SCENE
  return (
    <section className="sec" id={s.head.id}>
      <SectionHeader head={s.head} />
      <div className="sec-body">
        <div className="kicker">{s.touchKicker}</div>
        <div className="grid g3">{s.touchpoints.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.sceneKicker}</div>
        <p className="kicker-note">{s.sceneNote}</p>
        <div className="terminals">
          {s.terminals.map(t => (
            <div className="terminal" key={t.terminal}>
              <div className="terminal-name">{t.terminal}</div>
              <div className="terminal-scenes">
                {t.scenes.map(sc => (
                  <div className="scene-cell" key={sc.name}>
                    <b>{sc.name}{sc.status && <> <Status kind={sc.status} /></>}</b>
                    <div className="positions">{sc.positions.map(p => <span key={p}>{p}</span>)}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="kicker">{s.productKicker}</div>
        <div className="legend-row">
          {s.attrLegend.map(a => <span key={a.attr} className={`attr-chip attr-${a.attr}`}>{a.label}</span>)}
          <span className="legend-sep" />
          {s.bizLegend.map(b => <span key={b.label} className="biz-legend-item"><i className={b.cls} />{b.label}</span>)}
        </div>
        <div className="products">{s.products.map(p => <ProductCard card={p} key={p.title} />)}</div>

        <div className="kicker">{s.groupKicker}</div>
        <div className="grid g4">{s.groups.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="route-line"><Rich segments={s.routeLine} /></div>
        <div className="row-note"><Rich segments={s.toolsNote} /></div>
      </div>
    </section>
  )
}

/* ============================ 分区二：经营与配置 ============================ */
function CommerceSection() {
  const s = SECTION_COMMERCE
  return (
    <section className="sec" id={s.head.id}>
      <SectionHeader head={s.head} />
      <div className="sec-body">
        <div className="kicker">{s.entryKicker}</div>
        <div className="grid g3">{s.entries.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.assetKicker}</div>
        <div className="grid g5">{s.assets.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.configKicker}</div>
        <p className="kicker-note">{s.configNote}</p>
        <div className="grid g3">{s.configs.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="row-note"><Rich segments={s.rowNote} /></div>
      </div>
    </section>
  )
}

/* ============================ 分区三：在线投放（引擎） ============================ */
function EngineSection() {
  const s = SECTION_ENGINE
  return (
    <section className="sec" id={s.head.id}>
      <SectionHeader head={s.head} />
      <div className="sec-body">
        <div className="engine">
          <div className="engine-top"><strong>{s.topStrong}</strong><small>{s.topSmall}</small></div>
          <div className="inputs">
            {s.inputs.map(input => (
              <div className="input" key={input.title}>
                <b>{input.title}</b>{input.text}{input.status && <> <Status kind={input.status} /></>}
              </div>
            ))}
          </div>

          <div className="kicker kicker--inner">{s.poolKicker}</div>
          <div className="pools">
            {s.pools.map(pool => <div className="pool" key={pool.title}><b>{pool.title}</b><span>{pool.text}</span></div>)}
          </div>

          {/* 在线主链：横向单行，窄容器仅本区域横向滚动 */}
          <div className="pipeline-scroll">
            <div className="pipeline">
              {s.stages.map((stage, i) => (
                <div className="stage" key={stage.num}>
                  <div className="stage-head"><span>{stage.num}</span>{stage.title}</div>
                  <div className="stage-body">
                    {stage.blocks.map(block => (
                      <div className="stage-block" key={block.b}><b>{block.b}</b><p>{block.p}</p></div>
                    ))}
                    <em>{stage.em}</em>
                  </div>
                  {i < s.stages.length - 1 && <span className="stage-arrow" aria-hidden>›</span>}
                </div>
              ))}
            </div>
          </div>

          <div className="output"><b>{s.outputBold}</b>{s.outputText}</div>
        </div>
        <div className="row-note">{s.rowNote}</div>
      </div>
    </section>
  )
}

/* ============================ 分区四：履约与数据反馈 ============================ */
function FulfillSection() {
  const s = SECTION_FULFILL
  return (
    <section className="sec" id={s.head.id}>
      <SectionHeader head={s.head} />
      <div className="sec-body">
        <div className="kicker">{s.orderKicker}</div>
        <div className="grid g5">{s.orders.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker kicker--async">{s.asyncKicker}</div>
        <p className="kicker-note">{s.asyncNote}</p>
        <div className="async-chain">
          {s.asyncChain.map((node, i) => (
            <div className="async-node" key={node.title}>
              <b>{node.title}</b><span>{node.text}</span>
              {i < s.asyncChain.length - 1 && <em className="async-arrow" aria-hidden>⇢</em>}
            </div>
          ))}
        </div>

        <div className="kicker">{s.ledgerKicker}</div>
        <div className="grid g3">{s.ledgers.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.metricKicker}</div>
        <div className="grid g3">{s.metrics.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.feedbackKicker}</div>
        <div className="grid g2">{s.feedbacks.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="row-note"><Rich segments={s.rowNote} /></div>
      </div>
    </section>
  )
}

/* ============================ 分区五：业务支撑系统全览 ============================ */
function SupportSection() {
  const s = SECTION_SUPPORT
  return (
    <section className="sec" id={s.head.id}>
      <SectionHeader head={s.head} />
      <div className="sec-body">
        <div className="kicker">{s.dataKicker}</div>
        <div className="grid g3">{s.dataDeps.map(dep => <DepNode dep={dep} key={dep.id} />)}</div>

        <div className="kicker">{s.systemKicker}</div>
        <p className="kicker-note">{s.systemNote}</p>
        <div className="support-grid">{s.systems.map(dep => <DepNode dep={dep} key={dep.id} />)}</div>

        <div className="side-note"><Rich segments={s.note} /></div>
      </div>
    </section>
  )
}

/* ============================ 分区六：横向治理与演进 ============================ */
function GovernSection() {
  const s = SECTION_GOVERN
  return (
    <section className="sec" id={s.head.id}>
      <SectionHeader head={s.head} />
      <div className="sec-body">
        <div className="kicker">{s.foundationKicker}</div>
        <div className="grid g4">{s.foundations.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.guardKicker}</div>
        <div className="grid g3">{s.guards.map(c => <Card card={c} key={c.title} />)}</div>

        <div className="kicker">{s.evolveKicker}</div>
        <p className="kicker-note">{s.evolveNote}</p>
        <div className="grid g3">{s.evolves.map(c => <Card card={c} key={c.title} />)}</div>

        <details className="future">
          <summary>{s.futureTitle}</summary>
          <p>{s.futureText}</p>
        </details>
      </div>
    </section>
  )
}

/* ============================ 页面装配 ============================ */
export default function ProductArchitecture() {
  const handleJump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="ad-arch" id="ad-arch-top">
      <div className="shell">
        <header className="top">
          <div>
            <div className="eyebrow">{ARCH_HEADER.eyebrow}</div>
            <h1>{ARCH_HEADER.title}</h1>
            <p className="subtitle">{ARCH_HEADER.subtitle}</p>
          </div>
        </header>

        <nav aria-label="图表导航" className="toolbar">
          {ARCH_NAV.map(item => (
            <button type="button" key={item.id} onClick={() => handleJump(item.id)}>{item.label}</button>
          ))}
          <button type="button" onClick={() => window.print()}>打印 / 保存 PDF</button>
          <span>{ARCH_HEADER.hint}</span>
        </nav>

        {/* 前置图例：连线语义 + 建设状态两维 */}
        <div className="legend legend--top">
          <b>{ARCH_LEGEND.title}</b>
          <span className="legend-group">
            {ARCH_LEGEND.lineLegend.map(item => <span className={`line-key ${item.cls}`} key={item.cls}>{item.text}</span>)}
          </span>
          <span className="legend-sep" />
          <span className="legend-group">
            {ARCH_LEGEND.statusLegend.map(kind => <Status kind={kind} key={kind} />)}
          </span>
          <span className="legend-note">{ARCH_LEGEND.note}</span>
        </div>

        <div className="journey">
          <div className="journey-label">主链路</div>
          {ARCH_MAINLINE.map(step => (
            <div className="jstep" key={step.title}><strong>{step.title}</strong><small>{step.sub}</small></div>
          ))}
        </div>

        <div className="sections">
          <SceneSection />
          <CommerceSection />
          <EngineSection />
          <FulfillSection />
          <SupportSection />
          <GovernSection />
        </div>

        <details className="history">
          <summary>{ARCH_HISTORY.title}</summary>
          <p className="history-note">{ARCH_HISTORY.note}</p>
          <ol>
            {ARCH_HISTORY.details.map(item => (
              <li key={item.bold}><b>{item.bold}</b><Rich segments={item.segments} /></li>
            ))}
          </ol>
        </details>

        <p className="foot">{ARCH_FOOT}</p>
        <button className="jump" type="button" onClick={() => handleJump('ad-arch-top')}>返回顶部 ↑</button>
      </div>
    </div>
  )
}

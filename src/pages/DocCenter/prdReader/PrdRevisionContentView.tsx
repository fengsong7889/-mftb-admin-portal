/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
import { Empty, Tag } from 'antd'
import { LockOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import PrdImage from './PrdImage'
import { renderBlockNode, renderMarkedText } from './PrdBlockRenderer'
import type { RevisionComparison, RevisionPart, RevisionSnapshot } from './revisionApi'
import type { PrdBlock } from './data'
import './prdReader.css'

function BlockContent({ block, peer }: { block: PrdBlock; peer?: PrdBlock }) {
  const { t } = useTranslation()
  if (block.type === 'table') return <div className="prdr-revisions__table-scroll"><table className="prdr-revisions__table"><tbody>
    {block.rows?.map((row, i) => <tr key={i}>{row.map((text, j) => {
      const changed = !!peer && peer.rows?.[i]?.[j] !== text
      return i === 0 ? <th key={j} className={changed ? 'is-changed' : undefined}>{text}</th> : <td key={j} className={changed ? 'is-changed' : undefined}>{text}</td>
    })}</tr>)}
  </tbody></table></div>
  return <div className="prdr-blocks">
    {renderBlockNode(block, renderMarkedText(block, [], null, () => {}), block.id)}
    {block.type === 'math' && <code className="prdr-revisions__text">{block.text}</code>}
    {block.type === 'image' && <small>{t('prdRevision.imageWidth', { width: block.width ?? 100 })} · {t('prdRevision.altText')}: {block.alt ?? ''}</small>}
  </div>
}
function PartContent({ value, peer }: { value: RevisionPart | null; peer?: RevisionPart | null }) {
  const { t } = useTranslation()
  if (!value) return <span className="prdr-revisions__absent">{t('prdRevision.absent')}</span>
  if ('type' in value) return <BlockContent block={value} peer={peer && 'type' in peer ? peer : undefined} />
  if ('summary' in value) return <><h4>{value.title}</h4><p className="prdr-revisions__text">{value.summary}</p></>
  return <><h4>{value.title}</h4>
    {value.figureImage && <PrdImage className="prdr-block-image" src={value.figureImage} alt={value.figureAlt || value.caption} />}
    {value.figure && <Tag>{t('prdRevision.builtinFigure')}: {value.figure}</Tag>}
    <p className="prdr-revisions__text">{value.caption}</p>
    {value.figureAlt && <small>{t('prdRevision.altText')}: {value.figureAlt}</small>}
  </>
}
export function RevisionSnapshotView({ snapshot, chapter = 'all' }: { snapshot: RevisionSnapshot; chapter?: string }) {
  const { t } = useTranslation()
  return <article className="prdr-revisions__snapshot">
    <p className="prdr-revisions__readonly"><LockOutlined /> {t('prdRevision.readonlyHint')}</p>
    <h2>{snapshot.title}</h2><p>{snapshot.summary}</p>
    {snapshot.sections.filter(section => chapter === 'all' || section.id === chapter).map(section => <section key={section.id}>
      <PartContent value={section} />
      {section.blocks.map(block => <BlockContent key={block.id} block={block} />)}
    </section>)}
  </article>
}
export function RevisionComparisonView({ comparison, onlyChanges, chapter }: { comparison: RevisionComparison; onlyChanges: boolean; chapter: string }) {
  const { t } = useTranslation()
  const { from, to } = comparison
  const labels = {
    added: t('prdRevision.added'), removed: t('prdRevision.removed'), modified: t('prdRevision.modified'),
    moved: t('prdRevision.moved'), formatted: t('prdRevision.formatted'),
  }
  const rows = comparison.changes.filter(row => chapter === 'all' || row.sectionId === chapter || row.beforeSectionId === chapter)
  return <>
    <div className="prdr-revisions__pair-head"><span>r{from.meta.no} · {t('prdRevision.before')}</span><span>r{to.meta.no} · {t('prdRevision.after')}</span></div>
    {!onlyChanges ? <div className="prdr-revisions__pair"><div className="prdr-revisions__cell"><RevisionSnapshotView snapshot={from.snapshot} chapter={chapter} /></div><div className="prdr-revisions__cell"><RevisionSnapshotView snapshot={to.snapshot} chapter={chapter} /></div></div> : <>
      {!rows.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('prdRevision.noChanges')} />}
      {rows.map(row => <article key={row.key} className="prdr-revisions__change">
        <header><strong>{row.scope === 'document' ? t('prdRevision.documentInfo') : row.sectionTitle || row.beforeSectionTitle}</strong><span>{row.kinds.map(kind => <Tag key={kind} color={kind === 'added' ? 'green' : kind === 'removed' ? 'red' : kind === 'moved' ? 'purple' : 'orange'}>{labels[kind]}</Tag>)}</span></header>
        <div className="prdr-revisions__pair">
          <div className="prdr-revisions__cell is-before"><small>{row.beforeSectionTitle} {row.beforeIndex === null ? '—' : t('prdRevision.position', { count: row.beforeIndex + 1 })}</small><PartContent value={row.before} peer={row.after} /></div>
          <div className="prdr-revisions__cell is-after"><small>{row.sectionTitle} {row.afterIndex === null ? '—' : t('prdRevision.position', { count: row.afterIndex + 1 })}</small><PartContent value={row.after} peer={row.before} /></div>
        </div>
      </article>)}
    </>}
  </>
}

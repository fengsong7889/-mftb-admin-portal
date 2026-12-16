/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Fragment, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Alert, Button, Checkbox, ConfigProvider, Input, InputNumber, Modal, Space, Tag, message } from 'antd'
import {
  EditOutlined, SaveOutlined, QuestionCircleOutlined, TrophyOutlined,
} from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import AlgorithmSection from './AlgorithmForm/AlgorithmSection'
import { ScoreValue } from './AlgorithmForm/ScoreRow'
import {
  POPULAR_DISPLAY_MODES, popularSkinCellKey,
  computePopularSkinScore, validatePopularSkinScoreConfig,
  type PopularSkinHolding, type PopularSkinScoreConfig,
} from './organicTrafficConfig'
import { SKIN_TIER_CONFIG, SKIN_TIER_ORDER, type DisplayMode, type SkinTier } from '@/constants/popularSkinTemplates'

/**
 * 人氣商家皮膚計分面板（COM_POPULAR）：按「展示模式（小圖／大圖）× 皮膚等級（經典／精選／旗艦／至尊）」配分。
 *
 * 口径：以商家當前生效（投放期內、未退款）訂單所持皮膚為準，皮膚的展示模式與等級取該訂單對應的銷售定價配置；
 * 同一商家同時持有多套皮膚時只取得分最高的一檔，不累加；未配置分值的格子不計分（不設兜底分）。
 * 本倉庫只配「格子 → 分值」，商家是否購買、是否在投放期內由業務系統傳值，本面板不重複校驗。
 * 計分口徑與符號說明統一放在「算法口徑與試算」彈窗，面板頂部不重複占位。
 */

interface Props {
  ruleName: string
  /** 已保存值或頁面草稿；面板不直接改它，只在保存時回調上拋 */
  config: PopularSkinScoreConfig
  /** 後端是否已有已保存的配置（決定工具条提示「已保存配置 / 示例模板」） */
  hasSavedConfig: boolean
  /** 评分说明（规则 description 字段，保存时随配置一并上抛给父级） */
  description: string
  /** 最后修改人 / 最后修改时间：只读态工具条展示，与通用计分项同位置同格式 */
  updatedBy?: string
  updatedAt?: string
  readOnly?: boolean
  onSave: (config: PopularSkinScoreConfig, description: string) => void
}

/** 計分口徑：當前生效訂單是硬條件，同時持有取最高一檔、未配置不計分 */
const SCORE_BASIS_NOTE = '計分口徑：以商家當前生效（投放期內、未退款）訂單所持皮膚為準，皮膚的展示模式（小圖／大圖）與等級（經典／精選／旗艦／至尊）取該訂單對應的銷售定價配置；同一商家同時持有多套皮膚時只取得分最高的一檔，不累加；未配置分值的格子不計分。'

/** 展示模式文案：複用銷售定價既有 i18n key，不另立一套 */
const MODE_LABEL_KEY: Record<DisplayMode, string> = {
  small: 'recommend.popularSkin.smallImageTab',
  large: 'recommend.popularSkin.largeImageTab',
}

/** 模組內示例：固定持有「小圖·至尊 + 大圖·經典」，改分值時示例總分即時跟隨 */
const DEMO_HOLDINGS: PopularSkinHolding[] = [
  { displayMode: 'small', tier: 'ultimate' },
  { displayMode: 'large', tier: 'classic' },
]

const DEMO_KEYS = DEMO_HOLDINGS.map(holding => popularSkinCellKey(holding.displayMode, holding.tier))

export default function PopularSkinScorePanel({ ruleName, config, hasSavedConfig, description, updatedBy, updatedAt, readOnly = false, onSave }: Props) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<PopularSkinScoreConfig>(config)
  /** 评分说明编辑值：取消时回滚到已保存值 */
  const [descDraft, setDescDraft] = useState(description)
  /** 试算：模拟某商家当前生效订单持有的皮肤（格子键集合） */
  const [ownedKeys, setOwnedKeys] = useState<string[]>(DEMO_KEYS)
  const [previewOpen, setPreviewOpen] = useState(false)
  const previewTrigger = useRef<HTMLButtonElement>(null)

  const isEditing = editing && !readOnly
  const view = isEditing ? draft : config
  const validationError = useMemo(() => validatePopularSkinScoreConfig(draft), [draft])

  const tierLabel = (tier: SkinTier) => t(SKIN_TIER_CONFIG[tier].labelKey)
  const modeLabel = (mode: DisplayMode) => t(MODE_LABEL_KEY[mode])
  const cellLabel = (mode: DisplayMode, tier: SkinTier) => `${modeLabel(mode)} · ${tierLabel(tier)}`
  const cellItem = (cfg: PopularSkinScoreConfig, mode: DisplayMode, tier: SkinTier) =>
    cfg.items.find(item => item.displayMode === mode && item.tier === tier)

  /** 勾選的格子 → 持有清單（按固定順序輸出，結果不隨勾選先後漂移） */
  const holdings = useMemo<PopularSkinHolding[]>(() => {
    const result: PopularSkinHolding[] = []
    for (const mode of POPULAR_DISPLAY_MODES) {
      for (const tier of SKIN_TIER_ORDER) {
        if (ownedKeys.includes(popularSkinCellKey(mode, tier))) result.push({ displayMode: mode, tier })
      }
    }
    return result
  }, [ownedKeys])

  const preview = useMemo(() => computePopularSkinScore(view, holdings), [view, holdings])
  const demo = useMemo(() => computePopularSkinScore(view, DEMO_HOLDINGS), [view])

  const handleEdit = () => { setDraft(config); setDescDraft(description); setEditing(true) }
  const handleCancel = () => { setEditing(false); setDraft(config); setDescDraft(description) }
  const handleSave = () => {
    if (validationError) { message.warning(validationError); return }
    if (!descDraft.trim()) { message.warning('請填寫評分說明'); return }
    onSave(draft, descDraft.trim())
    setEditing(false)
  }

  /** 設定某一格分值；留空（null）＝未配置，商家持有該皮膚也不計分 */
  const setCellScore = (mode: DisplayMode, tier: SkinTier, score: number | null) => {
    setDraft(prev => {
      const key = popularSkinCellKey(mode, tier)
      const rest = prev.items.filter(item => popularSkinCellKey(item.displayMode, item.tier) !== key)
      return { items: score === null ? rest : [...rest, { displayMode: mode, tier, score }] }
    })
  }

  const handleOpenPreview = () => {
    if (isEditing && validationError) { message.warning(`請先修正配置：${validationError}`); return }
    setPreviewOpen(true)
  }
  const resetPreview = () => setOwnedKeys(DEMO_KEYS)

  /** 二維表：行=展示模式、列=皮膚等級，格內顯示分值或「未配置」 */
  const gridStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: `minmax(96px, 120px) repeat(${SKIN_TIER_ORDER.length}, minmax(132px, 1fr))`,
    gap: 8,
    alignItems: 'center',
    minWidth: 640,
  }
  const headCellStyle: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-3)' }
  const rowHeadStyle: CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }

  return (
    <section aria-label={`${ruleName}計分配置`}>
      <div className="organic-score-toolbar">
        <Tag color="geekblue" style={{ fontSize: 11, margin: 0 }}>皮膚等級計分 · 命中取最高一檔不累加</Tag>
        <span className="algorithm-form__hint" style={{ margin: 0 }}>
          {isEditing ? '編輯中' : hasSavedConfig ? '已保存配置' : '示例模板'} · 未接入真實排名
        </span>
        {/* 靠右成组：修改人／时间在按钮左侧，与通用计分项工具条位置一致 */}
        <Space style={{ marginLeft: 'auto' }} size={12}>
          {!isEditing && (updatedBy || updatedAt) && (
            <span style={{ fontSize: 11, color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
              {updatedBy && <>修改人：<span style={{ color: 'var(--text-2)' }}>{updatedBy}</span></>}
              {updatedBy && updatedAt && <span style={{ margin: '0 4px' }}>·</span>}
              {updatedAt && <span>{updatedAt}</span>}
            </span>
          )}
          {/* 详情只读模式下父级 Form disabled 会连带禁用按钮，试算必须保留可用，因此显式 disabled={false} */}
          <Button ref={previewTrigger} aria-label="算法口徑與試算" disabled={false} size="small" icon={<QuestionCircleOutlined aria-hidden="true" />} onClick={handleOpenPreview}>
            算法口徑與試算
          </Button>
          {!isEditing && !readOnly && (
            <Button size="small" icon={<EditOutlined aria-hidden="true" />} onClick={handleEdit}
              style={{ borderRadius: 6, borderColor: 'var(--brand)', color: 'var(--brand)', fontSize: 12, height: 28 }}>編輯</Button>
          )}
        </Space>
      </div>

      {!isEditing ? <>
        <AlgorithmSection title="皮膚等級分值明細" icon={<TrophyOutlined />} tone="strategy"
          extra={<FormulaHint formula="得分 = 當前生效訂單所持皮膚中已配置分值的最高一檔" example={`小圖·至尊 + 大圖·經典 = ${demo.total} 分（取最高，不累加）`} />}>
          <div className="organic-score-panel" style={{ overflowX: 'auto' }}>
            {view.items.length > 0 ? (
              <div style={gridStyle}>
                <span />
                {SKIN_TIER_ORDER.map(tier => (
                  <span key={tier} style={headCellStyle}>{tierLabel(tier)}</span>
                ))}
                {POPULAR_DISPLAY_MODES.map(mode => (
                  <Fragment key={mode}>
                    <span style={rowHeadStyle}>{modeLabel(mode)}</span>
                    {SKIN_TIER_ORDER.map(tier => {
                      const item = cellItem(view, mode, tier)
                      return (
                        <div key={tier} style={{ display: 'flex', alignItems: 'center', minHeight: 32 }}>
                          {item
                            ? <ScoreValue score={item.score} kind="bonus" />
                            : <span style={{ fontSize: 12, color: 'var(--text-4)' }}>未配置 · 不計分</span>}
                        </div>
                      )
                    })}
                  </Fragment>
                ))}
              </div>
            ) : (
              <div className="organic-score-note" style={{ margin: 0 }}>尚未配置任何皮膚分值，右上角點擊「編輯」添加</div>
            )}
          </div>
        </AlgorithmSection>

        <p className="organic-score-note">{SCORE_BASIS_NOTE}</p>
        {/* 评分说明是规则的 description 字段，与其它计分项一样在详情尾部展示 */}
        <div className="organic-score-note">{description}</div>
      </> : <>
        <AlgorithmSection title="皮膚等級分值明細" icon={<TrophyOutlined />} tone="strategy"
          extra={<FormulaHint formula="得分 = 當前生效訂單所持皮膚中已配置分值的最高一檔" example={`小圖·至尊 + 大圖·經典 = ${demo.total} 分`} />}>
          <div className="organic-score-panel" style={{ overflowX: 'auto' }}>
            <div style={gridStyle}>
              <span />
              {SKIN_TIER_ORDER.map(tier => (
                <span key={tier} style={headCellStyle}>{tierLabel(tier)}</span>
              ))}
              {POPULAR_DISPLAY_MODES.map(mode => (
                <Fragment key={mode}>
                  <span style={rowHeadStyle}>{modeLabel(mode)}</span>
                  {SKIN_TIER_ORDER.map(tier => {
                    const item = cellItem(draft, mode, tier)
                    return (
                      <InputNumber key={tier} aria-label={`${cellLabel(mode, tier)} 分值`}
                        value={item?.score} min={0} max={1000} precision={0} placeholder="不計分"
                        onChange={value => setCellScore(mode, tier, typeof value === 'number' ? value : null)}
                        style={{ width: '100%' }} addonAfter="分" />
                    )
                  })}
                </Fragment>
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 12 }}>
              留空＝未配置，商家持有該皮膚也不計分；分值為 0～1000 的整數；同一格只能配一檔分值
            </div>
          </div>
        </AlgorithmSection>

        <AlgorithmSection title="評分說明" icon={<QuestionCircleOutlined />} tone="info">
          <div className="organic-score-panel">
            <Input.TextArea aria-label="評分說明" value={descDraft} rows={2} maxLength={120} showCount
              placeholder="說明該計分項的取值口徑與給分邏輯（必填，最多 120 字）" onChange={e => setDescDraft(e.target.value)} />
          </div>
        </AlgorithmSection>

        {validationError && <Alert type="warning" showIcon message={validationError} style={{ marginBottom: 12 }} />}
        <div className="organic-score-edit-actions">
          <span className="algorithm-form__hint" style={{ margin: 0 }}>分值與評分說明會寫入後端</span>
          <Button size="small" onClick={handleCancel}>取消</Button>
          <Button size="small" type="primary" icon={<SaveOutlined aria-hidden="true" />} onClick={handleSave}>保存</Button>
        </div>
      </>}

      <ConfigProvider componentDisabled={false}>
        <Modal title={`${ruleName} · 算法口徑與試算`} open={previewOpen} onCancel={() => setPreviewOpen(false)}
          centered width="min(1160px, calc(100vw - 48px))" afterOpenChange={open => { if (!open) previewTrigger.current?.focus() }}
          styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
          footer={<Space><Button onClick={resetPreview}>重置試算</Button><Button onClick={() => setPreviewOpen(false)}>關閉</Button></Space>}>
          {/* 双栏：左=公式与口径（靠前），右=参数 + 代入与结果（靠前）。 */}
          <div className="doc-trial__grid">
            <div className="doc-trial__col">
              <div className="doc-trial__module">
                <div className="doc-trial__module-title">公式與口徑</div>
                <div className="algorithm-formula-examples__body">
                  <p>得分 = 商家當前生效訂單所持皮膚中，已配置分值裡最高的一檔；同時持有多套皮膚不累加。</p>
                  <p>{SCORE_BASIS_NOTE}</p>
                  <p>皮膚的展示模式與等級由銷售定價「人氣商家」配置決定；本面板只配「格子 → 分值」，不校驗商家是否購買、是否在投放期內。</p>
                </div>
              </div>
            </div>
            <div className="doc-trial__col">
              <div className="doc-trial__module">
                <div className="doc-trial__module-title">參數</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>勾選該商家當前生效訂單持有的皮膚：</div>
                <Checkbox.Group aria-label="商家持有皮膚" value={ownedKeys} onChange={values => setOwnedKeys(values as string[])}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {POPULAR_DISPLAY_MODES.map(mode => SKIN_TIER_ORDER.map(tier => {
                    const key = popularSkinCellKey(mode, tier)
                    const item = cellItem(view, mode, tier)
                    return (
                      <Checkbox key={key} value={key}>
                        {cellLabel(mode, tier)}{item ? `（+${item.score} 分）` : '（未配置，不計分）'}
                      </Checkbox>
                    )
                  }))}
                </Checkbox.Group>
              </div>
              <div className="doc-trial__module">
                <div className="doc-trial__module-title">代入與結果</div>
                {preview.unconfigured.length > 0 && (
                  <Alert type="warning" showIcon style={{ marginBottom: 12 }}
                    message={`以下皮膚商家已持有但未配置分值，本次不計分：${preview.unconfigured.map(holding => cellLabel(holding.displayMode, holding.tier)).join('、')}`} />
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                  {preview.matched.map(item => {
                    const isBest = preview.best === item
                    return (
                      <div key={popularSkinCellKey(item.displayMode, item.tier)}
                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--text-2)' }}>
                        <span>{cellLabel(item.displayMode, item.tier)}{isBest ? '（最高一檔，計入）' : '（未計入）'}</span>
                        <span style={{ color: isBest ? 'var(--success)' : 'var(--text-4)', fontWeight: 600 }}>+{item.score} 分</span>
                      </div>
                    )
                  })}
                  {preview.matched.length === 0 && <span style={{ fontSize: 13, color: 'var(--text-3)' }}>未命中任何已配置格子，得分 0 分</span>}
                </div>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '14px 20px', background: 'var(--warning-soft)', border: '1px solid var(--brand-border)', borderRadius: 8,
                }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>單項總得分 = 已配置分值中的最高一檔</span>
                  <output aria-label="單項總得分" aria-live="polite" style={{ fontSize: 24, fontWeight: 700, color: 'var(--brand)' }}>{preview.total} 分</output>
                </div>
              </div>
            </div>
          </div>
        </Modal>
      </ConfigProvider>
    </section>
  )
}

/** 模块内的一行公式+示例：放在区块标题右侧，不另占一块区域 */
function FormulaHint({ formula, example }: { formula: string; example: string }) {
  return <span style={{ fontSize: 12, color: 'var(--text-3)' }}>公式：{formula}{' · '}例：{example}</span>
}

/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState } from 'react'
import { Button, Slider, Switch, message } from 'antd'
import {
  BookOutlined, DiffOutlined, ExpandOutlined, FileTextOutlined, FontSizeOutlined, HistoryOutlined,
  LinkOutlined, MoonOutlined, PrinterOutlined, ReadOutlined, ReloadOutlined,
  StarOutlined, SunOutlined,
} from '@ant-design/icons'
import { useTheme } from '@/theme/ThemeContext'
import { useTranslation } from 'react-i18next'

interface PrdReadingSettingsProps {
  active: boolean
  viewMode: 'single' | 'spread'
  onViewModeChange: (mode: 'single' | 'spread') => void
  onShowDiff: () => void
  onShowHistory?: () => void
  canViewHistory?: boolean
  typo: { fontSize: number; lineHeight: number }
  onTypoChange: (typo: { fontSize: number; lineHeight: number }) => void
  onPrint: () => void
  /** 收藏 / 书签在规则说明里裁剪掉：不传即不渲染对应按钮 */
  onFavorite?: () => void
  onBookmark?: () => void
}

/** 第一阶段排版只应用于试读卡片，避免尚未接入稳定锚点时改变正文分页及阅读进度。 */
export default function PrdReadingSettings({ active, viewMode, onViewModeChange, onShowDiff, onShowHistory, canViewHistory = false, typo, onTypoChange, onPrint, onFavorite, onBookmark }: PrdReadingSettingsProps) {
  const { preference, setPreference, switchEnabled } = useTheme()
  const { t } = useTranslation()
  const panelRef = useRef<HTMLElement>(null)
  const fontSize = typo.fontSize
  const lineHeight = typo.lineHeight
  const [wide, setWide] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [showHighlights, setShowHighlights] = useState(true)
  const [showProgress, setShowProgress] = useState(true)

  useEffect(() => {
    if (active) panelRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }, [active])

  const handleReset = () => {
    onTypoChange({ fontSize: 14.5, lineHeight: 2.05 })
    setWide(false)
    setFocusMode(false)
    setShowHighlights(true)
    setShowProgress(true)
  }

  return (
    <section ref={panelRef} className="prdr-settings" hidden={!active} aria-label="閱讀設定">
      <div className="prdr-settings__intro"><ReadOutlined /><div><strong>讓閱讀更合適自己</strong><p>保留熟悉的翻頁方式，依需要調整閱讀體驗。</p></div></div>
      <div className="prdr-settings__section">
        <h3><BookOutlined /> 閱讀視圖</h3>
        <div className="prdr-settings__views" aria-label="單頁或雙頁閱讀">
          <button type="button" aria-pressed={viewMode === 'single'} onClick={() => onViewModeChange('single')}><span className="prdr-settings__page-icon"><i /></span><span>單頁閱讀</span></button>
          <button type="button" aria-pressed={viewMode === 'spread'} onClick={() => onViewModeChange('spread')}><span className="prdr-settings__page-icon"><i /><i /></span><span>雙頁對開</span></button>
        </div>
        <p className="prdr-settings__hint">沿用目前的翻頁與視圖偏好。</p>
        {switchEnabled && <>
          <div className="prdr-tools__label">外觀主題</div>
          <div className="prdr-tools__segments prdr-tools__segments--fill" aria-label="閱讀外觀主題">
            <button type="button" aria-pressed={preference === 'system'} onClick={() => setPreference('system')}>跟隨系統</button>
            <button type="button" aria-pressed={preference === 'light'} onClick={() => setPreference('light')}><SunOutlined /> 淺色</button>
            <button type="button" aria-pressed={preference === 'dark'} onClick={() => setPreference('dark')}><MoonOutlined /> 深色</button>
          </div>
          <p className="prdr-settings__hint">主題與全站同步，不建立另一套閱讀主題。</p>
        </>}
      </div>

      <div className="prdr-tools__prototype"><span>排版設定</span>以下調整立即應用於正文，重排後保留當前閱讀位置。</div>
      <div className="prdr-settings__section">
        <div className="prdr-tools__row"><h3><FontSizeOutlined /> 字級與行距</h3><Button type="text" size="small" icon={<ReloadOutlined />} onClick={handleReset}>原版排版</Button></div>
        <div className="prdr-tools__row"><span className="prdr-tools__label">字級</span><span className="prdr-settings__value">{fontSize} <small>px</small></span></div>
        <div className="prdr-tools__segments prdr-tools__segments--fill" aria-label="字級">
          {[{ label: '小', value: 14 }, { label: '中', value: 16 }, { label: '大', value: 18 }, { label: '特大', value: 20 }].map(item => <button key={item.value} type="button" aria-pressed={fontSize === item.value} onClick={() => onTypoChange({ fontSize: item.value, lineHeight })}>{item.label}</button>)}
        </div>
        <Slider min={12} max={24} step={0.5} value={fontSize} onChange={value => onTypoChange({ fontSize: value, lineHeight })} ariaLabelForHandle="字級" tooltip={{ formatter: value => `${value} px` }} />
        <div className="prdr-tools__row"><span className="prdr-tools__label">行距</span><span className="prdr-settings__value">{lineHeight} <small>倍</small></span></div>
        <div className="prdr-tools__segments prdr-tools__segments--fill" aria-label="行距">
          {[{ label: '緊湊', value: 1.6 }, { label: '舒適', value: 1.8 }, { label: '寬鬆', value: 2 }, { label: '開闊', value: 2.2 }].map(item => <button key={item.value} type="button" aria-pressed={lineHeight === item.value} onClick={() => onTypoChange({ fontSize, lineHeight: item.value })}>{item.label}</button>)}
        </div>
        <Slider min={1.4} max={2.4} step={0.05} value={lineHeight} onChange={value => onTypoChange({ fontSize, lineHeight: value })} ariaLabelForHandle="行距" tooltip={{ formatter: value => `${value} 倍` }} />
      </div>

      <div className="prdr-settings__section">
        <h3><ExpandOutlined /> 版面與專注</h3>
        <div className="prdr-tools__segments prdr-tools__segments--fill" aria-label="試讀版面寬度">
          <button type="button" aria-pressed={!wide} onClick={() => setWide(false)}>標準版面</button>
          <button type="button" aria-pressed={wide} onClick={() => setWide(true)}>寬屏版面</button>
        </div>
        <label className="prdr-tools__row prdr-settings__toggle"><span>專注模式<small>隱藏試讀卡片的輔助欄</small></span><Switch checkedChildren="開啟" unCheckedChildren="關閉" checked={focusMode} onChange={setFocusMode} /></label>
        <label className="prdr-tools__row prdr-settings__toggle"><span>搜尋高亮</span><Switch checkedChildren="開啟" unCheckedChildren="關閉" checked={showHighlights} onChange={setShowHighlights} /></label>
        <label className="prdr-tools__row prdr-settings__toggle"><span>閱讀進度</span><Switch checkedChildren="開啟" unCheckedChildren="關閉" checked={showProgress} onChange={setShowProgress} /></label>
      </div>

      <div className={`prdr-settings__sample${wide ? ' is-wide' : ''}${focusMode ? ' is-focused' : ''}`}>
        <div className="prdr-settings__sample-heading"><span>試讀效果</span><small>不影響目前文檔</small></div>
        <div className="prdr-settings__sample-layout">
          {!focusMode && <div className="prdr-settings__sample-nav" aria-hidden="true"><i /><i /><i /></div>}
          <div className="prdr-settings__sample-body" style={{ fontSize, lineHeight }}>
            <h4>從容閱讀，清晰理解</h4>
            <p>每一份{showHighlights ? <mark>需求文檔</mark> : '需求文檔'}，都值得被完整理解。找到關鍵內容，也保留前後脈絡，讓討論回到同一處。</p>
            <blockquote>調整字級與留白，找到舒適的閱讀節奏。</blockquote>
          </div>
        </div>
        {showProgress && <div className="prdr-settings__sample-progress"><span>閱讀進度示例</span><i><b /></i><span>42%</span></div>}
      </div>

      <div className="prdr-settings__section">
        <h3><FileTextOutlined /> 閱讀工具</h3>
        {canViewHistory && onShowHistory && <Button block icon={<HistoryOutlined />} onClick={onShowHistory}>{t('prdRevision.title')}</Button>}
        <Button block icon={<DiffOutlined />} onClick={onShowDiff} style={{ marginTop: 8 }}>{t('prdRevision.crossCompare')}</Button>
        <div className="prdr-settings__future-actions">
          <Button icon={<PrinterOutlined />} className="btn-export" onClick={onPrint}>列印／另存 PDF</Button>
          <Button icon={<LinkOutlined />} onClick={() => { void navigator.clipboard.writeText(window.location.href).then(() => message.success('位置連結已複製')) }}>複製位置連結</Button>
          {onFavorite && <Button icon={<StarOutlined />} onClick={onFavorite}>收藏文檔</Button>}
          {onBookmark && <Button icon={<BookOutlined />} onClick={onBookmark}>加入書籤</Button>}
        </div>
        <p className="prdr-settings__hint">收藏按产品线，书签按当前阅读位置；打开收藏仍需正常阅读权限。</p>
      </div>
    </section>
  )
}

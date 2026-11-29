/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档编辑页（form-page-style：橙色渐变头部 + 白色模块卡片 + 底部操作栏）。
 * 富文本正文支持插入界面截图（上传/粘贴，canvas 压缩后 base64 内嵌，DOMPurify 净化）；
 * 保存必须填写变更摘要，生成新版本与变更记录；未保存离开有二次确认。
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Alert, Button, Form, Input, Modal, Spin, Tag, message } from 'antd'
import { ArrowLeftOutlined, FileImageOutlined, FileTextOutlined, ProfileOutlined, SaveOutlined } from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import RichTextEditor from '@/components/RichTextEditor'
import { fetchAdPrdDoc, saveAdPrdDoc, nextVersion, type AdPrdDoc } from '@/api/docPrdLibrary'
import './prdDoc.css'

function parseId(raw: string | null): number | undefined {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return undefined
  return Number(raw)
}

/** 截图压缩：最长边 1600px、JPEG 0.85；超过 2MB 拒绝（控制正文体积） */
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('僅支持圖片文件'))
      return
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('圖片處理失敗'))
        return
      }
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
      if (dataUrl.length > 2 * 1024 * 1024 * 1.37) {
        reject(new Error('圖片過大（壓縮後仍超过 2MB），請裁剪後再插入'))
        return
      }
      resolve(dataUrl)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('圖片讀取失敗'))
    }
    img.src = url
  })
}

/** 去标签判空 */
function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
}

export default function DocPrdEdit() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const id = parseId(new URLSearchParams(search).get('id'))
  const { user } = useAuth()
  const [doc, setDoc] = useState<AdPrdDoc | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [summary, setSummary] = useState('')
  const [baseline, setBaseline] = useState('')
  const editorWrapRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!id) {
      setFailed('缺少文檔 ID')
      setLoading(false)
      return
    }
    fetchAdPrdDoc(id)
      .then(result => {
        setDoc(result)
        setTitle(result.title)
        setContent(result.content)
        setBaseline(JSON.stringify({ title: result.title, content: result.content }))
      })
      .catch(error => setFailed(error instanceof Error ? error.message : '加載失敗'))
      .finally(() => setLoading(false))
  }, [id])

  const dirty = useMemo(
    () => baseline !== '' && (JSON.stringify({ title, content }) !== baseline || !!summary.trim()),
    [title, content, summary, baseline],
  )

  /** 未保存离开二次确认 */
  const guardLeave = (onLeave: () => void) => {
    if (!dirty) {
      onLeave()
      return
    }
    Modal.confirm({
      title: '放棄未保存的修改？',
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <p style={{ margin: 0, color: 'var(--text-2)' }}>本次編輯尚未保存，離開後修改將丟失。</p>
        </div>
      ),
      okText: '放棄修改',
      cancelText: '繼續編輯',
      onOk: onLeave,
    })
  }

  /** 在光标处插入图片：execCommand 触发 input 事件，RichTextEditor 自动上报 */
  const insertImage = (dataUrl: string) => {
    const editor = editorWrapRef.current?.querySelector<HTMLElement>('.rte__editor')
    if (!editor) return
    editor.focus()
    document.execCommand('insertImage', false, dataUrl)
  }

  const handleFile = async (file: File) => {
    try {
      const dataUrl = await compressImage(file)
      insertImage(dataUrl)
      message.success('截圖已插入')
    } catch (error) {
      message.error(error instanceof Error ? error.message : '插入失敗')
    }
  }

  /** 粘贴截图：编辑器原生 paste 不处理图片文件，这里补上 */
  useEffect(() => {
    const editor = editorWrapRef.current?.querySelector<HTMLElement>('.rte__editor')
    if (!editor) return
    const onPaste = (e: ClipboardEvent) => {
      const items = [...(e.clipboardData?.items ?? [])]
      const imageItem = items.find(item => item.type.startsWith('image/'))
      if (!imageItem) return
      const file = imageItem.getAsFile()
      if (!file) return
      e.preventDefault()
      void handleFile(file)
    }
    editor.addEventListener('paste', onPaste)
    return () => editor.removeEventListener('paste', onPaste)
  }, [loading]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    if (!doc) return
    if (!title.trim()) {
      message.warning('請填寫文檔標題')
      return
    }
    if (!plainText(content) && !content.includes('<img')) {
      message.warning('正文不能為空')
      return
    }
    if (!summary.trim()) {
      message.warning('請填寫變更摘要（變更記錄必填）')
      return
    }
    setSaving(true)
    try {
      await saveAdPrdDoc(doc.id, { content, summary: summary.trim(), rowVersion: doc.rowVersion, changedBy: user?.username })
      message.success(`已保存為 ${nextVersion(doc.currentVersion)}，變更記錄已更新`)
      navigate(`/doc-prd-library/detail?id=${doc.id}`)
    } catch {
      // request.ts 已统一弹错
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="content-area" style={{ minHeight: 400, display: 'grid', placeItems: 'center' }}><Spin size="large" /></div>
  }
  if (failed || !doc) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message={failed ?? '加載失敗'}
          action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回列表</Button>} />
      </div>
    )
  }

  const cardStyle: CSSProperties = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
  }
  const cardTitle = (icon: ReactNode, bg: string, text: string, extra?: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
      <div style={{ width: 28, height: 28, borderRadius: 6, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {icon}
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{text}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border-2)', marginLeft: 8 }} />
      {extra && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{extra}</span>}
    </div>
  )

  return (
    <div className="content-area">
      {/* 页面头部 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16, borderRadius: 12,
        boxShadow: 'var(--shadow-1)', overflow: 'hidden', border: '1px solid var(--border-3)',
      }}>
        <div style={{
          height: 3, background: 'linear-gradient(90deg, var(--brand), var(--brand-hover), var(--warning), var(--brand-hover), var(--brand))',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', gap: 16 }}>
          <Button type="primary" icon={<ArrowLeftOutlined />}
            onClick={() => guardLeave(() => navigate(`/doc-prd-library/detail?id=${doc.id}`))}
            style={{
              backgroundColor: 'var(--brand)', borderColor: 'var(--brand)', borderRadius: 8, height: 36, padding: '0 16px',
              boxShadow: 'var(--shadow-brand)',
            }}>
            返回
          </Button>
          <div style={{ width: 1, height: 20, background: 'var(--border-2)' }} />
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-brand)' }}>編輯需求文檔 · {doc.adName}</h2>
          <Tag color="blue">{doc.currentVersion} → {nextVersion(doc.currentVersion)}</Tag>
        </div>
      </div>

      <Form layout="vertical">
        {/* 基本信息 */}
        <div style={cardStyle}>
          {cardTitle(<ProfileOutlined style={{ fontSize: 14, color: 'var(--info)' }} />, 'var(--info-soft)', '基本信息')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0 24px' }}>
            <Form.Item label="文檔標題" required>
              <Input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder="如：無敵星星廣告產品需求文檔" />
            </Form.Item>
            <Form.Item label="廣告類型">
              <Input value={`${doc.adName}（類型 ${doc.adType}）`} disabled />
            </Form.Item>
            <Form.Item label="文檔編號">
              <Input value={doc.docNo} disabled />
            </Form.Item>
          </div>
          <Form.Item label="變更摘要" required style={{ marginBottom: 0 }}
            extra="必填：本次修改將記入變更記錄，供研發與測試追溯版本差異。">
            <Input.TextArea value={summary} onChange={e => setSummary(e.target.value)} rows={2} maxLength={300} showCount
              placeholder="如：補充購買頁網格字段說明；更新退款梯度口徑為退費比例（Q05 已確認）" />
          </Form.Item>
        </div>

        {/* 文档正文 */}
        <div style={cardStyle} ref={editorWrapRef}>
          {cardTitle(<FileTextOutlined style={{ fontSize: 14, color: 'var(--brand)' }} />, 'var(--brand-soft)', '文檔正文', '章節標題用 H2/H3，字段說明建議用表格')}
          <RichTextEditor
            value={content}
            onChange={setContent}
            minHeight={520}
            placeholder="編寫 PRD 正文：需求背景、業務流程、菜單功能說明、字段與規則、驗收標準……"
            toolbarExtra={
              <>
                <button type="button" className="rte__btn" title="插入界面截圖" aria-label="插入界面截圖"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => fileInputRef.current?.click()}>
                  <FileImageOutlined />
                </button>
                <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={e => {
                    const file = e.target.files?.[0]
                    if (file) void handleFile(file)
                    e.target.value = ''
                  }} />
              </>
            }
          />
          <div className="prd-edit-hint">
            提示：點擊工具欄「插入界面截圖」上傳圖片，或直接粘貼截圖；圖片自動壓縮（最長邊 1600px）後內嵌正文。
            截圖建議附圖注與對應菜單路徑，讓研發能對照界面理解規則。保存時正文統一淨化，杜絕腳本注入。
          </div>
        </div>
      </Form>

      {/* 底部操作栏 */}
      <div className="form-footer">
        <Button onClick={() => guardLeave(() => navigate(`/doc-prd-library/detail?id=${doc.id}`))}>取消</Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>保存並生成新版本</Button>
      </div>
    </div>
  )
}
/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 公式编辑弹窗（Word「插入 → 公式」同构体验）。
 *
 * 三态共用同一份 LaTeX state，不产生第二数据源：
 * 1. 所见即所得：MathLive `<math-field>` web component（**动态导入**，阅读页 bundle 不加载）；
 * 2. LaTeX 源码：textarea + KaTeX 实时预览（开发读者直写源码，解析错误红字提示）；
 * 3. 内置模板：Word 同构预设公式菜单（圆的面积 / 勾股定理 / 二项式定理…），选定即整体替换
 *    当前公式内容，两个页签经同一 state 即时同步（视觉页签由同步 effect 推入 math-field）。
 *
 * 初始化时序（2026-12-06 修复）：antd Modal 的 children 是懒挂载——open 翻真的那个 commit
 * 里弹窗内容尚未进 DOM（rc-dialog 下一次 commit 才挂载），因此「import 就绪」与「挂载
 * math-field」必须拆成两段：import 只翻 mlReady 状态；math-field 的创建放在 mlReady 翻真
 * 之后的 layout effect 里，此时宿主机节点必然已提交。早先版本在 import 的 then 里同步捕获
 * hostRef，首开必得 null，表现为「首进视觉页签不可输入、切页签再回才恢复」。
 *
 * 虚拟键盘收口（同轮修复）：MathLive 0.111 的虚拟键盘面板是懒挂载单例，在弹窗嵌入上下文里
 * 实测不_mount（sink 恒空、window.mathvirtualKeyboard 不出现），裸坐标点击还会穿透到弹窗
 * footer / 遮罩（表现为「点键盘键却关窗并插入正文」）。本轮不依赖内置面板：弹窗自带
 * 符号/结构调色板（普通 DOM，点击只往共享 state 追加，天然收口在弹窗内），交互契约更可控；
 * 另设 maskClosable=false，关闭与保存只由「取消 / 確定」显式触发。
 *
 * math-field 托管方式（2026-12-06 崩溃修复）：**必须由 React 声明式渲染 <math-field>，
 * 不得再用 hostRef + replaceChildren 命令式塞入**。原先两段式挂载在切页签时会崩：React 卸载
 * 源碼分支的 <PrdFormula> 时节点已被摘走，removeChild 抛 NotFoundError → RouteErrorBoundary
 * 接管整页，未保存内容全丢（实测 源碼→所見即所得 来回 100% 复现）。取证结论：全仓唯一的
 * replaceChildren 调用点就在这里，而 mathlive/katex dist 内均无 replaceChildren，故宿主节点
 * 被错位复用是自家代码问题，不是第三方库行为。现在只持有 math-field 自身引用（写初值 / 推
 * 模板值 / 挂 input 监听），不碰它的任何兄弟与父级子树。
 *
 * 空串语义由调用方决定（PrdEdit：空串 ≡ 删除该公式块，保存前二次确认）。
 */
import { createElement, useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Button, Dropdown, Input, Modal, Segmented } from 'antd'
import { DownOutlined } from '@ant-design/icons'
import PrdFormula from './PrdFormula'

/** 内置公式模板（对应 Word 公式菜单「内置」区；只内置 KaTeX 已验证宏） */
const MATH_TEMPLATES: { key: string; label: string; latex: string }[] = [
  { key: 'circle', label: '圓的面積', latex: 'A = \\pi r^2' },
  { key: 'pythag', label: '勾股定理', latex: 'a^2 + b^2 = c^2' },
  { key: 'binomial', label: '二項式定理', latex: '(x + a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}' },
  { key: 'series', label: '和的展開式', latex: '(1 + x)^n = 1 + \\frac{nx}{1!} + \\frac{n(n-1)x^2}{2!} + \\cdots' },
  { key: 'limit', label: '極限', latex: '\\lim_{x \\to \\infty} \\left(1 + \\frac{1}{x}\\right)^{x} = e' },
  { key: 'matrix', label: '2×2 矩陣', latex: '\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}' },
  { key: 'discount', label: '折扣計算', latex: '\\text{實付} = \\text{原價} \\times \\frac{\\text{折扣}}{10}' },
  { key: 'root', label: '根式', latex: '\\sqrt[n]{x} = x^{\\frac{1}{n}}' },
]

/** 符号 / 结构调色板（Word 符号 Ribbon 同构）：点击只往共享 state 追加，
 *  两个页签即时同步；不依赖 MathLive 内置虚拟键盘面板（嵌入上下文懒挂载不可靠） */
const MATH_PALETTE: { group: string; items: { label: string; insert: string }[] }[] = [
  {
    group: '常用符号',
    items: [
      { label: 'π', insert: '\\pi ' }, { label: 'θ', insert: '\\theta ' }, { label: 'α', insert: '\\alpha ' },
      { label: 'β', insert: '\\beta ' }, { label: 'λ', insert: '\\lambda ' }, { label: 'μ', insert: '\\mu ' },
      { label: '∞', insert: '\\infty ' }, { label: '≠', insert: '\\neq ' }, { label: '≤', insert: '\\le ' },
      { label: '≥', insert: '\\ge ' }, { label: '≈', insert: '\\approx ' }, { label: '±', insert: '\\pm ' },
      { label: '×', insert: '\\times ' }, { label: '÷', insert: '\\div ' }, { label: '∂', insert: '\\partial ' },
      { label: '∈', insert: '\\in ' },
    ],
  },
  {
    group: '结构',
    items: [
      { label: '分式', insert: '\\frac{a}{b}' }, { label: '根式', insert: '\\sqrt{x}' }, { label: 'n 次根', insert: '\\sqrt[n]{x}' },
      { label: '上标', insert: 'x^{n}' }, { label: '下标', insert: 'x_{i}' }, { label: '求和', insert: '\\sum_{i=1}^{n} ' },
      { label: '积分', insert: '\\int_{a}^{b} ' }, { label: '极限', insert: '\\lim_{x \\to a} ' }, { label: '括号', insert: '\\left( \\right)' },
    ],
  },
]

/** MathLive 自定义元素的结构型（不静态 import mathlive 类型，保持懒加载边界） */
type MathFieldEl = HTMLElement & {
  value: string
  focus: () => void
}

interface PrdMathEditorProps {
  open: boolean
  /** 打开时的初始 LaTeX（编辑既有块传现值，新块传空串） */
  latex: string
  onCancel: () => void
  /** 确定：回传最终 LaTeX；空串语义由调用方处理（删除块） */
  onOk: (latex: string) => void
}

export default function PrdMathEditor({ open, latex, onCancel, onOk }: PrdMathEditorProps) {
  const [value, setValue] = useState(latex)
  const [mode, setMode] = useState<'visual' | 'source'>('visual')
  /** MathLive bundle 是否就绪：只由 import 翻真，挂载 math-field 由 layout effect 接力 */
  const [mlReady, setMlReady] = useState(false)
  const mfRef = useRef<MathFieldEl | null>(null)
  /** React 渲染的 <math-field> 自身引用（不再是宿主 div） */
  const hostElRef = useRef<MathFieldEl | null>(null)
  const valueRef = useRef(value)
  valueRef.current = value

  // 每次打开重置为初始值与所见即所得态（弹窗 destroyOnHidden，state 不跨次残留）
  useEffect(() => {
    if (open) {
      setValue(latex)
      setMode('visual')
      setMlReady(false)
    }
  }, [open, latex])

  /** 第一段：只负责把 MathLive bundle 拉就绪；不碰 DOM（此时弹窗 children 可能尚未挂载） */
  useEffect(() => {
    if (!open || mode !== 'visual') return undefined
    let alive = true
    void import('mathlive').then(() => {
      if (alive) setMlReady(true)
    })
    return () => {
      alive = false
    }
  }, [open, mode])

  /** math-field 由 React 渲染，本 effect 只补三件 React 做不了的事：写初值、挂 input 监听、聚焦。
   *  要点：自定义元素的 value 是 property 而非 attribute，故不能当 prop 传；只改 hostElRef 指向的节点本身，
   *  不再 replaceChildren，切页签时 React 自行卸载 <math-field>，不会出现「宿主被摘走」的二义性 */
  useLayoutEffect(() => {
    if (!open || mode !== 'visual' || !mlReady) return undefined
    const mf = hostElRef.current
    if (!mf) return undefined
    mfRef.current = mf
    if (mf.value !== valueRef.current) mf.value = valueRef.current
    const onInput = () => setValue(mf.value)
    mf.addEventListener('input', onInput)
    mf.focus()
    return () => {
      mf.removeEventListener('input', onInput)
      mfRef.current = null
    }
  }, [open, mode, mlReady])

  /** 源码页签 / 模板写入的 value 同步进已挂载的 math-field（不等值才推，避开 input 回环） */
  useEffect(() => {
    const mf = mfRef.current
    if (mf && mf.value !== value) mf.value = value
  }, [value, mode, open])

  /** 内置模板：整体替换当前公式内容（两个页签同一 state，即时同步）。
   *  不做光标位插入：模板语义是「用这条公式」，替换口径在视觉 / 源码两页签完全一致 */
  const applyTemplate = (key: string) => {
    const tpl = MATH_TEMPLATES.find(t => t.key === key)
    if (tpl) setValue(tpl.latex)
  }

  /** 调色板：追加到当前公式末尾（共享 state，两页签同步）；只改内容不触发关闭 / 插入 */
  const applyPalette = (insert: string) => setValue(prev => prev + insert)

  return (
    <Modal
      open={open}
      title="編輯公式"
      width={760}
      okText="確定"
      cancelText="取消"
      destroyOnHidden
      maskClosable={false}
      onCancel={onCancel}
      onOk={() => onOk(value)}
    >
      <div className="prdr-math-editor">
        <div className="prdr-math-editor-bar">
          <Segmented
            size="small"
            value={mode}
            onChange={v => setMode(v as 'visual' | 'source')}
            options={[
              { value: 'visual', label: '所見即所得' },
              { value: 'source', label: 'LaTeX 源碼' },
            ]}
          />
          <Dropdown
            trigger={['click']}
            menu={{
              items: MATH_TEMPLATES.map(t => ({ key: t.key, label: t.label })),
              onClick: ({ key }) => applyTemplate(key),
            }}
          >
            <Button size="small">內置公式 <DownOutlined className="prdr-add-caret" /></Button>
          </Dropdown>
          <span className="prdr-math-editor-tip">業務讀者用符號鍵盤點選；開發讀者可切源碼直寫 LaTeX</span>
        </div>
        {mode === 'visual' ? (
          <div className="prdr-math-visual">
            {!mlReady && <span className="prdr-math-loading">載入公式編輯器…</span>}
            {/* 自定义元素由 React 托管：mlReady 之前只留 loading 文案，避免未升级的裸标签闪一下 */}
            {mlReady
              ? createElement('math-field', { key: 'mf', ref: hostElRef as Ref<HTMLElement>, class: 'prdr-math-field' })
              : <div className="prdr-math-field-host" />}
          </div>
        ) : (
          <div className="prdr-math-source">
            <Input.TextArea
              rows={4}
              value={value}
              placeholder="LaTeX 源碼，如 A = \pi r^2"
              onChange={e => setValue(e.target.value)}
            />
            <div className="prdr-math-preview">
              <PrdFormula latex={value} display />
            </div>
          </div>
        )}
        <div className="prdr-math-palette">
          {MATH_PALETTE.map(g => (
            <div className="prdr-math-palette-group" key={g.group}>
              <span className="prdr-math-palette-title">{g.group}</span>
              <span className="prdr-math-palette-keys">
                {g.items.map(it => (
                  <button
                    key={it.label} type="button"
                    className="prdr-math-palette-key"
                    title={`追加 ${it.insert}`}
                    onClick={() => applyPalette(it.insert)}
                  >
                    {it.label}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}

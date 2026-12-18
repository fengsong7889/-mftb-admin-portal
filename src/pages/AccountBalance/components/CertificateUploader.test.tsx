/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * CertificateUploader 防复发单测（钉住 2026-12「选 1 张图显示 3 张」缺陷）。
 *
 * 缺陷机制：beforeUpload 校验通过返回 true 且 Upload 未配 action 时，antd 走默认
 * XHR 上传流，onChange 在一次选文件中被触发约 3 次（uploading→error→收尾），
 * 旧实现每次触发都往 files 追加一条，1 个文件变 3 张重复卡片。
 *
 * 钉住四件事：
 *  1. 选单个合法文件只入列一条，且 setFiles 恰好被调用一次、只带一条（摘掉
 *     LIST_IGNORE 阻断后旧路径会一次调用塞进 3 条，此断言必红）；
 *  2. 全程不发 XHR（正向断言的反证，证明上传流真的被阻断而非"碰巧没触发"）；
 *  3. 超限 / 非法格式文件被 message.error 拦截且 setFiles never 被调用；
 *  4. 「一次选择事件 = 恰好一次追加」不变式：重复选择是真实用户意图（rc-upload
 *     实测每次选择都重新分配 uid，组件内 uid 去重实际永不命中），应得 2 条；
 *     缺陷形态是单次选择被拆成多次追加，由用例 1 的「恰好一次」钉住。
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { message, type UploadFile } from 'antd'
import i18n from '@/i18n'
import CertificateUploader from './CertificateUploader'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

/** 受控宿主：复刻调用方（RechargeAdd 等）的 files/setFiles 状态所有权 */
function Harness({
  maxCount,
  initial = [],
  onSetFiles,
}: {
  maxCount?: number
  initial?: UploadFile[]
  /** 观察回调：内部仍走真实 setState，只旁录调用参数，不影响卡片入列 */
  onSetFiles?: (files: UploadFile[]) => void
}) {
  const [files, setFilesState] = useState<UploadFile[]>(initial)
  const setFiles = (next: UploadFile[]) => {
    onSetFiles?.(next)
    setFilesState(next)
  }
  return (
    <div>
      <CertificateUploader files={files} setFiles={setFiles} maxCount={maxCount} />
    </div>
  )
}

/** 造一个通过格式/大小校验的图片文件（size 用 defineProperty 覆盖，避免真造 4MB 字符串） */
function makeImage(name = 'contract.png', type = 'image/png', size = 1024): File {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

/** 取组件内部的原生文件输入框（Upload 渲染的 input[type=file]） */
function getUploadInput(): HTMLInputElement {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))
  expect(inputs).toHaveLength(1)
  return inputs[0]
}

/** 模拟一次「选择文件」：往原生 input 灌 files 并派发 change */
async function selectFiles(files: File[]): Promise<void> {
  const input = getUploadInput()
  await act(async () => {
    Object.defineProperty(input, 'files', { value: files, configurable: true })
    fireEvent.change(input, { target: { files } })
  })
}

let messageErrorSpy: ReturnType<typeof vi.spyOn>
let xhrOpenSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  messageErrorSpy = vi.spyOn(message, 'error').mockImplementation(() => ({}) as never)
  xhrOpenSpy = vi.spyOn(XMLHttpRequest.prototype, 'open')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CertificateUploader', () => {
  it('选单个合法图片：只入列一条、setFiles 恰好一次、全程零 XHR', async () => {
    const setFiles = vi.fn()
    render(<Harness onSetFiles={setFiles} />)
    await selectFiles([makeImage('contract.png')])

    // 卡片只出现 1 张（旧缺陷会出 3 张同名卡片）
    await waitFor(() => expect(setFiles).toHaveBeenCalledTimes(1))
    expect(setFiles).toHaveBeenCalledWith([{ uid: expect.any(String), name: 'contract.png' }])
    expect(screen.getAllByText('contract.png')).toHaveLength(1)
    // 反证：默认上传流真的被 LIST_IGNORE 阻断，而不是「碰巧没触发」
    expect(xhrOpenSpy).not.toHaveBeenCalled()
    expect(messageErrorSpy).not.toHaveBeenCalled()
  })

  it('超限文件（>5MB）：弹错拦截且不入库', async () => {
    const setFiles = vi.fn()
    render(<CertificateUploader files={[]} setFiles={setFiles} />)
    await selectFiles([makeImage('big.png', 'image/png', 6 * 1024 * 1024)])

    await waitFor(() => expect(messageErrorSpy).toHaveBeenCalledWith('文件大小不能超过 5MB'))
    expect(setFiles).not.toHaveBeenCalled()
    expect(screen.queryByText('big.png')).not.toBeInTheDocument()
    expect(xhrOpenSpy).not.toHaveBeenCalled()
  })

  it('非法格式文件（text/plain）：弹错拦截且不入库', async () => {
    const setFiles = vi.fn()
    render(<CertificateUploader files={[]} setFiles={setFiles} />)
    await selectFiles([makeImage('notes.txt', 'text/plain')])

    await waitFor(() => expect(messageErrorSpy).toHaveBeenCalledWith('只支持 PNG/JPG/PDF 格式'))
    expect(setFiles).not.toHaveBeenCalled()
    expect(screen.queryByText('notes.txt')).not.toBeInTheDocument()
  })

  it('两次独立选择同一文件：各算一次用户意图，得两条（一次选择=一次追加不变式）', async () => {
    // 实测：rc-upload 每次 change 都给文件重新分配 uid（rc-upload-<ts>-<n>），
    // 组件内 uid 去重只防同一 uid 重入；缺陷形态（单次选择多次追加）由
    // 用例 1 的 toHaveBeenCalledTimes(1) 钉死，这里钉住反向边界：真实二次
    // 选择不得被误拦（防止把去重改成按文件名拦截的过度修正）。
    render(<Harness />)
    await selectFiles([makeImage('same.png')])
    await waitFor(() => expect(screen.getAllByText('same.png')).toHaveLength(1))
    await selectFiles([makeImage('same.png')])
    await waitFor(() => expect(screen.getAllByText('same.png')).toHaveLength(2))
  })

  it('达 maxCount 上限后隐藏上传格子', async () => {
    render(<Harness maxCount={1} initial={[{ uid: 'u1', name: 'first.png' }]} />)
    expect(screen.getByText('first.png')).toBeInTheDocument()
    // 满额后不再渲染 input[type=file]，无法继续添加
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0)
  })
})

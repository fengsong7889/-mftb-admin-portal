/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GiftAdd from './GiftAdd'
import { applyGiftRecord } from '@/api/gift'

/** 本机审批记录的存储键（与 approvalStore 内部常量同值，此处不依赖它导出） */
const APPROVAL_STORAGE_KEY = 'mftb_approval_records'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split(':').pop() ?? key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/components/BrandTag', () => ({ default: ({ value }: { value: string }) => <span>brand:{value}</span> }))
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { name: '張三', empId: 'MF00002' }, hasPermission: () => true }),
}))
// 规则值全部回落默认（需审批 + 上限 365），页面提示与后端判定无关，后端才是裁决方
vi.mock('@/hooks/useSystemRules', () => ({ getSystemRuleValue: () => undefined }))
vi.mock('@/api/merchantGroup', () => ({
  fetchAllMerchantGroups: vi.fn().mockResolvedValue([
    { id: 7, groupCode: 'JT000007', groupName: '亞述集團' },
  ]),
}))
vi.mock('@/api/store', () => ({
  fetchStoresByGroup: vi.fn().mockResolvedValue([
    { id: 31, storeCode: 'MD000031', storeName: '澳門總店', brand: 'mFood' },
  ]),
}))
vi.mock('@/api/gift', () => ({
  applyGiftRecord: vi.fn().mockResolvedValue({ needApproval: true, flowNo: 'ZS202612250001' }),
  createGiftRecord: vi.fn(),
}))

/** 赠送模式：集团/门店/品牌/广告类型全部由 URL 预填，只剩数量、有效期、原因、凭证 */
const GIFT_MODE_URL = '/gift-add?mode=gift&group=7&store=31&brand=mFood&adType=new_store'

const fillAndSubmit = async () => {
  render(<MemoryRouter initialEntries={[GIFT_MODE_URL]}><GiftAdd /></MemoryRouter>)
  await waitFor(() => expect(screen.getByPlaceholderText('inputGiftDays')).toBeInTheDocument())
  fireEvent.change(screen.getByPlaceholderText('inputGiftDays'), { target: { value: '10' } })
  fireEvent.change(screen.getByPlaceholderText('inputValidDays'), { target: { value: '90' } })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '新店支持' } })
  // 凭证是必填项，beforeUpload 返回 false 表示只登记文件不真上传
  const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(fileInput, { target: { files: [new File(['x'], 'proof.png', { type: 'image/png' })] } })
  // Upload 的 fileList 要经一次 onChange 才回写到表单，否则凭证必填项永远校验不过
  await waitFor(() => expect(document.querySelector('.ant-upload-list-item')).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: /submitApply/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'confirmSubmit' }, { timeout: 3000 }))
}

describe('新增赠送提交链路', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(applyGiftRecord).mockClear()
  })

  it('必须调用后端申请接口，并带上集团/门店/广告类型', async () => {
    await fillAndSubmit()

    await waitFor(() => expect(applyGiftRecord).toHaveBeenCalledTimes(1))
    expect(applyGiftRecord).toHaveBeenCalledWith(expect.objectContaining({
      groupId: 7,
      storeId: 31,
      brand: 'mFood',
      adType: 'new_store',
      giftDays: 10,
      validDays: 90,
      reason: '新店支持',
    }))
  })

  /**
   * 生产事件 ZS202612250000 的回归锁：
   * 曾经把赠送审批写进提交人浏览器的 localStorage，生产库里根本没有这条流程，
   * 被指定的节点审批人在审批中心永远看不到。提交侧绝不允许再落本机审批记录。
   */
  it('绝不把赠送流程写进本机 localStorage', async () => {
    await fillAndSubmit()

    await waitFor(() => expect(applyGiftRecord).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem(APPROVAL_STORAGE_KEY)).toBeNull()
  })

  it('需审批时回显后端流程编号', async () => {
    vi.mocked(applyGiftRecord).mockResolvedValueOnce({ needApproval: true, flowNo: 'ZS202612250001' })

    await fillAndSubmit()

    expect(await screen.findByText('ZS202612250001')).toBeInTheDocument()
  })

  it('后端判定无需审批时不显示流程编号，改走直接入账文案', async () => {
    vi.mocked(applyGiftRecord).mockResolvedValueOnce({ needApproval: false, giftId: 'XDZS202612250000' })

    await fillAndSubmit()

    await waitFor(() => expect(screen.getByText('directSuccessTip')).toBeInTheDocument())
    expect(screen.queryByText('ZS202612250001')).not.toBeInTheDocument()
  })

  it('后端拒绝时不得假装提交成功', async () => {
    vi.mocked(applyGiftRecord).mockRejectedValueOnce(new Error('無權操作其它集團的數據'))

    await fillAndSubmit()

    expect(await screen.findByText('無權操作其它集團的數據')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('submitSuccess')).not.toBeInTheDocument())
  })
})

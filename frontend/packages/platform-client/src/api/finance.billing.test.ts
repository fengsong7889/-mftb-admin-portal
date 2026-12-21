/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('./request', () => ({ default: http, SILENT_HEADER: 'X-Request-Silent' }))
import { fetchFinAccounts, freezeFinAccount, parseFinAccounts, unfreezeFinAccount } from './finance'
import { parseMoneyView } from '../utils/money'
const row = { groupId: 'G1', groupName: '集團', brand: 'mFood', currencyCode: 'CNY', status: 'normal',
  virtualBalance: 10, actualBalance: 10, money: { currencyCode: 'CNY', amounts: { virtualBalance: '10.00', actualBalance: '10.00' } } }
const page = { records: [row], total: 1 }
beforeEach(() => vi.clearAllMocks())
describe('明确币种钱包契约', () => {
  it('金额字符串保留超出 Number 安全范围的分位和缺值', () => {
    expect(parseMoneyView({ currencyCode: 'CNY', amounts: { virtualBalance: '9007199254740993.21', actualBalance: null } }, 'CNY')
      .amounts.virtualBalance).toBe('9007199254740993.21')
  })
  it.each([12.34, '1e2', '12.345', '12', undefined])('拒绝非法金额 %s', amount => {
    expect(() => parseMoneyView({ currencyCode: 'CNY', amounts: { virtualBalance: amount } }, 'CNY')).toThrow('MONEY_VIEW_INVALID')
  })
  it('钱包列表每行与查询币种匹配，不能将旧 MOP 钱包重标 CNY', () => {
    expect(parseFinAccounts(page, 'CNY').records[0].money?.amounts.virtualBalance).toBe('10.00')
    expect(() => parseFinAccounts(page, 'MOP')).toThrow('FIN_ACCOUNTS_INVALID')
    expect(() => parseFinAccounts({ records: [{ ...row, money: { ...row.money, currencyCode: 'MOP' } }], total: 1 }, 'CNY')).toThrow('MONEY_VIEW_INVALID')
    expect(() => parseFinAccounts({ records: [row], total: -1 }, 'CNY')).toThrow('FIN_ACCOUNTS_INVALID')
  })
  it('读取显式捕获币种和 AbortSignal，不使用最新全局选择', async () => {
    http.get.mockResolvedValue(page)
    const signal = new AbortController().signal
    await fetchFinAccounts({ currencyCode: 'CNY', page: 1 }, signal)
    expect(http.get).toHaveBeenCalledWith('/fin/accounts', expect.objectContaining({ params: { currencyCode: 'CNY', page: 1 }, signal }))
  })
  it('冻结及解冻操作记录的原币种，并携带 v2 头；兼容旧调用', async () => {
    http.put.mockResolvedValue(undefined)
    await freezeFinAccount('G1', 'mFood', 'CNY')
    await unfreezeFinAccount('G1', 'mFood', 'CNY')
    expect(http.put).toHaveBeenNthCalledWith(1, '/fin/accounts/G1/freeze', null,
      { params: { brand: 'mFood', currencyCode: 'CNY' }, headers: { 'X-Request-Silent': '1', 'X-Billing-Contract': '2' } })
    expect(http.put).toHaveBeenNthCalledWith(2, '/fin/accounts/G1/unfreeze', null,
      { params: { brand: 'mFood', currencyCode: 'CNY' }, headers: { 'X-Request-Silent': '1', 'X-Billing-Contract': '2' } })
    await freezeFinAccount('G1', 'mFood')
    expect(http.put).toHaveBeenLastCalledWith('/fin/accounts/G1/freeze', null,
      { params: { brand: 'mFood' }, headers: { 'X-Request-Silent': '1' } })
  })
})

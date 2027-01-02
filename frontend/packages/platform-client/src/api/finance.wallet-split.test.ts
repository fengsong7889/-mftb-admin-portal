/**
 * Copyright (c) 2027 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 钱包「实收／赠送」拆分口径单测。
 *
 * 这条口径是商家界面三处「实收剩余／赠送剩余」的唯一来源，等价关系必须成立：
 * 实收剩余 = 账户实收余额，赠送剩余 = 虚拟余额 − 实收余额
 * （对应充值链路「虚拟账户充值 − 实收账户充值 = 赠送金额」，消耗按批次实收比例同步扣两侧）。
 * 断言重点放在「取不到时返回 null」——不能把缺字段画成 0 实收／全额赠送。
 */
import { describe, expect, it } from 'vitest'
import { splitActualGift, splitWalletBalance, type FinAccountBalance } from './finance'

const wallet = (overrides: Partial<FinAccountBalance>): FinAccountBalance => ({
  groupId: 'G1', brand: 'mFood', exists: true, virtualBalance: 0, ...overrides,
})

describe('splitWalletBalance 实收／赠送拆分', () => {
  it('实收取账户实收余额，赠送取虚拟减实收，两数相加回到虚拟总额', () => {
    const split = splitWalletBalance(wallet({ virtualBalance: 49041.93, actualBalance: 30000 }))
    expect(split).toEqual({ actual: 30000, gift: 19041.93 })
    expect(split!.actual + split!.gift).toBeCloseTo(49041.93, 2)
  })

  it('浮点尾差归一到两位小数（12345.67 − 9876.54 不得漏出 2469.1300000000001）', () => {
    expect(splitWalletBalance(wallet({ virtualBalance: 12345.67, actualBalance: 9876.54 })))
      .toEqual({ actual: 9876.54, gift: 2469.13 })
  })

  it('未开实收的钱包（纯赠送充值）：实收 0、赠送即全额', () => {
    expect(splitWalletBalance(wallet({ virtualBalance: 800, actualBalance: 0 })))
      .toEqual({ actual: 0, gift: 800 })
  })

  it('余额字符串（后端 MoneyView 精度保留）按数值解析后仍成立', () => {
    expect(splitWalletBalance(wallet({ virtualBalance: '1000.00' as unknown as number, actualBalance: '600.00' as unknown as number })))
      .toEqual({ actual: 600, gift: 400 })
  })

  /** 旧版本后端 / 无权限降级：缺实收字段只能判为口径不可用，界面据此显示 -- */
  it.each([
    ['余额为空', null],
    ['缺实收字段', wallet({ virtualBalance: 1000 })],
    ['实收字段为 null', wallet({ virtualBalance: 1000, actualBalance: null as unknown as number })],
    ['虚拟余额不可解析', wallet({ virtualBalance: undefined as unknown as number, actualBalance: 600 })],
    ['金额为 NaN', wallet({ virtualBalance: 1000, actualBalance: Number.NaN })],
  ])('%s：返回 null，不伪造 0 实收／全额赠送', (_case, balance) => {
    expect(splitWalletBalance(balance)).toBeNull()
  })

  it('人工修账造成实收倒挂时赠送按 0 呈现，不给商户看负数额度', () => {
    expect(splitWalletBalance(wallet({ virtualBalance: 100, actualBalance: 300 })))
      .toEqual({ actual: 300, gift: 0 })
  })
})

describe('splitActualGift 通用实收／赠送拆分', () => {
  it('区间入账同样满足「入账 = 实收 + 赠送」', () => {
    expect(splitActualGift(120.5, 40.5)).toEqual({ actual: 40.5, gift: 80 })
  })

  /** 真零与「取不到」是两种口径：actual=0 是合法值（该区间全部来自赠送），不得当成缺字段显示 -- */
  it('实收为 0 时赠送即全额，不会被当成缺字段', () => {
    expect(splitActualGift(600, 0)).toEqual({ actual: 0, gift: 600 })
  })

  it('支出侧同口径：实收扣减 + 赠送扣减 = 支出，缺 actual 返回 null', () => {
    expect(splitActualGift(200, 120)).toEqual({ actual: 120, gift: 80 })
    expect(splitActualGift(200, undefined)).toBeNull()
    expect(splitActualGift(undefined, 0)).toBeNull()
  })
})

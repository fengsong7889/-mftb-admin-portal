/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { InputNumber } from 'antd'
import type { CurrencyMetadata } from '@mftb/contracts/money'

/** 字符串金额输入只作 UX 校验；服务端必须用 BigDecimal 重验精度、范围和币种。 */
export default function MoneyAmountInput({ value, onChange, currency, disabled = false }: {
  value?: string | null
  onChange?: (value: string | null) => void
  currency: CurrencyMetadata | null | undefined
  disabled?: boolean
}) {
  return <InputNumber<string> stringMode value={value} onChange={onChange} min="0" precision={2}
    suffix={currency?.symbol ?? '--'} disabled={disabled || !currency?.enabled || currency.minorUnit !== 2}
    style={{ width: '100%' }} />
}

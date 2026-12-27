/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import type { ReactNode } from 'react'
import { WalletOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import AdPromotionBalanceLabel from './AdPromotionBalanceLabel'

interface AdPromotionBalanceNoteProps {
  /** 推广金余额展示文本（未取到时传 '--'；不传则不展示推广金行，如新店广告） */
  amount?: string
  /** 同区块附加余额行（如新店广告的剩余赠送天数） */
  children?: ReactNode
}

/**
 * 确认订单内的「我的賬戶餘額」辅助区。
 * 与本次应付结算明细视觉分离并弱化展示，避免余额数字被误读为需额外支付。
 */
export default function AdPromotionBalanceNote({ amount, children }: AdPromotionBalanceNoteProps) {
  const { t } = useTranslation('adSales')
  return (
    <div className="ap-sheet-balance-note">
      <div className="ap-sheet-balance-head">
        <WalletOutlined />
        <span>{t('accountBalanceTitle')}</span>
      </div>
      <div className="ap-sheet-balance-body">
        {amount && (
          <div className="ap-sheet-balance-row">
            <span><AdPromotionBalanceLabel /></span>
            <b>{amount}</b>
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { useTranslation } from 'react-i18next'

/** 后台与 APP 的结算余额共用文案，语言切换时即时更新。 */
export default function AdPromotionBalanceLabel() {
  const { t } = useTranslation('adSales')
  return <>{t('promoBalance')}</>
}

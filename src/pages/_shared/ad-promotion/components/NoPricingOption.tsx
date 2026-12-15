/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Empty } from 'antd'
import { useTranslation } from 'react-i18next'

/**
 * 購買頁「廣告名稱」下拉的空態（2026-12-15 用戶口徑）。
 * <p>
 * 業務頻道候選已改為「本入口允許的全部頻道」，品牌沒有配置定價時頻道照樣可選；
 * 因此「選不到廣告名稱」必須明確說成「還沒配定價」，否則用戶會把空下拉當成系統故障。
 *
 * @param channelSelected 是否已選業務頻道（未選時提示先選頻道，而不是提示去配定價）
 */
export default function NoPricingOption({ channelSelected }: { channelSelected: boolean }) {
  const { t } = useTranslation('adSales')
  return (
    <div style={{ padding: '8px 12px 12px', textAlign: 'center' }}>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
            {channelSelected
              ? t('noPricingTitle', { defaultValue: '暂无定价' })
              : t('channelRequired')}
          </span>
        }
      />
      {channelSelected && (
        <div style={{ marginTop: 4, fontSize: 12, lineHeight: 1.6, color: 'var(--text-3)' }}>
          {t('noPricingHint', {
            defaultValue: '该品牌在此频道尚未配置定价，请先在「销售定价」完成配置后再选购',
          })}
        </div>
      )}
    </div>
  )
}

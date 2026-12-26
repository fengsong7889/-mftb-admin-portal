/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { Button } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import NoRefundBadge from '../../AdSales/NoRefundBadge'
import AdRefundNotice, { type AdRefundNoticeProps } from './AdRefundNotice'

/** 后台选购模块标题：禁退保留警示徽章，可退提供点击式说明，与支付弹窗同一份规则。 */
export default function AdRefundEntry(props: Omit<AdRefundNoticeProps, 'variant'>) {
  if (props.refundEnabled === false || props.refundEnabled === 2) return <NoRefundBadge />
  if (props.mode !== 'newStore' && props.refundEnabled !== true && props.refundEnabled !== 1) return null
  return <HelpPopover title="退款說明" ariaLabel="退款說明" placement="bottomRight"
    content={<AdRefundNotice {...props} />}>
    <Button type="link" size="small" icon={<InfoCircleOutlined />} aria-label="退款說明">退款說明</Button>
  </HelpPopover>
}

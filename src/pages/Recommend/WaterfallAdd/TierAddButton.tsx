/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

import type { ReactNode } from 'react'
import { Button } from 'antd'
import { PlusOutlined } from '@ant-design/icons'

interface TierAddButtonProps {
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}

/** 销售定价页统一的梯度/阶梯新增入口：模块底部整行虚线按钮。 */
export default function TierAddButton({ onClick, disabled, children }: TierAddButtonProps) {
  return (
    <Button
      type="dashed"
      icon={<PlusOutlined />}
      onClick={onClick}
      disabled={disabled}
      style={{
        width: '100%',
        marginTop: 12,
        borderRadius: 6,
        borderColor: 'var(--border-1)',
        color: 'var(--text-2)',
      }}
    >
      {children}
    </Button>
  )
}

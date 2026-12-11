/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState } from 'react'
import { Button, ConfigProvider, Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import { CalculatorOutlined } from '@ant-design/icons'
import ReturnPreview from './ReturnPreview'
import type { PreviewBinding, PrototypeValues } from './prototype'
import { useTagDecayPolicy } from '../TagDecaySettings/store'

/** 与投流试算一致：只读详情仍可试算，弹窗关闭卸载且不改表单。 */
export default function SimilarTrialButton({ values, binding, columns, disabled = false }: {
  values: PrototypeValues; binding: PreviewBinding; columns?: 1 | 2; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const { policy, loadState } = useTagDecayPolicy()
  const { t } = useTranslation()
  return <>
    <Button type="link" size="small" disabled={disabled || loadState !== 'ready'} aria-label={t('recommend.similar.trial.aria', { defaultValue: '相似推薦試算' })} icon={<CalculatorOutlined aria-hidden />} onClick={() => setOpen(true)}>{t('recommend.similar.trial.button', { defaultValue: '試算' })}</Button>
    {/* 高度与「公式與算例」弹层一致（min(72vh, 760px)）：兩個入口等高，內容裝不下時在彈窗內滾動。 */}
    <Modal open={open} title={t('recommend.similar.trial.aria', { defaultValue: '相似推薦試算' })} onCancel={() => setOpen(false)} footer={null} width={960} destroyOnClose
      styles={{ body: { maxHeight: 'min(72vh, 760px)', overflowY: 'auto' } }}>
      <ConfigProvider componentDisabled={false}>
        {open && loadState !== 'ready' && <p>{t('recommend.tagDecay.loadRequired')}</p>}
        {open && loadState === 'ready' && <div className="traffic-trial similar-prototype__trial-modal">
          <p className="traffic-config__hint">{t('recommend.similar.trial.note', { revision: policy.revision })}</p>
          <ReturnPreview key={policy.revision} values={values} binding={binding} columns={columns} />
        </div>}
      </ConfigProvider>
    </Modal>
  </>
}

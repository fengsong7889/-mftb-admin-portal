/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Form, Select } from 'antd'
import { ClockCircleOutlined, ThunderboltOutlined, ShopOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import MerchantStatusFields, { ConsistencyCheckField } from '../AlgorithmForm/MerchantStatusFields'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'

/** 门店星星版本化分区：营业状态 / 一致性校验 / 曝光策略（合同固定随机，与后端 storeRules 校验一致）。 */
export default function StoreStarSections({ readOnly }: { readOnly: boolean }) {
  const { t } = useTranslation()
  return <>
    <AlgorithmSection title={t('recommend.starStore.statusTitle')} icon={<ShopOutlined />} tone="info" readOnly={readOnly}
      extra={<HelpPopover title={t('recommend.starStore.statusHelpTitle')} ariaLabel={t('recommend.starStore.statusHelpTitle')}
        content={t('recommend.starStore.statusHelp')} />}>
      <MerchantStatusFields readOnly={readOnly} />
    </AlgorithmSection>

    <AlgorithmSection title={t('recommend.starStore.checkTitle')} icon={<ClockCircleOutlined />} tone="info" readOnly={readOnly}>
      <ConsistencyCheckField readOnly={readOnly} />
    </AlgorithmSection>

    <AlgorithmSection title={t('recommend.starStore.strategyTitle')} icon={<ThunderboltOutlined />} readOnly={readOnly}>
      <Form.Item name="merchantExposureStrategy" label={t('recommend.starStore.strategyLabel')}>
        <Select disabled options={[{ value: 'random', label: t('recommend.randomCalc') }]} />
      </Form.Item>
      <p className="group-buy-star-config__hint">{t('recommend.starStore.strategyNote')}</p>
    </AlgorithmSection>
  </>
}

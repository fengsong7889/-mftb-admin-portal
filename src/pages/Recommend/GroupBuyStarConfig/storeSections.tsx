/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Form, Select } from 'antd'
import { ClockCircleOutlined, ShopOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import MerchantStatusFields, { ConsistencyCheckField } from '../AlgorithmForm/MerchantStatusFields'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import FormulaExamples, { RandomExposureFormulaContent } from '../AlgorithmForm/FormulaExamples'

/** 门店星星版本化分区：商家资格与展示状态 / 一致性校验 / 算法策略（曝光策略合同固定随机，与后端 storeRules 校验一致）。 */
export default function StoreStarSections({ readOnly }: { readOnly: boolean }) {
  const { t } = useTranslation()
  return <>
    <AlgorithmSection title={t('recommend.starStore.qualificationTitle', { defaultValue: '商家资格与展示状态' })} icon={<ShopOutlined />} tone="info" readOnly={readOnly}
      extra={<HelpPopover title={t('recommend.starStore.qualificationHelpTitle', { defaultValue: '门店资格与展示状态说明' })} ariaLabel={t('recommend.starStore.qualificationHelpTitle', { defaultValue: '门店资格与展示状态说明' })}
        content={t('recommend.starStore.qualificationHelp', { defaultValue: '门店状态含待签约、营业中、休息中、已下架：待签约与已下架由平台统一裁决、强制不展示；营业中固定纳入；休息中默认不纳入，可手动开启。爆单与打烊不适用于门店推广，保存时固定关闭。' })} />}>
      <MerchantStatusFields readOnly={readOnly} variant="store" />
    </AlgorithmSection>

    <AlgorithmSection title={t('recommend.starStore.checkTitle')} icon={<ClockCircleOutlined />} tone="info" readOnly={readOnly}>
      <ConsistencyCheckField readOnly={readOnly} />
    </AlgorithmSection>

    {/* 与美食外卖无敌星星新增页底部同构：模块名「算法策略」、字段「商家曝光策略」、选项「随机计算」，
        文案与键全部复用 recommend.algoStrategy / merchantExposureLabel / randomCalc / randomStrategyDesc。
        门店曝光策略合同固定 random 且控件禁用，故说明框无需条件渲染（避免首帧取值为空时说明闪失）。 */}
    <AlgorithmSection title={t('recommend.algoStrategy')} readOnly={readOnly}>
      <div>
        <div className="algorithm-fields algorithm-fields--compact">
          <Form.Item name="merchantExposureStrategy" label={t('recommend.merchantExposureLabel')}>
            <Select
              placeholder={t('recommend.selectPlaceholder')}
              style={{ width: '100%', maxWidth: 360 }}
              options={[{ label: t('recommend.randomCalc'), value: 'random' }]}
              disabled
            />
          </Form.Item>
        </div>
        <div className="algorithm-form__note">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
              {t('recommend.randomStrategyDesc')}
            </span>
          </div>
        </div>
        {/* 随机计算无打分公式，此入口只讲抽样口径与概率算例；三处界面共用同一份内容。 */}
        <FormulaExamples title={t('recommend.randomCalc')}><RandomExposureFormulaContent /></FormulaExamples>
      </div>
    </AlgorithmSection>
  </>
}

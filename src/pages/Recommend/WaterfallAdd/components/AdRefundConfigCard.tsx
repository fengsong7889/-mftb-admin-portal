/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

import { Button, InputNumber, Radio, Switch, Table, message } from 'antd'
import { useTranslation } from 'react-i18next'
import { SettingOutlined, InfoCircleOutlined } from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import type { CancelFeeRule } from './shared'
import AdRefundTrial from './AdRefundTrial'
import TierAddButton from '../TierAddButton'
import './AdRefundConfigCard.css'

/** 推广中退款截止条件类型 */
export type InProgressCutoffType = 'NONE' | 'MIN_REMAIN_UNITS'

/** 广告预设类型：用于区分计量单位、默认参数和试算口径 */
export type RefundAdPreset = 'revive' | 'star' | 'hot' | 'signboard' | 'timeslot' | 'traffic'

/** 新版退款配置草稿状态（第一阶段前端交互态；第二阶段随定价快照落库） */
export interface RefundPolicyDraft {
  /** 是否允许推广中部分退款（false = 仅推广前可退；true = 推广前与推广中均可退） */
  inProgressRefundEnabled: boolean
  /** 推广中截止条件 */
  inProgressCutoffType: InProgressCutoffType
  /** 剩余未投放量 >= M 时可退（天 / 时段 / 曝光） */
  minRemainUnits: number
  /** 推广中未消耗付费本金的扣费比例（0–100），保留投流页既有字段绑定。 */
  inProgressFeePercent: number
}

/** 按广告类型生成符合 PRD 推荐模板的默认退款策略 */
export function createDefaultRefundPolicy(preset: RefundAdPreset): RefundPolicyDraft {
  const isSlot = preset === 'star' || preset === 'timeslot'
  const isTraffic = preset === 'traffic'
  return {
    inProgressRefundEnabled: true,
    inProgressCutoffType: 'MIN_REMAIN_UNITS',
    minRemainUnits: isTraffic ? 100 : isSlot && preset === 'star' ? 2 : 1,
    inProgressFeePercent: isTraffic ? 10 : preset === 'star' ? 20 : 15,
  }
}

export interface AdRefundConfigCardProps {
  /** 广告类型预设 */
  preset: RefundAdPreset
  /** 是否允许退款总开关 */
  refundEnabled: boolean
  onRefundEnabledChange: (enabled: boolean) => void
  /** 推广前取消梯度：正数天数对应起投前 N×24 小时；先判定未起投，复用页面字段。 */
  preStartRules?: CancelFeeRule[]
  onPreStartRulesChange?: (rules: CancelFeeRule[]) => void
  /** 扩展退款策略配置 */
  policy: RefundPolicyDraft
  onPolicyChange: (next: RefundPolicyDraft) => void
  /** 当前定价页是否已开启多天/多时段/档位折扣 */
  hasDiscount?: boolean
  /** 人气商家每份赠送天数的现金抵扣上限；只用于卡片说明与前端试算。 */
  giftCashValue?: number
  /** 详情只读模式 */
  disabled?: boolean
}

/**
 * 销售定价统一「订单退款与扣费规则配置」卡片（方案 A：准入与截止 → 扣费规则 → 折扣与混合支付）
 */
export default function AdRefundConfigCard({
  preset,
  refundEnabled,
  onRefundEnabledChange,
  preStartRules = [],
  onPreStartRulesChange,
  policy,
  onPolicyChange,
  hasDiscount = false,
  // 2026-12-28 暂时停用「赠送天数现金价值」折算：不向下层透传，prop 定义保留在
  // AdRefundConfigCardProps 里，恢复时只需重新 destructuring 并把 giftCashValue={0} 换回本变量。
  disabled = false,
}: AdRefundConfigCardProps) {
  const { t } = useTranslation()
  const isTraffic = preset === 'traffic'
  const isHot = preset === 'hot'
  const isSlot = preset === 'star' || preset === 'timeslot'
  const unitLabel = isTraffic ? '次曝光' : isSlot ? '個時段' : '天'
  const supportsGift = ['revive', 'hot', 'signboard', 'traffic'].includes(preset)
  const giftUnitLabel = isTraffic ? '贈送曝光' : '贈送天數'

  const updatePolicy = (patch: Partial<RefundPolicyDraft>) => {
    onPolicyChange({ ...policy, ...patch })
  }

  /** 仅改变当前界面范围，不覆盖隐藏的推广中参数或历史成交快照。 */
  const handleRefundScopeChange = (allowInProgress: boolean) => {
    updatePolicy({ inProgressRefundEnabled: allowInProgress })
  }

  /** 先判断是否到达首次起投时刻；仅未起投且剩余时间为正时匹配推广前梯度。 */
  const renderTierTable = (rules: CancelFeeRule[], onChange: (next: CancelFeeRule[]) => void) => {
    const hasInvalidDay = rules.some(rule => !Number.isInteger(rule.maxDays) || rule.maxDays < 1)
    const handleAddTier = () => {
      const nextId = rules.length > 0 ? Math.max(...rules.map(r => r.id)) + 1 : 1
      const lastMax = Math.max(1, rules[rules.length - 1]?.maxDays ?? 1)
      if (lastMax >= 999) {
        message.warning('最大剩餘天數已達 999 天，請先調整現有梯度')
        return
      }
      onChange([...rules, { id: nextId, maxDays: Math.min(999, lastMax + 2), feePercent: 20 }])
    }
    return (
      <div className="ad-refund-card__tier-wrap">
        <div className="ad-refund-card__tier-table">
          <Table
            rowKey="id"
            dataSource={rules}
            pagination={false}
            bordered
            size="small"
            scroll={{ x: 740 }}
            columns={[
              {
                title: '尚未起投，距首次開始時間',
                dataIndex: 'maxDays',
                width: 260,
                render: (_: unknown, record: CancelFeeRule) => (
                  <div className="ad-refund-card__tier-cell">
                    <span className="ad-refund-card__tier-prefix">距首次投放 ≤</span>
                    <InputNumber
                      disabled={disabled}
                      min={1}
                      max={999}
                      precision={0}
                      value={record.maxDays < 1 ? undefined : record.maxDays}
                      status={record.maxDays < 1 ? 'error' : undefined}
                      placeholder="至少 1 天"
                      onChange={val => onChange(rules.map(r => (r.id === record.id ? { ...r, maxDays: val ?? 1 } : r)))}
                      addonAfter="天內"
                      aria-label={`第 ${rules.indexOf(record) + 1} 梯度距首次投放天數`}
                      style={{ flex: 1 }}
                    />
                  </div>
                ),
              },
              {
                title: '扣費比例（手續費/違約金）',
                dataIndex: 'feePercent',
                width: 280,
                render: (_: unknown, record: CancelFeeRule) => {
                  const fee = Math.min(100, Math.max(0, record.feePercent ?? 0))
                  const actualRefundPct = 100 - fee
                  return (
                    <div className="ad-refund-card__tier-cell">
                      <InputNumber
                        disabled={disabled}
                        min={0}
                        max={100}
                        precision={0}
                        value={fee}
                        onChange={val => onChange(rules.map(r => (r.id === record.id ? { ...r, feePercent: val ?? 0 } : r)))}
                        addonAfter="%"
                        style={{ width: 120 }}
                      />
                      <span className={`ad-refund-card__actual-badge${actualRefundPct === 0 ? ' ad-refund-card__actual-badge--zero' : ''}`}>
                        扣 {fee}%，實退 {actualRefundPct}%
                      </span>
                    </div>
                  )
                },
              },
              {
                title: '操作',
                width: 140,
                align: 'center' as const,
                render: (_: unknown, record: CancelFeeRule) => {
                  if (disabled) return <span style={{ color: 'var(--text-4)' }}>—</span>
                  return (
                    <Button
                      type="link"
                      size="small"
                      danger
                      onClick={() => {
                        if (rules.length <= 1) {
                          message.warning('至少保留一條扣費梯度規則')
                          return
                        }
                        onChange(rules.filter(r => r.id !== record.id))
                      }}
                    >
                      刪除
                    </Button>
                  )
                },
              },
            ]}
          />
          {!disabled && (
            <TierAddButton onClick={handleAddTier}>{t('recommend.addTier')}</TierAddButton>
          )}
        </div>
        {hasInvalidDay && (
          <div className="ad-refund-card__radio-desc" style={{ color: 'var(--danger)' }}>
            原配置存在 0 天或無效梯度，請改為至少 1 天或刪除；不會自動改寫原扣費標準，修正前暫停推廣前試算。
          </div>
        )}
        <div className="ad-refund-card__radio-desc">
          1 天內＝尚未起投且距首次開始時間不超過 24 小時，3 天內＝不超過 72 小時。
          先判斷是否已開始投放，只有尚未起投才按梯度升序匹配首條，整單使用同一比例；超出最大時長免手續費。
          到達首次開始時間即切換推廣中標準，不再匹配此表。
        </div>
      </div>
    )
  }

  const renderInProgressFee = () => (
    <div className="ad-refund-card__form-rows">
      <div className="ad-refund-card__inline-group">
        <span>未消耗付費本金扣費</span>
        <InputNumber disabled={disabled} min={0} max={100} precision={0}
          value={policy.inProgressFeePercent}
          onChange={value => updatePolicy({ inProgressFeePercent: value ?? 0 })}
          aria-label="推廣中退款扣費比例" addonAfter="%" style={{ width: 160 }} />
        <span className={`ad-refund-card__actual-badge${policy.inProgressFeePercent >= 100 ? ' ad-refund-card__actual-badge--zero' : ''}`}>
          實退剩餘付費本金的 {100 - Math.min(100, Math.max(0, policy.inProgressFeePercent))}%
        </span>
      </div>
      <span className="ad-refund-card__radio-desc">
        到達或超過首次投放開始時間後，只按本標準結算未消耗付費本金，不再匹配推廣前梯度；已消耗部分不退。
        投流廣告尚無曝光消耗時仍按 0 消耗取消免手續費。
      </span>
    </div>
  )

  return (
    <div className="ad-refund-card">
      {/* 标题行 */}
      <div className="ad-refund-card__header">
        <div className="ad-refund-card__icon-box">
          <SettingOutlined className="ad-refund-card__icon" />
        </div>
        <span className="ad-refund-card__title">訂單退款與扣費規則配置</span>
        {/* 2026-12-28 暂时停用「赠送天数现金价值」折算：试算固定传 0，下层 coverGiftDay 自然短路为
            “1 天抵 1 天”，supplementPerDay 归零，与后端报价口径一致；恢复时把下方 giftCashValue={0}
            换回 giftCashValue={giftCashValue} 即可，prop 签名保持不变。 */}
        <AdRefundTrial
          preset={preset}
          refundEnabled={refundEnabled}
          preStartRules={preStartRules}
          policy={policy}
          hasDiscount={hasDiscount}
          giftCashValue={0}
        />
        <HelpPopover
          title="退款金額如何計算"
          ariaLabel="查看退款計算規則說明"
          content={[
            { label: '比例含義', body: '填寫的是扣費比例，而非退款比例。例如扣費 20% 即退回可退付費本金的 80%。推廣前按距首次投放日匹配取消梯度，推廣中按剩餘付費本金扣費。', tone: 'info' },
            { label: '起投時間邊界', body: '先比較退款時間與首次投放開始時間：開始前只匹配取消梯度，到達或超過開始時間只使用推廣中標準。不能用日曆日期相減的「剩餘 0 天」判斷；1 天內表示起投前 24 小時內。僅有日期的日計費廣告以投放日 00:00 為界；時段廣告以首個時段開始時間為界。投流未起投／0 曝光消耗取消免手續費。', tone: 'info' },
            { label: '結算順序', body: isHot
              ? '先消耗全額付費日，再消耗贈送抵扣日（1 天抵 1 天，已停用「現金價值上限」）。每份贈送對應一個推廣日，抵扣額＝該日折後價 × 1，不集中兌換小數推廣天數。退款包含未投放全額付費日与赠送日对应的折后价，未消耗贈送按原效期回補。'
              : '① 判定是否已起投並校驗退款範圍與剩餘量門檻 → ② 保留基礎成交單價，按保留購買量重算數量優惠 → ③ 付費優先消耗，核算未消耗付費本金並扣費。未消耗贈送按原有效期回補，不折現。', tone: 'neutral' },
            { label: '責任區分', body: '本區配置商家主動退訂規則。平台未履約、依法應退等情形另行核驗，不因商家退款開關關閉而被排除。', tone: 'warn' },
          ]}
        />
        <span className="ad-refund-card__subtitle">
          {isTraffic
            ? '按未消耗曝光結算；歷史訂單以成交快照為準'
            : '推廣前按首次投放日，推廣中按剩餘付費本金；歷史訂單以成交快照為準'}
        </span>
        <div className="ad-refund-card__divider" />
        <div className="ad-refund-card__switch-wrap">
          <span className={`ad-refund-card__switch-label${refundEnabled ? ' ad-refund-card__switch-label--on' : ''}`}>
            {refundEnabled ? '允許退款' : '不允許退款'}
          </span>
          <Switch
            size="small"
            checked={refundEnabled}
            disabled={disabled}
            aria-label="允許商家主動退款"
            onChange={onRefundEnabledChange}
          />
        </div>
      </div>

      {!refundEnabled ? (
        <div className="ad-refund-card__disabled-box">
          不支持商家主動退訂。平台未履約或依法應退的情形仍須另行核驗處理；購買前應向商家顯著提示退訂規則。
        </div>
      ) : (
        <div className="ad-refund-card__body">
          {/* ── 模块 1：退款准入与截止条件 ── */}
          <div className="ad-refund-card__section">
            <div className="ad-refund-card__section-head">
              <div className="ad-refund-card__section-title-group">
                <span className="ad-refund-card__step-badge">1</span>
                <span className="ad-refund-card__section-title">退款准入與截止條件</span>
                <span className="ad-refund-card__section-desc">（定義允許商家發起退款的時機與門檻）</span>
              </div>
            </div>

            <div className="ad-refund-card__form-rows">
              {/* 单点互斥范围选择，彻底取代双开关 */}
              <div className="ad-refund-card__row">
                <span className="ad-refund-card__row-label">允許退款範圍：</span>
                <div className="ad-refund-card__row-control">
                  <Radio.Group
                    disabled={disabled}
                    value={policy.inProgressRefundEnabled ? 'ALL' : 'PRE_ONLY'}
                    onChange={e => handleRefundScopeChange(e.target.value === 'ALL')}
                    optionType="button"
                    buttonStyle="solid"
                  >
                    <Radio.Button value="PRE_ONLY">僅推廣前可退</Radio.Button>
                    <Radio.Button value="ALL">推廣前與推廣中均可退</Radio.Button>
                  </Radio.Group>
                  <span className="ad-refund-card__radio-desc">
                    {policy.inProgressRefundEnabled
                      ? isTraffic
                        ? '預約起投前/0 消耗可全額取消；產生曝光消耗後，符合剩餘量門檻時可退還未消耗付費本金。'
                        : '訂單開始投放前可整單取消；開始投放後僅退還未開始的剩餘排期，已投放部分不退。'
                      : '僅在訂單尚未開始任何投放（狀態為「待推廣」）前支持取消；一旦開始投放即禁止退款。'}
                  </span>
                </div>
              </div>

              {/* 仅在允许推广中退款时展示截止条件 */}
              {policy.inProgressRefundEnabled && (
                <div className="ad-refund-card__row">
                  <span className="ad-refund-card__row-label">推廣中截止條件：</span>
                  <div className="ad-refund-card__row-control">
                    <Radio.Group
                      disabled={disabled}
                      value={policy.inProgressCutoffType}
                      onChange={e => updatePolicy({ inProgressCutoffType: e.target.value })}
                      optionType="button"
                      buttonStyle="solid"
                    >
                      <Radio.Button value="NONE">不限制</Radio.Button>
                      <Radio.Button value="MIN_REMAIN_UNITS">按剩餘量門檻</Radio.Button>
                    </Radio.Group>

                    {policy.inProgressCutoffType === 'MIN_REMAIN_UNITS' && (
                      <div className="ad-refund-card__inline-group">
                        <span style={{ fontSize: 13, color: 'var(--text-2)' }}>剩餘未投放 ≥</span>
                        <InputNumber
                          disabled={disabled}
                          min={1}
                          max={isTraffic ? 10000000 : 365}
                          precision={0}
                          value={policy.minRemainUnits}
                          onChange={val => updatePolicy({ minRemainUnits: val ?? 1 })}
                          addonAfter={unitLabel}
                          style={{ width: isTraffic ? 200 : 180 }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ── 模块 2：扣费规则（手续费 / 违约金） ── */}
          <div className="ad-refund-card__section">
            <div className="ad-refund-card__section-head">
              <div className="ad-refund-card__section-title-group">
                <span className="ad-refund-card__step-badge">2</span>
                <span className="ad-refund-card__section-title">扣費規則（手續費 / 違約金）</span>
                <span className="ad-refund-card__section-desc">（推廣前取消標準與推廣中退款標準分別生效）</span>
              </div>
            </div>

            <div className="ad-refund-card__split-blocks">
              <div className="ad-refund-card__subpanel">
                <div className="ad-refund-card__subpanel-title">推廣前取消扣費標準</div>
                {isTraffic ? (
                  <div className="ad-refund-card__info-banner">
                    <InfoCircleOutlined style={{ marginRight: 6, color: 'var(--info)' }} />
                    未起投或曝光消耗為 0 時，固定免手續費退回全部實付推廣金。
                  </div>
                ) : (
                  <>
                    <span className="ad-refund-card__radio-desc">
                      僅在首次投放開始前，按距開始時間的實際時長匹配梯度，對整單實付推廣金扣費。
                    </span>
                    {renderTierTable(preStartRules, onPreStartRulesChange ?? (() => {}))}
                  </>
                )}
              </div>
              {policy.inProgressRefundEnabled && (
                <div className="ad-refund-card__subpanel">
                  <div className="ad-refund-card__subpanel-title">推廣中退款扣費標準</div>
                  {renderInProgressFee()}
                </div>
              )}
            </div>
          </div>

          {/* ── 模块 3：折扣重算与混合支付口径 ── */}
          <div className="ad-refund-card__section">
            <div className="ad-refund-card__section-head">
              <div className="ad-refund-card__section-title-group">
                <span className="ad-refund-card__step-badge">3</span>
                <span className="ad-refund-card__section-title">折扣重算與混合支付口徑</span>
                <span className="ad-refund-card__section-desc">
                  （一期固定執行下列口徑，不再選擇策略；整單 0 消耗取消無折扣補差，仍按推廣前標準扣費）
                </span>
              </div>
            </div>

            <div className="ad-refund-card__form-rows">
              <div className="ad-refund-card__row">
                <span className="ad-refund-card__row-label">購買量優惠重算：</span>
                <div className="ad-refund-card__row-control">
                  <span className="ad-refund-card__radio-title">保留基礎成交單價，只重新核算購買量優惠</span>
                  <span className="ad-refund-card__radio-desc">
                    {isTraffic ? '曝光套餐按成交曝光單價核算已消耗價值，不重新匹配套餐檔位。'
                      : '保留單日／單時段已承諾的基礎成交價；按已消耗或退款後保留的購買量，重新匹配原成交數量優惠梯度。不得用退款當天的新定價，亦不按原單最低均價直接退。'}
                    重算價值超出實付時，退款最低為 0，不倒追補款。
                  </span>
                </div>
              </div>
              {supportsGift && (
                <>
                  <div className="ad-refund-card__row">
                    <span className="ad-refund-card__row-label">混合支付消耗：</span>
                    <div className="ad-refund-card__row-control">
                      <span className="ad-refund-card__radio-title">
                        {isHot ? '先消耗全額付費日，再消耗贈送抵扣日' : `先消耗付費推廣金，再消耗${giftUnitLabel}`}
                      </span>
                      {isHot ? (
                        <>
                          {/* 2026-12-28 暂时停用「赠送天数现金价值」折算：人气商家商家侧统一按 1 天赠送额度抵 1 天购买天数，
                              不再展示 giftCashValue（字段与 prop 保留，恢复时无需修改父级传入）。*/}
                          <span className="ad-refund-card__radio-desc">
                            每份贈送只對應一個推廣日，抵扣額＝該日折後價格 × 1，舆购买天数等量；已停用「現金價值上限」口径。
                          </span>
                          <span className="ad-refund-card__radio-desc">
                            先投放「總天數－使用贈送天數」的全額付費日，後投放贈送抵扣日；不能按實付 ÷ 全額付費日推算單價。
                            例如買 10 天旗艦（日折後價 20），使用 5 天贈送，赠送抵扣 100、實付推廣金 100；已推 5 天（全額付費日），可退未投放全額付費日本金舆未使用贈送天数。
                          </span>
                          <span className="ad-refund-card__radio-desc">
                            退款基數包括未投放的全額付費日舆赠送日对应的折后价；有购买量折扣时先重算保留日价格与抵扣额，不倒追补款。
                          </span>
                        </>
                      ) : (
                        <span className="ad-refund-card__radio-desc">
                          無折扣補差時，付費單位成本＝實付推廣金 ÷ 付費購買量（總量－贈送抵扣量）；
                          {isTraffic
                            ? '例如買 10,000 次曝光，7,000 次付費＋3,000 次贈送，單價 0.20、實付 1,400，已耗 5,000 次，可退付費本金 400、未消耗贈送 3,000 次（未扣手續費）。'
                            : '例如買 10 天、7 天付費＋3 天贈送，實付 700，已推 5 天，可退付費本金 200、未消耗贈送 3 天（未扣退款手續費）。'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="ad-refund-card__row">
                    <span className="ad-refund-card__row-label">未消耗{giftUnitLabel}：</span>
                    <div className="ad-refund-card__row-control">
                      <span className="ad-refund-card__radio-title">按原贈送批次有效期回補</span>
                      <span className="ad-refund-card__radio-desc">
                        未消耗的完整贈送數量按原批次回補，不按比例均攤；已過期批次不回補、不順延有效期，不折現為推廣金。
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購到店 · 流量均衡（GB_PLT_03）核銷梯度面板 —— 團購專用副本，不與外賣的 TrafficBalancePanel 共用。
 *
 * 與外賣的差異（口徑分叉，不是同一面板加參數）：
 *  - 梯度單位是「核銷份數」不是「訂單量」：團購訂單主體是集團 + 商品，無法歸到單門店；
 *  - 沒有「訂單類型」：團購不存在外賣／自取的配送方式；
 *  - 退款口徑換成核銷側的兩個開關：已退款券碼、已撤銷核銷是否計入；
 *  - 統計窗口按核銷時間滾動，默認 30 天（核銷有滯後，券有有效期）。
 *
 * 保存只寫頁面草稿（隨算法保存落 biz_ad_algorithm.params.scoring），本階段不調後端。
 */
import { useState } from 'react'
import { Button, Form, InputNumber, Segmented, Select, Tag, message } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import ScoreRow from '../AlgorithmForm/ScoreRow'
import { REGION_KEYS, REGION_LABELS, type RegionKey } from '../organicTrafficConfig'
import {
  REDEEM_BALANCE_MAX_REDEEMS,
  REDEEM_BALANCE_MAX_SCORE,
  REDEEM_BALANCE_MAX_TIERS,
  type RedeemBalanceBand,
  type RedeemBalanceConfig,
} from './redeemBalanceConfig'

interface Props {
  /** 已保存值或默認回落值；面板不直接改它，只在保存時回調上拋 */
  config: RedeemBalanceConfig
  readOnly?: boolean
  /** 「不參與本項的商家」候選（與外賣同一門店接口） */
  stores: { storeCode: string; storeName: string }[]
  /** 保存：整份配置上拋，由父級寫進頁面草稿 */
  onSave: (next: RedeemBalanceConfig) => void | Promise<void>
}

/** 區域梯度校驗；前端只負責 UX，判定與取數由業務系統負責。 */
function validateBands(region: RegionKey, bands: RedeemBalanceBand[] | undefined): Promise<void> {
  const label = REGION_LABELS[region]
  if (!bands?.length || bands.length > REDEEM_BALANCE_MAX_TIERS) {
    return Promise.reject(new Error(`${label}需配置 1～${REDEEM_BALANCE_MAX_TIERS} 個檔位`))
  }
  for (const [index, band] of bands.entries()) {
    if (band.maxRedeems === null || !Number.isInteger(band.maxRedeems) || band.maxRedeems < 0 || band.maxRedeems > REDEEM_BALANCE_MAX_REDEEMS) {
      return Promise.reject(new Error(`${label}第 ${index + 1} 檔的核銷份數上限需為 0～${REDEEM_BALANCE_MAX_REDEEMS} 的整數`))
    }
    if (band.score === null || !Number.isInteger(band.score) || band.score < 0 || band.score > REDEEM_BALANCE_MAX_SCORE) {
      return Promise.reject(new Error(`${label}第 ${index + 1} 檔的加分需為 0～${REDEEM_BALANCE_MAX_SCORE} 的整數`))
    }
    if (index > 0) {
      const previous = bands[index - 1]
      if (previous.maxRedeems !== null && band.maxRedeems <= previous.maxRedeems) {
        // 點名是哪一檔、兩檔各是多少：只說「必須嚴格遞增」運營看不出該改哪一格
        return Promise.reject(new Error(
          `${label}第 ${index + 1} 檔的核銷份數上限（${band.maxRedeems} 份）必須大於第 ${index} 檔（${previous.maxRedeems} 份）：每檔從上一檔上限 +1 開始，後面的檔位不能比前面的低`))
      }
      if (previous.score !== null && band.score > previous.score) {
        return Promise.reject(new Error(
          `${label}第 ${index + 1} 檔的加分（${band.score} 分）不得高於第 ${index} 檔（${previous.score} 分）：核銷量越高，加分只能越少或持平`))
      }
    }
  }
  return Promise.resolve()
}

/** 統一核銷口徑的梯度面板：編輯態草稿由本組件持有，保存時整份上拋。 */
export default function RedeemBalancePanel({ config, readOnly = false, stores, onSave }: Props) {
  const [editing, setEditing] = useState(false)
  const [activeRegion, setActiveRegion] = useState<RegionKey>('MACAU')
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<RedeemBalanceConfig>()
  const draftRegions: RedeemBalanceConfig['regions'] | undefined = Form.useWatch('regions', form)
  const isEditing = editing && !readOnly

  const handleEdit = () => {
    form.resetFields()
    form.setFieldsValue(config)
    setEditing(true)
  }
  const handleCancel = () => {
    form.resetFields()
    setEditing(false)
  }
  const handleSave = async () => {
    let values: RedeemBalanceConfig
    try {
      values = await form.validateFields()
    } catch {
      const invalidRegions = REGION_KEYS.filter(region => form.getFieldError(['regions', region]).length > 0)
      if (invalidRegions.length > 0) {
        setActiveRegion(invalidRegions[0])
        // 點名未配置完整的區域並帶上具體原因：只說「請檢查兩個區域」運營不知道是哪一區、缺什麼
        const detail = invalidRegions
          .map(region => `${REGION_LABELS[region]}：${form.getFieldError(['regions', region])[0]}`)
          .join('；')
        message.warning(`以下區域的核銷梯度配置未完成，請補齊後再保存 —— ${detail}`)
      } else {
        message.warning('請檢查統計口徑與適用範圍的必填項')
      }
      return
    }
    setSaving(true)
    try {
      await onSave(values)
      setEditing(false)
    } catch { /* 錯誤提示由統一請求層處理，不雙彈 */ } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-label="團購流量均衡核銷梯度計分配置">
      <div className="organic-score-toolbar">
        <Tag color="purple">核銷口徑 · 梯度固定加分</Tag>
        {!isEditing && !readOnly && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
            <Button aria-label="編輯核銷梯度" size="small" icon={<EditOutlined />} onClick={handleEdit}
              style={{ borderRadius: 6, borderColor: 'var(--brand)', color: 'var(--brand)', fontSize: 12, height: 28 }}>
              編輯
            </Button>
          </span>
        )}
      </div>
      {/* 父級算法頁已有 Form，使用 component=false 避免嵌套 HTML form。 */}
      <Form form={form} component={false} layout="vertical" initialValues={config} disabled={!isEditing}>
        <AlgorithmSection title="統計口徑" tone="info" readOnly={readOnly}
          extra={<HelpPopover title="核銷統計口徑" ariaLabel="核銷統計口徑" width={440} content={[
            { tone: 'info', label: '時間與計數', body: '按核銷時間統計滾動過去 N 天的核銷，不按下單時間；每個核銷碼計 1 份，一單多碼按碼計（買 10 份核銷 10 份 = 10 份）。' },
            { tone: 'neutral', label: '退款與撤銷', body: '已退款券碼、已撤銷核銷一律不納入計算，不提供開關。退款僅指退款成功，申請中或退款失敗不算已退款，下次重算更新。' },
            { tone: 'warn', label: '固定排除', body: '未核銷、已過期的券不計入；未支付、測試及已識別異常訂單不計入。核銷記錄必須帶門店歸屬：無門店歸屬的核銷不計入，也不能當作真實 0 份去取最高檔。' },
          ]} />}>
          {isEditing ? <>
            <div className="algorithm-fields">
              <Form.Item name="statDays" label="統計週期" rules={[{ required: true, type: 'integer', min: 1, max: 365, message: '統計週期需為 1～365 天的整數' }]}>
                <InputNumber aria-label="核銷統計天數" min={1} max={365} precision={0} addonBefore="過去" addonAfter="天" />
              </Form.Item>
              <Form.Item name="refreshMinutes" label="更新間隔" rules={[{ required: true, type: 'integer', min: 1, max: 1440, message: '更新間隔需為 1～1440 分鐘的整數' }]}>
                <InputNumber aria-label="核銷更新間隔" min={1} max={1440} precision={0} addonBefore="每" addonAfter="分鐘" />
              </Form.Item>
            </div>
          </> : <div className="organic-score-panel">
            <div className="algorithm-form__row">
              <span>統計週期：按核銷時間滾動過去 {config.statDays} 天</span>
              <span>更新間隔：每 {config.refreshMinutes} 分鐘</span>
            </div>
          </div>}
          <div className="organic-score-note">
            <div>未核銷、已過期的券不納入計算。</div>
            <div>已退款券碼、已撤銷核銷不納入計算。</div>
            <div>所有區域與檔位共用此口徑；統計週期與更新間隔互不替代。</div>
          </div>
        </AlgorithmSection>

        <AlgorithmSection title="適用範圍" tone="info" readOnly={readOnly}>
          <p className="algorithm-form__hint">所有符合自然流量準入條件且數據正常的門店參與，不綁定營銷活動；既有營業狀態與風控限制保留。</p>
          {isEditing ? <Form.Item name="excludedStoreCodes" label="不參與本項的商家">
            <Select aria-label="不參與本項的商家" mode="multiple" allowClear showSearch optionFilterProp="label" maxTagCount={3}
              placeholder="選擇已載入門店（可多選）" notFoundContent="暫無可選門店"
              options={stores.map(store => ({ value: store.storeCode, label: `${store.storeName}（${store.storeCode}）` }))} />
          </Form.Item> : <div className="organic-score-panel">
            <span>不參與本項的商家：</span>
            {config.excludedStoreCodes.length === 0 ? <span>無</span> : config.excludedStoreCodes.map(code => (
              <Tag key={code}>{stores.find(store => store.storeCode === code)?.storeName ?? code}（{code}）</Tag>
            ))}
          </div>}
          <div className="organic-score-note">名單內商家僅本項得 0 分，其他評分正常，不代表屏蔽自然流量。舊扶持名單不會自動沿用。</div>
        </AlgorithmSection>

        <AlgorithmSection title="區域核銷梯度" tone="advanced" readOnly={readOnly}
          extra={<HelpPopover title="梯度計分與邊界" ariaLabel="梯度計分與邊界" width={420} content={[
            { tone: 'info', body: '只填各檔核銷份數上限，首檔從 0 份開始，下檔從上一檔上限加 1 開始，超過末檔為 0 分；命中一檔即停、不累加。' },
            { tone: 'warn', body: '只使用非負加分，核銷量越高加分不得越多。本項 0 分不代表總分歸零或強制墊底，不替代實時爆單保護。' },
            { tone: 'neutral', body: '核銷有滯後（券有有效期），門檻需按核銷口徑重新校準，不可套用外賣的訂單量門檻；正式接入時需校準平台維度滿分分母，並確保新舊規則不重複計分。' },
          ]} />}>
          <Segmented aria-label="區域核銷梯度" disabled={false} value={activeRegion}
            options={REGION_KEYS.map(region => ({ value: region, label: REGION_LABELS[region] }))}
            onChange={value => setActiveRegion(value as RegionKey)} style={{ marginBottom: 16 }} />
          <p className="algorithm-form__hint">分值為建議草稿；核銷份數門檻需按核銷口徑配置，未套用外賣的訂單量門檻。</p>
          {/* 兩個區域的表單都掛載，保存時校驗隱藏區域，防止只校驗當前區域。 */}
          {REGION_KEYS.map(region => {
            const bands = isEditing ? draftRegions?.[region] ?? config.regions[region] : config.regions[region]
            const lastUpper = bands[bands.length - 1]?.maxRedeems
            const tailLabel = lastUpper == null ? '末檔上限未配置（補上後，超過末檔不加分）' : `核銷份數 ≥ ${lastUpper + 1} 份`
            return <div key={region} hidden={activeRegion !== region}>
              {isEditing ? <Form.List name={['regions', region]} rules={[{ validator: (_, value: RedeemBalanceBand[] | undefined) => validateBands(region, value) }]}>
                {(fields, { add, remove }, { errors }) => <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {fields.map((field, index) => {
                      const previousUpper = bands[index - 1]?.maxRedeems
                      const lower = index === 0 ? '0' : previousUpper == null ? '上一檔上限 + 1' : String(previousUpper + 1)
                      return <div key={field.key} className="organic-score-edit-tier">
                        <span className="organic-score-edit-tier__label">第 {index + 1} 檔：{lower} ≤ 核銷份數 ≤</span>
                        <Form.Item name={[field.name, 'maxRedeems']} style={{ marginBottom: 0 }}>
                          <InputNumber aria-label={`${REGION_LABELS[region]}第 ${index + 1} 檔核銷份數上限`} min={0} max={REDEEM_BALANCE_MAX_REDEEMS} precision={0}
                            placeholder="待配置上限" addonAfter="份" style={{ width: 160 }} />
                        </Form.Item>
                        <span>固定加分</span>
                        <Form.Item name={[field.name, 'score']} style={{ marginBottom: 0 }}>
                          <InputNumber aria-label={`${REGION_LABELS[region]}第 ${index + 1} 檔加分`} min={0} max={REDEEM_BALANCE_MAX_SCORE} precision={0} addonAfter="分" style={{ width: 130 }} />
                        </Form.Item>
                        <Button aria-label={`${REGION_LABELS[region]}刪除第 ${index + 1} 檔`} type="text" danger size="small" icon={<DeleteOutlined />}
                          disabled={fields.length <= 1} onClick={() => remove(field.name)} />
                      </div>
                    })}
                    <div className="organic-score-panel"><ScoreRow label={tailLabel} score={0} hint="兜底檔固定 0 分" /></div>
                    <Button type="dashed" icon={<PlusOutlined />} disabled={fields.length >= REDEEM_BALANCE_MAX_TIERS}
                      onClick={() => add({ maxRedeems: null, score: bands[bands.length - 1]?.score ?? 0 })}>新增梯度</Button>
                  </div>
                  <Form.ErrorList errors={errors} />
                </>}
              </Form.List> : <div className="organic-score-panel organic-score-list">
                {bands.map((band, index) => {
                  const previousUpper = bands[index - 1]?.maxRedeems
                  const ready = band.maxRedeems !== null && (index === 0 || previousUpper != null)
                  const lower = index === 0 ? 0 : (previousUpper ?? 0) + 1
                  return <ScoreRow key={index} index={index} score={band.score ?? 0}
                    label={ready ? `${lower}～${band.maxRedeems} 份` : `第 ${index + 1} 檔：核銷份數上限未配置`}
                    hint={ready ? undefined : `本檔已填 ${band.score ?? 0} 分，但核銷份數上限還沒填，暫不參與計分；點擊「編輯」補上上限後，按「低於該上限加對應分」生效`} />
                })}
                <ScoreRow label={tailLabel} score={0} hint="兜底檔固定 0 分" />
              </div>}
            </div>
          })}
          <div className="organic-score-note">核銷份數上限必須遞增，加分必須非負且不遞增；兩個區域均配置完成後才能保存。</div>
        </AlgorithmSection>
      </Form>
      {/* 最後一排：取消/保存居中（狀態啟停統一由卡片頭部開關負責，底部不再重複） */}
      {isEditing && <div className="organic-score-toolbar" style={{ paddingTop: 12, borderTop: '1px dashed var(--border-3)', marginBottom: 0, justifyContent: 'center' }}>
        <div className="organic-score-edit-actions">
          <Button size="small" onClick={handleCancel}>取消</Button>
          <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => { void handleSave() }}>保存</Button>
        </div>
      </div>}
    </section>
  )
}

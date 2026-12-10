/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Button, ConfigProvider, Modal } from 'antd'
import { ReadOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import type { HelpSection } from '@/components/HelpPopover'
import { DocFormulaBlock, TrafficMath } from '../TrafficAlgorithmConfig/TrafficMath'
import { FORMULA_SPECS } from '../TrafficAlgorithmConfig/trafficFormulaSpec'
import './FormulaExamples.css'

/** 双入口并列：公式弹层只读，邻接试算保持独立状态与原有交互；两者均不写表单。 */
export default function FormulaExamples({ title, sections = [], children, trial }: {
  title: string
  sections?: readonly HelpSection[]
  children?: ReactNode
  trial?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const { t } = useTranslation()
  return <ConfigProvider componentDisabled={false}>
    <div className="algorithm-formula-examples__actions">
      <Button type="link" size="small" icon={<ReadOutlined aria-hidden />} disabled={false}
        aria-label={t('recommend.formulaExamples.buttonAria', { title, defaultValue: `公式與算例：${title}` })} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t('recommend.formulaExamples.button', { defaultValue: '公式與算例' })}</Button>
      {trial}
    </div>
    <Modal className="algorithm-formula-examples" open={open} title={t('recommend.formulaExamples.modalTitle', { title, defaultValue: `公式與算例 · ${title}` })}
      width="min(960px, calc(100vw - 40px))" centered destroyOnClose
      onCancel={() => setOpen(false)} footer={<Button type="primary" onClick={() => setOpen(false)}>{t('recommend.formulaExamples.close', { defaultValue: '關閉' })}</Button>}>
      {open && <div className="algorithm-formula-examples__body">
        <p className="algorithm-formula-examples__notice" role="note">{t('recommend.formulaExamples.notice', { defaultValue: '固定教學參數，用於逐步核對公式；不代表真實推薦結果，也不修改當前配置、觸發曝光或扣量。' })}</p>
        {children}
        {sections.length > 0 && <div className="algorithm-formula-examples__rules">
          <h3>{t('recommend.formulaExamples.rulesTitle', { defaultValue: '口徑與邊界' })}</h3>
          {sections.map((section, index) => <section key={index}
            className={`algorithm-formula-examples__section algorithm-formula-examples__section--${section.tone ?? 'neutral'}`}>
            {section.label && <h4>{section.label}</h4>}
            {typeof section.body === 'string' ? <p>{section.body}</p> : section.body}
          </section>)}
        </div>}
      </div>}
    </Modal>
  </ConfigProvider>
}

type Pair = 'userMerchant' | 'merchantMerchant'
interface SimilarityContentProps {
  metric?: string
  pair?: Pair
  includeSubthresholdTags?: boolean
}

/** 三处使用同一套可手算的向量；只切换对象说明与选中标记，不复制推荐执行逻辑。 */
export function SimilarityFormulaContent({ metric = 'cosine', pair = 'userMerchant', includeSubthresholdTags = false }: SimilarityContentProps) {
  const merchantPair = pair === 'merchantMerchant'
  const left = merchantPair ? '被點擊／錨點商家' : '候選商家'
  const right = merchantPair ? '候選商家' : '當前用戶'
  const exempt = !merchantPair && includeSubthresholdTags
  return <>
    <section className="algorithm-formula-examples__section">
      <h3>① 計算對象與符號表</h3>
      <p>{left} × {right}；目前選擇：{metric === 'weightedJaccard' ? '加權 Jaccard' : '余弦相似度'}。下方兩種公式供對照，不相加、不混用門檻。</p>
      <dl className="traffic-doc-formula__symbols">
        <div><dt>A、B</dt><dd>兩側各自達標的標籤集合；標籤分門檻分別在本側判定。</dd></div>
        <div><dt>D、n</dt><dd>{exempt ? 'D 為兩側全部有效正分標籤的並集；n = |D|。准入仍使用 A、B。' : 'D = A ∪ B；n = |D|。單側缺失或未達標時，該側分值補 0。'}</dd></div>
        <div><dt>aᵢ、bᵢ</dt><dd>第 i 個標籤在{left}、{right}側的有效分，按相同標籤 ID 對齊。</dd></div>
        <div><dt>sim</dt><dd>相似度結果，範圍 0～1；顯示百分比時乘 100，零分母統一記 0。</dd></div>
      </dl>
      <p>{merchantPair ? '兩家商家均使用商家標籤門檻；用戶協同找鄰居時則是用戶 × 用戶，兩側均使用用戶門檻。' : '商家與用戶門檻獨立。覆蓋率使用 |A ∩ B| ÷ |B|，只作直接匹配准入，不等於相似度排序分。'}</p>
    </section>
    <section className="algorithm-formula-examples__section">
      <h3>② 完整公式與歸一口徑</h3>
      <h4>余弦相似度{metric === 'cosine' ? ' · 當前選擇' : ''}</h4>
      <TrafficMath latex={FORMULA_SPECS.cosine.latex} />
      <p>以完整向量的 L2 模長歸一，等價於先將兩側各自除以其模長再做點積。比較分布方向；不能只保留交集計算分母。整側同比放大不改變余弦結果。</p>
      <h4>加權 Jaccard{metric === 'weightedJaccard' ? ' · 當前選擇' : ''}</h4>
      <TrafficMath latex={FORMULA_SPECS.jaccard.latex} />
      <p>直接使用有效分的最小值之和除以最大值之和，不先將兩側分數各自歸一為總和 1。此指標對絕對量級敏感，不是按標籤個數計算的集合 Jaccard。</p>
      <p>兩種相似度均不是成交概率；計算中間量不提前四捨五入，僅展示結果時取小數。</p>
    </section>
    <section className="algorithm-formula-examples__section">
      <h3>③ 標準算例 · 同一組向量對照</h3>
      <p>固定教學門檻：{merchantPair ? '兩側商家均為 50 分' : '商家 50 分、用戶 10 分'}。本例全部正分均達標；左側沒有甜品標籤。</p>
      <div className="algorithm-formula-examples__table-wrap"><table>
        <thead><tr><th>標籤</th><th>{left} aᵢ</th><th>{right} bᵢ</th></tr></thead>
        <tbody><tr><th>漢堡</th><td>60</td><td>60</td></tr><tr><th>炸雞</th><td>80</td><td>80</td></tr><tr><th>甜品</th><td>0</td><td>100</td></tr></tbody>
      </table></div>
      <p>a = (60, 80, 0)，b = (60, 80, 100)，n = 3。</p>
      <h4>余弦推導</h4>
      <ol>
        <li>點積 = 60 × 60 + 80 × 80 + 0 × 100 = 10,000。</li>
        <li>左側平方和 = 60² + 80² = 10,000；右側平方和 = 60² + 80² + 100² = 20,000。</li>
        <li>分母 = √10,000 × √20,000 = 10,000√2。</li>
      </ol>
      <TrafficMath latex={'\\operatorname{sim}_{\\cos}=\\frac{10000}{10000\\sqrt{2}}=\\frac{1}{\\sqrt{2}}\\approx 0.7071'} />
      <h4>加權 Jaccard 推導</h4>
      <ol><li>最小值之和 = 60 + 80 + 0 = 140。</li><li>最大值之和 = 60 + 80 + 100 = 240。</li></ol>
      <TrafficMath latex={'\\operatorname{sim}_{\\mathrm{wJ}}=\\frac{140}{240}=\\frac{7}{12}\\approx 0.5833'} />
      <p className="algorithm-formula-examples__result">同一組輸入：余弦 70.71%，加權 Jaccard 58.33%。差異來自公式口徑，不是計算錯誤。</p>
    </section>
    {!merchantPair && <section className="algorithm-formula-examples__section">
      <h3>④ 標籤截斷豁免 · 29／30 分邊界</h3>
      <p>當前配置：{exempt ? '開啟' : '關閉'}。以下為獨立固定算例：商家（漢堡 30、沙拉 29），用戶（漢堡 30、沙拉 60），雙側門檻均為 30。</p>
      <ul>
        <li>關閉：a = (30, 0)，b = (30, 60)。余弦 = 900 ÷ (30 × √4500) = 1/√5 ≈ 0.4472；加權 Jaccard = 30/90 ≈ 0.3333。</li>
        <li>開啟：a = (30, 29)，b = (30, 60)。點積 = 2640，兩側平方和為 1741、4500；余弦 = 2640/√(1741 × 4500)；加權 Jaccard = 59/90 ≈ 0.6556。</li>
        <li>兩種模式的達標覆蓋率均為 1/2 = 50%；不放寬共同達標標籤、冷啟動、付費或履約規則。</li>
      </ul>
      <p>豁免僅保留衰減、閒置清理後的當前有效正分，不恢復歷史累計分；相似度可升也可降，商家×商家與用戶協同不套用本開關。</p>
    </section>}
  </>
}

export type FormulaTopic = 'decay' | 'similarity' | 'merchantGate' | 'collaborative' | 'ranking' | 'sources'

/** 已有文档公式继续复用单一展示源；本组件只组织教学内容，不更改算法或协议。 */
export function FormulaTopicContent({ topic, metric = 'cosine', rankPreset = 'matchFirst' }: {
  topic: FormulaTopic
  metric?: string
  rankPreset?: string
}) {
  if (topic === 'similarity') return <SimilarityFormulaContent pair="merchantMerchant" metric={metric} />
  if (topic === 'decay') return <>
    <DocFormulaBlock specId="decaySteps" />
    <DocFormulaBlock specId="decayScore" />
    <DocFormulaBlock specId="decayFinal" />
  </>
  if (topic === 'collaborative') return <DocFormulaBlock specId="cf" />
  if (topic === 'merchantGate') return <>
    <SimilarityFormulaContent pair="merchantMerchant" metric={metric} />
    <section className="algorithm-formula-examples__section">
      <h3>④ 相似度準入判定</h3>
      <TrafficMath latex={'\\mathrm{admit}\\iff \\mathrm{sim}>0\\;\\land\\;100\\times\\mathrm{sim}\\geq T'} />
      <dl className="traffic-doc-formula__symbols"><div><dt>T</dt><dd>該來源的相似度門檻，單位 %；不是標籤有效分門檻。</dd></div></dl>
      <p>固定教學門檻 T = 60%。沿用上例：余弦 70.71% ≥ 60%，通過；加權 Jaccard 58.33% &lt; 60%，不通過。這正說明切換度量後必須重新校準門檻。</p>
      <p>等於門檻亦通過；商家仍須符合候選資格。未達標不因坑位不足而放寬。</p>
    </section>
  </>
  if (topic === 'sources') return <>
    <section className="algorithm-formula-examples__section">
      <h3>來源分工</h3>
      <p>商家相似比較錨點商家與候選商家；用戶協同由鄰居有效成交投票；同類目精確比對類目碼，不虛構相似度。各來源獨立排序，跨坑位按商家 ID 去重。</p>
    </section>
    <DocFormulaBlock specId="cf" />
    <DocFormulaBlock specId="clickLimit" showPending={false} />
  </>
  return <>
    <DocFormulaBlock specId="rankMatch" />
    <DocFormulaBlock specId="rankTrafficQuality" />
    <DocFormulaBlock specId="rankDistanceHeat" />
    <DocFormulaBlock specId="rankTagHeat" />
    <DocFormulaBlock specId="quasiJaccard" />
    <DocFormulaBlock specId={rankPreset === 'consumeFirst' ? 'scoreConsumeFirst' : rankPreset === 'custom' ? 'scoreCustom' : 'scoreMatchFirst'} />
    {rankPreset !== 'custom' && <section className="algorithm-formula-examples__section"><h3>補充對照 · 自定義等權歸一算例</h3><DocFormulaBlock specId="scoreCustom" /></section>}
  </>
}

/** 随机计算（曝光分配）口径：抽样规则而非打分公式；固定教学算例，不参与任何计算。 */
export function RandomExposureFormulaContent() {
  return <>
    <section className="algorithm-formula-examples__section">
      <h3>① 計算對象與符號表</h3>
      <p>隨機計算是「從合格候選中抽樣」的分配規則：不產生分數、不排序、不加權。</p>
      <dl className="traffic-doc-formula__symbols">
        <div><dt>N</dt><dd>本批合格候選數（已通過資格過濾、狀態與頻控等准入）。</dd></div>
        <div><dt>s</dt><dd>本批可用坑位數，由瀑布流決定。</dd></div>
        <div><dt>k</dt><dd>本批實際抽取數，k = min(s, N)。</dd></div>
        <div><dt>P</dt><dd>單批內任一合格候選被抽中的概率，P = k ÷ N。</dd></div>
      </dl>
      <p>抽樣為等概率、無放回：同一批內不重複；每一種「抽中哪 k 家」的組合等概率，共 <TrafficMath latex={'\\binom{N}{k}'} display={false} /> 種。</p>
    </section>
    <section className="algorithm-formula-examples__section">
      <h3>② 抽樣口徑</h3>
      <TrafficMath latex={'k=\\min(s,\\,N),\\qquad P=\\frac{k}{N}'} />
      <p>不按銷量、折扣、標籤分或任何權重加權；候選不足（s &gt; N）時抽滿 N 家，剩餘坑位交回瀑布流補位。</p>
      <p>批內不重複，但跨批相互獨立：短期可能重複命中，也可能長期未出現，不保證均勻曝光。</p>
    </section>
    <section className="algorithm-formula-examples__section">
      <h3>③ 標準算例</h3>
      <div className="algorithm-formula-examples__table-wrap"><table>
        <thead><tr><th>情境</th><th>N</th><th>s</th><th>k</th><th>P</th><th>說明</th></tr></thead>
        <tbody>
          <tr><th>坑位少於候選</th><td>5</td><td>2</td><td>2</td><td>2 ÷ 5 = 40%</td><td>抽 2 家，其餘 3 家本批不曝光。</td></tr>
          <tr><th>坑位多於候選</th><td>3</td><td>5</td><td>3</td><td>3 ÷ 3 = 100%</td><td>抽滿 3 家，剩餘 2 個坑位交回瀑布流。</td></tr>
        </tbody>
      </table></div>
      <p className="algorithm-formula-examples__result">同一組輸入只決定「抽幾家、每家被抽中的概率」，不決定具體抽中誰；具體名單由隨機抽樣產生。</p>
    </section>
    <section className="algorithm-formula-examples__section">
      <h3>④ 與輪詢計算的差異與邊界</h3>
      <ul>
        <li>輪詢計算：按順序輪播、抽中後移至隊尾，保證機會均衡；隨機計算不保證。</li>
        <li>當前配置：門店與商品推廣固定為隨機計算（控件鎖定），輪詢僅保留為存量記錄標籤。</li>
        <li>投流廣告不使用隨機計算：其曝光策略已退役，保存時歸檔，不再參與現行排序。</li>
        <li>執行端未接入：本頁只記錄合同口徑，真實推薦執行服務尚未對接，線上實際抽樣以執行側為準。</li>
      </ul>
    </section>
  </>
}

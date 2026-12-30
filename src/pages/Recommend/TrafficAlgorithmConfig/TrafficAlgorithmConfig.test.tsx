import { useEffect, useRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Button, ConfigProvider, Form, Input, InputNumber, type FormInstance } from 'antd'
import { beforeEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import TrafficAlgorithmConfig from './index'
import { ClickRecTrial, RankTrial, SimilarityTrial, ExplorationQuotaTrial, QuasiEmptyTrial } from './trialCalc'
import { ExplorationSection } from './sections'
import FormulaExamples, { SimilarityFormulaContent } from '../AlgorithmForm/FormulaExamples'
import useTrafficAlgorithmForm from './useTrafficAlgorithmForm'
import { readTrafficParams, TRAFFIC_FIELD_NAMES, TRAFFIC_FIELDS, type TrafficFieldName } from './config'
import { getTagDecayPolicy, saveTagDecayScope, TAG_DECAY_FIELDS } from '../TagDecaySettings/store'
import type { AdAlgorithm } from '@/api/adPromotion'
import { fetchTagPolicyV3, updateTagPolicyV3 } from '@/api/tagDecay'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { policyFixture } from '../TagDecaySettings/testFixtures'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(), create: vi.fn(), update: vi.fn(), saved: vi.fn(), warn: vi.fn(),
  // 与真 i18next 对齐：除 defaultValue 外的选项当作插值变量，否则带 {{var}} 的文案（如衰变引用版本号）会原样输出。
  t: (key: string, opts?: Record<string, unknown>) => {
    const text = typeof opts?.defaultValue === 'string' ? opts.defaultValue : key === 'recommend.tagDecay.referenceLabel' ? '標籤衰變策略預覽 · V{{revision}}' : key
    return Object.entries(opts ?? {}).reduce((acc, [name, value]) =>
      (name === 'defaultValue' ? acc : acc.split(`{{${name}}}`).join(String(value))), text)
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: mocks.t }), initReactI18next: { type: '3rdParty', init: () => {} } }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { username: 'traffic-test' } }) }))
vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(), fetchTagPolicyV3: vi.fn(), updateTagPolicyV3: vi.fn() }))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  message: { success: vi.fn(), error: vi.fn(), warning: mocks.warn },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdAlgorithmDetail: mocks.fetch, createAdAlgorithm: mocks.create, updateAdAlgorithm: mocks.update,
}))

type Controller = ReturnType<typeof useTrafficAlgorithmForm>
interface HarnessProps {
  id?: string
  readOnly?: boolean
  businessTab?: 'delivery' | 'groupBuy'
  target?: 'store' | 'product'
  bind: (form: FormInstance, controller: Controller) => void
}
function Harness({ id = '', readOnly = false, businessTab, target, bind }: HarnessProps) {
  const [form] = Form.useForm()
  const [meta, setMeta] = useState<{ updatedBy?: string; updatedAt?: string } | null>(null)
  const controller = useTrafficAlgorithmForm({ enabled: true, algorithmId: id, readOnly, form, onLoaded: setMeta, onSaved: mocks.saved })
  // 渲染期间同步更新 ref，保证 bind / getter 始终读到最新 controller。
  // 原写法 bind 是每次渲染重建的 inline fn → useEffect 依赖变化 → 每渲染重跑。
  // 过去这会导致无限循环：bind→setMeta→重渲染→新 bind→effect→…
  // 修复 useTrafficAlgorithmForm 后，其 effect 依赖稳定（ref 模式），
  // form.resetFields() 只调一次，循环被打破，这里恢复“每渲染调 bind”的原行为即可。
  const controllerRef = useRef(controller)
  controllerRef.current = controller
  useEffect(() => bind(form, controllerRef.current), [form, controllerRef.current, bind])
  return (
    <>
      <output aria-label="加载状态">{controller.loadState}</output>
      <output aria-label="更新人">{meta?.updatedBy}</output>
      {controller.loadState === 'error' && <div role="alert">{controller.loadError}<Button onClick={controller.retry}>重试</Button></div>}
      <Form form={form} layout="vertical" initialValues={{ ...readTrafficParams({}), name: '午餐投流', brand: 1 }}
        disabled={readOnly || controller.loadState !== 'ready' || controller.saving} onValuesChange={controller.clearErrors}>
        <Form.Item name="name" label="算法名称" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="brand" label="品牌" rules={[{ required: true }]}><InputNumber /></Form.Item>
        <TrafficAlgorithmConfig form={form} readOnly={readOnly} errors={controller.errors} businessTab={businessTab} target={target} />
      </Form>
      {!readOnly && <Button loading={controller.saving} disabled={controller.loadState !== 'ready'} onClick={controller.handleSave}>保存配置</Button>}
    </>
  )
}

function mountConfig(props: Omit<HarnessProps, 'bind'> = {}) {
  const formRef = { current: undefined as FormInstance | undefined }
  const controllerRef = { current: undefined as Controller | undefined }
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><Harness {...props} bind={(f, c) => { formRef.current = f; controllerRef.current = c }} /></ConfigProvider>)
  return { ...view, get form() { return formRef.current as FormInstance }, get controller() { return controllerRef.current as Controller } }
}
const fixture = (params: Record<string, unknown> = {}): AdAlgorithm => ({
  id: 7, algoCode: 'SFTL0007', algoName: '午餐投流', algoType: 15, brand: 'flashBee', updatedBy: '测试运营',
  params: JSON.stringify({ ...readTrafficParams({}), consistencyCheckInterval: 10, ...params }),
})

beforeAll(async () => { await i18n.changeLanguage('zh-CN') })
beforeEach(() => {
  clearSessionCaches()
  vi.mocked(fetchTagPolicyV3).mockReset().mockResolvedValue(policyFixture())
  vi.mocked(updateTagPolicyV3).mockReset().mockResolvedValue({ ...policyFixture(), revision: 2,
    channelValues: { ...policyFixture().channelValues, 1: { ...policyFixture().channelValues[1], merchantDecayDays: 12 } } })
  mocks.fetch.mockReset().mockResolvedValue(fixture())
  mocks.create.mockReset().mockResolvedValue(fixture())
  mocks.update.mockReset().mockResolvedValue(fixture())
  mocks.saved.mockClear()
  mocks.warn.mockClear()
})

describe('投流配置交互与保存', () => {
  it('标签截断豁免注册正式参数，默认关闭，保存回读后可关闭且不改变准入参数', async () => {
    const first = mountConfig()
    const toggle = screen.getByRole('switch', { name: '标签截断豁免' })
    expect(toggle).not.toBeChecked()
    expect(screen.queryByText(/僅介面預覽/)).not.toBeInTheDocument()
    await act(async () => { first.form.setFieldsValue({ consistencyCheckInterval: 10 }) })
    fireEvent.click(toggle)
    await waitFor(() => expect(first.form.getFieldValue('matchingIncludeSubthresholdTags')).toBe(true))
    expect(screen.getByLabelText('投流配置概览')).toHaveTextContent('全部有效正分标签')
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    const params = mocks.create.mock.calls[0][0].params
    expect(params).toMatchObject({ matchingIncludeSubthresholdTags: true, userPreferenceMinScore: 10,
      merchantPreferenceMinScore: 50, coverageFilterEnabled: false, matchThreshold: 30 })
    first.unmount()
    mocks.fetch.mockResolvedValue(fixture(params))
    const second = mountConfig({ id: '7' })
    await waitFor(() => expect(screen.getByLabelText('加载状态')).toHaveTextContent('ready'))
    expect(screen.getByRole('switch', { name: '标签截断豁免' })).toBeChecked()
    fireEvent.click(screen.getByRole('switch', { name: '标签截断豁免' }))
    await waitFor(() => expect(second.form.getFieldValue('matchingIncludeSubthresholdTags')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0][1].params).toMatchObject({ matchingIncludeSubthresholdTags: false,
      userPreferenceMinScore: 10, merchantPreferenceMinScore: 50, coverageFilterEnabled: false, matchThreshold: 30 })
    expect(params.matchingIncludeSubthresholdTags).toBe(true)
  }, 120000)

  it('豁免试算展示实际全量向量，切回关闭不残留低分维度，不修改正式参数', async () => {
    const values = readTrafficParams({ matchingIncludeSubthresholdTags: true, userPreferenceMinScore: 30, merchantPreferenceMinScore: 30 })
    const view = render(<Form disabled><SimilarityTrial values={values} /></Form>)
    fireEvent.click(screen.getByRole('button', { name: '相似度试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getAllByRole('spinbutton', { name: '用户分' })[0], { target: { value: '29' } })
    fireEvent.change(dialog.getAllByRole('spinbutton', { name: '商家分' })[0], { target: { value: '29' } })
    await waitFor(() => expect(dialog.getByLabelText('商家 A相似度向量')).toHaveTextContent('汉堡(29, 29)'))
    expect(dialog.getByText('商家 A 热度来源')).toBeInTheDocument()
    const heatEvidence = dialog.getByText('商家 A 热度来源').parentElement as HTMLElement
    expect(heatEvidence).toHaveTextContent('甜品(55)')
    expect(heatEvidence).toHaveTextContent('H = 55')
    expect(dialog.getByLabelText('标签截断豁免状态')).toHaveTextContent('全部有效正分标签')
    expect(dialog.getAllByText('仅参与相似度').length).toBeGreaterThan(0)
    view.rerender(<Form disabled><SimilarityTrial values={{ ...values, matchingIncludeSubthresholdTags: false }} /></Form>)
    await waitFor(() => expect(dialog.getByLabelText('商家 A相似度向量')).not.toHaveTextContent('汉堡'))
    expect(dialog.getByLabelText('标签截断豁免状态')).toHaveTextContent('仅达标标签')
    expect(values.matchingIncludeSubthresholdTags).toBe(true)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('自定义因子试算把填写值直接代入公式并更新综合分', async () => {
    const values = readTrafficParams({ rankPreset: 'custom', rankFactors: ['match', 'traffic', 'quality'], rankTieBreak: 'random' })
    render(<ConfigProvider theme={{ token: { motion: false } }}><RankTrial values={values} prefix="rank" /></ConfigProvider>)
    fireEvent.click(screen.getByRole('button', { name: '坑位排序试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    const inputPanel = dialog.getByLabelText('坑位排序配置输入')
    expect(inputPanel.parentElement?.previousElementSibling).toHaveTextContent('① 主排序规则')
    const calcA = dialog.getByLabelText('商家 A代入计算')
    const calcB = dialog.getByLabelText('商家 B代入计算')
    expect(calcA).toHaveTextContent('0.8667')
    expect(calcB).toHaveTextContent('0.4633')
    fireEvent.change(dialog.getAllByRole('spinbutton', { name: '匹配分' })[0], { target: { value: '0.5' } })
    expect(calcA).toHaveTextContent('0.7333')
  })

  it('坑位排序试算展示匹配标签热度来源与计算流程', async () => {
    const values = readTrafficParams({ rankPreset: 'custom', rankFactors: ['tagHeat'], rankTieBreak: 'random' })
    render(<ConfigProvider theme={{ token: { motion: false } }}><RankTrial values={values} prefix="rank" /></ConfigProvider>)
    fireEvent.click(screen.getByRole('button', { name: '坑位排序试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('匹配标签热度来源')).toBeInTheDocument()
    expect(dialog.getByText(/100 个标签 → 50 个达标 → 15 个匹配/)).toBeInTheDocument()
    expect(dialog.getByText(/当前原始热度：A H = 0；B H = 0；H_max = 0/)).toBeInTheDocument()
  })

  it('坑位排序试算：主排序与决胜都同分时随机探索，并可重新随机', async () => {
    const values = readTrafficParams({ rankPreset: 'matchFirst', rankTieBreak: 'quality' })
    render(<ConfigProvider theme={{ token: { motion: false } }}><RankTrial values={values} prefix="rank" /></ConfigProvider>)
    fireEvent.click(screen.getByRole('button', { name: '坑位排序试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getAllByRole('spinbutton', { name: '匹配分' })[1], { target: { value: '0.9' } })
    fireEvent.change(dialog.getAllByRole('spinbutton', { name: '质量分' })[1], { target: { value: '4' } })
    expect(dialog.getByText(/随机探索：[AB] 先/)).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /重新随机/ })).toBeInTheDocument()
  })

  it('公式与算例与试算并列：公式弹层只读，试算参数局部生效且不回写正式配置', async () => {
    const values = readTrafficParams({ userPreferenceMinScore: 30, merchantPreferenceMinScore: 30 })
    const before = structuredClone(values)
    const view = render(<ConfigProvider theme={{ token: { motion: false } }}><Form disabled>
      <FormulaExamples title="相似度算法" trial={<SimilarityTrial values={values} />}>
        <SimilarityFormulaContent metric="cosine" />
      </FormulaExamples>
    </Form></ConfigProvider>)
    const formula = screen.getByRole('button', { name: '公式與算例：相似度算法' })
    const trial = screen.getByRole('button', { name: '相似度试算' })
    expect(formula).not.toBeDisabled()
    expect(trial).not.toBeDisabled()
    expect(formula.compareDocumentPosition(trial) & 4).toBeTruthy()
    fireEvent.click(trial)
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByLabelText('試算參數調整')).toBeInTheDocument()
    expect(dialog.getByRole('spinbutton', { name: '試算用戶門檻' })).toHaveValue('30')
    fireEvent.change(dialog.getByRole('spinbutton', { name: '試算用戶門檻' }), { target: { value: '100' } })
    await waitFor(() => expect(dialog.getByText(/① 标签准入（用户 ≥ 100 入选/)).toBeInTheDocument())
    expect(dialog.getByText(/无有效偏好：本例按冷启动规则/)).toBeInTheDocument()
    fireEvent.change(dialog.getByRole('spinbutton', { name: '試算用戶門檻' }), { target: { value: '100000' } })
    expect(dialog.getByText(/① 标签准入（用户 ≥ 100 入选/)).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: '還原配置參數' }))
    await waitFor(() => expect(dialog.getByText(/① 标签准入（用户 ≥ 30 入选/)).toBeInTheDocument())
    expect(values).toEqual(before)
    view.rerender(<ConfigProvider theme={{ token: { motion: false } }}><Form disabled>
      <FormulaExamples title="相似度算法">
        <SimilarityFormulaContent metric="cosine" />
      </FormulaExamples>
    </Form></ConfigProvider>)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '公式與算例：相似度算法' }))
    const formulaDialog = within(await screen.findByRole('dialog'))
    expect(formulaDialog.getByText('① 計算對象與符號表')).toBeInTheDocument()
    // 算例统一改由 trafficFormulaSpec 提供：用户×商家口径下为 84.05% / 24.44%；
    // 商家×商家场景的 70.71% / 58.33% 收敛为 spec 的 pairExample，不再在组件里另存一份。
    expect(formulaDialog.getAllByText(/84\.05%/).length).toBeGreaterThan(0)
    expect(formulaDialog.getAllByText(/24\.44%/).length).toBeGreaterThan(0)
    expect(formulaDialog.getByText(/③ 標籤截斷豁免 · 相似度輸入範圍/)).toBeInTheDocument()
    // 出处标识改为代码侧口径版本，不再声称来自需求文档章节
    expect(formulaDialog.getAllByText(/R4 · 2026-12-13/).length).toBeGreaterThan(0)
    expect(formulaDialog.queryByRole('spinbutton')).toBeNull()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('频控组默认折叠，全部字段仍注册且摘要跟随修改', async () => {
    const view = mountConfig()
    const heading = screen.getByRole('button', { name: '商家频控', expanded: false })
    expect(heading).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('历史策略说明（不参与当前排序）')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '曝光比例试算' })).not.toBeInTheDocument()
    // 标签统计范围已固定为全部历史，不再挂载表单控件，其余字段仍全部注册。
    const fixedStats: TrafficFieldName[] = ['merchantKeywordStatsMode', 'merchantKeywordStatsDays', 'userKeywordStatsMode', 'userKeywordStatsDays']
    const registeredNames = view.form.getFieldsError().map(field => field.name[0])
    const expectedNames = TRAFFIC_FIELD_NAMES.filter(name => !fixedStats.includes(name) && !(name in TAG_DECAY_FIELDS)
      // 休息打烊·不接收预定为强制锁定只读项，不再注册表单字段；接收预定子状态仍正常注册。
      && name !== 'statusClosed'
      // 团购召回区域为批次 6 新增的团购专属字段，仅在 businessTab=groupBuy 分支注册；默认外卖态不渲染。
      && name !== 'groupBuyRegionAreas'
      && TRAFFIC_FIELDS[name].group !== 'similarRec' && !['userSimilarThreshold', 'generativeDailyLimitMode', 'generativeDailyLimit'].includes(name))
    // 显式差集而非 arrayContaining：分组重构后字段渲染顺序会变，失败时须直接拿到未注册名单而非对齐噪声 diff。
    expect(expectedNames.filter(name => !registeredNames.includes(name))).toEqual([])
    fireEvent.click(heading)
    fireEvent.change(screen.getByRole('spinbutton', { name: '同商家最多展示' }), { target: { value: '7' } })
    await waitFor(() => expect(screen.getByLabelText('投流配置概览')).toHaveTextContent('同店 2 小时 / 7 次'))
    // 计分策略引用改为只读说明 + 跳转入口：不再拉取远端策略、不提供频道下拉，也不写回算法配置。
    expect(screen.queryByRole('spinbutton', { name: '商家标签衰减周期' })).not.toBeInTheDocument()
    const reference = await screen.findByLabelText('recommend.tagDecay.referenceAria')
    expect(reference).toHaveTextContent('標籤計分策略引用')
    expect(within(reference).queryByRole('combobox', { name: 'recommend.tagDecay.referenceSelectAria' })).not.toBeInTheDocument()
    expect(within(reference).getByRole('link', { name: '查看标签计分策略' })).toBeInTheDocument()
    fireEvent.click(heading)
    expect(view.form.getFieldValue('merchantDecayDays')).toBe(7)
    expect(screen.queryByRole('spinbutton', { name: '同商家最多展示' })).not.toBeInTheDocument()
    // 全量字段注册断言 + 折叠展开切换，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('隐藏组的错误自动展开并定位，未通过校验不调用 API', async () => {
    const view = mountConfig()
    const scroll = vi.spyOn(view.form, 'scrollToField').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: '基础与可用性', expanded: true })).toHaveAttribute('aria-expanded', 'true'))
    expect(screen.getByRole('alert')).toHaveTextContent('数据一致性检查周期')
    await waitFor(() => expect(scroll).toHaveBeenCalledWith('consistencyCheckInterval', expect.any(Object)))
    expect(mocks.create).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /保存配置/ })).not.toBeDisabled()
    scroll.mockRestore()
  })

  it('移除返回推荐控件后保留历史false及空值，不影响售罄与当前字段校验', async () => {
    const view = mountConfig()
    await act(async () => {
      view.form.setFieldsValue({ consistencyCheckInterval: 17, statusRest: true, explorationSlots: 0, generativeRecommendEnabled: false, dwellTimeThreshold: null, productCheckInterval: null })
    })
    expect(screen.queryByRole('switch', { name: '浏览后相似推荐' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: '售罄与下架过滤' }))
    expect(screen.queryByRole('spinbutton', { name: '停留时长门槛' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(mocks.create.mock.calls[0][0].params).toMatchObject({
      consistencyCheckInterval: 17, statusOpen: true, statusRest: true, statusClosed: false, statusClosedReservation: false, coverageFilterEnabled: false, matchThreshold: 30,
      generativeRecommendEnabled: false, soldOutFilterEnabled: false, dwellTimeThreshold: null, productCheckInterval: null,
    })
    expect(view.form.getFieldValue('dwellTimeThreshold')).toBeNull()
    expect(view.form.getFieldsError().map(f => f.name[0])).not.toContain('generativeRecommendEnabled')
    // 全量字段挂载 + 两次开关切换，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('冷启动全部取消后无法保存，并定位所在组', async () => {
    const view = mountConfig()
    await act(async () => { view.form.setFieldsValue({ consistencyCheckInterval: 10, newUserDimensions: [] }) })
    const scroll = vi.spyOn(view.form, 'scrollToField').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('冷启动排序维度至少选择'))
    expect(mocks.create).not.toHaveBeenCalled()
    scroll.mockRestore()
  })

  it('冷启动维度一排紧凑勾选、末项拦截、子配置随选择联动', async () => {
    const view = mountConfig()
    const traffic = screen.getByRole('checkbox', { name: /剩余流量包/ })
    const quality = screen.getByRole('checkbox', { name: /商家质量分/ })
    const distance = screen.getByRole('checkbox', { name: /距离/ })
    // 默认距离＋流量勾选，三枚 chips 均可切换
    expect(distance).toBeChecked()
    expect(traffic).toBeChecked()
    expect(quality).not.toBeChecked()
    // 用户/商家冷启动复用同一维度卡组件，商家侧整块 hidden 挂载；getByText 不过滤 hidden，取可见那份并断言唯一。
    expect(screen.getAllByText(/等权综合/).filter(node => !node.closest('[hidden]'))).toHaveLength(1)
    // 选质量分→优选线出现
    fireEvent.click(quality)
    await waitFor(() => expect(view.form.getFieldValue('newUserDimensions')).toEqual(['distance', 'remainingTraffic', 'qualityScore']))
    expect(screen.getByRole('spinbutton', { name: '综合评分优选线' })).toBeInTheDocument()
    // 取消质量分→优选线隐藏但历史值保留
    fireEvent.click(quality)
    await waitFor(() => expect(screen.queryByRole('spinbutton', { name: '综合评分优选线' })).not.toBeInTheDocument())
    expect(view.form.getFieldValue('qualityScoreThreshold')).toBe(3.5)
    // 取消距离→仅剩流量；方向配置仍在
    fireEvent.click(distance)
    await waitFor(() => expect(view.form.getFieldValue('newUserDimensions')).toEqual(['remainingTraffic']))
    expect(screen.getByRole('combobox', { name: '流量包排序方向' })).toBeInTheDocument()
    // 末项取消被拦截：警告＋值不变＋仍勾选
    fireEvent.click(traffic)
    await waitFor(() => expect(mocks.warn).toHaveBeenCalled())
    expect(view.form.getFieldValue('newUserDimensions')).toEqual(['remainingTraffic'])
    expect(traffic).toBeChecked()
    // 单维度可保存
    await act(async () => { view.form.setFieldsValue({ consistencyCheckInterval: 10 }) })
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(mocks.create.mock.calls[0][0].params.newUserDimensions).toEqual(['remainingTraffic'])
    // 标题问号弹层只保留触发、排序口径与公式入口
    fireEvent.click(screen.getByRole('img', { name: '冷启动排序维度规则' }))
    expect(await screen.findByText('触发条件')).toBeInTheDocument()
    expect(screen.getByText('排序口径')).toBeInTheDocument()
    expect(screen.getByText('公式与算例')).toBeInTheDocument()
    // 全量字段挂载＋多次选择联动，高负载机器易超默认 60s，显式放宽。
  }, 120000)

  it('编辑不显示已退役的历史策略说明，旧策略与隐藏参数仍归档保留', async () => {
    mocks.fetch.mockResolvedValue(fixture({
      merchantExposureStrategy: 'legacy-strategy', generativeRecommendEnabled: false,
      generativePriorityMode: 'hybrid', generativePriorityMode2: 'trafficBalance', generativeSkipMerchantCount: 0,
      extraRule: { keep: true },
    }))
    mountConfig({ id: '7' })
    await waitFor(() => expect(screen.getByLabelText('更新人')).toHaveTextContent('测试运营'))
    expect(screen.queryByText('历史策略说明（不参与当前排序）')).not.toBeInTheDocument()
    expect(screen.queryByText('历史保存策略：legacy-strategy')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '曝光比例试算' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0]).toEqual([7, expect.objectContaining({ params: expect.objectContaining({
      generativeRecommendEnabled: false,
      legacyTrafficParams: expect.objectContaining({ merchantExposureStrategy: 'legacy-strategy',
        generativePriorityMode: 'hybrid', generativePriorityMode2: 'trafficBalance', generativeSkipMerchantCount: 0 }),
      consistencyCheckInterval: 10, extraRule: { keep: true },
    }) })])
    expect(mocks.update.mock.calls[0][1].params).not.toHaveProperty('merchantExposureStrategy')
  })

  it('加载失败时即使直接调用保存也不会覆盖；重试成功后才可保存', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('网络异常'))
    const view = mountConfig({ id: '7' })
    await waitFor(() => expect(screen.getByLabelText('加载状态')).toHaveTextContent('error'))
    expect(screen.getByRole('button', { name: /保存配置/ })).toBeDisabled()
    await act(async () => { await view.controller.handleSave() })
    expect(mocks.update).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }))
    await waitFor(() => expect(screen.getByLabelText('加载状态')).toHaveTextContent('ready'))
    expect(screen.getByRole('button', { name: /保存配置/ })).not.toBeDisabled()
    // 两次全量字段挂载 + 重试，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('损坏的 JSON 不允许以默认参数覆盖', async () => {
    mocks.fetch.mockResolvedValue({ ...fixture(), params: '{broken' })
    const view = mountConfig({ id: '7' })
    await waitFor(() => expect(screen.getByLabelText('加载状态')).toHaveTextContent('error'))
    await act(async () => { await view.controller.handleSave() })
    expect(mocks.update).not.toHaveBeenCalled()
    // 全量字段挂载 + 错误态渲染，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('保存锁覆盖校验和请求阶段，重复调用只产生一次请求', async () => {
    let resolveRequest!: (value: AdAlgorithm) => void
    mocks.create.mockImplementation(() => new Promise<AdAlgorithm>(resolve => { resolveRequest = resolve }))
    const view = mountConfig()
    await act(async () => { view.form.setFieldsValue({ consistencyCheckInterval: 10 }) })
    act(() => { void view.controller.handleSave(); void view.controller.handleSave() })
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(view.controller.saving).toBe(true)
    await act(async () => { resolveRequest(fixture()) })
    await waitFor(() => expect(view.controller.saving).toBe(false))
    expect(mocks.saved).toHaveBeenCalledTimes(1)
  })

  it('标签统计范围不再提供选择器，固定口径卡展示且旧自定义周期保存时归一', async () => {
    mocks.fetch.mockResolvedValue(fixture({ merchantKeywordStatsMode: 'custom', merchantKeywordStatsDays: 30 }))
    mountConfig({ id: '7' })
    await waitFor(() => expect(screen.getByLabelText('加载状态')).toHaveTextContent('ready'))
    expect(screen.queryByRole('combobox', { name: '商家标签统计范围' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '用户标签统计范围' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('标签统计范围固定口径')).toHaveTextContent('全部历史')
    expect(screen.getByLabelText('投流配置概览')).toHaveTextContent('全部历史（固定口径）')
    expect(screen.getByLabelText('投流配置概览')).toHaveTextContent('旧自定义周期已失效')
    expect(screen.getByText('历史记录中保存的自定义周期已不再生效，保存后统一按全部历史口径执行。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0][1].params).toMatchObject({
      merchantKeywordStatsMode: 'all', merchantKeywordStatsDays: 30,
      userKeywordStatsMode: 'all', userKeywordStatsDays: 30,
    })
    // 旧记录加载 + 保存归一断言，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('详情模式只读，无保存入口，仍可展开基础分组', async () => {
    mocks.fetch.mockResolvedValue(fixture({ matchingIncludeSubthresholdTags: true }))
    const view = mountConfig({ id: '7', readOnly: true })
    await waitFor(() => expect(screen.getByLabelText('加载状态')).toHaveTextContent('ready'))
    expect(screen.getByRole('switch', { name: '标签截断豁免' })).toBeChecked()
    expect(screen.getByRole('switch', { name: '标签截断豁免' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '保存配置' })).not.toBeInTheDocument()
    expect(screen.queryByText('历史策略说明（不参与当前排序）')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '曝光比例试算' })).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '用户偏好识别最低分' })).toBeDisabled()
    const navigation = screen.getByRole('navigation', { name: '投流配置分组导航' })
    fireEvent.click(within(navigation).getByRole('button', { name: '基础与可用性' }))
    expect(screen.getByRole('spinbutton', { name: '数据一致性检查周期' })).toBeDisabled()
    await act(async () => { await view.controller.handleSave() })
    expect(mocks.update).not.toHaveBeenCalled()
    // 只读态全量字段禁用断言，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('探索配额计算口径只在配额试算展示，配置页不重复公式与优先级', async () => {
    render(<ConfigProvider theme={{ token: { motion: false } }}><ExplorationQuotaTrial values={readTrafficParams({})} /></ConfigProvider>)
    fireEvent.click(screen.getByRole('button', { name: '探索配额试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('① 统一配额规则')).toBeInTheDocument()
    expect(dialog.getByText(/三类各自计算，不逐层扣减剩余坑位/)).toBeInTheDocument()
    expect(dialog.getByText('② 封顶与优先级')).toBeInTheDocument()
    fireEvent.change(dialog.getByRole('spinbutton', { name: '本广告可用坑位 L' }), { target: { value: '3' } })
    expect(dialog.getByText(/共享上限 E=0；探索合计 0；匹配主路 3/)).toBeInTheDocument()
  })

  it('商家冷启动固定坑位提示使用精简口径', () => {
    const values = readTrafficParams({ merchantColdStartEnabled: true, merchantColdStartReserveMode: 'fixed', merchantColdStartSlots: 1 })
    render(<Form initialValues={values}><ExplorationSection values={values} readOnly={false} /></Form>)
    expect(screen.getByText('固定坑位：请求 1 个（运行时 min(X,L)）；受共享上限与优先级裁剪，不足回补后续/匹配。')).toBeInTheDocument()
    expect(screen.queryByText(/新店曝光仍优先/)).not.toBeInTheDocument()
  })

  it('准空试算：标签代入即时重算，决胜属性与重新随机按状态出现', async () => {
    const values = readTrafficParams({ quasiEmptyTieBreak: 'quality' })
    render(<ConfigProvider theme={{ token: { motion: false } }}><QuasiEmptyTrial values={values} /></ConfigProvider>)
    fireEvent.click(screen.getByRole('button', { name: '准空弱相关试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByLabelText('商家 A代入计算')).toHaveTextContent('0.6667')
    expect(dialog.getByLabelText('商家 B代入计算')).toHaveTextContent('0.6667')
    expect(dialog.getByRole('spinbutton', { name: 'B 质量分' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /重新随机/ })).toBeInTheDocument()
    fireEvent.change(dialog.getByRole('spinbutton', { name: 'B 质量分' }), { target: { value: '5' } })
    expect(dialog.getByText(/J_A = 0.6667；J_B = 0.6667 → B 先展示/)).toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: /重新随机/ })).not.toBeInTheDocument()
    fireEvent.change(dialog.getByRole('textbox', { name: '准空商家 B 标签' }), { target: { value: '汉堡,可乐' } })
    expect(dialog.getByLabelText('商家 B代入计算')).toHaveTextContent('0.3333')
    expect(dialog.getByText(/J_A = 0.6667；J_B = 0.3333 → A 先展示/)).toBeInTheDocument()
    expect(dialog.queryByRole('spinbutton', { name: 'B 质量分' })).not.toBeInTheDocument()
  })

  it('标签与兴趣匹配拆为三区域：数据口径／准入／直接匹配，探索与协同已迁出至坑位填充模块', async () => {
    mountConfig()
    expect(screen.queryByText('计算口径')).not.toBeInTheDocument()
    expect(screen.queryByText('探索优先级')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('探索预留共享口径')).not.toBeInTheDocument()
    const r1 = screen.getByText('① 標籤數據口徑')
    const r2 = screen.getByText('② 准入門檻')
    const r3 = screen.getByText('③ 直接匹配規則（主路）')
    expect(r1).toBeInTheDocument()
    expect(r2).toBeInTheDocument()
    expect(r3).toBeInTheDocument()
    // 计分策略引用属于数据口径区①，位于门槛②之前：先明确标签分来源，再配门槛与相似度。
    const reference = await screen.findByLabelText('recommend.tagDecay.referenceAria')
    expect(r1.compareDocumentPosition(reference) & 4).toBeTruthy()
    expect(r2.compareDocumentPosition(reference) & 2).toBeTruthy()
    // 引用面改为只读说明 + 跳转入口：不再提供频道下拉（口径由引用它的瀑布流业务频道决定）
    expect(within(reference).queryByRole('combobox', { name: 'recommend.tagDecay.referenceSelectAria' })).not.toBeInTheDocument()
    expect(within(reference).getByRole('link', { name: '查看标签计分策略' })).toBeInTheDocument()
    // 相似度算法属于直接匹配区③（消除「相似度只服务协同」误解）
    const sim = screen.getByRole('combobox', { name: '相似度算法' })
    expect(r3.compareDocumentPosition(sim) & 4).toBeTruthy()
    // 探索共享规则与协同已整体迁出匹配模块，落入「探索与坑位填充」分组体。
    const matchingBody = document.getElementById('traffic-body-matching') as HTMLElement
    const explorationBody = document.getElementById('traffic-body-exploration') as HTMLElement
    expect(within(matchingBody).queryByText('探索预留共享规则')).not.toBeInTheDocument()
    expect(within(explorationBody).getByText('探索预留共享规则')).toBeInTheDocument()
    expect(within(explorationBody).getByRole('switch', { name: /协同补充|協同補充/ })).toBeInTheDocument()
  }, 120000)

  it('排序规则置末且与冷启动/相似推荐独立；预设回写因子，自定义勾选子集，相似可切独立优先级', async () => {
    const view = mountConfig()
    const navigation = screen.getByRole('navigation', { name: '投流配置分组导航' })
    const navNames = within(navigation).getAllByRole('button').map(b => b.textContent)
    // 分组重构后真源：coldStart 退役，拆为「召回范围」+「排序规则」；探索配额从匹配/排序内抽出独立成组（与 config.ts TRAFFIC_GROUPS 同序）；
    // 末尾的「算法全景」是只读架构图入口，不属于任何配置分组，未传 onPanorama 时为禁用态。
    expect(navNames).toEqual(['基础与可用性', '召回范围', '标签与兴趣匹配', '排序规则', '探索与坑位填充', '商家频控', '算法全景'])
    expect(screen.getByRole('button', { name: '排序规则', expanded: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '召回范围', expanded: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '相似推荐' })).not.toBeInTheDocument()
    // 默认匹配优先：单轴排序，不展示因子勾选；摘要显示按匹配得分
    expect(screen.queryByRole('checkbox', { name: '匹配分' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('共用排序规则摘要')).not.toBeInTheDocument()
    expect(screen.getByLabelText('投流配置概览')).toHaveTextContent('匹配优先')
    const preset = screen.getByRole('combobox', { name: '排序策略' })
    fireEvent.mouseDown(preset)
    fireEvent.click(await screen.findByText('消耗优先'))
    await waitFor(() => expect(view.form.getFieldValue('rankFactors')).toEqual([]))
    // 纯余量排序：同分决胜不含「按流量包方向」，且存量 trafficDirection 被修正
    expect(view.form.getFieldValue('rankTieBreak')).toBe('quality')
    const tie = screen.getByRole('combobox', { name: '同分决胜' })
    fireEvent.mouseDown(tie)
    const tieOpt = await screen.findByRole('option', { name: '质量分高者优先' })
    const tieDrop = tieOpt.closest('.ant-select-dropdown') as HTMLElement
    expect(within(tieDrop).queryByRole('option', { name: '按流量包方向' })).not.toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    fireEvent.mouseDown(preset)
    fireEvent.click(await screen.findByText('自定义因子'))
    await waitFor(() => expect(screen.getAllByRole('checkbox', { name: '匹配分' })).toHaveLength(1))
    expect(screen.getByRole('checkbox', { name: '匹配分' })).not.toBeDisabled()
    // 自定义＝勾选子集：默认回退匹配/质量/距离，取消匹配分后仅余质量/距离
    fireEvent.click(screen.getByRole('checkbox', { name: '匹配分' }))
    await waitFor(() => expect(view.form.getFieldValue('rankFactors')).toEqual(['quality', 'distance']))
    expect(screen.queryByRole('combobox', { name: '优先级来源' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '独立排序策略' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('checkbox', { name: '匹配分' })).toHaveLength(1)
    // 多次 antd Select 开合 + 全量字段挂载，在低配/高负载机器上易超默认 60s，显式放宽。
  }, 180000)

  it('商家召回范围锁定仅投流商家；与主排序同轴的同分决胜作为死选项全模式剔除', async () => {
    const view = mountConfig()
    // 召回范围·商家侧：付费坑位产品的固定口径，控件整体锁定（下拉不可展开），
    // 预留档位「全量商家」以选中值以外的固定口径提示呈现。
    const scope = screen.getByRole('combobox', { name: '商家召回范围' })
    expect(scope).toBeDisabled()
    const scopeGroup = scope.closest('.traffic-config__panel') as HTMLElement
    expect(scopeGroup).toHaveTextContent('仅投流商家')
    expect(scopeGroup).toHaveTextContent('仅召回已购投流的商家')
    // 预设态因子行必须整体隐藏，且 hidden 落在外层裸 div：同一元素带 display:flex 类会盖掉 [hidden]。
    const factorsInline = screen.getByText('参与排序因子').closest('.traffic-fields-inline') as HTMLElement
    expect(factorsInline.parentElement?.hasAttribute('hidden')).toBe(true)
    expect(factorsInline.parentElement?.className).not.toContain('traffic-fields-inline')
    expect(factorsInline).not.toBeVisible()
    // 匹配优先（默认）：主分就是匹配分，同分再比匹配分永远打不平，该选项必须不存在。
    const tie = screen.getByRole('combobox', { name: '同分决胜' })
    fireEvent.mouseDown(tie)
    const tieOpt = await screen.findByRole('option', { name: '质量分高者优先' })
    const tieDrop = tieOpt.closest('.ant-select-dropdown') as HTMLElement
    expect(within(tieDrop).queryByRole('option', { name: '匹配分高者优先' })).not.toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    // 自定义仅勾单因子（距离）：该因子映射的决胜同样剔除，随机探索保留。
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '排序策略' }))
    fireEvent.click(await screen.findByText('自定义因子'))
    const factorItem = screen.getByText('参与排序因子').closest('.ant-form-item') as HTMLElement
    fireEvent.click(within(factorItem).getByRole('checkbox', { name: '匹配分' }))
    fireEvent.click(within(factorItem).getByRole('checkbox', { name: '质量分' }))
    await waitFor(() => expect(view.form.getFieldValue('rankFactors')).toEqual(['distance']))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '同分决胜' }))
    const single = (await screen.findByRole('option', { name: '随机探索' })).closest('.ant-select-dropdown') as HTMLElement
    expect(within(single).queryByRole('option', { name: '距离近者优先' })).not.toBeInTheDocument()
    expect(within(single).getByRole('option', { name: '随机探索' })).toBeInTheDocument()
    // 切到自定义后因子行必须可见（与上一行预设态隐藏成对，锁住显隐联动）。
    expect(factorsInline).toBeVisible()
  }, 120000)

  it('当前时段优先开关控制补齐层可编辑性；全时段与瀑布流兜底为固定层', async () => {
    mountConfig()
    const sw = screen.getByRole('switch', { name: '当前时段优先' })
    expect(sw).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '辅营时段投流商家' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '相邻时段投流商家' })).toBeChecked()
    // 全时段与瀑布流兜底是固定层：只有说明文案，不提供勾选框
    expect(screen.queryByRole('checkbox', { name: '全时段投流商家' })).not.toBeInTheDocument()
    expect(screen.getByText(/全时段投流商家（固定层/)).toBeInTheDocument()
    // 关闭时段优先：整组只读并保留原值，重新开启后恢复可编辑
    fireEvent.click(sw)
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '辅营时段投流商家' })).toBeDisabled())
    fireEvent.click(sw)
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '辅营时段投流商家' })).toBeEnabled())
  }, 120000)

  it('历史相似来源仅保留数据不挂载，普通投流仍支持相似度指标与保存', async () => {
    const view = mountConfig()
    expect(screen.queryByRole('checkbox', { name: '用户协同推荐' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '第 1 位优先来源' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '第 2 位优先来源' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '点击后推荐试算' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商家频控', expanded: false }))
    expect(screen.queryByText('相似推荐触发频次')).not.toBeInTheDocument()
    await act(async () => { view.form.setFieldsValue({ consistencyCheckInterval: 10,
      similarRecModes: ['sameCategory'], similarAnchor: 'blend', similarBlendRatio: null, similarityMetric: 'weightedJaccard' }) })
    expect(screen.getByRole('combobox', { name: '相似度算法' })).toBeInTheDocument()
    expect(screen.queryByRole('spinbutton', { name: '相似度门槛' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    const params = mocks.create.mock.calls[0][0].params
    expect(params.similarityMetric).toBe('weightedJaccard')
    expect(params.similarRecSlot1Source).toBe('sameCategory')
    expect(params).not.toHaveProperty('similarRecPriority')
    expect(params.newUserDimensions).toEqual(['distance', 'remainingTraffic'])
    expect(params).not.toHaveProperty('similarBlendRatio')
    expect(params).not.toHaveProperty('explorationSlots')
    expect(params).not.toHaveProperty('qualityFilterEnabled')
    // 与下一条同形：全量字段挂载 + 勾选联动 + 保存断言，默认 60s 在高负载机器上会假红。
  }, 120000)

  it('普通协同独立开关、关闭保留门槛，点击后关闭不影响普通协同保存', async () => {
    const view = mountConfig()
    const toggle = screen.getByRole('switch', { name: '启用用户协同补充' })
    expect(toggle).not.toBeChecked()
    expect(screen.queryByRole('spinbutton', { name: '协同补充最低用户相似度' })).not.toBeInTheDocument()
    fireEvent.click(toggle)
    const threshold = await screen.findByRole('spinbutton', { name: '协同补充最低用户相似度' })
    fireEvent.change(threshold, { target: { value: '85' } })
    await waitFor(() => expect(view.form.getFieldValue('matchingUserSimilarThreshold')).toBe(85))
    // 点击后关闭不影响普通协同；门槛与开关独立保存
    expect(screen.queryByRole('switch', { name: '浏览后相似推荐' })).not.toBeInTheDocument()
    await act(async () => { view.form.setFieldsValue({ consistencyCheckInterval: 10, generativeRecommendEnabled: false, userSimilarThreshold: null }) })
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(mocks.create.mock.calls[0][0].params).toMatchObject({ matchingUserSimilarEnabled: true,
      matchingUserSimilarThreshold: 85, generativeRecommendEnabled: false, userSimilarThreshold: null })
    // 关闭协同后门槛原值保留
    await act(async () => { view.form.setFieldsValue({ matchingUserSimilarEnabled: false }) })
    fireEvent.click(screen.getByRole('button', { name: /保存配置/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(mocks.create.mock.calls[1][0].params).toMatchObject({ matchingUserSimilarEnabled: false, matchingUserSimilarThreshold: 85 })
    // 全量字段挂载 + 两次保存，在高负载机器上易超默认 60s，显式放宽。
  }, 120000)

  it('普通协同试算补满三位不受点击后两家限制，已满不补、只读也不写配置', async () => {
    const values = readTrafficParams({ matchingUserSimilarEnabled: true, generativeRecommendEnabled: false })
    const before = structuredClone(values)
    render(<Form disabled><SimilarityTrial values={values} /></Form>)
    fireEvent.click(screen.getByRole('button', { name: '相似度试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: '协同补充案例' }))
    const result = dialog.getByLabelText('普通投流最终名单')
    expect(result.querySelectorAll('strong')).toHaveLength(3)
    expect(result).toHaveTextContent('直接兴趣匹配')
    expect(result).toHaveTextContent('用户协同补充')
    expect(result).not.toHaveTextContent('商家 D')
    expect(dialog.getByLabelText('协同计算过程')).toHaveTextContent('非投流·不推荐')
    const slots = dialog.getByRole('spinbutton', { name: '示例普通投流可用坑位' })
    expect(slots).not.toBeDisabled()
    fireEvent.change(slots, { target: { value: '1' } })
    await waitFor(() => expect(result.querySelectorAll('strong')).toHaveLength(1))
    expect(result).not.toHaveTextContent('用户协同补充')
    expect(values).toEqual(before)
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('点击后试算读取按坑位优先来源和独立排序，受两家及可用坑位约束且只读不写库', async () => {
    const values = readTrafficParams({ similarRecModes: ['merchantSimilar', 'userSimilar'], generativeMerchantCount: 2 })
    const view = render(<Form disabled><ClickRecTrial values={values} /></Form>)
    fireEvent.click(screen.getByRole('button', { name: '点击后推荐试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    const result = dialog.getByLabelText('点击后最终名单')
    expect(result.querySelectorAll('strong')).toHaveLength(2)
    // 默认 slot1=商家相似、slot2=用户协同 → 两位各来自不同来源
    expect(result).toHaveTextContent('商家相似')
    expect(result).toHaveTextContent('用户协同')
    expect(result).not.toHaveTextContent('商家 A')
    expect(result).not.toHaveTextContent('商家 D')
    expect(dialog.getByLabelText('协同计算过程')).toHaveTextContent('非投流·不推荐')
    // 两位都选协同 → 协同占满两位
    view.rerender(<Form disabled><ClickRecTrial values={{ ...values, similarRecSlot1Source: 'userSimilar', similarRecSlot2Source: 'userSimilar' }} /></Form>)
    expect(result).toHaveTextContent('用户协同')
    expect(result).not.toHaveTextContent('商家相似')
    expect(result.querySelector('strong')).toHaveTextContent('商家 C')
    view.rerender(<Form disabled><ClickRecTrial values={{ ...values, similarRecSlot1Source: 'userSimilar', similarRecSlot2Source: 'userSimilar', similarRankMode: 'independent', similarRankPreset: 'consumeFirst' }} /></Form>)
    expect(result.querySelector('strong')).toHaveTextContent('商家 B')
    const slots = dialog.getByRole('spinbutton', { name: '示例点击后可用投流坑位' })
    expect(slots).not.toBeDisabled()
    fireEvent.change(slots, { target: { value: '0' } })
    await waitFor(() => expect(result.querySelectorAll('strong')).toHaveLength(0))
    expect(values.similarRankMode).toBe('inherit')
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('只读表单仍可交互试算，不写入正式配置，案例解释完整向量和冷启动', async () => {
    const values = readTrafficParams({})
    render(<Form disabled><SimilarityTrial values={values} /></Form>)
    fireEvent.click(screen.getByRole('button', { name: '相似度试算' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('textbox', { name: '用户标签1' })).not.toBeDisabled()
    expect(dialog.getByText('局部试算：当前用户 → 候选商家')).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: '强弱偏好' }))
    await waitFor(() => expect(dialog.getByText(/余弦 99\.50%/)).toBeInTheDocument())
    expect(dialog.getByText(/余弦 9\.95%/)).toBeInTheDocument()
    fireEvent.change(dialog.getAllByRole('spinbutton', { name: '用户分' })[0], { target: { value: '80' } })
    expect(values.userPreferenceMinScore).toBe(10)
    fireEvent.click(dialog.getByRole('button', { name: '无用户偏好' }))
    await waitFor(() => expect(dialog.getByText(/无有效偏好：本例按冷启动规则/)).toBeInTheDocument())
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('商品投流展示独立资格硬规则与商品标签策略引用，不回退门店口径', async () => {
    mountConfig({ businessTab: 'groupBuy', target: 'product' })
    expect(await screen.findByText('商品与适用门店资格')).toBeInTheDocument()
    expect(screen.getByText('商品已下架')).toBeInTheDocument()
    expect(screen.getByText('商品已售罄')).toBeInTheDocument()
    expect(screen.getByText('不在销售时间窗')).toBeInTheDocument()
    expect(screen.getByText('售罄与下架过滤：强制开启')).toBeInTheDocument()
    expect(screen.getByLabelText('商品标签计分策略引用')).toHaveTextContent('不回退门店聚合分')
    expect(screen.getByText('商品标签识别最低分')).toBeInTheDocument()
    expect(screen.getByLabelText('投流配置概览')).toHaveTextContent('商品 ≥ 50 分')
  })

  it('门店投流仍使用门店资格与门店标签策略引用', async () => {
    mountConfig({ businessTab: 'groupBuy', target: 'store' })
    expect(await screen.findByText('商家资格与展示状态')).toBeInTheDocument()
    expect(screen.getByLabelText('recommend.tagDecay.referenceAria')).toBeInTheDocument()
    expect(screen.queryByLabelText('商品标签计分策略引用')).not.toBeInTheDocument()
  })
})

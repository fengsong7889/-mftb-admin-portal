/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Checkbox, DatePicker, Dropdown, Form, Input, InputNumber, Modal, Popover, Segmented, Select, Slider, Switch, Tag, Tooltip, message, type MenuProps } from 'antd'
import {
  AimOutlined, CalendarOutlined, CaretDownOutlined, CaretUpOutlined, CheckCircleOutlined, ClockCircleOutlined, CloseCircleOutlined, DashboardOutlined,
  DeleteOutlined, DownloadOutlined, EditOutlined, FieldTimeOutlined, FileExcelOutlined, FileImageOutlined,
  FilePdfOutlined, FlagOutlined, HistoryOutlined, HolderOutlined, ImportOutlined, InfoCircleOutlined, LeftOutlined, MenuFoldOutlined, MenuUnfoldOutlined,
  OrderedListOutlined, PlusOutlined, ReloadOutlined, RightOutlined, RobotOutlined, RollbackOutlined, SearchOutlined, StopOutlined, SyncOutlined, ThunderboltOutlined, UnorderedListOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
import AnimatedNumber from '@/components/AnimatedNumber'
import HelpPopover from '@/components/HelpPopover'
import { exportDocument, type DocumentExportKind } from '@/utils/documentExport'
import {
  GROUP_COLORS, GANTT_DAY_MIN_W, HOURS_CAP_PER_DAY, HOURS_PER_DAY, PROGRESS_BANDS, STALL_DAYS, STORAGE_KEY, TASK_STATUS_META, buildRange, crossesWeek, dayBadge,
  exportCsv, fmt, hoursCap, hoursInPeriod, leftFitClass, LEFT_W, mondayOf, overlaps, overdueDaysOf, periodProgressOfTask, progressColor, shiftDate, shortDate,
  splitHours, stalledDaysOf, taskHours, taskRowH, taskStatus, weekName, weekdayShort, workdayCount,
  periodStatusOfTask,
  type DayCell, type GanttData, type GanttGroup, type GanttTask, type PeriodProgress, type TaskStatus,
} from './worklogGanttModel'
// API 函数统一加 api 前缀别名：本组件内部已有 deleteTask/deleteGroup 等同名局部函数，
// 不加别名会让本地函数把导入顶掉，编译期就报参数不匹配
import {
  createGroup as apiCreateGroup, createTask as apiCreateTask, deleteGroup as apiDeleteGroup,
  deleteTask as apiDeleteTask, fetchLedger, fetchTaskHistory, importLocalLedger, isVirtualGroup,
  reorderGroups as apiReorderGroups,
  restoreGroup as apiRestoreGroup, restoreTask as apiRestoreTask, restoreTaskState as apiRestoreState, toImportPayload,
  updateGroup as apiUpdateGroup, updateTask as apiUpdateTask, batchTasks as apiBatchTasks, type BatchAction, type LedgerCapacityMeta, type LedgerQuery, type LedgerResult,
} from './worklogApi'
import WorklogArchiveDrawer from './WorklogArchiveDrawer'
import WorklogCalendar from './WorklogCalendar'
import { doneAtOf } from './worklogReport'
import { noteToDisplayHtml, noteToText, sanitizeNoteHtml } from './noteRich'
// 日视图并入后的三项能力：它们都打在 biz_cpm_item 同一张表上，不是另一套数据
import AiAssistantDrawer from './AiAssistantDrawer'
import SourceImportModal from './SourceImportModal'
import RdmSyncBadge from './RdmSyncBadge'
import { fetchCpmRdmSyncStatus, setCpmRdmSync, realignCpmRdmSync, type CpmMeetingSourceVO } from '@/api/cpm'
import './worklogGantt.css'

dayjs.extend(isoWeek)

/**
 * 「項目甘特台账」视图（阶段一 UI，本地持久化）。
 *
 * 形态对标用户 Excel 原件：左側冻结窗格（需求合并单元格 × 子任务行，可收合），
 * 右側按周分组的連續圆角色条甘特（参考产研交付甘特：色条带 % 标签、点击弹详情卡）。
 * 耗时只计工作日（周末/节假日剔除，调休计入）；进度五段色（100% 绿）。
 * 导出复用共享层 documentExport：长图 PNG / A4 分页 PDF，另保留 CSV。
 */

interface DragState {
  groupId: string
  taskId: string
  mode: 'move' | 'resize'
  delta: number
  originStart: string
  originEnd: string
}

interface TaskRenderMeta {
  task: GanttTask
  rowH: number
  offsetInGroup: number
  markRow: boolean
  signalRow: boolean
  hours: number
  workdays: number
  overtime: number
  view: PeriodProgress
  color: string
}

interface GroupRenderMeta {
  group: GanttGroup
  rows: TaskRenderMeta[]
  top: number
  startRow: number
  endRow: number
  height: number
}

/** 台账空值：服务端未返回前不给任何假数据（同域铁律：后端不可用就如实报错，不回退示例） */
const EMPTY_LEDGER: GanttData = { groups: [], holidays: [], makeup: [], compOff: [], leave: [] }

/** 台账统一走通用模板：岗位词表只决定分类，而台账子任务的分类写死 general（服务端 LEDGER_CATEGORY 同源） */
const LEDGER_TEMPLATE_KEY = 'general'

/**
 * 耗时手改档位（小时）：以 8h（一个工作日）为轴，上下各留常用量。
 *
 * <p>不排 3h/6h 这类碎档：手工耗时是「我大概花了多少」而不是打卡记录，
 * 档位一多就变成另一个输入框，反而比直接写数字慢。
 * <p>超出本行工作日上限的档位在渲染时就滤掉（见 HoursEditor）：留一颗点不动的 40h
 * 只会让人反复点它，而正确解释在提示里已经写清楚了。
 */
const HOURS_CHIPS = [1, 2, 4, 8, 16, 24, 40]

/** 上百条时启用行级虚拟化；小数据保留自然流，避免为少量行引入绝对定位回归面。 */
const VIRTUAL_ROW_THRESHOLD = 60
const VIRTUAL_OVERSCAN_PX = 180
const ADD_ROW_H = 36
const END_CAP_H = 48
/** 导出快照里统计带的最大宽度：再宽就是六块空板，卡片字号并不随带宽放大 */
const STATS_CAPTURE_MAX_W = 1400

interface WorklogGanttProps {
  /** 管理者查看他人台账：只读，不展示任何变更入口；可通过 loadLedger 注入受权限校验的读取函数 */
  readOnly?: boolean
  /** 第一阶段mock/后续只读接口数据；传入后跳过服务端读取 */
  dataOverride?: GanttData
  /** 查询区首项：管理者台账用来放必选员工选择器 */
  leadingFilter?: ReactNode
  /** 前置条件未满足时隐藏其余查询条件，避免用户先筛选一个尚未确定的员工 */
  hideFilters?: boolean
  /** 前置条件未满足时的自定义空态；传入后不渲染统计、操作区和台账主体 */
  emptyState?: ReactNode
  /** 管理者台账注入受权限校验的读取函数；与 dataOverride 二选一 */
  loadLedger?: (query: LedgerQuery) => Promise<LedgerResult>
  /** 是否拥有写动作（cpm-my:edit）。默认 true 以保持既有直接挂载/只读预览调用方不破；
   *  个人台账页由 MyWorklog 传入真实授权，缺 edit 时退化为只读展示（后端仍独立裁决）。 */
  canEdit?: boolean
  /** 是否拥有 AI 整理动作（cpm-my:ai_cpm）：仅在可写时才可能生效，与后端 edit+ai_cpm 成对口径一致。 */
  canAi?: boolean
}

export default function WorklogGantt({ readOnly = false, dataOverride, leadingFilter, hideFilters = false, emptyState, loadLedger, canEdit = true, canAi = true }: WorklogGanttProps) {
  const { t } = useTranslation()
  // 写向 UI（新增/编辑/拖拽/导入/AI）的总开关：只读视图或无 edit 授权都进只读态；
  // 数据读取与更早归档等只读能力仍按 readOnly 判定，避免 view-only 个人用户连自己的台账都读不到。
  const viewOnly = readOnly || !canEdit
  const [data, setData] = useState<GanttData>(dataOverride ?? EMPTY_LEDGER)
  const [loading, setLoading] = useState(!dataOverride)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** 本地台账迁移向导：只在服务端台账为空、浏览器还存着旧数据时出现，导入一次就不再提 */
  const [localBackup, setLocalBackup] = useState<GanttData | null>(null)
  const [importing, setImporting] = useState(false)

  const [keywordDraft, setKeywordDraft] = useState('')
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all')
  const [planFilter, setPlanFilter] = useState<'all' | 'planned' | 'inserted' | 'follow'>('all')
  const [groupFilter, setGroupFilter] = useState<string>('all')
  const [showWeekends, setShowWeekends] = useState(true)
  const [colW, setColW] = useState(34)
  const [collapsed, setCollapsed] = useState(false)
  const [viewMode, setViewMode] = useState<'gantt' | 'list' | 'calendar'>('gantt')
  const [timePreset, setTimePreset] = useState<'lastWeek' | 'week' | 'lastMonth' | 'month' | 'all' | 'custom'>('week')
  const [customRange, setCustomRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)
  const [periodOffset, setPeriodOffset] = useState(0)
  const [paneAvail, setPaneAvail] = useState(0)
  /** 滚动容器实测宽度：左栏分档只看它，不看 window.innerWidth（侧边栏与内边距会吃掉 300px 以上） */
  const [paneClientW, setPaneClientW] = useState(0)
  const [sort, setSort] = useState<{ key: 'start' | 'progress' | 'hours' | null; dir: 1 | -1 }>({ key: null, dir: 1 })
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const [freshId, setFreshId] = useState<string | null>(null)
  const [exportBusy, setExportBusy] = useState<DocumentExportKind | 'csv' | null>(null)
  const [exportRenderAll, setExportRenderAll] = useState(false)
  const [scrollMetrics, setScrollMetrics] = useState({ top: 0, height: 0 })
  const [noteTarget, setNoteTarget] = useState<{ gid: string; tid: string; title: string; note: string } | null>(null)
  /** 阻塞/取消的原因弹层：两种标记都必填原因，共用一个面板按 kind 区分文案 */
  const [markTarget, setMarkTarget] = useState<{ kind: 'block' | 'cancel'; gid: string; task: GanttTask } | null>(null)
  const [markReason, setMarkReason] = useState('')
  const [markError, setMarkError] = useState<string | null>(null)
  /**
   * 日视图并入的三个面板开关。互斥不强制：AI 助手与导入面板面向不同的事，
   * 但同一时刻只会从功能区点一个，不在这里多花一层状态去管它。
   */
  const [aiOpen, setAiOpen] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(false)
  /**
   * RDM 回写总闸：整页取一次，不给每行发请求（与旧日视图同口径）。
   * 取失败时按「开」处理：把正常状态误报成「系统未开启回写」比沉默更误导，
   * 用户会因此不去检查自己那一侧的开关。
   */
  const [syncGateOpen, setSyncGateOpen] = useState(true)
  const [capacity, setCapacity] = useState<LedgerCapacityMeta>({
    loadedTaskCount: 0, matchingTaskCount: 0, truncated: false, hasEarlierArchive: false, earlierArchiveCount: 0,
  })
  const [archiveOpen, setArchiveOpen] = useState(false)
  /** 批量选择：存 task id（字符串，与行 key 同源）；批量提交成功后清空 */
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batchBusy, setBatchBusy] = useState(false)
  const [historyCache, setHistoryCache] = useState<Record<string, { history: { at: string; progress: number }[]; truncated: boolean }>>({})
  const [historyLoading, setHistoryLoading] = useState<Record<string, boolean>>({})
  const historyCacheRef = useRef<Record<string, { history: { at: string; progress: number }[]; truncated: boolean }>>({})
  const undoRef = useRef<(() => void) | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const statsRef = useRef<HTMLDivElement>(null)

  /* ---------- 時間維度查詢：六檔 + 周期翻頁偏移，實時聯動列表與統計 ---------- */
  const timeRange = useMemo(() => {
    const weekAt = (n: number) => { const s = mondayOf(dayjs()).add(n * 7, 'day'); return { start: s, end: s.add(6, 'day') } }
    if (timePreset === 'lastWeek') return weekAt(periodOffset - 1)
    if (timePreset === 'week') return weekAt(periodOffset)
    if (timePreset === 'lastMonth') { const s = dayjs().subtract(1, 'month').startOf('month').add(periodOffset, 'month'); return { start: s, end: s.endOf('month') } }
    if (timePreset === 'month') { const s = dayjs().startOf('month').add(periodOffset, 'month'); return { start: s, end: s.endOf('month') } }
    if (timePreset === 'custom' && customRange?.[0] && customRange?.[1]) {
      const len = customRange[1].diff(customRange[0], 'day') + 1
      const s = customRange[0].add(periodOffset * len, 'day')
      return { start: s, end: s.add(len - 1, 'day') }
    }
    return null
  }, [timePreset, customRange, periodOffset])
  const rangeLabel = useMemo(() => {
    if (!timeRange) return t('cpm.gantt.range.all', { defaultValue: '全部時間' })
    if (timePreset === 'week' || timePreset === 'lastWeek') {
      return t('cpm.gantt.range.week', {
        week: timeRange.start.isoWeek(), start: timeRange.start.format('MM-DD'), end: timeRange.end.format('MM-DD'),
        defaultValue: '第 {{week}} 週（{{start}} ~ {{end}}）',
      })
    }
    if (timePreset === 'month' || timePreset === 'lastMonth') return timeRange.start.format(t('cpm.gantt.range.monthFormat', { defaultValue: 'YYYY 年 MM 月' }))
    return `${timeRange.start.format('YYYY-MM-DD')} ~ ${timeRange.end.format('YYYY-MM-DD')}`
  }, [timeRange, timePreset, t])
  const rangeStartStr = timeRange ? fmt(timeRange.start) : null
  const rangeEndStr = timeRange ? fmt(timeRange.end) : null
  const hoursOf = (t: GanttTask) => (rangeStartStr && rangeEndStr ? hoursInPeriod(t, rangeStartStr, rangeEndStr, data) : taskHours(t, data))
  /**
   * 交集工作日数：与 hoursOf 走同一条区间口径。
   *
   * <p>加班量是「合计 − 工作日 × 8h」，两边用不同区间算就会得出
   * 「工时按本期截、工作日按整段算」的假加班（一场跳月的会被多算好几晚）。
   */
  const workdaysOf = (t: GanttTask) => {
    if (!t.start || !t.end) return 0
    if (!rangeStartStr || !rangeEndStr) return workdayCount(t.start, t.end, data)
    const s = t.start > rangeStartStr ? t.start : rangeStartStr
    const e = t.end < rangeEndStr ? t.end : rangeEndStr
    return e < s ? 0 : workdayCount(s, e, data)
  }
  const overtimeOf = (t: GanttTask) => splitHours(hoursOf(t), workdaysOf(t)).overtime

  /* ---------- 进度随查询周期联动 ----------
     快照值与回退种类都由服务端在 TaskVO 里算好（CpmProgressSnapshots），前端只读不重算；
     期末取 min(rangeEnd, today)。编辑弹层改的永远是 task.progress（当前真实值），不回填历史。 */
  const todayStr = fmt(dayjs())
  const viewEndStr = rangeEndStr ? (rangeEndStr < todayStr ? rangeEndStr : todayStr) : null
  const isPastView = !!rangeEndStr && rangeEndStr < todayStr
  const viewOf = (t: GanttTask): PeriodProgress => periodProgressOfTask(t)
  const periodShortName = timePreset === 'lastWeek' ? t('cpm.gantt.preset.lastWeek', { defaultValue: '上週' })
    : timePreset === 'week' ? t('cpm.gantt.preset.week', { defaultValue: '本週' })
    : timePreset === 'lastMonth' ? t('cpm.gantt.preset.lastMonth', { defaultValue: '上月' })
    : timePreset === 'month' ? t('cpm.gantt.preset.month', { defaultValue: '本月' })
    : timePreset === 'custom' ? t('cpm.gantt.preset.custom', { defaultValue: '自訂' })
    : t('common.all', { defaultValue: '全部' })
  const progColLabel = isPastView
    ? t('cpm.gantt.col.progressEnd', { name: periodShortName, defaultValue: '進度（{{name}}期末）' })
    : t('cpm.gantt.col.progress', { defaultValue: '當前進度' })

  /* ---------- 时间轴 ---------- */
  const days = useMemo(() => buildRange(data.groups, data, timeRange ?? undefined), [data, timeRange])
  const visibleDays = useMemo(
    () => (showWeekends ? days : days.filter(d => d.date.day() !== 0 && d.date.day() !== 6 || d.makeup)),
    [days, showWeekends],
  )
  /* 聚焦區間時日列自動鋪滿可用寬度（不留白）；全部檔保持基準密度橫滾。
   * 下限從基準密度放開到緊湊档：容器裝不下時寧可縮日列，也不讓左欄把時間軸頂出可視區——
   * 分檔預留的 need 就是按這個下限算的，兩邊必須同一個口徑，否則預留了寬度又拿不回来。 */
  const dayW = useMemo(() => {
    if (!timeRange || paneAvail <= 0 || visibleDays.length === 0) return colW
    return Math.max(GANTT_DAY_MIN_W, Math.floor(paneAvail / visibleDays.length))
  }, [timeRange, paneAvail, visibleDays.length, colW])
  const weeks = useMemo(() => {
    const out: { key: string; label: string; range: string; count: number }[] = []
    visibleDays.forEach(d => {
      const monday = d.date.subtract((d.date.day() + 6) % 7, 'day')
      const key = fmt(monday)
      const last = out[out.length - 1]
      if (last && last.key === key) last.count += 1
      else out.push({ key, label: weekName(out.length), range: `${monday.format('MM/DD')}–${monday.add(6, 'day').format('MM/DD')}`, count: 1 })
    })
    return out
  }, [visibleDays])

  /* ---------- 冻结左栏分档：拿实测容器宽度给时间轴让位（判据与降级顺序见 leftFitClass）---------- */
  const fitClass = useMemo(
    // 月历态不渲染台账表体，分档按列表态算（leftFitClass 只认 gantt/list）
    () => leftFitClass({ viewMode: viewMode === 'calendar' ? 'list' : viewMode, collapsed, paneClientW, dayCount: visibleDays.length, dayFloorW: GANTT_DAY_MIN_W }),
    [viewMode, collapsed, paneClientW, visibleDays.length],
  )

  /* ---------- 过滤 ---------- */
  const filteredGroups = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return data.groups
      .filter(g => groupFilter === 'all' || g.id === groupFilter)
      .map(g => {
        const groupHit = kw !== '' && g.title.toLowerCase().includes(kw)
        const tasks = g.tasks.filter(t => {
          if (statusFilter !== 'all' && (isPastView ? periodStatusOfTask(t) : taskStatus(t)) !== statusFilter) return false
          // 跟進是與 planType 正交的獨立維度：同一條任務可同時命中「臨時」與「跟進」兩檔，
          // 各檔按當前所選精確過濾、命中即顯示（口徑已寫進計劃屬性的 HelpPopover）
          if (planFilter === 'follow') { if (!t.followUp) return false } else if (planFilter !== 'all' && (t.planType ?? 'planned') !== planFilter) return false
          if (rangeStartStr && rangeEndStr) {
            // 時間篩選只作用於已排期任務；未排期在「全部」檔可見
            if (!overlaps(t, rangeStartStr, rangeEndStr)) return false
          }
          if (kw === '' || groupHit) return true
          return t.title.toLowerCase().includes(kw) || noteToText(t.note).toLowerCase().includes(kw)
        })
        return { ...g, tasks }
      })
      .filter(g => g.tasks.length > 0)
  }, [data.groups, keyword, statusFilter, planFilter, groupFilter, rangeStartStr, rangeEndStr, isPastView])

  const stats = useMemo(() => {
    const tasks = filteredGroups.flatMap(g => g.tasks)
    const statusOf = (t: GanttTask) => isPastView ? periodStatusOfTask(t) : taskStatus(t)
    const inRange = (d: string | null | undefined) => !!d && !!rangeStartStr && !!rangeEndStr && d >= rangeStartStr && d <= rangeEndStr
    // 周期檔三卡用期末快照（與匯報同源）；全部檔用當前狀態
    const done = rangeStartStr
      ? tasks.filter(t => inRange(doneAtOf(t))).length
      : tasks.filter(t => statusOf(t) === 'done').length
    const doing = tasks.filter(t => statusOf(t) === 'doing').length
    const pending = tasks.filter(t => statusOf(t) === 'todo' || statusOf(t) === 'plan').length
    const cancelled = tasks.filter(t => statusOf(t) === 'cancelled').length
    const inserted = tasks.filter(t => t.planType === 'inserted' && (rangeStartStr ? inRange(t.insertedAt ?? t.start) : true)).length
    const avg = tasks.length ? Math.round(tasks.reduce((s, t) => s + (rangeStartStr ? viewOf(t).value : t.progress), 0) / tasks.length) : 0
    const hours = tasks.filter(t => statusOf(t) !== 'cancelled').reduce((s, t) => s + hoursOf(t), 0)
    // 加班单独成数：它已经含在 hours 里，不拆出来统计卡就说不清“这 20h 是两天还是两天半”
    const overtime = tasks.filter(t => statusOf(t) !== 'cancelled').reduce((s, t) => s + overtimeOf(t), 0)
    return { total: tasks.length, done, doing, pending, cancelled, inserted, avg, hours, overtime }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredGroups, data, rangeStartStr, rangeEndStr, isPastView])
  const filterKey = `${keyword}|${statusFilter}|${planFilter}|${groupFilter}|${timePreset}|${rangeStartStr}|${rangeEndStr}`
  const totalTaskCount = useMemo(() => filteredGroups.reduce((sum, g) => sum + g.tasks.length, 0), [filteredGroups])
  const ledgerQuery = useMemo(() => ({
    start: rangeStartStr ?? undefined,
    end: rangeEndStr ?? undefined,
    keyword: keyword.trim() || undefined,
    status: statusFilter === 'all' ? undefined : statusFilter,
    planType: planFilter === 'all' ? undefined : planFilter,
    groupId: groupFilter === 'all' ? undefined : groupFilter,
  }), [rangeStartStr, rangeEndStr, keyword, statusFilter, planFilter, groupFilter])

  /* ---------- 读取：服务端台账是唯一真源；只读预览由 dataOverride 注入 ---------- */
  /**
   * 请求序号：只让「最新一次 reload」的结果落 state。
   *
   * <p>切换周期/筛选会连续触发 reload，慢的先回会把快的盖掉，出现「筛的是本周、
   * 数据却是上周」。用递增序号在回包处比对即可，绝不用 effect cleanup 翻 cancelled——
   * StrictMode 下 setup→cleanup→setup 会把唯一那次真实请求的结果一起丢弃（面板永久 loading）。
   */
  const reqSeqRef = useRef(0)
  const reload = useCallback(async () => {
    if (dataOverride || (readOnly && !loadLedger)) {
      setLoading(false)
      return
    }
    const seq = ++reqSeqRef.current
    try {
      const res = loadLedger ? await loadLedger(ledgerQuery) : await fetchLedger(ledgerQuery)
      if (seq !== reqSeqRef.current) return
      setData(res.data)
      const loaded = res.loadedTaskCount ?? res.data.groups.reduce((sum, g) => sum + g.tasks.length, 0)
      setCapacity({
        loadedTaskCount: loaded,
        matchingTaskCount: res.matchingTaskCount ?? loaded,
        truncated: res.truncated ?? false,
        hasEarlierArchive: res.hasEarlierArchive ?? false,
        earlierArchiveCount: res.earlierArchiveCount ?? 0,
      })
      setLoadError(null)
      if (!readOnly && res.data.groups.length === 0) {
        // 迁移向导：只在服务端为空且浏览器还存着旧台账时探一次，不弹窗不阻断
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          try {
            const legacy = JSON.parse(raw) as GanttData
            if (legacy?.groups?.length) setLocalBackup(legacy)
          } catch { /* 损坏的本地备份直接忽略 */ }
        }
      }
    } catch (e) {
      if (seq !== reqSeqRef.current) return
      setLoadError(e instanceof Error ? e.message : t('cpm.gantt.loadFailed', { defaultValue: '台账載入失敗' }))
    } finally {
      if (seq === reqSeqRef.current) setLoading(false)
    }
  }, [ledgerQuery, t, readOnly, dataOverride, loadLedger])

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    if (!dataOverride) return
    setData(dataOverride)
    const count = dataOverride.groups.reduce((sum, group) => sum + group.tasks.length, 0)
    setCapacity({
      loadedTaskCount: count,
      matchingTaskCount: count,
      truncated: false,
      hasEarlierArchive: false,
      earlierArchiveCount: 0,
    })
    setLoading(false)
  }, [dataOverride])

  useEffect(() => {
    if (readOnly) return
    fetchCpmRdmSyncStatus().then(s => setSyncGateOpen(s.enabled)).catch(() => undefined)
  }, [readOnly])

  /* ---------- 变更：本地先行（拖动/输入要跟手），服务端落定后刷新 ---------- */
  const dataRef = useRef(data)
  const reloadRef = useRef(reload)
  useEffect(() => { dataRef.current = data }, [data])
  useEffect(() => { reloadRef.current = reload }, [reload])

  const syncError = useCallback((e: unknown) => {
    message.error(e instanceof Error ? e.message : t('cpm.gantt.msg.syncFailed', { defaultValue: '保存失敗，請重試' }))
    void reloadRef.current()
  }, [t])

  const applyTaskPatch = useCallback((gid: string, tid: string, patch: Partial<GanttTask>, commit: boolean) => {
    if (readOnly) return null
    const origin = dataRef.current.groups.find(g => g.id === gid)?.tasks.find(t => t.id === tid)
    if (!origin) return null
    const merged: GanttTask = { ...origin, ...patch }
    if (patch.progress !== undefined) {
      /* 预览只负责跟手，不提前写流水；释放/确认时才落一笔，避免一次拖动造出十几条进度记录。 */
      if (!commit) {
        merged.progress = origin.progress
      } else if (patch.progress !== origin.progress) {
        merged.history = [...(origin.history ?? []), { at: fmt(dayjs()), progress: patch.progress }]
      }
      /* 视图含今天时期末快照就等于最新值（服务端 R 口径），本地快照必须跟着改：
         列上色条读的是 periodProgress，不同步就会停在旧值，用户以为拖动没生效；
         历史视图（区间整段早于今天）的期末是该期落定值，今天的调整不该覆写历史，不碰。 */
      if (!isPastView && (commit || patch.progress !== origin.progress)) {
        merged.periodProgress = patch.progress
        merged.periodProgressKind = 'live'
        merged.periodState = taskStatus({ ...merged, progress: patch.progress })
        if (commit) merged.latestProgressAt = fmt(dayjs())
      }
    }
    if (!isPastView && patch.cancelled !== undefined) {
      merged.periodState = patch.cancelled ? 'cancelled' : taskStatus({ ...merged, cancelled: false })
    }
    setData(d => ({
      ...d,
      groups: d.groups.map(g => g.id !== gid ? g : { ...g, tasks: g.tasks.map(t => t.id === tid ? merged : t) }),
    }))
    return merged
  }, [isPastView, readOnly])

  const persistTask = useCallback((gid: string, merged: GanttTask, patch?: Partial<GanttTask>) => {
    if (readOnly) return
    void apiUpdateTask(Number(merged.id), {
      groupId: Number(gid),
      title: merged.title,
      start: merged.start,
      end: merged.end,
      progress: merged.progress,
      note: merged.note,
      planType: merged.planType ?? 'planned',
      insertedAt: merged.insertedAt ?? null,
      followUp: merged.followUp,
      blocked: merged.blocked,
      blockedReason: merged.blockedReason ?? null,
      cancelled: merged.cancelled,
      cancelReason: merged.cancelReason ?? null,
      // 耗时只在真的动过时才提交：undefined=不改动，null=显式清除并回落到工作日口径
      hours: patch && 'hoursOverride' in patch ? patch.hoursOverride ?? null : undefined,
      hoursCleared: !!patch && 'hoursOverride' in patch && patch.hoursOverride == null,
    }).catch(syncError)
  }, [syncError, readOnly])

  const patchTask = useCallback((gid: string, tid: string, patch: Partial<GanttTask>) => {
    const merged = applyTaskPatch(gid, tid, patch, true)
    if (merged) persistTask(gid, merged, patch)
  }, [applyTaskPatch, persistTask])

  const previewTask = useCallback((gid: string, tid: string, patch: Partial<GanttTask>) => {
    applyTaskPatch(gid, tid, patch, false)
  }, [applyTaskPatch])

  const patchGroup = useCallback((gid: string, patch: Partial<GanttGroup>) => {
    if (readOnly) return
    const origin = dataRef.current.groups.find(g => g.id === gid)
    if (!origin) return
    setData(d => ({ ...d, groups: d.groups.map(g => g.id !== gid ? g : { ...g, ...patch }) }))
    // 虚拟分组（id=0）服务端没有对应行：改名落到它头上只会换来一句「工作項不存在」，界面层先拦住
    if (patch.title !== undefined && !isVirtualGroup(Number(gid))) {
      void apiUpdateGroup(Number(gid), { title: patch.title, hue: origin.hue }).catch(syncError)
    }
  }, [syncError, readOnly])
  /**
   * 未排期的行在週期檔永遠不可見：時間篩選只作用於已排期任務，未排期在「全部」檔可見。
   * <p>在週期檔下新增子任務/工作項，新行必然未排期，點下去就是「沒反應」——
   * 用戶以為失敗會連續再點，造出一串「子任務」。成功必須給反饋，並把定位去處擺成一個選擇：
   * 確認彈窗二選一——取消（留在當前週期視圖）或切到「全部」，切換後 freshId 隨即進入改名態，
   * 用戶可以直接操作這條新任務。不改週期觀察口徑：期檔混入不屬於該期的行，
   * 會讓列表與統計卡數字打架，也等於替用戶編造排期。
   */
  const offerLocateHidden = (label: string) => {
    if (!timeRange) return
    Modal.confirm({
      title: t('cpm.gantt.locate.title', { defaultValue: '新增成功，當前週期不顯示' }),
      width: 520,
      className: 'custom-confirm-modal',
      icon: <span className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></span>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>{t('cpm.gantt.locate.label', { defaultValue: '新增記錄：' })}</span><b>{label}</b></div>
          <p className="wg-locate-desc">{t('cpm.gantt.locate.desc', { defaultValue: '新任務還沒有排期，當前週期篩選不到它；切到「全部」就能改名與排期。' })}</p>
        </div>
      ),
      okText: t('cpm.gantt.locate.ok', { defaultValue: '切換到「全部」查看' }),
      cancelText: t('common.cancel', { defaultValue: '取消' }),
      onOk: () => { setTimePreset('all'); setPeriodOffset(0) },
    })
  }
  /**
   * AI 整理/关联导入落的新记录默认无排期（只带 workDate，不带计划起止），
   * 在周期档下会被时间筛选过滤掉。写完给一句提示，复用 offerLocateHidden 已登记的
   * 同一句口径文案，不新增 i18n key；不静默给记录编造排期。
   */
  const notifyUnscheduledHidden = useCallback(() => {
    if (timeRange) message.info(t('cpm.gantt.locate.desc', { defaultValue: '新任務還沒有排期，當前週期篩選不到它；切到「全部」就能改名與排期。' }))
  }, [timeRange, t])
  const addGroup = () => {
    if (readOnly) return
    void (async () => {
      try {
        const groupTitle = t('cpm.gantt.newItemTitle', { defaultValue: '新工作項' })
        const created = await apiCreateGroup({ title: groupTitle, hue: data.groups.length % GROUP_COLORS.length })
        await apiCreateTask({ groupId: created.id, title: t('cpm.gantt.subtaskN', { count: 1, defaultValue: '子任務 {{count}}' }), progress: 0 })
        await reload()
        setFreshId(String(created.id))
        offerLocateHidden(t('cpm.gantt.locate.withSubtask', { title: groupTitle, defaultValue: '{{title}}（含子任務 1）' }))
      } catch (e) { syncError(e) }
    })()
  }
  const addTask = (gid: string) => {
    if (readOnly) return
    void (async () => {
      try {
        const count = (data.groups.find(g => g.id === gid)?.tasks.length ?? 0) + 1
        const title = t('cpm.gantt.subtaskN', { count, defaultValue: '子任務 {{count}}' })
        const created = await apiCreateTask({
          groupId: Number(gid),
          title,
          progress: 0, planType: 'planned', insertedAt: null,
        })
        await reload()
        setFreshId(String(created.id))
        offerLocateHidden(title)
      } catch (e) { syncError(e) }
    })()
  }
  /**
   * 導入會議：一场会落一条未分组子任務，计划起止直接取会议预定起止。
   *
   * <p>不自动同名建工作項：会议标题当分组会把用户自建的工作項词表污染成会议流水账，
   * 而且同名的全局会议会撞 uk_cpm_group_title 唯一键。落到未分组，用户自己归档。
   * <p>重复导入不前端判：候选清单与点「導入」之间可能另一个标签页已导入，
   * 真裁判只能是服务端唯一键，这里只把撞键回成一句人话。
   */
  const importMeeting = async (row: CpmMeetingSourceVO) => {
    if (readOnly) return
    try {
      await apiCreateTask({
        groupId: null,
        title: row.title,
        start: fmt(dayjs(row.startTime)),
        end: fmt(dayjs(row.endTime)),
        progress: 0,
        planType: 'planned',
        sourceType: 'meeting',
        sourceRef: String(row.bookingId),
      })
      await reload()
      message.success(t('cpm.meetingImport.importedToast', { defaultValue: '已導入為工作記錄，計劃起止取會議起止時間' }))
    } catch (e) {
      syncError(e)
    }
  }

  /* 一次性迁移通道：服务端台账为空且浏览器还存着旧数据才出现。导入后把本地键改名为备份而不是直接删：
     导错还能退回去，删了就再也拿不回来 */
  const runLocalImport = () => {
    if (readOnly || !localBackup) return
    setImporting(true)
    void importLocalLedger(toImportPayload(localBackup))
      .then(async () => {
        message.success(t('cpm.gantt.import.done', {
          count: localBackup.groups.length, defaultValue: '已導入本地台账（{{count}} 個工作項）',
        }))
        localStorage.setItem(`${STORAGE_KEY}.imported`, JSON.stringify(localBackup))
        localStorage.removeItem(STORAGE_KEY)
        setLocalBackup(null)
        await reload()
      })
      .catch(syncError)
      .finally(() => setImporting(false))
  }

  /* 臨時插入標記：顯式人工標記、雙向可逆；insertedAt 預設今天 */
  const toggleInserted = useCallback((gid: string, task: GanttTask) => {
    if (readOnly) return
    const inserted = task.planType === 'inserted'
    patchTask(gid, task.id, inserted ? { planType: 'planned', insertedAt: null } : { planType: 'inserted', insertedAt: fmt(dayjs()) })
    message.success(inserted
      ? t('cpm.gantt.msg.planRestored', { defaultValue: '已恢復為原計劃' })
      : t('cpm.gantt.msg.insertedMarked', { date: fmt(dayjs()), defaultValue: '已標記臨時插入（{{date}}）' }))
  }, [patchTask, t, readOnly])
  /* 跟進工作標記：與 planType 正交的獨立維度（可「臨時+跟進」並存），雙向可逆 */
  const toggleFollowUp = useCallback((gid: string, task: GanttTask) => {
    if (readOnly) return
    const next = !task.followUp
    patchTask(gid, task.id, { followUp: next })
    message.success(next
      ? t('cpm.gantt.msg.followMarked', { defaultValue: '已標記為跟進工作' })
      : t('cpm.gantt.msg.followCleared', { defaultValue: '已取消跟進標記' }))
  }, [patchTask, t, readOnly])
  /**
   * 阻塞：原因必填的獨立標記維度——不佔用 status（statusOf 每次更新按進度重算會沖掉它），
   * 阻塞期間進度/備註/排期照常可編輯；解除不需原因但要二次確認，恢復由進度推导。
   */
  const toggleBlock = useCallback((gid: string, task: GanttTask) => {
    if (readOnly) return
    if (task.blocked) {
      Modal.confirm({
        title: t('cpm.gantt.block.unmarkTitle', { defaultValue: '確定解除阻塞？' }),
        className: 'custom-confirm-modal',
        icon: <span className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></span>,
        content: (
          <div className="confirm-info-card">
            <div className="confirm-info-row"><span>{t('cpm.gantt.confirm.labelTask', { defaultValue: '子任務：' })}</span><b>{task.title}</b></div>
            <div className="confirm-info-row"><span>{t('cpm.gantt.block.reasonLabel', { defaultValue: '阻塞原因：' })}</span><b>{task.blockedReason ?? ''}</b></div>
          </div>
        ),
        okText: t('cpm.gantt.block.unmarkOk', { defaultValue: '解除阻塞' }),
        cancelText: t('common.cancel', { defaultValue: '取消' }),
        onOk: () => {
          patchTask(gid, task.id, { blocked: false, blockedReason: null })
          message.success(t('cpm.gantt.msg.blockCleared', { defaultValue: '已解除阻塞，任務狀態按進度恢復' }))
        },
      })
      return
    }
    setMarkTarget({ kind: 'block', gid, task })
    setMarkReason(task.blockedReason ?? '')
    setMarkError(null)
  }, [patchTask, t, readOnly])
  /** 取消：必填原因；落定後編輯全凍結，僅保留刪除與恢復兩個入口 */
  const toggleCancel = useCallback((gid: string, task: GanttTask) => {
    if (readOnly) return
    setMarkTarget({ kind: 'cancel', gid, task })
    setMarkReason(task.cancelReason ?? '')
    setMarkError(null)
  }, [readOnly])
  const restoreCancelled = useCallback((gid: string, task: GanttTask) => {
    if (readOnly) return
    Modal.confirm({
      title: t('cpm.gantt.cancel.restoreTitle', { defaultValue: '恢復為可編輯狀態？' }),
      className: 'custom-confirm-modal',
      icon: <span className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></span>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>{t('cpm.gantt.confirm.labelTask', { defaultValue: '子任務：' })}</span><b>{task.title}</b></div>
          <div className="confirm-info-row"><span>{t('cpm.gantt.cancel.reasonLabel', { defaultValue: '取消原因：' })}</span><b>{task.cancelReason ?? t('cpm.gantt.cancel.meetingSource', { defaultValue: '來源會議已取消' })}</b></div>
        </div>
      ),
      okText: t('cpm.gantt.cancel.restoreOk', { defaultValue: '恢復' }),
      cancelText: t('common.cancel', { defaultValue: '取消' }),
      onOk: () => {
        // 恢复取消态走专用接口（软删 restore 是另一语义）；本地先解冻，失败由 syncError 重载还原
        setData(d => ({
          ...d,
          groups: d.groups.map(x => x.id !== gid ? x : {
            ...x,
            tasks: x.tasks.map(t => t.id === task.id ? {
              ...t, cancelled: false, cancelReason: null,
              ...(isPastView ? {} : { periodState: taskStatus({ ...t, cancelled: false }) }),
            } : t),
          }),
        }))
        void apiRestoreState(Number(task.id)).catch(syncError)
        message.success(t('cpm.gantt.msg.restored', { defaultValue: '已恢復，任務可正常編輯' }))
      },
    })
  }, [syncError, t, readOnly, isPastView])
  const submitMark = () => {
    if (readOnly || !markTarget) return
    const reason = markReason.trim()
    if (!reason) { setMarkError(t('cpm.gantt.msg.reasonRequired', { defaultValue: '原因為必填，請填寫後再確認' })); return }
    const { kind, gid, task } = markTarget
    if (kind === 'block') patchTask(gid, task.id, { blocked: true, blockedReason: reason })
    else patchTask(gid, task.id, { cancelled: true, cancelReason: reason })
    message.success(kind === 'block'
      ? t('cpm.gantt.msg.blocked', { defaultValue: '已標記阻塞，進度與備註仍可正常編輯' })
      : t('cpm.gantt.msg.cancelled', { defaultValue: '已取消該任務，編輯已凍結；僅可刪除或恢復' }))
    setMarkTarget(null)
  }
  const openNote = useCallback((g: GanttGroup, task: GanttTask) => {
    if (readOnly) return
    setNoteTarget({ gid: g.id, tid: task.id, title: task.title, note: task.note })
  }, [readOnly])
  const offerUndo = useCallback((label: string, restore: () => void) => {
    undoRef.current = restore
    message.open({
      key: 'wg-undo',
      duration: 6,
      content: (
        <span>
          {label}
          <Button type="link" size="small" onClick={() => { undoRef.current?.(); undoRef.current = null; message.destroy('wg-undo') }}>{t('cpm.gantt.undo', { defaultValue: '撤銷' })}</Button>
        </span>
      ),
    })
  }, [t])
  const deleteTask = useCallback((g: GanttGroup, task: GanttTask) => {
    if (readOnly) return
    Modal.confirm({
      title: t('cpm.gantt.confirm.deleteTaskTitle', { defaultValue: '確定刪除該子任務？' }),
      className: 'custom-confirm-modal',
      icon: <span className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></span>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>{t('cpm.gantt.confirm.labelItem', { defaultValue: '工作項：' })}</span><b>{g.title}</b></div>
          <div className="confirm-info-row"><span>{t('cpm.gantt.confirm.labelTask', { defaultValue: '子任務：' })}</span><b>{task.title}</b></div>
        </div>
      ),
      okText: t('common.confirmDelete', { defaultValue: '確認刪除' }),
      cancelText: t('common.cancel', { defaultValue: '取消' }),
      okButtonProps: { danger: true },
      onOk: () => {
        const idx = g.tasks.findIndex(x => x.id === task.id)
        setData(d => ({ ...d, groups: d.groups.map(x => x.id !== g.id ? x : { ...x, tasks: x.tasks.filter(y => y.id !== task.id) }) }))
        void apiDeleteTask(Number(task.id)).catch(syncError)
        offerUndo(t('cpm.gantt.msg.taskDeleted', { defaultValue: '已刪除子任務。' }), () => {
          void (async () => {
            try {
              await apiRestoreTask(Number(task.id))
              setData(d => ({
                ...d,
                groups: d.groups.map(x => {
                  if (x.id !== g.id) return x
                  const tasks = [...x.tasks]
                  tasks.splice(Math.min(idx, tasks.length), 0, task)
                  return { ...x, tasks }
                }),
              }))
              await reloadRef.current()
            } catch (e) { syncError(e) }
          })()
        })
      },
    })
  }, [offerUndo, syncError, t, readOnly])
  const deleteGroup = useCallback((g: GanttGroup) => {
    if (readOnly) return
    // 未分组虚拟容器不可删：它没有服务端行，DELETE /groups/0 只会报「工作項不存在或不属于本人」
    if (isVirtualGroup(Number(g.id))) return
    Modal.confirm({
      title: t('cpm.gantt.confirm.deleteItemTitle', { defaultValue: '確定刪除整個工作項？' }),
      className: 'custom-confirm-modal',
      icon: <span className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></span>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>{t('cpm.gantt.confirm.labelItem', { defaultValue: '工作項：' })}</span><b>{g.title}</b></div>
          <div className="confirm-info-row">
            <span>{t('cpm.gantt.confirm.labelContains', { defaultValue: '包含：' })}</span>
            <b>{t('cpm.gantt.confirm.subtaskCount', { count: g.tasks.length, defaultValue: '{{count}} 個子任務，一併刪除' })}</b>
          </div>
        </div>
      ),
      okText: t('common.confirmDelete', { defaultValue: '確認刪除' }),
      cancelText: t('common.cancel', { defaultValue: '取消' }),
      okButtonProps: { danger: true },
      onOk: () => {
        const idx = dataRef.current.groups.findIndex(x => x.id === g.id)
        setData(d => ({ ...d, groups: d.groups.filter(x => x.id !== g.id) }))
        void apiDeleteGroup(Number(g.id)).catch(syncError)
        offerUndo(t('cpm.gantt.msg.itemDeleted', { defaultValue: '已刪除工作項。' }), () => {
          void (async () => {
            try {
              await apiRestoreGroup(Number(g.id))
              setData(d => {
                const groups = [...d.groups]
                groups.splice(Math.min(Math.max(idx, 0), groups.length), 0, g)
                return { ...d, groups }
              })
              await reloadRef.current()
            } catch (e) { syncError(e) }
          })()
        })
      },
    })
  }, [offerUndo, syncError, t, readOnly])
  const reorder = useCallback((gid: string, fromId: string, toId: string) => {
    if (readOnly || fromId === toId) return
    setData(d => ({
      ...d,
      groups: d.groups.map(g => {
        if (g.id !== gid) return g
        const tasks = [...g.tasks]
        const from = tasks.findIndex(t => t.id === fromId)
        const to = tasks.findIndex(t => t.id === toId)
        if (from < 0 || to < 0) return g
        const [moved] = tasks.splice(from, 1)
        tasks.splice(to, 0, moved)
        return { ...g, tasks }
      }),
    }))
    // 子任务行序就是用户拖出来的事实：服务端按条目 id 顺序重排，不依赖前端临时 id
    const group = dataRef.current.groups.find(g => g.id === gid)
    if (group) {
      const next = [...group.tasks]
      const from = next.findIndex(t => t.id === fromId)
      const to = next.findIndex(t => t.id === toId)
      if (from >= 0 && to >= 0) {
        const [moved] = next.splice(from, 1)
        next.splice(to, 0, moved)
        void apiReorderGroups(next.map(t => Number(t.id))).catch(syncError)
      }
    }
  }, [syncError, readOnly])
  const commitStart = useCallback((gid: string, task: GanttTask, val: string | null) => {
    if (readOnly) return
    const patch: Partial<GanttTask> = { start: val }
    if (val && task.end && task.end < val) patch.end = val
    patchTask(gid, task.id, patch)
  }, [patchTask, readOnly])
  const commitEnd = useCallback((gid: string, task: GanttTask, val: string | null) => {
    if (readOnly) return
    if (val && task.start && val < task.start) {
      message.warning(t('cpm.gantt.msg.endBeforeStart', { defaultValue: '結束日期不能早於開始日期，已對齊開始日期' }))
      patchTask(gid, task.id, { end: task.start })
      return
    }
    patchTask(gid, task.id, { end: val })
  }, [patchTask, t, readOnly])
  const scheduleTask = useCallback((gid: string, tid: string, key: string) => {
    if (readOnly) return
    patchTask(gid, tid, { start: key, end: key })
  }, [patchTask, readOnly])
  const reloadLedger = useCallback(async () => { await reloadRef.current() }, [])
  const toggleSelect = useCallback((id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  /**
   * 批量操作：确认后一次提交，服务端逐项复用单条入口并逐项回报成败。
   * 不整批抛错——个别失败（如已取消不可编辑/版本冲突/RDM 拒写）只影响那一条。
   */
  const runBatch = useCallback((action: BatchAction, value?: boolean) => {
    if (viewOnly) return
    const ids = [...selected].map(Number).filter(n => Number.isFinite(n))
    if (ids.length === 0) return
    Modal.confirm({
      title: t('cpm.gantt.batch.confirmTitle', { count: ids.length, defaultValue: '確定對選中的 {{count}} 條執行批量操作？' }),
      className: 'custom-confirm-modal',
      icon: <span className={`confirm-icon-wrapper${action === 'delete' ? ' confirm-icon-wrapper--danger' : ''}`}><span className="confirm-icon-text">!</span></span>,
      content: <p>{t('cpm.gantt.batch.confirmDesc', { defaultValue: '逐條處理：個別條目失敗不影響其它條目，失敗原因會逐條列出。' })}</p>,
      okText: t('common.confirm', { defaultValue: '確認' }),
      cancelText: t('common.cancel', { defaultValue: '取消' }),
      okButtonProps: action === 'delete' ? { danger: true } : undefined,
      onOk: async () => {
        setBatchBusy(true)
        try {
          const res = await apiBatchTasks(action, ids, value)
          const firstError = res.results.find(r => !r.ok)?.error
          if (res.failed > 0) {
            message.warning(t('cpm.gantt.batch.partial', {
              success: res.success, failed: res.failed, reason: firstError ?? '',
              defaultValue: '成功 {{success}} 條，失敗 {{failed}} 條（{{reason}}）',
            }))
          } else {
            message.success(t('cpm.gantt.batch.done', { success: res.success, defaultValue: '已完成 {{success}} 條' }))
          }
          setSelected(new Set())
          await reloadRef.current()
        } finally {
          setBatchBusy(false)
        }
      },
    })
  }, [viewOnly, selected, t])
  const loadTaskHistory = useCallback(async (tid: string) => {
    if (readOnly) return
    if (historyCacheRef.current[tid] || historyLoading[tid]) return
    setHistoryLoading(current => ({ ...current, [tid]: true }))
    try {
      const result = await fetchTaskHistory(tid)
      historyCacheRef.current = { ...historyCacheRef.current, [tid]: result }
      setHistoryCache(historyCacheRef.current)
    } catch (e) {
      message.error(e instanceof Error ? e.message : t('cpm.gantt.msg.historyFailed', { defaultValue: '進度歷史載入失敗' }))
    } finally {
      setHistoryLoading(current => ({ ...current, [tid]: false }))
    }
  }, [historyLoading, t, readOnly])
  const scrollToToday = (smooth = true) => {
    const idx = visibleDays.findIndex(d => d.today)
    const el = scrollRef.current
    if (idx < 0 || !el) return
    // jsdom / 不支持滚动 API 的环境里没有 Element.scrollTo：以前直接调用会让整页在测试里炸掉，
    // 现在只放弃定位（本来也只是首屏体验优化），不影响台账渲染
    if (typeof el.scrollTo !== 'function') return
    const leftEl = el.querySelector('.wg-left')
    const sticky = leftEl ? getComputedStyle(leftEl).position === 'sticky' : true
    const leftW = leftEl ? leftEl.getBoundingClientRect().width : LEFT_W
    el.scrollTo({ left: Math.max(0, (sticky ? 0 : leftW) + idx * dayW - 60), behavior: smooth ? 'smooth' : 'auto' })
  }
  useEffect(() => {
    const raf = requestAnimationFrame(() => scrollToToday(false))
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* 量取甘特可用寬度与滚动窗口。
   * 只在布局相关状态变化、容器尺寸变化或滚动时量；高频 hover/drag 不再每 render 强制读布局。 */
  const measurePane = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const left = el.querySelector('.wg-left')
    const lw = left ? left.getBoundingClientRect().width : 0
    const next = Math.max(0, el.clientWidth - lw)
    setPaneAvail(v => (Math.abs(v - next) > 1 ? next : v))
    setPaneClientW(v => (Math.abs(v - el.clientWidth) > 1 ? el.clientWidth : v))
    const top = el.scrollTop
    const height = el.clientHeight
    setScrollMetrics(s => (Math.abs(s.top - top) < 2 && s.height === height ? s : { top, height }))
  }, [])
  useLayoutEffect(() => {
    measurePane()
  }, [measurePane, viewMode, collapsed, data.groups.length, filteredGroups.length, totalTaskCount, visibleDays.length, fitClass])
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        measurePane()
      })
    }
    const ro = new ResizeObserver(measurePane)
    ro.observe(el)
    window.addEventListener('resize', measurePane)
    el.addEventListener('scroll', onScroll, { passive: true })
    measurePane()
    return () => {
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('resize', measurePane)
      el.removeEventListener('scroll', onScroll)
    }
  }, [measurePane, loading, data.groups.length, filteredGroups.length, totalTaskCount])

  /* ---------- 导出：长图 PNG / A4 PDF / CSV ---------- */
  /** 全部档没有查询区间，但服务端也只回空区间；导出快照里的“全部”得拿实际取到的数据跨度来说话 */
  const loadedSpan = useMemo(() => {
    const dates: string[] = []
    filteredGroups.forEach(g => g.tasks.forEach(t => {
      if (t.start) dates.push(t.start)
      if (t.end) dates.push(t.end)
    }))
    if (!dates.length) return null
    dates.sort()
    return { start: dates[0], end: dates[dates.length - 1] }
  }, [filteredGroups])

  /** 导出标题：周期口径 + 「工作內容」。周期文案复用 rangeLabel，不另建一套取数口径 */
  const exportTitle = useMemo(() => {
    const period = timeRange
      ? rangeLabel
      : t('cpm.gantt.export.titleAll', {
          start: loadedSpan?.start ?? '-', end: loadedSpan?.end ?? '-',
          defaultValue: '全部（{{start}} ~ {{end}}）',
        })
    // 中英排版差异：以全角字/括号结尾不补空格（「…月工作內容」），以数字或半角括号结尾时必须补（「…2026 Work Content」）
    const sep = /[\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]$/.test(period) ? '' : ' '
    return `${period}${sep}${t('cpm.gantt.export.content', { defaultValue: '工作內容' })}`
  }, [timeRange, rangeLabel, loadedSpan, t])

  const runExport = async (kind: DocumentExportKind | 'csv') => {
    if (kind === 'csv') {
      // 传入当前周期上下文，让 CSV 的进度/状态/工时与屏幕同一投影（历史周期不再导出今天的实时值）
      exportCsv(filteredGroups, data, { rangeStart: rangeStartStr, rangeEnd: rangeEndStr, isPastView })
      message.success(t('cpm.gantt.msg.csvDone', { defaultValue: '已導出 CSV，Excel 可直接打開' }))
      return
    }
    setExportBusy(kind)
    // 虚拟化只挂载窗口行；导出前临时展开全量，避免长图/PDF 只截到当前可见区。
    const shouldRenderAll = totalTaskCount > VIRTUAL_ROW_THRESHOLD
    if (shouldRenderAll) setExportRenderAll(true)
    try {
      if (shouldRenderAll) {
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      }
      const src = sheetRef.current
      if (!src) { message.warning(t('cpm.gantt.msg.sheetNotReady', { defaultValue: '台账尚未載入' })); return }
      // 离屏克隆展开滚动区：截整张台账（全部周列 + 全部行），不动真实 DOM
      const host = document.createElement('div')
      host.className = 'wg-capture-host'
      const wrap = document.createElement('div')
      wrap.className = 'wg-capture'
      const clone = src.cloneNode(true) as HTMLElement
      /* 窄容器分档是为了在页面里看得见时间轴；导出的快照不该跟着收窄，
         否则长图/PDF 里的日期与备註会被压成零宽，还原成基准列宽再截 */
      clone.classList.remove('wg-sheet--fit', 'wg-sheet--fit-sm', 'wg-sheet--fit-xs', 'wg-sheet--left-scroll')
      /* 標題欄：快照脫離頁面後必須自解釋「這是哪個週期的台賬」，否則只剩一堆行列 */
      const title = document.createElement('div')
      title.className = 'wg-capture-title'
      const titleMain = document.createElement('div')
      titleMain.textContent = exportTitle
      const titleSub = document.createElement('div')
      titleSub.className = 'wg-capture-subtitle'
      titleSub.textContent = t('cpm.gantt.export.at', { time: dayjs().format('YYYY-MM-DD HH:mm'), defaultValue: '導出時間 {{time}}' })
      title.append(titleMain, titleSub)
      wrap.appendChild(title)
      /* 統計卡片一併入鏡：導出的該是「帶匯總的台賬快照」。只截表體時，
         拿到文件的人分不清「本期完成 8 項」指的是哪個口徑，卡片本身也無法轉成文字。 */
      const statsClone = statsRef.current?.cloneNode(true) as HTMLElement | undefined
      if (statsClone) {
        statsClone.classList.add('wg-stats--capture')
        // 計數動畫 1200ms 從 0 起跳，改完篩選立刻導出會截到半程數字；
        // 快照一律按 data-* 裡的終值覆寫，不留動畫中間態
        statsClone.querySelectorAll<HTMLElement>('.wg-stat__num').forEach(el => {
          const { statValue, statSuffix } = el.dataset
          if (statValue !== undefined) el.textContent = `${statValue}${statSuffix ?? ''}`
        })
        wrap.appendChild(statsClone)
      }
      wrap.appendChild(clone)
      host.appendChild(wrap)
      document.body.appendChild(host)
      if (statsClone) {
        // 帶寬取「表體實測寬」與上限的較小值：全部檔表體能拉到幾千像素寬，
        // 卡片跟著 1fr 撐開會變成空板；窄表體時又不能讓快照右側留白條
        const sheetW = clone.getBoundingClientRect().width
        statsClone.style.width = `${Math.max(320, Math.min(sheetW, STATS_CAPTURE_MAX_W))}px`
      }
      try {
        const fileBase = readOnly
          ? t('cpm.teamWorklog.exportFileBase', { date: fmt(dayjs()), defaultValue: '員工工作台帳_{{date}}' })
          : t('cpm.gantt.export.fileBase', { date: fmt(dayjs()), defaultValue: '我的工作記錄_{{date}}' })
        await exportDocument(wrap, kind, fileBase, { alias: 'cpm-worklog-gantt', fallbackName: 'worklog' })
        message.success(kind === 'image'
          ? t('cpm.gantt.export.imageDone', { defaultValue: '已下載當前台账的長圖快照' })
          : t('cpm.gantt.export.pdfDone', { defaultValue: '已下載當前台账的 A4 分頁 PDF' }))
      } finally {
        host.remove()
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : t('cpm.gantt.export.failed', { defaultValue: '導出失敗，請重試' }))
    } finally {
      if (shouldRenderAll) setExportRenderAll(false)
      setExportBusy(null)
    }
  }
  /* 截斷時導出只覆蓋已載入窗口：選單頂部用分組標題把範圍說清楚，
     否則拿到文件的人會把「最近 2000 條」誤讀成全量（二期才接服務端全量導出） */
  const exportScopeNote = capacity.truncated || capacity.hasEarlierArchive
    ? t('cpm.gantt.export.scopeLoaded', {
        loaded: capacity.loadedTaskCount,
        defaultValue: '僅匯出當前已載入 {{loaded}} 條',
      })
    : null
  const exportEntries: MenuProps['items'] = [
    { key: 'image', icon: <FileImageOutlined />, label: t('cpm.export.image', { defaultValue: '長圖圖片（PNG）' }) },
    { key: 'pdf', icon: <FilePdfOutlined />, label: t('cpm.export.pdf', { defaultValue: 'PDF 文件（A4 分頁）' }) },
    { key: 'csv', icon: <FileExcelOutlined />, label: t('cpm.gantt.export.csv', { defaultValue: 'Excel 表格（CSV）' }) },
  ]
  const exportItems: MenuProps['items'] = exportScopeNote
    ? [{ type: 'group', label: exportScopeNote, children: exportEntries }]
    : exportEntries

  const applySearch = () => setKeyword(keywordDraft)
  const resetSearch = () => { setKeywordDraft(''); setKeyword(''); setStatusFilter('all'); setPlanFilter('all'); setGroupFilter('all') }

  /* ---------- 列表模式排序 ---------- */
  const toggleSort = (key: 'start' | 'progress' | 'hours') => {
    setSort(s => (s.key === key ? (s.dir === 1 ? { key, dir: -1 } : { key: null, dir: 1 }) : { key, dir: 1 }))
  }
  const sortedGroups = useMemo(() => {
    if (!sort.key) return filteredGroups
    const key = sort.key
    const val = (t: GanttTask): string | number => (key === 'start' ? (t.start ?? '9999-12-31') : key === 'progress' ? viewOf(t).value : hoursOf(t))
    return filteredGroups.map(g => ({
      ...g,
      tasks: [...g.tasks].sort((a, b) => { const va = val(a); const vb = val(b); return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir }),
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredGroups, sort, rangeStartStr, rangeEndStr, data])
  const displayGroups = viewMode === 'list' ? sortedGroups : filteredGroups

  /* 行几何与派生值一次算完：左右两栏只消费同一份 meta，不再各自重复估行高、工时和信号标签。 */
  const renderGroups = useMemo<GroupRenderMeta[]>(() => {
    let rowCursor = 0
    let topCursor = 0
    return displayGroups.map(g => {
      const startRow = rowCursor
      const groupTop = topCursor
      let rowsTop = 0
      const rows = g.tasks.map(t => {
        const markRow = t.planType === 'inserted' || !!t.followUp || !!t.blocked || crossesWeek(t.start, t.end)
        const signalRow = overdueDaysOf(t) > 0 || stalledDaysOf(t) > 0
        const rowH = taskRowH(t.title, (markRow ? 1 : 0) + (signalRow ? 1 : 0))
        const view = viewOf(t)
        const hours = hoursOf(t)
        const workdays = workdaysOf(t)
        rowCursor += 1
        const offsetInGroup = rowsTop
        rowsTop += rowH
        return {
          task: t,
          rowH,
          offsetInGroup,
          markRow,
          signalRow,
          hours,
          workdays,
          overtime: splitHours(hours, workdays).overtime,
          view,
          color: progressColor(view.value),
        }
      })
      const height = rowsTop + (viewOnly ? 0 : ADD_ROW_H)
      topCursor += height
      return { group: g, rows, top: groupTop, startRow, endRow: rowCursor, height }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayGroups, data, rangeStartStr, rangeEndStr, readOnly])

  const flatRows = useMemo(() => {
    const out: { offset: number; height: number }[] = []
    renderGroups.forEach(g => g.rows.forEach(r => out.push({ offset: g.top + r.offsetInGroup, height: r.rowH })))
    return out
  }, [renderGroups])
  const contentHeight = useMemo(() => renderGroups.reduce((sum, g) => sum + g.height, 0) + END_CAP_H, [renderGroups])
  const virtualize = totalTaskCount > VIRTUAL_ROW_THRESHOLD && !exportRenderAll
  const visibleRange = useMemo(() => {
    if (!virtualize) return { start: 0, end: flatRows.length }
    const startPx = Math.max(0, scrollMetrics.top - VIRTUAL_OVERSCAN_PX)
    const endPx = scrollMetrics.top + Math.max(scrollMetrics.height, 320) + VIRTUAL_OVERSCAN_PX
    let start = 0
    while (start < flatRows.length && flatRows[start].offset + flatRows[start].height < startPx) start += 1
    let end = flatRows.length
    while (end > start && flatRows[end - 1].offset > endPx) end -= 1
    return { start, end }
  }, [virtualize, flatRows, scrollMetrics])
  const atBottom = scrollMetrics.height <= 0 || scrollMetrics.top + scrollMetrics.height >= contentHeight - 4

  const statCards = [
    { label: t('cpm.gantt.stat.avg', { defaultValue: '項目平均進度' }), value: stats.avg, suffix: t('cpm.gantt.suffix.percent', { defaultValue: '%' }), icon: <DashboardOutlined />, color: 'var(--brand)', bg: 'var(--brand-soft)', title: t('cpm.gantt.stat.avgTip', { defaultValue: '區間內任務的當前平均進度' }) },
    { label: rangeStartStr ? t('cpm.gantt.stat.doneInPeriod', { defaultValue: '本期完成' }) : t('cpm.status.done', { defaultValue: '已完成' }), value: stats.done, suffix: t('cpm.gantt.suffix.item', { defaultValue: ' 項' }), icon: <CheckCircleOutlined />, color: 'var(--success)', bg: 'var(--success-soft)', title: rangeStartStr ? t('cpm.gantt.stat.doneTip', { defaultValue: '完成時點落在查詢區間（與匯報同口徑）' }) : t('cpm.gantt.stat.doneNowTip', { defaultValue: '當前狀態為已完成' }) },
    { label: t('cpm.status.doing', { defaultValue: '進行中' }), value: stats.doing, suffix: t('cpm.gantt.suffix.item', { defaultValue: ' 項' }), icon: <SyncOutlined />, color: 'var(--info)', bg: 'var(--info-soft)', title: rangeStartStr ? t('cpm.gantt.stat.doingTip', { defaultValue: '期末進度 1–99%' }) : t('cpm.gantt.stat.doingNowTip', { defaultValue: '當前狀態為進行中' }) },
    { label: rangeStartStr ? t('cpm.gantt.stat.pendingStart', { defaultValue: '待啟動' }) : t('cpm.gantt.stat.pendingNow', { defaultValue: '待完成' }), value: stats.pending, suffix: t('cpm.gantt.suffix.item', { defaultValue: ' 項' }), icon: <ClockCircleOutlined />, color: 'var(--warning)', bg: 'var(--warning-soft)', title: rangeStartStr ? t('cpm.gantt.stat.pendingTip', { defaultValue: '期末進度 0%' }) : t('cpm.gantt.stat.pendingNowTip', { defaultValue: '當前狀態為待處理/待排期' }) },
    {
      label: stats.overtime > 0
        ? t('cpm.gantt.stat.hoursWithOt', { overtime: stats.overtime, defaultValue: '總耗時・含加班 {{overtime}}h' })
        : t('cpm.gantt.stat.hours', { defaultValue: '總耗時（工作日口徑）' }),
      value: stats.hours, suffix: ' h', icon: <FieldTimeOutlined />, color: 'var(--purple)', bg: 'var(--purple-soft)',
      title: stats.overtime > 0
        ? t('cpm.gantt.stat.hoursSplitTip', { normal: stats.hours - stats.overtime, overtime: stats.overtime, defaultValue: '正常 {{normal}}h ＋ 加班 {{overtime}}h；加班不另存列，由合计减工作日 × 8h 派生' })
        : t('cpm.gantt.stat.hoursTip', { defaultValue: '區間交集工作日 × 8h' }),
    },
    { label: t('cpm.gantt.plan.inserted', { defaultValue: '臨時任務' }), value: stats.inserted, suffix: t('cpm.gantt.suffix.item', { defaultValue: ' 項' }), icon: <ThunderboltOutlined />, color: 'var(--warning-deep)', bg: 'var(--warning-soft)', title: rangeStartStr ? t('cpm.gantt.stat.insertedTip', { defaultValue: '插入時點落在查詢區間' }) : t('cpm.gantt.stat.insertedAllTip', { defaultValue: '全部標記為臨時任務的工作項' }) },
  ]

  return (
    <div>
      {loadError && (
        <Alert type="error" showIcon style={{ marginBottom: 14 }}
          message={t('cpm.gantt.loadFailed', { defaultValue: '台账載入失敗' })} description={loadError}
          action={<Button size="small" onClick={() => void reload()}>{t('cpm.sourceImport.retry', { defaultValue: '重試' })}</Button>} />
      )}
      {capacity.truncated && (
        <Alert type="info" showIcon style={{ marginBottom: 14 }}
          message={t('cpm.gantt.capacity.truncated', {
            loaded: capacity.loadedTaskCount, matching: capacity.matchingTaskCount,
            defaultValue: '目前載入 {{loaded}} 條，當前查詢共 {{matching}} 條',
          })}
          description={t('cpm.gantt.capacity.truncatedDesc', { defaultValue: '為保持页面流畅，单次只载入最近记录。请缩小时间范围，或查看更早归档。' })}
          action={!readOnly && capacity.hasEarlierArchive ? (
            <Button size="small" onClick={() => setArchiveOpen(true)}>{t('cpm.gantt.capacity.openArchive', { defaultValue: '查看更早归档' })}</Button>
          ) : undefined} />
      )}
      {/* 搜索區：單排彈性布局，自定義區間出現時把查詢/重置往後擠 */}
      <div className="search-section wg-search">
        <Form layout="inline" onFinish={applySearch}>
          {leadingFilter}
          {!hideFilters && (
            <>
          <Form.Item label={t('cpm.gantt.search.keyword', { defaultValue: '關鍵詞' })}>
            <Input
              allowClear
              prefix={<SearchOutlined style={{ color: 'var(--text-3)' }} />}
              placeholder={t('cpm.gantt.search.keywordPlaceholder', { defaultValue: '工作項 / 子任務 / 備註' })}
              value={keywordDraft}
              onChange={e => { setKeywordDraft(e.target.value); if (!e.target.value) setKeyword('') }}
              onPressEnter={applySearch}
            />
          </Form.Item>
          <Form.Item label={t('cpm.gantt.search.status', { defaultValue: '狀態' })}>
            <Select
              value={statusFilter}
              onChange={v => setStatusFilter(v)}
              options={[
                { value: 'all', label: t('cpm.gantt.search.allStatus', { defaultValue: '全部狀態' }) },
                ...(Object.keys(TASK_STATUS_META) as TaskStatus[]).map(s => ({ value: s, label: TASK_STATUS_META[s].label })),
              ]}
            />
          </Form.Item>
          <Form.Item label={(
            <span>
              {t('cpm.gantt.search.plan', { defaultValue: '計劃屬性' })}
              <HelpPopover
                title={t('cpm.gantt.plan.caliberTitle', { defaultValue: '計劃屬性過濾口徑' })}
                content={t('cpm.gantt.plan.caliber', { defaultValue: '「計劃任務」與「臨時任務」互斥，每條任務只屬其一；「跟進任務」是獨立維度——一條任務可以既是臨時任務又被標記跟進，切到這兩檔都會看到它。各檔按當前所選精確過濾，命中即顯示。' })}
                ariaLabel={t('cpm.gantt.plan.caliberTitle', { defaultValue: '計劃屬性過濾口徑' })}
                width={340}
              />
            </span>
          )}>
            <Select
              value={planFilter}
              onChange={v => setPlanFilter(v)}
              options={[
                { value: 'all', label: t('cpm.gantt.search.allPlan', { defaultValue: '全部屬性' }) },
                { value: 'planned', label: t('cpm.gantt.plan.planned', { defaultValue: '計劃任務' }) },
                { value: 'inserted', label: t('cpm.gantt.plan.inserted', { defaultValue: '臨時任務' }) },
                { value: 'follow', label: t('cpm.gantt.plan.follow', { defaultValue: '跟進任務' }) },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('cpm.gantt.col.item', { defaultValue: '工作項' })}>
            <Select
              className="wg-select-group"
              value={groupFilter}
              onChange={v => setGroupFilter(v)}
              options={[{ value: 'all', label: t('cpm.gantt.search.allItem', { defaultValue: '全部工作項' }) }, ...data.groups.filter(g => !g.virtual).map(g => ({ value: g.id, label: g.title }))]}
            />
          </Form.Item>
          <Form.Item label={t('cpm.gantt.search.cycle', { defaultValue: '工作週期' })} className="wg-item-cycle">
            <div className="wg-cycle-row">
              <div className="wg-time-field">
                <Segmented
                  value={timePreset}
                  onChange={v => { setTimePreset(v as typeof timePreset); setPeriodOffset(0); if (v !== 'custom') setCustomRange(null) }}
                  options={[
                    { label: t('cpm.gantt.preset.lastWeek', { defaultValue: '上週' }), value: 'lastWeek' },
                    { label: t('cpm.gantt.preset.week', { defaultValue: '本週' }), value: 'week' },
                    { label: t('cpm.gantt.preset.lastMonth', { defaultValue: '上月' }), value: 'lastMonth' },
                    { label: t('cpm.gantt.preset.month', { defaultValue: '本月' }), value: 'month' },
                    { label: t('common.all', { defaultValue: '全部' }), value: 'all' },
                    { label: t('cpm.gantt.preset.custom', { defaultValue: '自定義' }), value: 'custom' },
                  ]}
                />
                <span className="wg-periodnav">
                  <Button size="small" icon={<LeftOutlined />} disabled={!timeRange} onClick={() => setPeriodOffset(o => o - 1)} aria-label={t('cpm.gantt.period.prev', { defaultValue: '上一期' })} />
                  <Button size="small" icon={<RightOutlined />} disabled={!timeRange} onClick={() => setPeriodOffset(o => o + 1)} aria-label={t('cpm.gantt.period.next', { defaultValue: '下一期' })} />
                  {periodOffset !== 0 && (
                    <Button size="small" type="link" onClick={() => setPeriodOffset(0)}>{t('cpm.gantt.period.back', { defaultValue: '回本期' })}</Button>
                  )}
                </span>
                {timePreset === 'custom' && (
                  <DatePicker.RangePicker style={{ width: 260 }} value={customRange} onChange={v => { setCustomRange(v); setPeriodOffset(0) }} allowClear={false} />
                )}
                <span className="wg-rangechip"><CalendarOutlined />{rangeLabel}</span>
              </div>
              <span className="wg-search-btns">
                <Button type="primary" icon={<SearchOutlined />} onClick={applySearch}>{t('common.search', { defaultValue: '查詢' })}</Button>
                <Button icon={<ReloadOutlined />} onClick={resetSearch}>{t('common.reset', { defaultValue: '重置' })}</Button>
              </span>
            </div>
          </Form.Item>
            </>
          )}
        </Form>
      </div>

      {emptyState ?? (
        <>
      {/* 統計卡片：§B.7 三段式動效卡，搜索區下方，key 觸發計數動效 */}
      <div className="wg-stats" key={filterKey} ref={statsRef}>
        {statCards.map(c => (
          <div key={c.label} className="wg-stat" style={{ '--stat-color': c.color, '--stat-bg': c.bg } as CSSProperties}>
            <div className="wg-stat__icon">{c.icon}</div>
            {/* data-* 存的是未走動畫的終值，供導出快照覆寫（見 runExport 註解） */}
            <div className="wg-stat__num" data-stat-value={c.value.toLocaleString()} data-stat-suffix={c.suffix}>
              <AnimatedNumber value={c.value} suffix={c.suffix} />
            </div>
            <div className="wg-stat__label" title={c.title}>{c.label}</div>
          </div>
        ))}
      </div>

      {/* 操作區：功能全左、新增右（時間查詢已移入搜索區） */}
      <div className="action-section wg-actions">
        <div className="wg-actions__row">
            {!viewOnly && <Button type="primary" icon={<PlusOutlined />} onClick={addGroup}>{t('cpm.gantt.action.addItem', { defaultValue: '新增工作項' })}</Button>}
            <Tooltip title={t('cpm.gantt.action.ganttSwitchTip', { defaultValue: '開啟顯示甘特圖，關閉切換為列表' })}>
              <Switch
                checked={viewMode === 'gantt'}
                onChange={c => setViewMode(c ? 'gantt' : 'list')}
                checkedChildren={t('cpm.gantt.action.gantt', { defaultValue: '甘特' })}
                unCheckedChildren={t('cpm.gantt.action.list', { defaultValue: '列表' })}
              />
            </Tooltip>
            {/* 月历：只读俯瞰，与列表/甘特共用同一份已过滤数据；再点一次回到甘特 */}
            <Button
              size="small"
              icon={<CalendarOutlined />}
              type={viewMode === 'calendar' ? 'primary' : 'default'}
              onClick={() => setViewMode(m => (m === 'calendar' ? 'gantt' : 'calendar'))}
            >
              {t('cpm.gantt.calendar.title', { defaultValue: '日曆' })}
            </Button>
            {viewMode === 'gantt' && (
              <>
                <Button
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() => setCollapsed(c => !c)}
                >{collapsed ? t('cpm.gantt.action.expandLeft', { defaultValue: '展開左欄' }) : t('cpm.gantt.action.collapseLeft', { defaultValue: '收合左欄' })}</Button>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                  {t('cpm.gantt.action.showWeekends', { defaultValue: '顯示周末' })} <Switch size="small" checked={showWeekends} onChange={setShowWeekends} />
                </span>
                <Select
                  size="small"
                  style={{ width: 96 }}
                  value={colW}
                  onChange={v => setColW(v)}
                  options={[
                    { value: 26, label: t('cpm.gantt.density.compact', { defaultValue: '緊湊' }) },
                    { value: 34, label: t('cpm.gantt.density.standard', { defaultValue: '標準' }) },
                    { value: 44, label: t('cpm.gantt.density.loose', { defaultValue: '寬鬆' }) },
                  ]}
                />
                <Button size="small" icon={<AimOutlined />} onClick={() => scrollToToday()}>{t('cpm.gantt.action.today', { defaultValue: '回到今天' })}</Button>
              </>
            )}
            <Dropdown trigger={['click']} disabled={!!exportBusy} menu={{ items: exportItems, onClick: ({ key }) => void runExport(key as DocumentExportKind | 'csv') }}>
              <Button className="btn-export" icon={<DownloadOutlined />} loading={!!exportBusy}>{t('common.export', { defaultValue: '導出' })}</Button>
            </Dropdown>
            {/* 日视图并进来的三个录入入口：都在功能区，因为它们都是「新建一批子任務」的动作，
                放在列表里就会被当成行内操作，而它们一次可能写好几行；只读视图不展示 */}
            {!viewOnly && (
              <>
                {canAi && (
                  <Tooltip title={t('cpm.gantt.action.aiTip', { defaultValue: '把流水账粘进来，系统拆成子任務草稿供你勾选' })}>
                    <Button icon={<RobotOutlined />} onClick={() => setAiOpen(true)}>{t('cpm.gantt.action.ai', { defaultValue: 'AI 助手' })}</Button>
                  </Tooltip>
                )}
                <Tooltip title={t('cpm.sourceImport.tip', { defaultValue: '一键带入本人的需求、任务、会议本体与会议行动项' })}>
                  <Button icon={<ImportOutlined />} onClick={() => setSourceOpen(true)}>{t('cpm.sourceImport.button', { defaultValue: '關聯導入' })}</Button>
                </Tooltip>
              </>
            )}
            {/* 「導入會議」不再单独一颗按钮：它与「關聯導入」写的是同一批 biz_cpm_item、
                差的只是日期语义（区间 vs 单日），并成一个面板里的两个档才不会让人
                在两个入口之间猜「该从哪边进」。節假日配置已升为独立菜单，也不在这跳转。 */}
            {/* 导入本地台账：以前只空状态里才出现，台账已有数据的人永远看不到迁移入口，
                旧账就永远留在浏览器里——它在功能区里就该看得见，没东西可导时整不出现 */}
            {!viewOnly && localBackup && (
              <Tooltip title={t('cpm.gantt.import.tip', { defaultValue: '把这台浏览器里记的旧台账一次性搬进服务端' })}>
                <Button icon={<ImportOutlined />} loading={importing} onClick={runLocalImport}>
                  {t('cpm.gantt.import.button', { defaultValue: '導入本地台账' })}
                </Button>
              </Tooltip>
            )}
        </div>
        {/* 批量操作条：仅在有选中时出现；写向 UI 一律走 viewOnly 门控（缺 edit 授权不出现） */}
        {!viewOnly && selected.size > 0 && (
          <div className="wg-actions__row wg-batch">
            <span className="wg-batch__count">
              {t('cpm.gantt.batch.selected', { count: selected.size, defaultValue: '已選 {{count}} 條' })}
            </span>
            <Button size="small" loading={batchBusy} onClick={() => runBatch('complete')}>
              {t('cpm.gantt.batch.complete', { defaultValue: '批量完成' })}
            </Button>
            <Button size="small" loading={batchBusy} onClick={() => runBatch('restore')}>
              {t('cpm.gantt.batch.restore', { defaultValue: '批量恢復' })}
            </Button>
            <Button size="small" loading={batchBusy} onClick={() => runBatch('followUp', true)}>
              {t('cpm.gantt.batch.followOn', { defaultValue: '標記跟進' })}
            </Button>
            <Button size="small" loading={batchBusy} onClick={() => runBatch('followUp', false)}>
              {t('cpm.gantt.batch.followOff', { defaultValue: '取消跟進' })}
            </Button>
            <Button size="small" loading={batchBusy} onClick={() => runBatch('inserted', true)}>
              {t('cpm.gantt.batch.insertedOn', { defaultValue: '標記臨時' })}
            </Button>
            <Button size="small" loading={batchBusy} onClick={() => runBatch('inserted', false)}>
              {t('cpm.gantt.batch.insertedOff', { defaultValue: '取消臨時' })}
            </Button>
            <Button size="small" danger loading={batchBusy} onClick={() => runBatch('delete')}>
              {t('cpm.gantt.batch.delete', { defaultValue: '批量刪除' })}
            </Button>
            <Button size="small" type="link" onClick={() => setSelected(new Set())}>
              {t('cpm.gantt.batch.clear', { defaultValue: '取消選擇' })}
            </Button>
          </div>
        )}
      </div>

      {/* 台账主体 */}
      {loading ? (
        <div className="wg-empty">
          <h3>{t('cpm.gantt.loading', { defaultValue: '台账加載中…' })}</h3>
          <p>{t('cpm.gantt.loadingDesc', { defaultValue: '數據來自服務端台账，工時按工作日口徑計算。' })}</p>
        </div>
      ) : data.groups.length === 0 ? (
        <div className="wg-empty">
          <EmptyArt />
          <h3>{readOnly ? t('cpm.teamWorklog.empty.title', { defaultValue: '該員工暫無工作記錄' }) : t('cpm.gantt.empty.title', { defaultValue: '還沒有工作項台账' })}</h3>
          <p>{readOnly ? t('cpm.teamWorklog.empty.desc', { defaultValue: '目前沒有可查看的工作項與子任務。' }) : t('cpm.gantt.empty.desc', { defaultValue: '新增一個工作項標題，拆分子任務並排期，甘特圖會按工作日自動鋪開。' })}</p>
          {!viewOnly && (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <Button type="primary" icon={<PlusOutlined />} onClick={addGroup}>{t('cpm.gantt.action.addItem', { defaultValue: '新增工作項' })}</Button>
              {localBackup && (
                <Button icon={<ImportOutlined />} loading={importing} onClick={runLocalImport}>{t('cpm.gantt.import.button', { defaultValue: '導入本地台账' })}</Button>
              )}
            </div>
          )}
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="wg-empty">
          <h3>{t('cpm.gantt.emptyFiltered.title', { defaultValue: '沒有符合條件的記錄' })}</h3>
          <p>{t('cpm.gantt.emptyFiltered.desc', { defaultValue: '調整關鍵詞或狀態篩選，或清除篩選查看全部工作項。' })}</p>
          <Button onClick={resetSearch}>{t('cpm.gantt.emptyFiltered.clear', { defaultValue: '清除篩選' })}</Button>
        </div>
      ) : viewMode === 'calendar' ? (
        <WorklogCalendar groups={filteredGroups} data={data} anchor={timeRange?.start ?? dayjs()} />
      ) : (
        <div className={`wg-sheet${viewOnly ? ' wg-sheet--readonly' : ''}${collapsed && viewMode === 'gantt' ? ' wg-sheet--collapsed' : ''}${viewMode === 'list' ? ' wg-sheet--list' : ''}${fitClass}`} ref={sheetRef}>
          <div className="wg-scroll" ref={scrollRef}>
            <div className="wg-body">
              {/* 左側冻结窗格（可收合） */}
              <div className="wg-left">
                <div className="wg-lhead">
                  {([
                    [t('cpm.gantt.col.item', { defaultValue: '工作項' }), 'var(--wg-req)', 'wg-h--req'],
                    [t('cpm.gantt.col.task', { defaultValue: '任務子項' }), 'var(--wg-task)', 'wg-h--task'],
                    [t('cpm.gantt.col.start', { defaultValue: '開始日期' }), 'var(--wg-date)', 'wg-h--start'],
                    [t('cpm.gantt.col.end', { defaultValue: '結束日期' }), 'var(--wg-date)', 'wg-h--end'],
                    [t('cpm.gantt.col.hours', { defaultValue: '耗時' }), 'var(--wg-hours)', 'wg-h--hours'],
                    [progColLabel, 'var(--wg-prog)', 'wg-h--prog'],
                    /* 列名用公共层的 common.colStatus（与其他列表页表头同一词），不另造重复词条 */
                    [t('common.colStatus', { defaultValue: '狀態' }), 'var(--wg-status)', 'wg-h--status'],
                    [t('cpm.gantt.col.note', { defaultValue: '備註原因' }), 'var(--wg-note)', 'wg-h--note'],
                    [t('cpm.gantt.col.ops', { defaultValue: '操作' }), 'var(--wg-ops)', 'wg-h--ops'],
                  ] as const).filter(([, , cls]) => !viewOnly || cls !== 'wg-h--ops').map(([label, w, cls]) => {
                    const sortKey = cls === 'wg-h--start' ? 'start' as const : cls === 'wg-h--prog' ? 'progress' as const : cls === 'wg-h--hours' ? 'hours' as const : null
                    const sortable = sortKey !== null && viewMode === 'list'
                    return (
                      <div
                        key={label}
                        className={`wg-lhead__cell ${cls}${sortable ? ' wg-h--sortable' : ''}`}
                        style={{ width: w }}
                        onClick={sortable && sortKey ? () => toggleSort(sortKey) : undefined}
                      >
                        {cls === 'wg-h--prog' && isPastView
                          ? <Tooltip title={viewOnly
                              ? t('cpm.teamWorklog.progress.readonlyTip', { defaultValue: '顯示該查詢周期期末的落定進度；只讀查看，不可修改。' })
                              : t('cpm.gantt.col.progressEndTip', { defaultValue: '顯示該查詢周期期末的落定值；期內無更新沿用期前最後一筆，從未更新為 0%。點擊行內進度可更新最新值。' })}>{label}</Tooltip>
                          : label}
                        {sortable && sort.key === sortKey && (sort.dir === 1 ? <CaretUpOutlined /> : <CaretDownOutlined />)}
                      </div>
                    )
                  })}
                </div>
                {renderGroups.map(gm => {
                  const g = gm.group
                  return (
                    <div
                      key={g.id}
                      className="wg-group"
                      style={{
                        '--group-color': GROUP_COLORS[g.hue % GROUP_COLORS.length],
                        ...(virtualize ? { height: gm.height } : {}),
                      } as CSSProperties}
                    >
                      <div className="wg-req">
                        <div className="wg-req__title">
                          {/* 虚拟分组：服务端 title=null 汇成空字符串，直接渲染就是生产上那条「没有名称的工作項」；
                              它是只读容器，不给 InlineText 改名入口，词由界面按语言给 */}
                          {g.virtual ? (
                            <Tooltip title={t('cpm.gantt.req.ungroupedTip', { defaultValue: '未歸檔到工作項的記錄（舊日報流水/關聯導入）。此分組不可改名或刪除，刪除或移動其中的子任務即可清空它。' })}>
                              <span className="wg-inline">{t('cpm.gantt.req.ungroupedTitle', { defaultValue: '未分組記錄' })}</span>
                            </Tooltip>
                          ) : (
                            <InlineText value={g.title} autoEdit={freshId === g.id} editable={!viewOnly} onSave={v => patchGroup(g.id, { title: v })} />
                          )}
                        </div>
                        {!viewOnly && (
                          <div className="wg-req__ops">
                            <Tooltip title={t('cpm.gantt.req.addTask', { defaultValue: '添加子任務' })}>
                              <Button type="link" size="small" icon={<PlusOutlined />} onClick={() => addTask(g.id)} />
                            </Tooltip>
                            {!g.virtual && (
                              <Tooltip title={t('cpm.gantt.req.deleteItem', { defaultValue: '刪除工作項' })}>
                                <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => deleteGroup(g)} />
                              </Tooltip>
                            )}
                          </div>
                        )}
                      </div>
                      <div className={`wg-rows${virtualize ? ' wg-rows--virtual' : ''}`} style={virtualize ? { height: gm.height } : undefined}>
                        {gm.rows.map((meta, ri) => {
                          const globalIndex = gm.startRow + ri
                          if (virtualize && (globalIndex < visibleRange.start || globalIndex >= visibleRange.end)) return null
                          return (
                            <LeftRow
                              key={meta.task.id}
                              group={g}
                              meta={meta}
                              hover={hoverId === meta.task.id}
                              top={meta.offsetInGroup}
                              firstRow={ri === 0}
                              virtualized={virtualize}
                              onHover={setHoverId}
                              fresh={freshId === meta.task.id}
                              dropTarget={dropId === meta.task.id}
                              onDropTarget={setDropId}
                              onReorder={reorder}
                              onPatchTask={patchTask}
                              onPreviewTask={previewTask}
                              onStartTask={commitStart}
                              onEndTask={commitEnd}
                              onDeleteTask={deleteTask}
                              onEditNote={openNote}
                              onToggleInserted={toggleInserted}
                              onToggleFollowUp={toggleFollowUp}
                              onToggleBlock={toggleBlock}
                              onToggleCancel={toggleCancel}
                              onRestore={restoreCancelled}
                              syncGateOpen={syncGateOpen}
                              onReload={reloadLedger}
                              history={historyCache[meta.task.id]?.history ?? meta.task.history}
                              historyLoading={!!historyLoading[meta.task.id]}
                              historyTruncated={!!historyCache[meta.task.id]?.truncated}
                              onLoadHistory={loadTaskHistory}
                              readOnly={viewOnly}
                              selected={selected.has(meta.task.id)}
                              onToggleSelect={toggleSelect}
                              viewEnd={viewEndStr}
                              viewLabel={rangeLabel}
                              isPastView={isPastView}
                            />
                          )
                        })}
                        {!viewOnly && (
                          <div className={`wg-addrow${virtualize ? ' wg-addrow--virtual' : ''}`}>
                            <Button type="link" size="small" icon={<PlusOutlined />} onClick={() => addTask(g.id)}>{t('cpm.gantt.req.addTask', { defaultValue: '添加子任務' })}</Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
              {/* 右側時間軸 */}
              <div className="wg-right" style={{ width: visibleDays.length * dayW }}>
                <div className="wg-rhead">
                  <div className="wg-weeks">
                    {weeks.map(w => (
                      <div key={w.key} className="wg-week" style={{ width: w.count * dayW }}>
                        {w.label}<small>{w.range}</small>
                      </div>
                    ))}
                  </div>
                  <div className="wg-days">
                    {visibleDays.map(d => (
                      <div
                        key={d.key}
                        className={`wg-day${d.rest ? ' wg-day--rest' : ''}${d.today ? ' wg-day--today' : ''}`}
                        style={{ width: dayW }}
                      >
                        <b>{d.date.date()}</b>
                        <small>{d.today ? t('cpm.gantt.badge.today', { defaultValue: '今' }) : d.holiday || d.compOff ? dayBadge('holiday') : d.leave ? dayBadge('leave') : d.makeup ? dayBadge('makeup') : weekdayShort(d.date.day())}</small>
                      </div>
                    ))}
                  </div>
                </div>
                {renderGroups.map(gm => {
                  const g = gm.group
                  return (
                    <div key={g.id} className={`wg-group-r${virtualize ? ' wg-group-r--virtual' : ''}`} style={virtualize ? { height: gm.height } : undefined}>
                      {gm.rows.map((meta, ri) => {
                        const globalIndex = gm.startRow + ri
                        if (virtualize && (globalIndex < visibleRange.start || globalIndex >= visibleRange.end)) return null
                        return (
                          <RightRow
                            key={meta.task.id}
                            group={g}
                            meta={meta}
                            data={data}
                            days={visibleDays}
                            colW={dayW}
                            hover={hoverId === meta.task.id}
                            top={meta.offsetInGroup}
                            firstRow={ri === 0}
                            virtualized={virtualize}
                            onHover={setHoverId}
                            drag={drag?.taskId === meta.task.id ? drag : null}
                            onDrag={setDrag}
                            scrollRef={scrollRef}
                            onPatchTask={patchTask}
                            onPreviewTask={previewTask}
                            onStartTask={commitStart}
                            onEndTask={commitEnd}
                            onScheduleTask={scheduleTask}
                            onEditNote={openNote}
                            onToggleInserted={toggleInserted}
                            onToggleFollowUp={toggleFollowUp}
                            history={historyCache[meta.task.id]?.history ?? meta.task.history}
                            historyLoading={!!historyLoading[meta.task.id]}
                            historyTruncated={!!historyCache[meta.task.id]?.truncated}
                            onLoadHistory={loadTaskHistory}
                            readOnly={viewOnly}
                            viewEnd={viewEndStr}
                            viewLabel={rangeLabel}
                          />
                        )
                      })}
                      {!viewOnly && <div className={`wg-addrow-r${virtualize ? ' wg-addrow-r--virtual' : ''}`} />}
                    </div>
                  )
                })}
              </div>
            </div>
            <div className={`wg-endcap${atBottom ? ' is-visible' : ''}`} style={{ height: END_CAP_H }}>
              <span className="wg-endcap__line" />
              {capacity.hasEarlierArchive ? (
                <>
                  <span>{t('cpm.gantt.list.recentEnd', {
                    loaded: totalTaskCount, earlier: capacity.earlierArchiveCount,
                    defaultValue: '近期記錄已載入 {{loaded}} 條 · 另有 {{earlier}} 筆更早歸檔',
                  })}</span>
                  {!readOnly && <Button size="small" type="link" onClick={() => setArchiveOpen(true)}>
                    {t('cpm.gantt.list.openArchive', { defaultValue: '查看更早歸檔' })}
                  </Button>}
                </>
              ) : (
                <span>{t('cpm.gantt.list.end', { count: totalTaskCount, defaultValue: '已顯示全部 {{count}} 個子任務' })}</span>
              )}
              <span className="wg-endcap__line" />
            </div>
          </div>
          <div className="wg-tabbar">
            <span className="wg-tabbar__left">
              <Popover
                trigger="click"
                placement="topLeft"
                title={t('cpm.gantt.caliber.title', { defaultValue: '工作日口徑' })}
                content={(
                  <div className="wg-caliber-pop">
                    <p>{t('cpm.gantt.caliber.p1', { hours: HOURS_PER_DAY, defaultValue: '耗時 = 區間工作日 × {{hours}}h；周末與節假日自動剔除，調休上班計入，請假/調休不計。' })}</p>
                    <p>{readOnly ? t('cpm.teamWorklog.caliber.readonly', { defaultValue: '只讀查看：可切換週期與篩選、點擊色條查看詳情；不可新增、編輯、刪除或調整排期。' }) : t('cpm.gantt.caliber.p2', { defaultValue: '點擊色條看詳情/改進度 · 拖拽色塊移動 · 拉伸右緣改結束 · 雙擊格子排期 · 行首手柄拖拽排序。' })}</p>
                    <p>{readOnly ? t('cpm.teamWorklog.caliber.marks', { defaultValue: '臨時、跟進、阻塞、取消等均為既有記錄標記；只讀查看不可切換。' }) : t('cpm.gantt.caliber.p3', { defaultValue: '虛線邊＋「插」角標＝臨時插入工作項；行內 ⚡ 可標記/取消。' })}</p>
                  </div>
                )}
              >
                <button type="button" className="wg-caliber-chip"><InfoCircleOutlined />{t('cpm.gantt.caliber.title', { defaultValue: '工作日口徑' })}</button>
              </Popover>
              <span className="wg-legend">
                {PROGRESS_BANDS.map(b => (
                  <span key={b.label} className="wg-legend__item"><i style={{ background: b.color }} />{b.label}</span>
                ))}
                <span className="wg-legend__item"><i className="wg-lg-inserted" />{t('cpm.gantt.plan.inserted', { defaultValue: '臨時任務' })}</span>
                <span className="wg-legend__item"><i className="wg-lg-cancelled" />{t('cpm.status.cancelled', { defaultValue: '已取消' })}</span>
              </span>
            </span>
            <span className="wg-tabbar__right">
              <span className="wg-capacity">
                {t('cpm.gantt.capacity.loaded', {
                  loaded: capacity.loadedTaskCount, matching: capacity.matchingTaskCount,
                  defaultValue: '已載入 {{loaded}} / 當前查詢共 {{matching}}',
                })}
              </span>
              <span>
                {t('cpm.gantt.tabbar.summary', {
                  tasks: stats.total, workdays: visibleDays.filter(d => !d.rest).length,
                  defaultValue: '{{tasks}} 個子任務 · {{workdays}} 個工作日',
                })}
                {/* 已取消单独报一句：它已从待完成里排掉，不说明去哪了会让人以为数字算错 */}
                {stats.cancelled > 0 && t('cpm.gantt.tabbar.cancelled', {
                  count: stats.cancelled, defaultValue: ' · {{count}} 項已取消（不計工時）',
                })}
              </span>
              <span className={`wg-list-state${atBottom && !capacity.hasEarlierArchive ? ' is-end' : ''}`}>
                {atBottom && !capacity.hasEarlierArchive ? <CheckCircleOutlined /> : <CaretDownOutlined />}
                {capacity.hasEarlierArchive
                  ? t('cpm.gantt.list.hasArchive', { count: capacity.earlierArchiveCount, defaultValue: '另有 {{count}} 筆更早歸檔' })
                  : atBottom
                    ? t('cpm.gantt.list.atEnd', { count: totalTaskCount, defaultValue: '已到底 · 共 {{count}} 項' })
                    : t('cpm.gantt.list.more', { defaultValue: '向下滾動查看更多' })}
              </span>
            </span>
          </div>
        </div>
      )}
        </>
      )}
      {!viewOnly && (
        <NoteEditorModal
          target={noteTarget}
          onClose={() => setNoteTarget(null)}
          onSave={html => { if (noteTarget) patchTask(noteTarget.gid, noteTarget.tid, { note: html }) }}
        />
      )}

      {/* 阻塞/取消原因面板：原因必填（确认时非空校验），两档共用按 kind 切文案 */}
      {!viewOnly && (
        <Modal
          open={!!markTarget}
          title={markTarget?.kind === 'block'
            ? t('cpm.gantt.block.modalTitle', { title: markTarget?.task.title ?? '', defaultValue: '標記阻塞・{{title}}' })
            : t('cpm.gantt.cancel.modalTitle', { title: markTarget?.task.title ?? '', defaultValue: '取消任務・{{title}}' })}
          okText={t('common.confirm', { defaultValue: '確認' })}
          cancelText={t('common.cancel', { defaultValue: '取消' })}
          onCancel={() => setMarkTarget(null)}
          onOk={submitMark}
          destroyOnClose
          width={520}
        >
          <p className="wg-mark-hint">
            {markTarget?.kind === 'block'
              ? t('cpm.gantt.block.hint', { defaultValue: '阻塞只作狀態標記：任務仍可正常編輯進度、備註與排期；原因會顯示在阻塞徽標的懸停提示裡。' })
              : t('cpm.gantt.cancel.hint', { defaultValue: '取消後該任務的編輯全部凍結（標題/進度/排期/備註/標記），僅保留「刪除」與「恢復」兩個入口。' })}
          </p>
          <Input.TextArea
            value={markReason}
            onChange={e => { setMarkReason(e.target.value); if (markError) setMarkError(null) }}
            rows={3}
            maxLength={200}
            showCount
            status={markError ? 'error' : undefined}
            placeholder={markTarget?.kind === 'block'
              ? t('cpm.gantt.block.placeholder', { defaultValue: '請填寫阻塞原因（必填）' })
              : t('cpm.gantt.cancel.placeholder', { defaultValue: '請填寫取消原因（必填）' })}
          />
          {markError && <p className="wg-mark-error">{markError}</p>}
        </Modal>
      )}

      {/* 日视图并入：三个面板都落同一批 biz_cpm_item，导入后统一重拉台账而不本地拼行，
          否则服务端写的 group/排期/流水与界面看到的会飘开 */}
      {!viewOnly && (
        <>
          <AiAssistantDrawer
            open={aiOpen}
            onClose={() => setAiOpen(false)}
            dateStr={fmt(dayjs())}
            templateKey={LEDGER_TEMPLATE_KEY}
            categories={[{ key: LEDGER_TEMPLATE_KEY, label: t('cpm.gantt.category.general', { defaultValue: '通用' }) }]}
            onConfirmed={() => { setAiOpen(false); void reload(); notifyUnscheduledHidden() }}
          />
          <SourceImportModal
            open={sourceOpen}
            onClose={() => setSourceOpen(false)}
            dateStr={fmt(dayjs())}
            templateKey={LEDGER_TEMPLATE_KEY}
            categories={[{ key: LEDGER_TEMPLATE_KEY, label: t('cpm.gantt.category.general', { defaultValue: '通用' }) }]}
            onImported={() => { void reload(); notifyUnscheduledHidden() }}
            /** 会议本体必须走台账写入而不是条目侧 createCpmItem：它带的是区间，不是单日 */
            onImportMeeting={importMeeting}
          />
        </>
      )}
      {!readOnly && (
        <WorklogArchiveDrawer
          open={archiveOpen}
          query={ledgerQuery}
          onClose={() => setArchiveOpen(false)}
        />
      )}
    </div>
  )
}

/* ==================== 行內標題編輯 ==================== */

function InlineText({ value, onSave, autoEdit, done, editable = true }: { value: string; onSave: (v: string) => void; autoEdit?: boolean; done?: boolean; editable?: boolean }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    if (autoEdit && editable) { setDraft(value); setEditing(true) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEdit])
  const commit = () => {
    const v = draft.trim()
    if (v && v !== value) onSave(v)
    setEditing(false)
  }
  if (editing) {
    return (
      <Input
        size="small"
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onPressEnter={commit}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Escape') setEditing(false) }}
        onClick={e => e.stopPropagation()}
        maxLength={60}
      />
    )
  }
  return (
    <span
      className={`wg-inline${done ? ' wg-task__title--done' : ''}`}
      title={editable ? t('cpm.gantt.inline.clickToEdit', { defaultValue: '點擊修改' }) : undefined}
      onClick={editable ? (e => { e.stopPropagation(); setDraft(value); setEditing(true) }) : undefined}
    >
      {value}
    </span>
  )
}

/* ==================== 左側行 ==================== */

interface LeftRowProps {
  group: GanttGroup
  meta: TaskRenderMeta
  hover: boolean
  top: number
  firstRow: boolean
  virtualized: boolean
  onHover: (id: string | null) => void
  fresh: boolean
  dropTarget: boolean
  onDropTarget: (id: string | null) => void
  onReorder: (gid: string, from: string, to: string) => void
  onPatchTask: (gid: string, tid: string, patch: Partial<GanttTask>) => void
  onPreviewTask: (gid: string, tid: string, patch: Partial<GanttTask>) => void
  onStartTask: (gid: string, task: GanttTask, v: string | null) => void
  onEndTask: (gid: string, task: GanttTask, v: string | null) => void
  onDeleteTask: (group: GanttGroup, task: GanttTask) => void
  onEditNote: (group: GanttGroup, task: GanttTask) => void
  onToggleInserted: (gid: string, task: GanttTask) => void
  onToggleFollowUp: (gid: string, task: GanttTask) => void
  onToggleBlock: (gid: string, task: GanttTask) => void
  onToggleCancel: (gid: string, task: GanttTask) => void
  onRestore: (gid: string, task: GanttTask) => void
  /** RDM 回写总闸（徽标要用）：整页取一次，不逐行发请求 */
  syncGateOpen: boolean
  /** 徽标开关/重新对齐后重拉台账：回写结果只在服务端，本地拼不出真实状态 */
  onReload: () => Promise<void>
  history?: GanttTask['history']
  historyLoading: boolean
  historyTruncated: boolean
  onLoadHistory: (id: string) => void
  /** 查询周期联动：期末快照值由服务端回传，viewEnd/viewLabel 只用于回顾卡与轨迹高亮 */
  viewEnd: string | null
  viewLabel: string
  isPastView?: boolean
  readOnly?: boolean
  /** 批量选择：只读视图不渲染勾选框，也不需要传 */
  selected?: boolean
  onToggleSelect?: (id: string) => void
}

const LeftRow = memo(function LeftRow({ group, meta, hover, top, firstRow, virtualized, onHover, fresh, dropTarget, onDropTarget, onReorder, onPatchTask, onPreviewTask, onStartTask, onEndTask, onDeleteTask, onEditNote, onToggleInserted, onToggleFollowUp, onToggleBlock, onToggleCancel, onRestore, syncGateOpen, onReload, history, historyLoading, historyTruncated, onLoadHistory, viewEnd, viewLabel, isPastView = false, readOnly = false, selected = false, onToggleSelect }: LeftRowProps) {
  const { t } = useTranslation()
  const task = meta.task
  const status = isPastView ? periodStatusOfTask(task) : taskStatus(task)
  // 取消态与只读态都冻结全部编辑入口；只读态连操作列也不渲染
  const frozen = readOnly || !!task.cancelled
  const crossWeek = crossesWeek(task.start, task.end)
  const overdueDays = overdueDaysOf(task)
  const stalledDays = stalledDaysOf(task)
  /**
   * 耗时弹层受控开关：保存即收起。
   *
   * <p>不受控会踩两个坑：一是留着弹层再点单元格会变成「关掉它」，第二次编辑进不去；
   * 二是 antd 退场期间那层仍然留在 DOM 里且标 pointer-events:none，
   * 下一次定位很容易命中点不动的旧弹层。与「更新進度」弹层同一做法。
   */
  const [hoursOpen, setHoursOpen] = useState(false)
  const [progressOpen, setProgressOpen] = useState(false)
  const patch = useCallback((p: Partial<GanttTask>) => onPatchTask(group.id, task.id, p), [group.id, onPatchTask, task.id])
  const preview = useCallback((p: Partial<GanttTask>) => onPreviewTask(group.id, task.id, p), [group.id, onPreviewTask, task.id])
  const handleStart = useCallback((v: string | null) => onStartTask(group.id, task, v), [group.id, onStartTask, task])
  const handleEnd = useCallback((v: string | null) => onEndTask(group.id, task, v), [group.id, onEndTask, task])
  const handleDelete = useCallback(() => onDeleteTask(group, task), [group, onDeleteTask, task])
  const handleEditNote = useCallback(() => onEditNote(group, task), [group, onEditNote, task])
  const handleToggleInserted = useCallback(() => onToggleInserted(group.id, task), [group.id, onToggleInserted, task])
  const handleToggleFollowUp = useCallback(() => onToggleFollowUp(group.id, task), [group.id, onToggleFollowUp, task])
  const handleToggleBlock = useCallback(() => onToggleBlock(group.id, task), [group.id, onToggleBlock, task])
  const handleToggleCancel = useCallback(() => onToggleCancel(group.id, task), [group.id, onToggleCancel, task])
  const handleRestore = useCallback(() => onRestore(group.id, task), [group.id, onRestore, task])
  const commitHours = useCallback((v: number | null) => {
    patch({ hoursOverride: v })
    setHoursOpen(false)
  }, [patch])
  return (
    <div
      className={`wg-row${hover ? ' is-hover' : ''}${dropTarget ? ' wg-row--drop' : ''}${firstRow ? ' wg-row--first' : ''}`}
      style={{ height: meta.rowH, ...(virtualized ? { position: 'absolute', top, left: 0, right: 0 } : {}) } as CSSProperties}
      onMouseEnter={() => onHover(task.id)}
      onMouseLeave={() => onHover(null)}
      onDragOver={readOnly ? undefined : e => {
        if (e.dataTransfer.types.includes('text/wg-task')) { e.preventDefault(); onDropTarget(task.id) }
      }}
      onDrop={readOnly ? undefined : e => {
        const raw = e.dataTransfer.getData('text/wg-task')
        onDropTarget(null)
        if (!raw) return
        e.preventDefault()
        const payload = JSON.parse(raw) as { gid: string; tid: string }
        if (payload.gid === group.id) onReorder(group.id, payload.tid, task.id)
      }}
    >
      <div className="wg-c wg-c--task">
        {!readOnly && onToggleSelect && (
          <Checkbox
            className="wg-task__select"
            checked={selected}
            onChange={() => onToggleSelect(task.id)}
            onClick={e => e.stopPropagation()}
            aria-label={t('cpm.gantt.batch.selectRow', { defaultValue: '選擇此子任務' })}
          />
        )}
        {!readOnly && (
          <HolderOutlined
            className="wg-task__grip"
            draggable
            onDragStart={e => {
              e.dataTransfer.setData('text/wg-task', JSON.stringify({ gid: group.id, tid: task.id }))
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragEnd={() => onDropTarget(null)}
          />
        )}
        <span className="wg-task__main">
          <span className="wg-task__title">
            <InlineText value={task.title} autoEdit={fresh} done={status === 'done' || status === 'cancelled'} editable={!frozen} onSave={v => patch({ title: v })} />
          </span>
          {meta.markRow && (
            <span className="wg-task__tags">
              {task.planType === 'inserted' && (
                <Tooltip title={t('cpm.gantt.insert.tagTip', { date: task.insertedAt ?? t('cpm.gantt.insert.noDate', { defaultValue: '日期未記' }), defaultValue: '臨時插入・{{date}}' })}>
                  <Tag color="volcano" className="wg-insert-tag">{t('cpm.gantt.insert.tag', { defaultValue: '臨時' })}</Tag>
                </Tooltip>
              )}
              {task.followUp && (
                <Tooltip title={t('cpm.gantt.follow.tagTip', { defaultValue: '跟進工作・需要持續後追的事項' })}>
                  <Tag color="gold" className="wg-follow-tag">{t('cpm.gantt.follow.tag', { defaultValue: '跟進' })}</Tag>
                </Tooltip>
              )}
              {task.blocked && (
                <Tooltip title={t('cpm.gantt.block.tagTip', { reason: task.blockedReason ?? '', defaultValue: '阻塞中・{{reason}}' })}>
                  <Tag color="red" className="wg-block-tag">{t('cpm.gantt.block.tag', { defaultValue: '阻塞' })}</Tag>
                </Tooltip>
              )}
              {crossWeek && (
                <Tooltip title={t('cpm.gantt.crossweek.tagTip', { start: task.start ?? '', end: task.end ?? '', defaultValue: '跨週任務・{{start}} ~ {{end}} 不在同一週（週一起算），會出現在多期週報' })}>
                  <Tag color="cyan" className="wg-crossweek-tag">{t('cpm.gantt.crossweek.tag', { defaultValue: '跨週' })}</Tag>
                </Tooltip>
              )}
            </span>
          )}
          {/* 信号行：逾期/停滯独立子行（核心要点集中在任务子项），状态列回归正常状态 */}
          {meta.signalRow && (
            <span className="wg-task__signals">
              {overdueDays > 0 && (
                <Tooltip title={t('cpm.gantt.overdue.tagTip', { days: overdueDays, end: task.end ?? '', defaultValue: '逾期 {{days}} 天・結束 {{end}} 已過仍未完成' })}>
                  <Tag color="red" className="wg-overdue-tag">{t('cpm.gantt.overdue.tag', { defaultValue: '逾期' })}</Tag>
                </Tooltip>
              )}
              {stalledDays > 0 && (
                <Tooltip title={t('cpm.gantt.stalled.tagTip', { days: stalledDays, threshold: STALL_DAYS, defaultValue: '已 {{days}} 天沒有進度更新（閾值 {{threshold}} 天）' })}>
                  <Tag color="orange" className="wg-stalled-tag">{t('cpm.gantt.stalled.tag', { defaultValue: '停滯' })}</Tag>
                </Tooltip>
              )}
            </span>
          )}
        </span>
      </div>
      <div className="wg-c wg-c--start">
        <DateCell value={task.start} onCommit={handleStart} disabled={frozen} />
      </div>
      <div className="wg-c wg-c--end">
        <DateCell value={task.end} onCommit={handleEnd} disabled={frozen} />
      </div>
      {/* 耗時：默认工作日口径，点击弹层可改（与進度列同一交互形状：点击即弹、档位 + 手填） */}
      <Popover
        trigger={frozen ? [] : 'click'}
        placement="bottom"
        open={hoursOpen}
        onOpenChange={setHoursOpen}
        content={(
          <HoursEditor
            task={task}
            autoHours={meta.workdays * HOURS_PER_DAY}
            workdays={meta.workdays}
            onCommit={commitHours}
          />
        )}
      >
        <div className={`wg-c wg-c--hours${task.hoursOverride != null && task.hoursOverride > 0 ? ' wg-c--edited' : ''}${task.start && task.end ? '' : ' wg-c--muted'}`}>
          {task.start && task.end ? (
            <>
            <Tooltip title={meta.overtime > 0
              ? t('cpm.gantt.hours.overtimeTip', {
                normal: meta.hours - meta.overtime, overtime: meta.overtime, days: meta.workdays, hours: HOURS_PER_DAY,
                defaultValue: '正常 {{normal}}h（{{days}} 個工作日 × {{hours}}h）＋加班 {{overtime}}h',
              })
              : task.hoursOverride != null && task.hoursOverride > 0
                ? t('cpm.gantt.hours.manualTip', { defaultValue: '已手工填写·點擊可修改' })
                : t('cpm.gantt.hours.tip', { days: meta.workdays, hours: HOURS_PER_DAY, defaultValue: '{{days}} 個工作日 × {{hours}}h（周末/節假日不計）· 點擊可手工填写' })}>
              <span>{t('cpm.gantt.hours.value', { hours: meta.hours, defaultValue: '{{hours}}小時' })}</span>
            </Tooltip>
            {/* 加班在数字后面单独一个小标记：只有颜色变化的话，扫一眼仍会把它当成正常排期量 */}
            {meta.overtime > 0 && (
              <Tooltip title={t('cpm.gantt.hours.overtimeBadge', { overtime: meta.overtime, defaultValue: '加班 {{overtime}}h·不計入正常工時口徑' })}>
                <span className="wg-hours-overtime">+{meta.overtime}h</span>
              </Tooltip>
            )}
            </>
          ) : <span style={{ color: 'var(--text-3)' }}>{t('cpm.gantt.hours.unscheduled', { defaultValue: '未排期' })}</span>}
        </div>
      </Popover>
      <Popover
        trigger={frozen ? [] : 'click'}
        placement="bottom"
        open={progressOpen}
        onOpenChange={open => {
          setProgressOpen(open)
          if (open && !history?.length) void onLoadHistory(task.id)
        }}
        content={(
          <ProgressEditor task={task} view={meta.view} viewLabel={viewLabel} viewEnd={viewEnd} onPatch={patch} onPreview={preview}
            history={history} historyLoading={historyLoading} historyTruncated={historyTruncated} />
        )}
      >
        <Tooltip title={viewTip(meta.view, viewLabel, t)}>
          <div className="wg-c wg-c--prog" style={{ '--prog-color': meta.color } as CSSProperties}>
            <div className="wg-prog-track">
              <div className="wg-prog-fill" style={{ width: `${meta.view.value}%` }} />
            </div>
            <span className="wg-prog-num">{meta.view.value}%</span>
          </div>
        </Tooltip>
      </Popover>
      <div className="wg-c wg-c--status">
        <Tooltip title={status === 'cancelled'
          ? (task.cancelReason
              ? t('cpm.gantt.status.manualCancelledTip', { reason: task.cancelReason, defaultValue: '已取消・{{reason}}：編輯已凍結，可刪除或恢復' })
              : t('cpm.gantt.status.cancelledTip', { defaultValue: '來源會議已取消：安排保留作為事实，但不再计入待完成与工時' }))
          : task.blocked
            ? t('cpm.gantt.status.blockedTip', { reason: task.blockedReason ?? '', defaultValue: '阻塞中・{{reason}}：狀態標記不凍結編輯，解除後按進度恢復' })
            : t('cpm.gantt.status.deriveTip', { defaultValue: '由進度自動判定：100% 已完成；1–99% 進行中；0% 待處理；未排期為待排期' })}>
          <Tag color={TASK_STATUS_META[status].tag} style={{ marginInlineEnd: 0 }}>{TASK_STATUS_META[status].label}</Tag>
        </Tooltip>
        {/* 回写徽标：来源是 RDM 任務的行才有值。失败必须看得见，否则用户会以为两边已经一致 */}
        {task.sourceType === 'rdm_task' && task.id && !readOnly && (
          <RdmSyncBadge
            sync={task.rdmSync ?? null}
            globalEnabled={syncGateOpen}
            onToggle={async enabled => { await setCpmRdmSync(Number(task.id), enabled); await onReload() }}
            onRealign={async () => { await realignCpmRdmSync(Number(task.id)); await onReload() }}
          />
        )}
      </div>
      {task.note ? (
        <Popover
          trigger="hover"
          placement="bottomLeft"
          mouseEnterDelay={0.35}
          content={<div className="wg-note-hover" dangerouslySetInnerHTML={{ __html: noteToDisplayHtml(task.note) }} />}
        >
          <div className="wg-c wg-c--note" onClick={frozen ? undefined : handleEditNote}>
            <span className="wg-note-text" dangerouslySetInnerHTML={{ __html: noteToDisplayHtml(task.note) }} />
          </div>
        </Popover>
      ) : (
        <div className="wg-c wg-c--note" onClick={frozen ? undefined : handleEditNote}>
          <span className="wg-note-text wg-note-text--empty">{readOnly ? t('cpm.teamWorklog.note.empty', { defaultValue: '尚無備註' }) : t('cpm.gantt.note.clickToFill', { defaultValue: '點擊填寫' })}</span>
        </div>
      )}
      {/* 操作列：只读视图整列不渲染 */}
      {!readOnly && (
        <div className="wg-c wg-c--ops">
          {frozen ? (
            <>
              <Tooltip title={t('cpm.gantt.cancel.restoreTip', { defaultValue: '恢復為可編輯狀態' })}>
                <Button type="link" size="small" icon={<RollbackOutlined />} onClick={handleRestore} />
              </Tooltip>
              <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={handleDelete} />
            </>
          ) : (
            <>
              <Tooltip title={task.followUp ? t('cpm.gantt.follow.unmarkTip', { defaultValue: '取消跟進標記' }) : t('cpm.gantt.follow.markTip', { defaultValue: '標記為跟進工作' })}>
                <Button type="link" size="small" icon={<FlagOutlined className={task.followUp ? 'wg-follow-on' : ''} />} onClick={handleToggleFollowUp} />
              </Tooltip>
              <Tooltip title={task.planType === 'inserted' ? t('cpm.gantt.insert.unmarkTip', { defaultValue: '取消臨時插入標記' }) : t('cpm.gantt.insert.markTip', { defaultValue: '標記為臨時插入' })}>
                <Button type="link" size="small" icon={<ThunderboltOutlined />} onClick={handleToggleInserted} />
              </Tooltip>
              <Tooltip title={task.blocked ? t('cpm.gantt.block.unmarkTip', { defaultValue: '解除阻塞' }) : t('cpm.gantt.block.markTip', { defaultValue: '標記阻塞（需填原因）' })}>
                <Button type="link" size="small" icon={<StopOutlined className={task.blocked ? 'wg-block-on' : ''} />} onClick={handleToggleBlock} />
              </Tooltip>
              <Tooltip title={t('cpm.gantt.cancel.markTip', { defaultValue: '取消任務（需填原因）' })}>
                <Button type="link" size="small" danger icon={<CloseCircleOutlined />} onClick={handleToggleCancel} />
              </Tooltip>
              <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={handleDelete} />
            </>
          )}
        </div>
      )}
    </div>
  )
})

/** 0/25/50/75/100 快捷檔位（圖4 樣式） */
function ProgressChips({ value, onPick }: { value: number; onPick: (p: number) => void }) {
  return (
    <div className="wg-chips">
      {[0, 25, 50, 75, 100].map(p => (
        <button key={p} type="button" className={`wg-chip${value === p ? ' wg-chip--active' : ''}`} onClick={() => onPick(p)}>
          {p}%
        </button>
      ))}
    </div>
  )
}

/**
 * 耗时的手改弹层：默认展示工作日口径的计算值，用户可以点档位或直接填数字。
 *
 * <p>为什么不是只能手填：绝大多数行本来就是「几个工作日 × 8h」，给一个「保留自动」
 * 出路，改错了能一键退回去；为什么不是只能选档位：半天会议、两小时调试这种
 * 就是不在档上，不给输入框就会逼用户去改排期凑工作日数，那比填错数字更糟。
 *
 * <p>上限是工作日数 × 24h（{@code HOURS_CAP_PER_DAY}）而不是 × 8h：加班是真实存在的
 * 投入，把上限钉在 8h 会让人只能去拉长排期凑数字——那等于逼用户伪造排期。
 * 24h 回答的是「一天最多装得下多少」，不是鼓励值；超过它一律禁止提交。
 * <p>超出正常口径时必须在面板上把加班单独写出来：只给一个 20 的数字，
 * 读的人分不清这是「两天干完」还是「两天加了一晚上班」，而周报会把两者同样计入总工时。
 * 超出上限时不钳值也不默默禁用：必须把上限说出来，否则用户只会觉得输入框坏了。
 */
function HoursEditor({ task, autoHours, workdays, onCommit }: {
  task: GanttTask
  autoHours: number
  workdays: number
  onCommit: (v: number | null) => void
}) {
  const { t } = useTranslation()
  const manual = task.hoursOverride != null && task.hoursOverride > 0
  const shown = manual ? task.hoursOverride ?? autoHours : autoHours
  const [draft, setDraft] = useState<number | null>(manual ? task.hoursOverride ?? null : autoHours)
  // 弹层重新打开时回到当前行真值：否则上一行没保存的草稿会残留到下一行，看着像写错了行
  useEffect(() => { setDraft(manual ? task.hoursOverride ?? null : autoHours) }, [task.id, manual, task.hoursOverride, autoHours])
  // 上限按工作日数 × 24h；未排期（0 个工作日）时不给一个「上限 0」的死弹层，退回到一个工作日的量
  const cap = hoursCap(workdays)
  const over = draft != null && draft > cap
  // 拆分只跟着草稿走：人改到哪个数字，面板就解释哪个数字，不能显示刚保存的旧值
  const split = splitHours(draft ?? 0, workdays)

  return (
    <div className="wg-hours-pop">
      <div className="wg-hours-pop__current">
        {t('cpm.gantt.hours.current', { hours: shown, defaultValue: '当前 {{hours}} 小時' })}
        <span className="wg-hours-pop__mode">
          {manual ? t('cpm.gantt.hours.modeManual', { defaultValue: '手工填写' }) : t('cpm.gantt.hours.modeAuto', { defaultValue: '工作日自动' })}
        </span>
      </div>
      <div className="wg-chips">
        {/* 档位按新上限过滤：40h 这一档在 1 个工作日的行里根本填不进去，留着只会诱导超限 */}
        {HOURS_CHIPS.filter(h => h <= cap).map(h => (
          <button key={h} type="button" className={`wg-chip${draft === h ? ' wg-chip--active' : ''}`} onClick={() => setDraft(h)}>
            {h}h
          </button>
        ))}
      </div>
      {/* 加班拆分：正常口径封顶，超出部分显式写成加班。不拆的话「20 小时」会被当成
          两天正常投入，而它其实是「一天半正常 + 一晚加班」，周报念出来是两回事。
          只在真有加班或人已手改时出现：自动值下再复述一遍正常口径只是噪声。 */}
      {draft != null && draft > 0 && (split.overtime > 0 || manual) && (
        <p className="wg-hours-pop__split">
          {split.overtime > 0
            ? t('cpm.gantt.hours.split', {
              normal: split.normal, overtime: split.overtime, total: draft, days: workdays, hours: autoHours,
              defaultValue: '正常 {{normal}}h + 加班 {{overtime}}h = 合計 {{total}}h（{{days}} 個工作日 × {{hours}}h）',
            })
            : t('cpm.gantt.hours.splitNormal', {
              normal: split.normal, auto: autoHours, days: workdays,
              defaultValue: '未超正常口径：{{normal}}h（本期正常额度 {{days}} 個工作日 = {{auto}}h），无加班',
            })}
        </p>
      )}
      <div className="wg-hours-pop__input">
        {/* 故意不传 max：传了 antd 会在 blur 时把 100 默默钳成 16，保存能过但人刚填的值
            在他眼前被改写而没有任何解释。改用红框 + 禁用保存 + 写明上限，
            人才能看懂「为什么点不动」而不是以为输入框坏了。 */}
        {/* 单位后置输框内侧（AGENTS「配置参数单位置于输入框后方」）：不用 addonAfter 灰底外挂 */}
        <InputNumber
          min={0.5}
          step={0.5}
          precision={1}
          status={over ? 'error' : undefined}
          value={draft}
          onChange={v => setDraft(typeof v === 'number' ? v : null)}
          suffix={<span className="wg-hours-pop__unit">{t('cpm.gantt.hours.unit', { defaultValue: '小時' })}</span>}
        />
        <Button type="primary" size="small" disabled={draft == null || draft <= 0 || over} onClick={() => onCommit(draft)}>
          {t('cpm.gantt.hours.save', { defaultValue: '保存' })}
        </Button>
      </div>
      {/* 超限时把上限写在输入框正下方：只禁用保存按钮不告诉人为什么点不动，下一步就是去改排期凑数字 */}
      {over && (
        <p className="wg-hours-pop__error">
          {t('cpm.gantt.hours.over', {
            days: workdays, cap, perDay: HOURS_CAP_PER_DAY,
            defaultValue: '最多 {{cap}}h（{{days}} 個工作日 × {{perDay}}h）；要填更多请先拉长排期。',
          })}
        </p>
      )}
      {manual && (
        <Button type="link" size="small" className="wg-hours-pop__reset" onClick={() => onCommit(null)}>
          {t('cpm.gantt.hours.reset', { days: workdays, hours: autoHours, defaultValue: '恢復自動（{{days}} 工作日 × 8h = {{hours}}h）' })}
        </Button>
      )}
      <p className="wg-hours-pop__hint">
        {/* 未排期行没有工作日口径可报：拿「0 個工作日 × 8h = 0h」当上限说明是自相矛盾的，
            所以单独给一句，并告诉人排期后上限会自己收敛 */}
        {workdays > 0
          ? t('cpm.gantt.hours.hint', {
            days: workdays, hours: autoHours, auto: autoHours, cap, perDay: HOURS_CAP_PER_DAY,
            defaultValue: '正常口径：{{days}} 個工作日 × {{hours}}h = {{auto}}h；加班上限 {{cap}}h（× {{perDay}}h）。周末与節假日不计。',
          })
          : t('cpm.gantt.hours.hintUnscheduled', { cap, defaultValue: '尚未排期，暂按一个工作日计上限 {{cap}}h；排期后会自动收敛。' })}
      </p>
    </div>
  )
}

/** 进度列 Tooltip：把回退口径说成人话，避免「列上 50% 到底是哪一期」的猜谜 */
function viewTip(view: PeriodProgress, viewLabel: string, t: (k: string, o?: Record<string, unknown>) => string): string {
  switch (view.kind) {
    case 'period': return t('cpm.gantt.progress.tipPeriod', { label: viewLabel, defaultValue: '{{label}}期末快照 · 點擊更新最新進度' })
    case 'stale': return t('cpm.gantt.progress.tipStale', { defaultValue: '本期無更新，沿用期前最後一筆 · 點擊更新最新' })
    case 'notStarted': return t('cpm.gantt.progress.tipNotStarted', { defaultValue: '該期尚未開始（0%）· 點擊更新最新' })
    case 'legacy': return t('cpm.gantt.progress.tipLegacy', { defaultValue: '無流水，取當前值' })
    case 'future': return t('cpm.gantt.progress.tipFuture', { defaultValue: '尚未到該期末，顯示當前值' })
    default: return t('cpm.gantt.progress.tipLive', { defaultValue: '當前真實進度 · 點擊更新' })
  }
}

/**
 * 进度编辑弹层：当前真实值是唯一可操作的主角；历史快照是只读上下文。
 *
 * <p>过去周期视图下同时呈现两类信息且清楚区分：
 * (a)「目前最新」= task.progress，滑块/档位都改它，提交落今天；
 * (b)「往期快照」= 列上那一期历史落定值，冷色归档卡、只读、不带任何可提交控件，
 *     并写明「提交只會記錄到今天」，避免把历史误当当前去覆盖。
 * <p>只在「最新一笔晚于被查看周期」时才出现快照卡：若最新记录就在被查看的那一周
 * （例如看本週且本週刚更新过），快照=当前值，重复出现只会与下方「本週」里程碑混淆。
 * <p>区间整段早于今天的纯历史视图下另挂一条顶部提示：拖滑块保存的是今天的最新进度，
 * 而视图里的进度条是历史落定快照、不会随之变化——不说这句，用户会把「保存成功但条不动」
 * 当成缺陷；不锁滑块，是因为浏览历史时顺手记今天的进度是正当动作，锁定会逼人多切两步筛选。
 */
function ProgressEditor({ task, view, viewLabel, viewEnd, onPatch, onPreview, disabled, history, historyLoading, historyTruncated }: {
  task: GanttTask
  view: PeriodProgress
  viewLabel: string
  viewEnd: string | null
  onPatch: (patch: Partial<GanttTask>) => void
  onPreview?: (patch: Partial<GanttTask>) => void
  disabled?: boolean
  history?: { at: string; progress: number }[]
  historyLoading?: boolean
  historyTruncated?: boolean
}) {
  const { t } = useTranslation()
  const current = task.progress
  const [draft, setDraft] = useState(current)
  useEffect(() => { setDraft(current) }, [current, task.id])
  const previewProgress = useCallback((p: number) => {
    setDraft(p)
    if (!disabled) onPreview?.({ progress: p })
  }, [disabled, onPreview])
  const commitProgress = useCallback((p: number) => {
    setDraft(p)
    if (!disabled) onPatch({ progress: p })
  }, [disabled, onPatch])
  const resolvedHistory = history ?? task.history
  // 最新一笔流水的日期：服务端直接回传 latestProgressAt；旧后端缺省时才从已带回的流水兜底，
  // 不在前端重算快照值/回退种类
  const latestAt = task.latestProgressAt ?? (resolvedHistory ?? []).reduce<string | null>((m, h) => (m === null || h.at > m ? h.at : m), null)
  const showReview = viewEnd !== null && latestAt !== null && latestAt > viewEnd
  // 期末落在今天之前 = 纯历史视图：调整不会改变本视图的进度条，拖动前先看见这句话
  const historyView = viewEnd !== null && viewEnd < fmt(dayjs())
  return (
    <div className="wg-prog-pop">
      <div className="wg-prog-pop__live">
        <span>{t('cpm.gantt.progress.live', { defaultValue: '目前最新' })}</span>
        <b style={{ color: progressColor(draft) }}>{draft}%</b>
      </div>
      {historyView && (
        <p className="wg-prog-pop__history-tip">
          <InfoCircleOutlined />
          {t('cpm.gantt.progress.historyViewTip', { defaultValue: '歷史週期僅展示當時快照，進度條不隨調整變化；最新進度已保存，切到「全部」或含今天的週期即可查看。' })}
        </p>
      )}
      <Slider
        value={draft}
        disabled={disabled}
        onChange={v => previewProgress(v as number)}
        onChangeComplete={v => commitProgress(v as number)}
        marks={{ 0: '0', 50: '50', 100: '100' }}
      />
      <ProgressChips value={draft} onPick={commitProgress} />
      {showReview && (
        <div className="wg-snap">
          <span className="wg-snap__rail" aria-hidden />
          <div className="wg-snap__body">
            <div className="wg-snap__head">
              <span className="wg-snap__icon"><HistoryOutlined /></span>
              <span className="wg-snap__title">{t('cpm.gantt.progress.review', { defaultValue: '往期快照' })}</span>
              <em className="wg-snap__period">{viewLabel}</em>
            </div>
            <div className="wg-snap__value">
              <b>{view.value}%</b>
              <span className="wg-snap__bar"><i style={{ width: `${view.value}%` }} /></span>
            </div>
            <p className="wg-snap__note">{t('cpm.gantt.progress.reviewNote', { defaultValue: '該期已結束，僅供回溯；提交只記錄到今天。' })}</p>
          </div>
        </div>
      )}
      {historyLoading && <p className="wg-prog-history wg-prog-history--loading">{t('cpm.gantt.progress.historyLoading', { defaultValue: '進度歷史加載中…' })}</p>}
      {!historyLoading && <ProgressHistory history={resolvedHistory} current={draft} viewingEnd={showReview ? viewEnd : null} truncated={historyTruncated} />}
    </div>
  )
}

/**
 * 逐周进度轨迹：把流水按 ISO 周收敛成「这周收在多少」。
 *
 * <p>数据直接用 ledger 已经带回的 history（= biz_cpm_item_update 流水），不另开接口：
 * 同一次读取里已经按区间取过流水了，再开一个「查历史」端口就是第二份真相源，
 * 两个口径一旦分叉，人看到的就会是「弹层里的上周与表头里的期初不一样」。
 *
 * <p>三条口径：
 * 1) 一周内多笔只取最后一笔——周会念的是这周收在哪里，不是中间动过几次；
 * 2) 没更新的周直接跳过，不补 0%——那一周没动就是没动，补 0 会把「停摆」
 *    误读成「退回到 0」，而且会让人以为那些 0 是真实记录；
 * 3) 只读：它不参与更新进度的提交流程，也不因为人滚到了哪一期就改变当前值。
 */
function ProgressHistory({ history, current, viewingEnd, truncated }: { history?: { at: string; progress: number }[]; current: number; viewingEnd?: string | null; truncated?: boolean }) {
  const { t } = useTranslation()
  const listRef = useRef<HTMLDivElement>(null)
  const weekly = useMemo(() => {
    // 按周一日期归桶，同周取最后一笔（at 升序，后面的覆盖前面的）
    const byWeek = new Map<string, { at: string; progress: number }>()
    const rows = [...(history ?? [])].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    rows.forEach(r => {
      const monday = mondayOf(dayjs(r.at))
      if (monday.isValid()) byWeek.set(monday.format('YYYY-MM-DD'), r)
    })
    return [...byWeek.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  }, [history])

  /**
   * 默认聚焦最新一期：历史是向上延长的，开弹层的人 99% 要看的是「现在收到哪」
   * 加「比上期动了多少」，而不是从半年前开始读。直接置底，不自动滚到最顶。
   */
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [weekly])

  if (weekly.length === 0) {
    return (
      <p className="wg-prog-history wg-prog-history--empty">
        {t('cpm.gantt.progress.noHistory', { defaultValue: '尚无进度更新记录' })}
      </p>
    )
  }
  // 过去周期视图下给「正在查看的那一期」加描边，让列上的快照能在轨迹里指认到具体哪一行
  const viewingMonday = viewingEnd ? mondayOf(dayjs(viewingEnd)).format('YYYY-MM-DD') : null
  /**
   * weekly 的元素是 [周一日期, 该期最后一笔]，这里必须先取第二项再读 progress。
   *
   * <p>直接写 last.progress 拿到的是 undefined：它跟任何当前值都不等，于是
   * 「尚未保存为新一期」这句提醒会永远挂着（而它只在真的不等时才有意义），
   * 同时 is-current 高亮也永远不命中。两个错误同源同方向，单测不跑真数据看不出来。
   */
  const last = weekly[weekly.length - 1][1]
  const prev = weekly.length > 1 ? weekly[weekly.length - 2][1] : null
  // 只有一期时不说「较上期」：没有上期可比，那个百分比是编不出来的
  const delta = prev ? last.progress - prev.progress : null

  return (
    <div className="wg-prog-history">
      <div className="wg-prog-history__head">
        <span>{t('cpm.gantt.progress.historyTitle', { defaultValue: '逐周进度' })}</span>
        {delta != null && (
          <em className={`wg-prog-history__delta${delta > 0 ? ' is-up' : delta < 0 ? ' is-down' : ''}`}>
            {t('cpm.gantt.progress.historyDelta', { value: Math.abs(delta), defaultValue: '較上期 {{value}}%' })}
          </em>
        )}
      </div>
      <div className="wg-prog-history__scroll" ref={listRef}>
        {weekly.map(([weekStart, row]) => {
          const week = dayjs(weekStart)
          const isCurrent = row === last
          const isViewing = viewingMonday !== null && weekStart === viewingMonday
          return (
            <div key={weekStart} className={`wg-prog-history__row${isCurrent ? ' is-current' : ''}${isViewing ? ' is-viewing' : ''}`}>
              <span className="wg-prog-history__week">
                {/* 最新一期恒称「最新進度」而非「本週」：切到上上周时「本週」会被误读成正在查看的那一期 */}
                {isCurrent
                  ? t('cpm.gantt.progress.latest', { defaultValue: '最新進度' })
                  : t('cpm.gantt.progress.week', { week: week.isoWeek(), defaultValue: '第 {{week}} 週' })}
              </span>
              <span className="wg-prog-history__track"><i style={{ width: `${row.progress}%` }} /></span>
              <b className="wg-prog-history__num">{row.progress}%</b>
              <span className={`wg-prog-history__date${isCurrent ? ' wg-prog-history__date--pill' : ''}`}>{row.at.slice(5)}</span>
            </div>
          )
        })}
      </div>
      {truncated && (
        <p className="wg-prog-history__truncated">
          {t('cpm.gantt.progress.historyTruncated', { defaultValue: '僅顯示最近 400 天進度流水' })}
        </p>
      )}
      {/* 当前值与轨迹最后一期不同时必须说出来：那代表今天还没记过一笔，
          不说人就会把表头的 80% 当成弹层里那个 55% 的上周记录 */}
      {last.progress !== current && (
        <p className="wg-prog-history__now">
          {t('cpm.gantt.progress.historyNow', { value: current, defaultValue: '当前已改至 {{value}}%，尚未保存为新一期记录' })}
        </p>
      )}
    </div>
  )
}

function DateCell({ value, onCommit, disabled }: { value: string | null; onCommit: (v: string | null) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  // 冻结态（已取消）不再渲染可点 DatePicker：留纯文本避免“能点开但改不动”的假入口
  if (disabled) {
    return <span className="wg-date-frozen">{value ?? t('cpm.gantt.date.schedule', { defaultValue: '排期' })}</span>
  }
  // 單擊直接展開日期面板（borderless DatePicker 即单元格本身），不再二次點擊
  return (
    <DatePicker
      className={`wg-datepick${value ? '' : ' wg-datepick--empty'}`}
      variant="borderless"
      size="small"
      value={value ? dayjs(value) : null}
      onChange={d => onCommit(d ? fmt(d) : null)}
      allowClear
      placeholder={t('cpm.gantt.date.schedule', { defaultValue: '排期' })}
      format="YYYY-MM-DD"
      suffixIcon={null}
    />
  )
}

/* ==================== 右側甘特行：連續圆角色條 ==================== */

interface RightRowProps {
  group: GanttGroup
  meta: TaskRenderMeta
  data: GanttData
  days: DayCell[]
  colW: number
  hover: boolean
  top: number
  firstRow: boolean
  virtualized: boolean
  onHover: (id: string | null) => void
  drag: DragState | null
  onDrag: (d: DragState | null) => void
  scrollRef: RefObject<HTMLDivElement | null>
  onPatchTask: (gid: string, tid: string, patch: Partial<GanttTask>) => void
  onPreviewTask: (gid: string, tid: string, patch: Partial<GanttTask>) => void
  onStartTask: (gid: string, task: GanttTask, v: string | null) => void
  onEndTask: (gid: string, task: GanttTask, v: string | null) => void
  onScheduleTask: (gid: string, tid: string, key: string) => void
  onEditNote: (group: GanttGroup, task: GanttTask) => void
  onToggleInserted: (gid: string, task: GanttTask) => void
  onToggleFollowUp: (gid: string, task: GanttTask) => void
  history?: { at: string; progress: number }[]
  historyLoading: boolean
  historyTruncated: boolean
  onLoadHistory: (id: string) => void
  viewEnd: string | null
  viewLabel: string
  readOnly?: boolean
}

const RightRow = memo(function RightRow({ group, meta, data, days, colW, hover, top, firstRow, virtualized, onHover, drag, onDrag, scrollRef, onPatchTask, onPreviewTask, onStartTask, onEndTask, onScheduleTask, onEditNote, onToggleInserted, onToggleFollowUp, history, historyLoading, historyTruncated, onLoadHistory, viewEnd, viewLabel, readOnly = false }: RightRowProps) {
  const { t } = useTranslation()
  const task = meta.task
  const status = viewEnd && viewEnd < fmt(dayjs()) ? periodStatusOfTask(task) : taskStatus(task)
  const startXRef = useRef(0)
  const movedRef = useRef(false)
  const [popOpen, setPopOpen] = useState(false)
  const dragging = drag !== null && drag.taskId === task.id
  const pStart = dragging ? shiftDate(drag.originStart, drag.mode === 'move' ? drag.delta : 0) : task.start
  const pEnd = dragging ? shiftDate(drag.originEnd, drag.delta) : task.end

  const patch = useCallback((p: Partial<GanttTask>) => onPatchTask(group.id, task.id, p), [group.id, onPatchTask, task.id])
  const preview = useCallback((p: Partial<GanttTask>) => onPreviewTask(group.id, task.id, p), [group.id, onPreviewTask, task.id])
  const handleStart = useCallback((v: string | null) => onStartTask(group.id, task, v), [group.id, onStartTask, task])
  const handleEnd = useCallback((v: string | null) => onEndTask(group.id, task, v), [group.id, onEndTask, task])
  const handleSchedule = useCallback((key: string) => onScheduleTask(group.id, task.id, key), [group.id, onScheduleTask, task.id])
  const handleEditNote = useCallback(() => onEditNote(group, task), [group, onEditNote, task])
  const handleToggleInserted = useCallback(() => onToggleInserted(group.id, task), [group.id, onToggleInserted, task])
  const handleToggleFollowUp = useCallback(() => onToggleFollowUp(group.id, task), [group.id, onToggleFollowUp, task])

  const span = useMemo(() => {
    if (!pStart || !pEnd) return null
    // 色条只铺工作日：整段落在節假日/請假/周末时隐藏，跨休息日时裁剪到首尾工作日
    let first = -1
    let last = -1
    days.forEach((d, i) => {
      if (!d.rest && d.key >= pStart && d.key <= pEnd) {
        if (first < 0) first = i
        last = i
      }
    })
    return first < 0 ? null : { first, last }
  }, [days, pStart, pEnd])

  const beginDrag = (e: RPointerEvent<HTMLSpanElement>, mode: 'move' | 'resize') => {
    if (readOnly || task.cancelled) return
    if (!task.start || !task.end) return
    e.stopPropagation()
    e.preventDefault()
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId) } catch { /* 合成事件無活躍指針時忽略 */ }
    startXRef.current = e.clientX
    movedRef.current = false
    onDrag({ groupId: group.id, taskId: task.id, mode, delta: 0, originStart: task.start, originEnd: task.end })
  }
  const moveDrag = (e: RPointerEvent<HTMLSpanElement>) => {
    if (!dragging || !drag) return
    const delta = Math.round((e.clientX - startXRef.current) / colW)
    if (delta !== drag.delta) {
      movedRef.current = true
      onDrag({ ...drag, delta })
    }
    const el = scrollRef.current
    if (el) {
      const rect = el.getBoundingClientRect()
      const leftEl = el.querySelector('.wg-left')
      const leftEdge = leftEl ? leftEl.getBoundingClientRect().right : rect.left + LEFT_W
      if (e.clientX > rect.right - 32) el.scrollLeft += 14
      else if (e.clientX > leftEdge && e.clientX < leftEdge + 32) el.scrollLeft -= 14
    }
  }
  const endDrag = () => {
    if (!dragging || !drag) return
    if (drag.delta !== 0) {
      /* 一次拖动 = 一次整行更新：move 把 start/end 一起交出去。
         若拆成 handleStart + handleEnd 两次 persistTask，同一事件里 dataRef 尚未刷新，
         第二次的 merged 会带旧的另一侧日期回灌整行，最终只落上一侧改动（用户感知：拖动只挪半边）。 */
      if (drag.mode === 'move') {
        patch({ start: shiftDate(drag.originStart, drag.delta), end: shiftDate(drag.originEnd, drag.delta) })
      } else {
        let end = shiftDate(drag.originEnd, drag.delta)
        if (end && drag.originStart && end < drag.originStart) end = drag.originStart
        patch({ end })
      }
    }
    onDrag(null)
  }

  const previewHours = workdayCount(pStart, pEnd, data) * HOURS_PER_DAY
  const barWidth = span ? (span.last - span.first + 1) * colW - 6 : 0
  const narrow = barWidth < 48

  return (
    <div
      className={`wg-rrow${hover ? ' is-hover' : ''}${firstRow ? ' wg-rrow--first' : ''}`}
      style={{ height: meta.rowH, ...(virtualized ? { position: 'absolute', top, left: 0, right: 0 } : {}) } as CSSProperties}
      onMouseEnter={() => onHover(task.id)}
      onMouseLeave={() => onHover(null)}
    >
      {days.map(d => (
        <div
          key={d.key}
          className={`wg-cell${d.rest && d.weekend && !d.makeup ? ' wg-cell--rest' : ''}${d.holiday || d.compOff ? ' wg-cell--holiday' : ''}${d.leave ? ' wg-cell--leave' : ''}${d.today ? ' wg-cell--today' : ''}`}
          style={{ width: colW }}
          onDoubleClick={() => {
            if (readOnly || task.cancelled) return
            if (d.rest) { message.info(t('cpm.gantt.cell.restTip', { defaultValue: '周末/節假日不計入工時，請選擇工作日' })); return }
            handleSchedule(d.key)
          }}
        />
      ))}
      {span && pStart && pEnd && (
        <Popover
          trigger="click"
          placement="top"
          open={popOpen}
          onOpenChange={open => {
            // 拖拽结束的 click 不弹详情
            if (movedRef.current) { movedRef.current = false; return }
            setPopOpen(open)
            if (!readOnly && open && !history?.length) void onLoadHistory(task.id)
          }}
          content={readOnly ? (
            <div className="wg-bar-pop">
              <div className="wg-bar-pop__head">
                <b>{task.title}</b>
                <Tag color={TASK_STATUS_META[status].tag} style={{ marginInlineEnd: 0 }}>{TASK_STATUS_META[status].label}</Tag>
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.pop.plan', { defaultValue: '計劃' })}</span>
                <b>{pStart} – {pEnd}</b>
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.pop.hours', { defaultValue: '耗時' })}</span>
                <b>{meta.hours}h</b>
                <small>{t('cpm.gantt.pop.workdays', { days: meta.workdays, hours: HOURS_PER_DAY, defaultValue: '{{days}} 個工作日 × {{hours}}h' })}</small>
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.pop.planType', { defaultValue: '屬性' })}</span>
                <Tag>{task.planType === 'inserted' ? t('cpm.gantt.insert.tag', { defaultValue: '臨時' }) : t('cpm.gantt.plan.planned', { defaultValue: '計劃任務' })}</Tag>
                {task.insertedAt && <small>{t('cpm.gantt.pop.insertedAt', { date: task.insertedAt, defaultValue: '{{date}} 插入' })}</small>}
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.follow.label', { defaultValue: '跟進' })}</span>
                <Tag>{task.followUp ? t('cpm.gantt.follow.tag', { defaultValue: '跟進' }) : t('cpm.gantt.follow.none', { defaultValue: '一般' })}</Tag>
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.col.progress', { defaultValue: '當前進度' })}</span>
                <b>{meta.view.value}%</b>
              </div>
              <div className="wg-bar-pop__row"><span>{t('cpm.gantt.pop.note', { defaultValue: '備註' })}</span></div>
              {task.note
                ? <div className="wg-note-preview" dangerouslySetInnerHTML={{ __html: noteToDisplayHtml(task.note) }} />
                : <p className="wg-note-empty">{t('cpm.gantt.pop.noNote', { defaultValue: '尚無備註' })}</p>}
              <footer>{t('cpm.teamWorklog.pop.readonly', { defaultValue: '只讀查看 · 不可修改或調整排期' })}</footer>
            </div>
          ) : (
            <div className="wg-bar-pop">
              <div className="wg-bar-pop__head">
                <b>{task.title}</b>
                <Tag color={TASK_STATUS_META[status].tag} style={{ marginInlineEnd: 0 }}>{TASK_STATUS_META[status].label}</Tag>
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.pop.plan', { defaultValue: '計劃' })}</span>
                <DatePicker size="small" value={dayjs(pStart)} onChange={d => d && handleStart(fmt(d))} allowClear={false} />
                <i>–</i>
                <DatePicker size="small" value={dayjs(pEnd)} onChange={d => d && handleEnd(fmt(d))} allowClear={false} />
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.pop.hours', { defaultValue: '耗時' })}</span>
                <b>{meta.hours}h</b>
                <small>{t('cpm.gantt.pop.workdays', { days: meta.workdays, hours: HOURS_PER_DAY, defaultValue: '{{days}} 個工作日 × {{hours}}h' })}</small>
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.pop.planType', { defaultValue: '屬性' })}</span>
                <Switch
                  size="small"
                  disabled={!!task.cancelled}
                  checked={task.planType === 'inserted'}
                  onChange={handleToggleInserted}
                  checkedChildren={t('cpm.gantt.insert.tag', { defaultValue: '臨時' })}
                  unCheckedChildren={t('cpm.gantt.plan.planned', { defaultValue: '計劃任務' })}
                />
                {task.insertedAt && <small>{t('cpm.gantt.pop.insertedAt', { date: task.insertedAt, defaultValue: '{{date}} 插入' })}</small>}
              </div>
              <div className="wg-bar-pop__row">
                <span>{t('cpm.gantt.follow.label', { defaultValue: '跟進' })}</span>
                <Switch
                  size="small"
                  disabled={!!task.cancelled}
                  checked={!!task.followUp}
                  onChange={handleToggleFollowUp}
                  checkedChildren={t('cpm.gantt.follow.tag', { defaultValue: '跟進' })}
                  unCheckedChildren={t('cpm.gantt.follow.none', { defaultValue: '一般' })}
                />
              </div>
              <ProgressEditor task={task} view={meta.view} viewLabel={viewLabel} viewEnd={viewEnd} onPatch={patch} onPreview={preview}
                disabled={!!task.cancelled} history={history} historyLoading={historyLoading} historyTruncated={historyTruncated} />
              <div className="wg-bar-pop__row"><span>{t('cpm.gantt.pop.note', { defaultValue: '備註' })}</span></div>
              {task.note
                ? <div className="wg-note-preview" dangerouslySetInnerHTML={{ __html: noteToDisplayHtml(task.note) }} />
                : <p className="wg-note-empty">{t('cpm.gantt.pop.noNote', { defaultValue: '尚無備註' })}</p>}
              {!task.cancelled && <Button size="small" icon={<EditOutlined />} onClick={handleEditNote} style={{ marginTop: 6 }}>{t('cpm.gantt.pop.editNote', { defaultValue: '編輯備註' })}</Button>}
              <footer>{t('cpm.gantt.pop.footer', { defaultValue: '拖拽色塊移動 · 拉伸右緣改結束 · 雙擊格子排期' })}</footer>
            </div>
          )}
        >
          <span
            className={`wg-bar${dragging ? ' wg-bar--dragging' : ''}${task.planType === 'inserted' ? ' wg-bar--inserted' : ''}${task.cancelled ? ' wg-bar--cancelled' : ''}`}
            style={{
              left: span.first * colW + 3,
              width: (span.last - span.first + 1) * colW - 6,
              '--bar-color': meta.color,
            } as CSSProperties}
            onPointerDown={readOnly ? undefined : e => beginDrag(e, 'move')}
            onPointerMove={readOnly ? undefined : moveDrag}
            onPointerUp={readOnly ? undefined : endDrag}
            onPointerCancel={readOnly ? undefined : endDrag}
          >
            {task.planType === 'inserted' && <span className="wg-bar__flag">{t('cpm.gantt.insert.flag', { defaultValue: '插' })}</span>}
            <span className="wg-bar__fill" style={{ width: `${meta.view.value}%` }} />
            {!narrow && <span className="wg-bar__chip">{meta.view.value}%</span>}
            {!readOnly && (
              <span
                className="wg-resize"
                onPointerDown={e => beginDrag(e, 'resize')}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
            )}
          </span>
        </Popover>
      )}
      {span && narrow && (
        <span className="wg-bar__chip-out" style={{ left: (span.last + 1) * colW + 1 }}>{meta.view.value}%</span>
      )}
      {dragging && pStart && pEnd && span && (
        <div className="wg-drag-tip" style={{ left: span.first * colW }}>
          {shortDate(pStart)} – {shortDate(pEnd)} · {previewHours}h
        </div>
      )}
    </div>
  )
})

/* ==================== 備註富文本彈窗 ==================== */

function NoteEditorModal({ target, onClose, onSave }: {
  target: { gid: string; tid: string; title: string; note: string } | null
  onClose: () => void
  onSave: (html: string) => void
}) {
  const { t } = useTranslation()
  // 可空联合型：回调 ref 要往 current 写挂载结果，RefObject<HTMLDivElement> 的 current 是 readonly
  const ref = useRef<HTMLDivElement | null>(null)
  const [font, setFont] = useState('inherit')
  /**
   * 回填必须走回调 ref：destroyOnClose 下 Modal 的 portal 内容比 target 置位那次 commit
   * 晚一个 tick 挂载，useEffect([target]) 跑时 ref.current 还是 null，回填被静默跳过——
   * 编辑器空白、一保存就覆掉旧备注。回调 ref 在 DOM 节点挂载那一刻触发，时序有保证。
   * <p>依赖必须锁在 [target]：内联回调（无依赖控制）每次重渲染都会被 React 重新 attach，
   * pickFont 的 setFont 恰恰触发重渲染——innerHTML 重置会把刚打上的字体一同抹掉；
   * useCallback([target]) 让重渲染时引用稳定，只有切换目标才重新回填。
   */
  const attachEditor = useCallback((el: HTMLDivElement | null) => {
    ref.current = el
    if (el && target) {
      el.innerHTML = noteToDisplayHtml(target.note)
      setFont('inherit')
      try { document.execCommand('styleWithCSS', false, 'true') } catch { /* 忽略 */ }
    }
  }, [target])
  // mousedown  preventDefault 保住編輯區選區，execCommand 才作用於選中文本
  const exec = (cmd: string, val?: string) => {
    if (document.activeElement !== ref.current) ref.current?.focus()
    document.execCommand(cmd, false, val)
  }
  /** 块级切换：再点同一档回落正文，不会把人困在标题/引用里 */
  const block = (tag: string) => {
    const cur = (document.queryCommandValue('formatBlock') || '').toLowerCase()
    exec('formatBlock', cur === tag ? '<p>' : `<${tag}>`)
  }
  // 字体下拉会夺走焦点：开下拉前存选区、选完恢复，fontName 才落在原文本上
  const savedRange = useRef<Range | null>(null)
  const rememberSelection = () => {
    const sel = window.getSelection()
    savedRange.current = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null
  }
  const pickFont = (v: string) => {
    setFont(v)
    // 顺序必须是先 focus 再恢复选区：focus 会把光标落到编辑区默认位置，
    // 若先 addRange 再 focus，选区被 focus 重置，fontName 只落在一个收起的光标上——
    // 用户感知就是「切了字体但文字没变」
    ref.current?.focus()
    const sel = window.getSelection()
    if (sel && savedRange.current) { sel.removeAllRanges(); sel.addRange(savedRange.current) }
    exec('fontName', v)
  }
  const pickColor = (token: string) => {
    const c = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
    exec('foreColor', c)
  }
  const FONTS = [
    ['inherit', t('cpm.gantt.note.fontDefault', { defaultValue: '默認字體' })],
    ['Microsoft YaHei', t('cpm.gantt.note.fontYaHei', { defaultValue: '微軟雅黑' })],
    ['PingFang SC', t('cpm.gantt.note.fontPingFang', { defaultValue: '蘋方' })],
    ['SimHei', t('cpm.gantt.note.fontHei', { defaultValue: '黑體' })],
    ['SimSun', t('cpm.gantt.note.fontSong', { defaultValue: '宋體' })],
    ['KaiTi', t('cpm.gantt.note.fontKai', { defaultValue: '楷體' })],
  ] as const
  return (
    <Modal
      open={!!target}
      title={t('cpm.gantt.note.title', { title: target?.title ?? '', defaultValue: '備註・{{title}}' })}
      width={680}
      okText={t('cpm.gantt.note.save', { defaultValue: '保存備註' })}
      cancelText={t('common.cancel', { defaultValue: '取消' })}
      onCancel={onClose}
      onOk={() => { onSave(sanitizeNoteHtml(ref.current?.innerHTML ?? '')); onClose() }}
      destroyOnClose
    >
      <div className="wg-note-toolbar">
        <button type="button" title={t('cpm.gantt.note.bold', { defaultValue: '加粗' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('bold')}><b>B</b></button>
        <button type="button" title={t('cpm.gantt.note.italic', { defaultValue: '斜體' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('italic')}><i>I</i></button>
        <button type="button" title={t('cpm.gantt.note.underline', { defaultValue: '下劃線' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('underline')}><u>U</u></button>
        <span className="wg-note-toolbar__sep" />
        {(['--text-1', '--danger', '--warning-deep', '--success-deep', '--info', '--purple'] as const).map(tk => (
          <button
            key={tk}
            type="button"
            title={t('cpm.gantt.note.color', { defaultValue: '字色' })}
            className="wg-note-swatch"
            style={{ background: `var(${tk})` }}
            onMouseDown={e => e.preventDefault()}
            onClick={() => pickColor(tk)}
          />
        ))}
        <span className="wg-note-toolbar__sep" />
        {([
          ['2', t('cpm.gantt.note.sizeSm', { defaultValue: '小' })],
          ['3', t('cpm.gantt.note.sizeMd', { defaultValue: '標準' })],
          ['4', t('cpm.gantt.note.sizeLg', { defaultValue: '大' })],
          ['5', t('cpm.gantt.note.sizeXl', { defaultValue: '特大' })],
        ] as const).map(([v, label]) => (
          <button key={v} type="button" title={t('cpm.gantt.note.sizeTip', { size: label, defaultValue: '字號・{{size}}' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('fontSize', v)}>{label}</button>
        ))}
        <span className="wg-note-toolbar__sep" />
        <Select
          size="small"
          className="wg-note-font"
          value={font}
          onDropdownVisibleChange={open => { if (open) rememberSelection() }}
          onChange={pickFont}
          options={FONTS.map(([v, label]) => ({ value: v, label }))}
        />
        <span className="wg-note-toolbar__sep" />
        <button type="button" title={t('cpm.gantt.note.ol', { defaultValue: '有序列表' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('insertOrderedList')}><OrderedListOutlined /></button>
        <button type="button" title={t('cpm.gantt.note.ul', { defaultValue: '無序列表' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('insertUnorderedList')}><UnorderedListOutlined /></button>
        <span className="wg-note-toolbar__sep" />
        <button type="button" title={t('cpm.gantt.note.h2', { defaultValue: '二級標題' })} onMouseDown={e => e.preventDefault()} onClick={() => block('h2')}>H2</button>
        <button type="button" title={t('cpm.gantt.note.h3', { defaultValue: '三級標題' })} onMouseDown={e => e.preventDefault()} onClick={() => block('h3')}>H3</button>
        <button type="button" title={t('cpm.gantt.note.quote', { defaultValue: '引用块' })} onMouseDown={e => e.preventDefault()} onClick={() => block('blockquote')}>{t('cpm.gantt.note.quoteShort', { defaultValue: '引用' })}</button>
        <button type="button" title={t('cpm.gantt.note.hr', { defaultValue: '分割线' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('insertHorizontalRule')}>─</button>
        <button type="button" title={t('cpm.gantt.note.para', { defaultValue: '回落正文' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('formatBlock', '<p>')}>{t('cpm.gantt.note.paraShort', { defaultValue: '正文' })}</button>
        <span className="wg-note-toolbar__sep" />
        <button type="button" title={t('cpm.gantt.note.clearFormat', { defaultValue: '清除格式' })} onMouseDown={e => e.preventDefault()} onClick={() => exec('removeFormat')}>{t('cpm.gantt.note.clear', { defaultValue: '清除' })}</button>
      </div>
      <div ref={attachEditor} className="wg-note-editor" contentEditable suppressContentEditableWarning />
      <p className="wg-note-tip">{t('cpm.gantt.note.tip', { defaultValue: '支持加粗／斜體／下劃線／字色／字號／字體／列表／標題／引用／分割線；保存時自動淨化。列表備註懸停即可閱讀全文，無需點擊。' })}</p>
    </Modal>
  )
}

/* ==================== 空狀態插畫 ==================== */

function EmptyArt() {
  return (
    <svg width="180" height="96" viewBox="0 0 180 96" fill="none" aria-hidden="true">
      <rect x="8" y="12" width="164" height="72" rx="8" fill="var(--surface-3)" stroke="var(--border-1)" />
      <rect x="8" y="12" width="164" height="18" rx="8" fill="var(--info-deep)" />
      <rect x="20" y="40" width="34" height="34" rx="4" fill="color-mix(in srgb, var(--brand) 25%, var(--surface-2))" />
      <rect x="62" y="40" width="24" height="8" rx="3" fill="var(--border-1)" />
      <rect x="62" y="54" width="40" height="8" rx="3" fill="var(--border-2)" />
      <rect x="112" y="42" width="14" height="10" rx="3" fill="var(--brand)" />
      <rect x="128" y="42" width="14" height="10" rx="3" fill="color-mix(in srgb, var(--brand) 60%, var(--surface-2))" />
      <rect x="112" y="58" width="14" height="10" rx="3" fill="color-mix(in srgb, var(--info) 45%, var(--surface-2))" />
      <rect x="128" y="58" width="14" height="10" rx="3" fill="color-mix(in srgb, var(--info) 25%, var(--surface-2))" />
      <rect x="144" y="58" width="14" height="10" rx="3" fill="color-mix(in srgb, var(--info) 25%, var(--surface-2))" />
    </svg>
  )
}
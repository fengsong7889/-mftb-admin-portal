/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useRef, useState } from 'react'
import { Form } from 'antd'
import { useTranslation } from 'react-i18next'
import EmployeeSelect from '@/components/EmployeeSelect'
import WorklogGantt from './WorklogGantt'
import {
  fetchCpmEmployeeOptions,
  fetchEmployeeLedger,
  type CpmEmployeeOption,
  type LedgerQuery,
} from './worklogApi'

/**
 * 員工工作台帳（cpm-team-worklog）：管理者直接查看任一在職員工的實時工作台帳。
 *
 * <p>员工候选与台账均走 CPM 专用只读接口；页面本身只保留员工选择与只读台账，
 * 所有新增、编辑、删除、排序、AI/导入入口由 WorklogGantt 的 readOnly 模式统一收起。
 */
export default function TeamWorklog() {
  const { t } = useTranslation()
  const [employeeId, setEmployeeId] = useState<number | null>(null)
  const [employee, setEmployee] = useState<CpmEmployeeOption | null>(null)
  const employeeArchive = useRef(new Map<number, CpmEmployeeOption>())

  const searchEmployees = useCallback(async (keyword: string) => {
    const rows = await fetchCpmEmployeeOptions(keyword)
    rows.forEach(row => employeeArchive.current.set(row.id, row))
    return rows
  }, [])

  const loadLedger = useCallback((query: LedgerQuery) => {
    if (!employeeId) return Promise.reject(new Error('EMPLOYEE_REQUIRED'))
    return fetchEmployeeLedger(employeeId, query)
  }, [employeeId])

  return (
    <div className="content-area">
      <WorklogGantt
        key={employeeId ?? 'no-employee'}
        readOnly
        hideFilters={!employeeId}
        loadLedger={employeeId ? loadLedger : undefined}
        leadingFilter={(
          <Form.Item
            label={(
              <span className="cpm-team-worklog__employee-label">
                {t('cpm.teamWorklog.employeeLabel', { defaultValue: '員工選擇' })}
                <span className="cpm-team-worklog__required-badge">
                  {t('cpm.teamWorklog.requiredBadge', { defaultValue: '必選' })}
                </span>
              </span>
            )}
            className="cpm-team-worklog__employee-filter"
          >
            <EmployeeSelect
              single
              value={employeeId ? [employeeId] : []}
              onChange={ids => setEmployeeId(ids[0] ?? null)}
              onPick={items => {
                const picked = items[0]
                setEmployee(picked ? employeeArchive.current.get(picked.id) ?? picked : null)
              }}
              searchSource={searchEmployees}
              seed={employee ? [employee] : []}
              placeholder={t('cpm.teamWorklog.placeholder', { defaultValue: '請選擇員工' })}
            />
          </Form.Item>
        )}
        emptyState={!employeeId ? (
          <div className="wg-empty cpm-team-worklog__empty">
            <h3>{t('cpm.teamWorklog.emptyTitle', { defaultValue: '請先選擇員工' })}</h3>
            <p>{t('cpm.teamWorklog.emptyDesc', { defaultValue: '選定在職員工後，將以只讀方式展示其工作項、子任務、時間條與備註。' })}</p>
          </div>
        ) : undefined}
      />
    </div>
  )
}

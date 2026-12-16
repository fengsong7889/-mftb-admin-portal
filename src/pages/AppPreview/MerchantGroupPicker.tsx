/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Spin, message } from 'antd'
import { LeftOutlined, RightOutlined, SearchOutlined, InfoCircleFilled } from '@ant-design/icons'
import { fetchAllMerchantGroups, type MerchantGroupItem } from '@/api/merchantGroup'

/**
 * 集团选择屏（集团员工 / 平台人员登录后先选集团，再选该集团内的门店）。
 *
 * 为什么只有这一类会话需要它：商家账号在创建时就挂在某个集团下，直接选门店即可；
 * 而集团员工账号是按「集团 + 门店」授权的，必须先确定集团，门店列表才有归属范围。
 *
 * 第一阶段：集团列表先取全量。片 2 统一登录端点会直接返回该员工被授权的集团与门店，
 * 届时这里换成后端返回的集合即可，界面不动。
 */
export default function MerchantGroupPicker({ onBack, onSelect }: {
  onBack: () => void
  onSelect: (group: MerchantGroupItem) => void
}) {
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchAllMerchantGroups()
      .then(list => { if (!cancelled) setGroups(list ?? []) })
      .catch(() => { if (!cancelled) message.error('集團資料載入失敗，請稍後重試') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  /** 按集团ID或名称过滤：员工可能只记得集团名，也可能只记得集团编号 */
  const visible = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return groups
    return groups.filter(g =>
      (g.groupName ?? '').toLowerCase().includes(kw) || (g.groupCode ?? '').toLowerCase().includes(kw))
  }, [groups, keyword])

  return (
    <div className="ap-screen ap-store-picker">
      <div className="ap-store-picker-head">
        <button type="button" className="ap-store-picker-back" onClick={onBack} aria-label="返回">
          <LeftOutlined />
        </button>
        <div className="ap-store-picker-title">請選擇需要管理的集團</div>
        <span className="ap-store-picker-spacer" />
      </div>

      <div className="ap-store-picker-body">
        <div className="ap-picker-search">
          <SearchOutlined className="ap-picker-search-icon" />
          <input
            ref={inputRef}
            className="ap-picker-search-input"
            placeholder="搜索集團名稱"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
          {/* 列表随输入即时过滤；按钮只负责收起软键盘，避免键盘挡住下面的集团列表 */}
          <button type="button" className="ap-picker-search-btn" onClick={() => inputRef.current?.blur()}>搜索</button>
        </div>

        <div className="ap-picker-alert">
          <InfoCircleFilled />
          <span>平台人員登錄，先選擇集團，再選擇集團內的門店</span>
        </div>

        <Spin spinning={loading}>
          {visible.map(group => (
            <button
              key={group.id}
              type="button"
              className="ap-group-card"
              onClick={() => onSelect(group)}
            >
              <span className="ap-group-card-name">集團：{group.groupName}</span>
              <RightOutlined className="ap-group-card-arrow" />
            </button>
          ))}
          {!loading && visible.length === 0 && (
            <div className="ap-store-picker-empty">
              {keyword.trim() ? '沒有符合條件的集團' : '暫無可管理的集團，請聯繫管理員授權'}
            </div>
          )}
        </Spin>
      </div>
    </div>
  )
}

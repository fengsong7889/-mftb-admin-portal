/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RightOutlined } from '@ant-design/icons'
import { getUserInfo } from '@/api/auth'
import { fetchMerchantProfile, getSessionType, readMerchantProfile, readStaffProfile } from '@/api/merchantAuth'

/** 账户信息只读；登录身份与编辑范围不由当前门店决定，唯一可修改项是密码。 */
export default function MerchantAccountInfo({ onChangePassword, onLogout }: {
  onChangePassword: () => void
  onLogout: () => void
}) {
  const { t } = useTranslation()
  const isStaff = getSessionType() === 'merchant-staff'
  const [info, setInfo] = useState(() => ({
    account: isStaff ? readStaffProfile()?.username : readMerchantProfile()?.loginAccount,
    name: isStaff ? readStaffProfile()?.name : readMerchantProfile()?.name,
  }))
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let alive = true
    setFailed(false)
    const load = async () => {
      if (isStaff) {
        const profile = await getUserInfo()
        return { account: profile?.username, name: profile?.name }
      }
      const profile = await fetchMerchantProfile()
      return { account: profile?.loginAccount, name: profile?.name }
    }
    load().then(profile => {
      if (typeof profile.account !== 'string' || typeof profile.name !== 'string') throw new Error('Invalid profile')
      if (alive) setInfo(profile)
    }).catch(() => { if (alive) { setFailed(true); setInfo({ account: undefined, name: undefined }) } })
    return () => { alive = false }
  }, [isStaff, reload])

  return (
    <div className="ap-screen ap-account-screen">
      <div className="ap-body ap-account-body">
        {failed && <div className="ap-ws-config-note" role="alert">
          <span>{t('merchantApp.accountLoadFailed')}</span>
          <button type="button" className="ap-ws-reload" onClick={() => setReload(value => value + 1)}>{t('merchantApp.retry')}</button>
        </div>}
        <div className="ap-account-card">
          <div className="ap-account-row">
            <span className="ap-account-label">{t('merchantApp.currentAccount')}</span>
            <span className="ap-account-value">{info.account || '--'}</span>
          </div>
          <div className="ap-account-row">
            <span className="ap-account-label">{t('merchantApp.personName')}</span>
            <span className="ap-account-value">{info.name || '--'}</span>
          </div>
          <div className="ap-account-row">
            <span className="ap-account-label">{t('merchantApp.phone')}</span>
            {/* 当前两类会话资料均未下发手机号，不使用门店电话冒充个人手机号。 */}
            <span className="ap-account-value">--</span>
          </div>
          <button type="button" className="ap-account-row ap-account-row--link" onClick={onChangePassword}>
            <span className="ap-account-label">{t('header.changePassword')}</span>
            <RightOutlined className="ap-account-arrow" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="ap-account-footer">
        <button type="button" className="ap-account-primary" onClick={onLogout}>{t('merchantApp.logout')}</button>
      </div>
    </div>
  )
}

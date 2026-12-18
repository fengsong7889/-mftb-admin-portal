/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Form, Input } from 'antd'
import { useTranslation } from 'react-i18next'
import { getSessionType, readMerchantProfile, readStaffProfile } from '@/api/merchantAuth'
import { assessPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/utils/passwordPolicy'
import type { ChangePasswordParams } from '@/api/auth'

/**
 * 手机壳内的独立改密页：共享密码策略只负责 UX，旧密码和账号归属必须由后端重验。
 * 由手机壳按当前会话注入真实改密接口；只在服务端确认后通知宿主展示重新登录弹层。
 * 密码仅在当前组件内存中停留，不放入导航、Context、浏览器存储或日志。
 */
export default function MerchantChangePassword({ submit, onChanged }: {
  submit: (payload: ChangePasswordParams) => Promise<void>
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const isStaff = getSessionType() === 'merchant-staff'
  const staff = isStaff ? readStaffProfile() : null
  const merchant = isStaff ? null : readMerchantProfile()
  const [values, setValues] = useState<ChangePasswordParams>({ oldPassword: '', newPassword: '', confirmPassword: '' })
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [changed, setChanged] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const lock = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const assessment = useMemo(() => assessPassword(values.newPassword, {
    account: isStaff ? staff?.username : merchant?.loginAccount,
    empId: staff?.empId,
    name: isStaff ? staff?.name : merchant?.name,
  }), [values.newPassword, isStaff, staff?.username, staff?.empId, staff?.name, merchant?.loginAccount, merchant?.name])

  const oldError = attempted && !values.oldPassword.trim() ? t('header.pwdRequiredOld') : ''
  const newErrors = !values.newPassword ? attempted ? [t('header.pwdRequiredNew')] : []
    : assessment.rules.filter(rule => !rule.passed).map(rule => t(`header.pwdRule.${rule.key}`))
  if (values.newPassword && values.oldPassword === values.newPassword) newErrors.push(t('header.pwdSameAsOld'))
  const confirmError = !values.confirmPassword ? attempted ? t('header.confirmNewPwd') : ''
    : values.newPassword !== values.confirmPassword ? t('header.pwdMismatch') : ''

  const handleInput = (field: keyof ChangePasswordParams, value: string) => {
    setValues(current => ({ ...current, [field]: value }))
    setSubmitError('')
  }

  const handleSubmit = async () => {
    if (lock.current || changed) return
    setAttempted(true)
    setSubmitError('')
    if (!values.oldPassword.trim() || !assessment.passed || !values.confirmPassword
      || values.newPassword !== values.confirmPassword || values.newPassword === values.oldPassword) return
    lock.current = true
    setBusy(true)
    try {
      await submit(values)
      if (!alive.current) return
      setValues({ oldPassword: '', newPassword: '', confirmPassword: '' })
      setChanged(true)
      onChanged()
    } catch (error: unknown) {
      if (alive.current) setSubmitError(error instanceof Error ? error.message : t('header.pwdChangeFailed'))
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }

  return (
    <div className="ap-screen ap-account-screen ap-screen--dialog-host">
      <div className="ap-body ap-account-body">
        <div className="ap-account-card ap-password-card" aria-hidden={changed || undefined}>
          <Form layout="vertical" requiredMark={false} onFinish={() => { void handleSubmit() }}>
            <Form.Item label={t('header.pwdLabelOld')} htmlFor="ap-password-old" validateStatus={oldError ? 'error' : undefined} help={oldError || undefined}>
              <Input.Password id="ap-password-old" placeholder={t('header.enterOldPwd')} autoComplete="current-password"
                value={values.oldPassword} disabled={busy || changed} maxLength={64}
                aria-invalid={!!oldError} onChange={event => handleInput('oldPassword', event.target.value)} />
            </Form.Item>
            <Form.Item label={t('header.pwdLabelNew')} htmlFor="ap-password-new" validateStatus={newErrors.length ? 'error' : undefined}
              help={newErrors.length ? <div>{newErrors.map(error => <div key={error}>{error}</div>)}</div> : undefined}>
              <Input.Password id="ap-password-new" placeholder={t('header.enterNewPwd')} autoComplete="new-password"
                value={values.newPassword} disabled={busy || changed} maxLength={PASSWORD_MAX_LENGTH}
                aria-invalid={!!newErrors.length} onChange={event => handleInput('newPassword', event.target.value)} />
            </Form.Item>
            <Form.Item label={t('header.pwdLabelConfirm')} htmlFor="ap-password-confirm" validateStatus={confirmError ? 'error' : undefined} help={confirmError || undefined}>
              <Input.Password id="ap-password-confirm" placeholder={t('header.confirmNewPwd')} autoComplete="new-password"
                value={values.confirmPassword} disabled={busy || changed} maxLength={PASSWORD_MAX_LENGTH}
                aria-invalid={!!confirmError} onChange={event => handleInput('confirmPassword', event.target.value)} />
            </Form.Item>
            {submitError && <div className="ap-password-error" role="alert">{submitError}</div>}
            <button type="submit" className="ap-account-primary" disabled={busy || changed}>
              {busy ? t('merchantApp.changingPassword') : t('merchantApp.confirmPasswordChange')}
            </button>
            <div className="ap-password-note">
              {t('merchantApp.passwordPolicyNote', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
            </div>
          </Form>
        </div>
      </div>
    </div>
  )
}

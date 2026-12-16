/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家端右上角身份入口（头像 + 姓名 + 下拉）。
 * <p>观感与平台 UserMenu 一致（同一套 .header-user-* 样式与默认蜜蜂头像），
 * 但不复用该组件：它整条链路绑在平台 useAuth / sys_user 上（我的資產、頭像上传、
 * /auth/change-password），商家账号在 biz_merchant_account，混用会拿平台主体去改商家口令。
 * <p>入口只有两个：修改密碼、退出登錄。商家账号表没有头像列，因此不提供「更換頭像」，
 * 摆一个点不开的入口比不给更糟。
 */
import { useState } from 'react'
import { Dropdown, Modal } from 'antd'
import type { MenuProps } from 'antd'
import { KeyOutlined, LogoutOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import PikachuFace from '@/components/PikachuFace'
import PasswordChangeForm from '@/components/PasswordChangeForm'
import { merchantChangePassword, merchantLogout, type MerchantProfile } from '@/api/merchantAuth'

interface Props {
  profile: MerchantProfile | null
  /** /merchant-auth/me 还在确认中：名称先显示占位，避免闪一下「商家員工」再变成真名 */
  checking: boolean
}

export default function MerchantUserMenu({ profile, checking }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [pwdOpen, setPwdOpen] = useState(false)

  const doLogout = () => {
    // 只清商家令牌槽：平台令牌留在本地，退出商家端不会把集团门户一起登出
    merchantLogout()
    navigate('/login', { replace: true })
  }

  /** 退出必须二次确认：商家端与门户会话并存，一键退出会让人以为整个系统被登出 */
  const handleLogout = () => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      width: 460,
      icon: (
        <div className="confirm-icon-wrapper">
          <span className="confirm-icon-text">!</span>
        </div>
      ),
      title: t('header.logout'),
      content: t('merchantGroup:merchantNav.logoutConfirmBody'),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      onOk: doLogout,
    })
  }

  /**
   * 商家自助改密：旧口令校验、强度策略、两次一致全在后端重验（前端表单只管即时反馈）。
   * <p>服务端改完会递增 token_version，手里这张令牌下一个请求就变 401，
   * 所以成功回调里必须清会话并跳登录页，不能留在原地让整页变报错。
   */
  const submitMerchantPassword = async (payload: {
    oldPassword: string; newPassword: string; confirmPassword: string
  }) => {
    await merchantChangePassword(payload)
  }

  const items: MenuProps['items'] = [
    { key: 'password', icon: <KeyOutlined />, label: t('header.changePassword'), onClick: () => setPwdOpen(true) },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: t('header.logout'), danger: true, onClick: handleLogout },
  ]

  const displayName = profile?.name ?? (checking ? t('common.loading') : t('merchantGroup:merchantNav.staffFallback'))

  return (
    <>
      <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
        <div className="header-user-info">
          {/* .header-avatar 已经给了圆角 + 溢出裁切 + 品牌渐变底，不再叠加内联色值；
              平台侧那份黄色底是存量，商家侧不新增一处裸色，免得多一笔主题棘轮 */}
          <div className="header-avatar" style={{ width: 32, height: 32 }}>
            <PikachuFace expression="default" size={32} />
          </div>
          <div className="header-user-text">
            <span className="header-user-name">
              {displayName}
              {profile?.groupCode ? `（${profile.groupCode}）` : ''}
            </span>
            {profile?.loginAccount && (
              <span className="header-user-id">{profile.loginAccount}</span>
            )}
          </div>
        </div>
      </Dropdown>

      {/* 与平台共用同一份改密表单（注入商家提交实现）：填到一半时禁用 ESC 与遮罩点击 */}
      <Modal
        title={t('header.changePasswordTitle')}
        open={pwdOpen}
        onCancel={() => setPwdOpen(false)}
        footer={null}
        width={520}
        keyboard={false}
        maskClosable={false}
      >
        <PasswordChangeForm
          identity={{ account: profile?.loginAccount, name: profile?.name }}
          submit={submitMerchantPassword}
          onCancel={() => setPwdOpen(false)}
          onSubmitted={() => setPwdOpen(false)}
          onAfterChanged={doLogout}
        />
      </Modal>
    </>
  )
}

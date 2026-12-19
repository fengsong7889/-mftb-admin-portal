# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 403: 员工登录日志按登录通道分列 sys_login_log.login_channel
-- 用途：后台系统与商家端 APP 可同时在线（2026-12-15 用户定版）后，登录日志仍按「用户」一刀切：
--       任一端登录都会把该用户其他在线记录标成「离线-超时退出」——在 APP 登录一次，后台那条正在用的会话就显示超时下线。
--       分列后新登录只关闭同通道的旧记录（见 LoginLogServiceImpl.recordLogin / recordLogout）。
-- 取值：web=后台网页（商家端 APP 继承门户会话时没有第二次登录，同样归 web），app=商家端 APP（/auth/app-login）。
-- 影响：加列 NOT NULL DEFAULT 'web'，存量行直接落 web（加列前无法事后区分通道）；值域由检查约束兜底。
--       补列与加约束分两条执行：补列可走 INSTANT，加检查约束需校验存量行，合并会把补列也拖成整表拷贝。
-- 幂等：实际执行由 LoginLogSchemaInitializer 的 core:login-log-channel-v1.0 迁移负责
--       （先幂等建表，再查 INFORMATION_SCHEMA 补列 / 补约束 + 后置校验），本脚本仅作一次性参考文档。

ALTER TABLE sys_login_log
  ADD COLUMN login_channel VARCHAR(16) NOT NULL DEFAULT 'web'
  COMMENT '登录通道: web=后台网页, app=商家端APP'
  AFTER logout_reason;

ALTER TABLE sys_login_log
  ADD CONSTRAINT chk_sys_login_log_channel CHECK (login_channel IN ('web', 'app'));

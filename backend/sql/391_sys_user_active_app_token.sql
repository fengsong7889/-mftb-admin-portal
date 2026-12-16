# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 391: 商家端 APP 会话列 sys_user.active_app_token
-- 用途：平台员工账号可以「后台系统 + 商家端 APP」同时在线，两端互不顶下线。
--       与 active_token 分列存储：后台登录写 active_token，商家端 APP 登录写 active_app_token；
--       会话校验按令牌里的 channel 声明分别比对（见 AuthServiceImpl.checkSession）。
-- 影响：加列（可空、无默认值），存量数据不受影响；不加索引（仅按主键/账号单行读写）。
-- 幂等：实际执行由 DataInitializer 的 core:app-token-v1 迁移负责（先查 INFORMATION_SCHEMA 再加列 + 后置校验），
--       本脚本仅作一次性参考文档。

ALTER TABLE sys_user
  ADD COLUMN active_app_token VARCHAR(512) DEFAULT NULL
  COMMENT '当前活跃的商家端APP令牌（平台员工登录商家端APP用，与active_token分列）'
  AFTER active_token;

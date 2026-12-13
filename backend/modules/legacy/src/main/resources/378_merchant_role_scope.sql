-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 378: 商家中台批次1 集團權限复用 sys_role——补 role_scope 作用域列
-- 实际执行由 DataInitializer#migrateMerchantRoleScope 幂等完成（先查 INFORMATION_SCHEMA 再 ALTER），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD。
ALTER TABLE sys_role
  ADD COLUMN role_scope TINYINT NOT NULL DEFAULT 1
  COMMENT '角色作用域：1=平台角色（权限管理系统治理） 2=商戶集團角色（商家中台·集團權限入口治理）';
-- 不写 AFTER 子句：self_service_requestable 本身由后续迁移补列，依赖列位置会让新库建表顺序敏感。

-- 作用域不是权限开关，只决定「哪个后台入口负责治理这个角色」：
-- 存量角色一律落 1（平台角色），商家中台侧列表因此为空，需由本迁移另行种子化 3 个集團側角色。
-- 集团侧角色仍是 sys_role 真身，可在授權中心/角色管理继续治理，跨系统授权不在商家中台入口内修改。

-- 同一迁移内由 Java 侧完成的两步（本文件不重复执行）：
--   1) backfillMerchantMenuActions：回填 8 个商家中台菜单的 sys_menu.actions 可授动作集（仅填 NULL/空），
--      否则「跟進 / 標記已處理 / 終止 / 停用」这类动作只能在内置 admin 下能用，其他角色在授权中心勾不到。
--   2) seedMerchantGroupRoles：按 code 幂等写入 MG_GROUP_OPERATOR / MG_STORE_MANAGER / MG_FINANCE_RECONCILE
--      三个集團側角色，只授 system_code=merchant 菜单并补 sys_role_system 准入（data_scope=1 仅本人）。

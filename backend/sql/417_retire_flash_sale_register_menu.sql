-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 417: 下线「广告推荐 → 到店业务 → 商品管理」(flash-sale-register)，合并到「商家中台 → 团购到店 → 商品列表」(groupbuy-product-list)
-- 实际执行由 DataInitializer#retireFlashSaleRegisterMenu（applyOnce + 后置校验）幂等完成，本脚本仅为一次性参考文档。
-- 加法迁移：先复制授权（INSERT IGNORE 不覆盖已有），再软删除旧菜单（deleted=1），不物理 DROP，回滚只需把 deleted 置回 0。

-- 1) 把旧菜单的角色/部门授权复制到保留入口 groupbuy-product-list
INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT rm.role_id,
       (SELECT id FROM sys_menu WHERE menu_key = 'groupbuy-product-list' AND deleted = 0),
       rm.actions
FROM sys_role_menu rm
JOIN sys_menu m ON m.id = rm.menu_id AND m.menu_key = 'flash-sale-register' AND m.deleted = 0;

INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions)
SELECT dm.dept_id,
       (SELECT id FROM sys_menu WHERE menu_key = 'groupbuy-product-list' AND deleted = 0),
       dm.actions
FROM sys_department_menu dm
JOIN sys_menu m ON m.id = dm.menu_id AND m.menu_key = 'flash-sale-register' AND m.deleted = 0;

-- 2) 从侧栏隐藏旧菜单（软删除，保留行与历史授权，可回滚）
UPDATE sys_menu
SET deleted = 1, updated_by = 'system'
WHERE menu_key = 'flash-sale-register' AND deleted = 0;

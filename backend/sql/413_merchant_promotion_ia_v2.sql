# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 店铺随心推信息架构 v2 参考脚本。
-- 运行时真值：SystemPortalSchemaInitializer#reconcileSellerPromotionIa，
-- 版本键 core:seller-promotion-ia-v2；本文件仅用于人工核查与离线演练。

START TRANSACTION;

INSERT INTO sys_menu
    (parent_id, menu_key, name, name_en, path, icon, type, sort_order, actions,
     system_code, status, deleted, updated_by)
VALUES
    (NULL, 'promotion-sales-group', '店鋪隨心推', 'Store Boost', NULL, 'ThunderboltOutlined', 1, 1,
     NULL, 'seller', 1, 0, 'system')
ON DUPLICATE KEY UPDATE
    parent_id = VALUES(parent_id), name = VALUES(name), name_en = VALUES(name_en),
    path = VALUES(path), icon = VALUES(icon), type = VALUES(type), sort_order = VALUES(sort_order),
    system_code = VALUES(system_code), updated_by = VALUES(updated_by);

SET @group_id = (SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-group' AND deleted = 0);

INSERT INTO sys_menu
    (parent_id, menu_key, name, name_en, path, icon, type, sort_order, actions,
     system_code, status, deleted, updated_by)
VALUES
    (@group_id, 'promotion-sales-config', '門店推廣', 'Store Promotion', '/promotion-sales-config',
     'ShoppingFilled', 2, 1, '["view","create","edit","delete","export"]', 'seller', 1, 0, 'system')
ON DUPLICATE KEY UPDATE
    parent_id = VALUES(parent_id), name = VALUES(name), name_en = VALUES(name_en),
    path = VALUES(path), icon = VALUES(icon), type = VALUES(type), sort_order = VALUES(sort_order),
    system_code = VALUES(system_code), updated_by = VALUES(updated_by);

INSERT INTO sys_menu
    (parent_id, menu_key, name, name_en, path, icon, type, sort_order, actions,
     system_code, status, deleted, updated_by)
VALUES
    (@group_id, 'promotion-sales-insights', '推廣經營', 'Promotion Insights', '/promotion-sales-config/insights',
     'FundOutlined', 2, 2, '["view","export"]', 'seller', 1, 0, 'system')
ON DUPLICATE KEY UPDATE
    parent_id = VALUES(parent_id), name = VALUES(name), name_en = VALUES(name_en),
    path = VALUES(path), icon = VALUES(icon), type = VALUES(type), sort_order = VALUES(sort_order),
    system_code = VALUES(system_code), updated_by = VALUES(updated_by);

SET @purchase_id = (SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-config' AND deleted = 0);
SET @insights_id = (SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-insights' AND deleted = 0);

INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT rm.role_id, @insights_id, rm.actions
FROM sys_role_menu rm
WHERE rm.menu_id = @purchase_id;

INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions)
SELECT dm.dept_id, @insights_id, dm.actions
FROM sys_department_menu dm
WHERE dm.menu_id = @purchase_id;

INSERT IGNORE INTO sys_role_system (role_id, system_code)
SELECT DISTINCT rm.role_id, 'seller'
FROM sys_role_menu rm
JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.system_code = 'seller'
JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0 AND r.status = 1
WHERE r.code <> 'admin';

INSERT IGNORE INTO sys_department_system (dept_id, system_code)
SELECT DISTINCT dm.dept_id, 'seller'
FROM sys_department_menu dm
JOIN sys_menu m ON m.id = dm.menu_id AND m.deleted = 0 AND m.system_code = 'seller';

COMMIT;

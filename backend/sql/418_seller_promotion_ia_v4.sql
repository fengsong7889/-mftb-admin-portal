# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 店铺随心推信息架构 v4 参考脚本。
-- 运行时真值：SystemPortalSchemaInitializer#reconcileSellerPromotionIa，
-- 版本键 core:seller-promotion-ia-v4；本文件仅用于人工核查与离线演练。
--
-- v3 的合并明细页拆为两菜单：推广金是集团+品牌钱包（不同门店消耗），
-- 赠送发放到门店维度由门店自行消耗，查询维度不同。insights 保留原 ID/路由
-- 更名「推廣金明細」（Credits Details）；新增 promotion-sales-gift「贈送明細」
-- （Gift Details，/promotion-sales-config/gift-ledger）。存量明细菜单的
-- 角色/部门授权复制到赠送菜单，保证升级不失权；父目录本身不参与授权。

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

-- 推广金明细沿用 promotion-sales-insights 键与原 ID：仅更名，路由不变，避免授权断链
INSERT INTO sys_menu
    (parent_id, menu_key, name, name_en, path, icon, type, sort_order, actions,
     system_code, status, deleted, updated_by)
VALUES
    (@group_id, 'promotion-sales-insights', '推廣金明細', 'Credits Details', '/promotion-sales-config/credits',
     'FundOutlined', 2, 2, '["view","export"]', 'seller', 1, 0, 'system')
ON DUPLICATE KEY UPDATE
    parent_id = VALUES(parent_id), name = VALUES(name), name_en = VALUES(name_en),
    path = VALUES(path), icon = VALUES(icon), type = VALUES(type), sort_order = VALUES(sort_order),
    system_code = VALUES(system_code), updated_by = VALUES(updated_by);

-- 赠送明细为新增菜单：门店维度账本，与集团钱包分开查询
INSERT INTO sys_menu
    (parent_id, menu_key, name, name_en, path, icon, type, sort_order, actions,
     system_code, status, deleted, updated_by)
VALUES
    (@group_id, 'promotion-sales-gift', '贈送明細', 'Gift Details', '/promotion-sales-config/gift-ledger',
     'GiftOutlined', 2, 3, '["view","export"]', 'seller', 1, 0, 'system')
ON DUPLICATE KEY UPDATE
    parent_id = VALUES(parent_id), name = VALUES(name), name_en = VALUES(name_en),
    path = VALUES(path), icon = VALUES(icon), type = VALUES(type), sort_order = VALUES(sort_order),
    system_code = VALUES(system_code), updated_by = VALUES(updated_by);

SET @purchase_id = (SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-config' AND deleted = 0);
SET @insights_id = (SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-insights' AND deleted = 0);
SET @gift_id = (SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-gift' AND deleted = 0);

-- 动作集兜底：存量菜单动作为空时补齐只读＋导出（与 Java 迁移同口径，不覆盖已有动作集）
UPDATE sys_menu
SET actions = '["view","export"]'
WHERE id = @insights_id AND (actions IS NULL OR actions = '' OR actions = '[]');

UPDATE sys_menu
SET actions = '["view","export"]'
WHERE id = @gift_id AND (actions IS NULL OR actions = '' OR actions = '[]');

-- 存量购买授权复制到推广金明细（角色与部门同时复制，INSERT IGNORE 幂等）
INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT rm.role_id, @insights_id, rm.actions
FROM sys_role_menu rm
WHERE rm.menu_id = @purchase_id;

INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions)
SELECT dm.dept_id, @insights_id, dm.actions
FROM sys_department_menu dm
WHERE dm.menu_id = @purchase_id;

-- 赠送明细继承明细菜单的存量授权（insights 已先承接购买授权），拆菜单不断权
INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT rm.role_id, @gift_id, rm.actions
FROM sys_role_menu rm
WHERE rm.menu_id = @insights_id;

INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions)
SELECT dm.dept_id, @gift_id, dm.actions
FROM sys_department_menu dm
WHERE dm.menu_id = @insights_id;

-- admin 角色补齐三菜单授权
SET @admin_role_id = (SELECT id FROM sys_role WHERE code = 'admin' AND deleted = 0 LIMIT 1);

INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT @admin_role_id, @purchase_id, '["view","create","edit","delete","export"]'
WHERE @admin_role_id IS NOT NULL;

INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT @admin_role_id, @insights_id, '["view","export"]'
WHERE @admin_role_id IS NOT NULL;

INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions)
SELECT @admin_role_id, @gift_id, '["view","export"]'
WHERE @admin_role_id IS NOT NULL;

-- 系统准入由菜单授权推导（与 deriveSystemAccessFromMenuGrants 同口径）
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
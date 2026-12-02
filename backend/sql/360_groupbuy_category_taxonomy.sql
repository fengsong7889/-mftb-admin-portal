# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 360: 团购商品类目参数值定版（用户 2026-12-02 截图口径）
-- ---------------------------------------------------------------------------
-- 背景：359 的种子从存量商品类目编码派生（套餐/代金券/飲品/自助餐），与用户给定的
--       类目参数值不符。本迁移按截图口径重建：10 个一级类目 + 70 个二级类目，
--       暂无三级；级联保持任意级独立可选（changeOnSelect）。
--       同时停用 359 派生的 4 个旧种子（status=0 保留行，存量商品列表展示走
--       行内 category_name 快照，不受影响）。
--
-- 编码规则：一级 gcNN（NN=1..10，顺序同截图），二级 gcNNnn（父码+两位序号）。
--
-- 记账：AdPromotionDataInitializer 的 runVerified("adpromo:groupbuy_category_taxonomy:v1",
--       ensureGroupbuyCategoryTaxonomy, verifyGroupbuyCategoryTaxonomy)。
--       INSERT IGNORE 幂等可重跑；本脚本为一次性参考文档。
-- ---------------------------------------------------------------------------

-- 一级类目（10 个）
INSERT IGNORE INTO biz_groupbuy_category (category_code, category_name, parent_id, level, sort_order, status, created_by, updated_by) VALUES
('gc01','火鍋烤肉',0,1,1,1,'系统','系统'),
('gc02','甜品飲品',0,1,2,1,'系统','系统'),
('gc03','地方菜系',0,1,3,1,'系统','系统'),
('gc04','異國料理',0,1,4,1,'系统','系统'),
('gc05','快餐小食',0,1,5,1,'系统','系统'),
('gc06','粥粉麵飯',0,1,6,1,'系统','系统'),
('gc07','自助餐',0,1,7,1,'系统','系统'),
('gc08','生活服務',0,1,8,1,'系统','系统'),
('gc09','休閒娛樂',0,1,9,1,'系统','系统'),
('gc10','美容美髮',0,1,10,1,'系统','系统');

-- 二级类目（70 个；parent_id 按一级编码回查）
INSERT IGNORE INTO biz_groupbuy_category (category_code, category_name, parent_id, level, sort_order, status, created_by, updated_by)
SELECT s.code, s.name, p.id, 2, s.ord, 1, '系统', '系统'
FROM (
  SELECT 'gc0101' code,'川渝火鍋' name,1 ord UNION ALL SELECT 'gc0102','潮汕牛肉火鍋',2 UNION ALL SELECT 'gc0103','椰子雞火鍋',3
  UNION ALL SELECT 'gc0104','海鮮火鍋',4 UNION ALL SELECT 'gc0105','燒烤',5 UNION ALL SELECT 'gc0106','烤魚',6 UNION ALL SELECT 'gc0107','烤肉',7
  UNION ALL SELECT 'gc0201','咖啡奶茶',1 UNION ALL SELECT 'gc0202','檸檬茶果汁',2 UNION ALL SELECT 'gc0203','糖水甜品',3
  UNION ALL SELECT 'gc0204','涼茶',4 UNION ALL SELECT 'gc0205','冰激淋',5 UNION ALL SELECT 'gc0206','果汁',6 UNION ALL SELECT 'gc0207','麵包蛋糕',7
  UNION ALL SELECT 'gc0301','粵菜',1 UNION ALL SELECT 'gc0302','潮汕菜',2 UNION ALL SELECT 'gc0303','川湘菜',3 UNION ALL SELECT 'gc0304','東北菜',4
  UNION ALL SELECT 'gc0305','台灣/客家菜',5 UNION ALL SELECT 'gc0306','上海菜',6 UNION ALL SELECT 'gc0307','雲南菜',7
  UNION ALL SELECT 'gc0308','私房菜',8 UNION ALL SELECT 'gc0309','北京菜',9
  UNION ALL SELECT 'gc0401','葡國菜',1 UNION ALL SELECT 'gc0402','日本料理',2 UNION ALL SELECT 'gc0403','韓國料理',3 UNION ALL SELECT 'gc0404','泰國菜',4
  UNION ALL SELECT 'gc0405','越南菜',5 UNION ALL SELECT 'gc0406','印度菜',6 UNION ALL SELECT 'gc0407','西餐',7 UNION ALL SELECT 'gc0408','披薩意麵',8
  UNION ALL SELECT 'gc0409','沙律輕食',9
  UNION ALL SELECT 'gc0501','漢堡薯條',1 UNION ALL SELECT 'gc0502','炸雞炸串',2 UNION ALL SELECT 'gc0503','包子粥點',3 UNION ALL SELECT 'gc0504','麻辣燙',4
  UNION ALL SELECT 'gc0505','螺螄粉',5 UNION ALL SELECT 'gc0506','煲仔飯',6 UNION ALL SELECT 'gc0507','海南雞飯',7 UNION ALL SELECT 'gc0508','燒味滷味',8
  UNION ALL SELECT 'gc0509','街頭小食',9
  UNION ALL SELECT 'gc0601','潮式粉麵',1 UNION ALL SELECT 'gc0602','過橋米線',2 UNION ALL SELECT 'gc0603','酸辣粉',3 UNION ALL SELECT 'gc0604','粉麵',4
  UNION ALL SELECT 'gc0605','飯類',5 UNION ALL SELECT 'gc0606','粥品',6 UNION ALL SELECT 'gc0607','餃子餛飩',7
  UNION ALL SELECT 'gc0701','海鮮自助',1 UNION ALL SELECT 'gc0702','火鍋自助',2 UNION ALL SELECT 'gc0703','烤肉自助',3 UNION ALL SELECT 'gc0704','自助餐',4
  UNION ALL SELECT 'gc0801','超市便利',1 UNION ALL SELECT 'gc0802','手信零食',2 UNION ALL SELECT 'gc0803','寵物寄養',3 UNION ALL SELECT 'gc0804','醫藥健康',4
  UNION ALL SELECT 'gc0805','家政服務',5 UNION ALL SELECT 'gc0806','乾洗服務',6 UNION ALL SELECT 'gc0807','維修服務',7 UNION ALL SELECT 'gc0808','DIY',8
  UNION ALL SELECT 'gc0809','鮮花禮品',9
  UNION ALL SELECT 'gc0901','親子娛樂',1 UNION ALL SELECT 'gc0902','酒吧KTV',2 UNION ALL SELECT 'gc0903','旅遊門票',3 UNION ALL SELECT 'gc0904','文化藝術',4
  UNION ALL SELECT 'gc1001','美髮造型',1 UNION ALL SELECT 'gc1002','美睫美甲',2 UNION ALL SELECT 'gc1003','養生護理',3
  UNION ALL SELECT 'gc1004','醫美整形',4 UNION ALL SELECT 'gc1005','瑜伽舞蹈',5
) s
JOIN biz_groupbuy_category p ON p.category_code = LEFT(s.code, 4) AND p.level = 1 AND p.deleted = 0;

-- 停用 359 派生的旧种子（保留行，存量商品展示走行内名称快照）
UPDATE biz_groupbuy_category SET status = 0
WHERE category_code IN ('pc_set', 'pc_voucher', 'pc_drink', 'pc_buffet') AND deleted = 0 AND status = 1;

-- 后置确认：启用一级=10、启用二级=70、旧种子启用数=0、启用二级无挂停用/缺失父级
SELECT
  (SELECT COUNT(*) FROM biz_groupbuy_category WHERE level = 1 AND status = 1 AND deleted = 0) AS active_l1,
  (SELECT COUNT(*) FROM biz_groupbuy_category WHERE level = 2 AND status = 1 AND deleted = 0) AS active_l2,
  (SELECT COUNT(*) FROM biz_groupbuy_category WHERE category_code IN ('pc_set','pc_voucher','pc_drink','pc_buffet') AND deleted = 0 AND status = 1) AS legacy_active,
  (SELECT COUNT(*) FROM biz_groupbuy_category c WHERE c.level = 2 AND c.status = 1 AND c.deleted = 0
     AND NOT EXISTS (SELECT 1 FROM biz_groupbuy_category p WHERE p.id = c.parent_id AND p.status = 1 AND p.deleted = 0)) AS orphan_child;

-- 回滚（新数据为附加行 + 状态位；回滚只回代码不回删，避免截断用户已引用的新类目编码）：
--   生产环境禁止删除 sys_schema_version / sys_schema_migration_log 中的迁移记账。
